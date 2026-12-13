const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("../frontend/node_modules/typescript");
const code = ts.transpileModule(
  fs.readFileSync(
    require("node:path").join(__dirname, "../frontend/src/js/api/client.ts"),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
function client() {
  const exports = {},
    copies = new Map(),
    queue = [];
  let session = {
      token: "test",
      username: "ADMIN",
      databaseEpoch: "0",
      scope: "admin",
    },
    transport = async () => new Response("{}");
  const context = {
    exports,
    require: (name) =>
      name.includes("offline/store")
        ? {
            putLocal: async (owner, kind, name, value) =>
              copies.set(JSON.stringify([owner, kind, name]), { value }),
            getLocal: async (owner, kind, name) =>
              copies.get(JSON.stringify([owner, kind, name])),
            trimCopies: async () => {},
          }
        : {
            listEdits: async (owner) => queue.filter((x) => x.owner === owner),
            saveEdit: async (value) => queue.push(value),
            removeEdit: async () => {},
          },
    URL,
    Blob,
    Response,
    AbortSignal,
    EventTarget,
    Event,
    CustomEvent,
    setTimeout,
    clearTimeout,
    crypto: require("node:crypto").webcrypto,
    navigator: { onLine: false },
    location: {
      href: "https://pc.test:8443/",
      protocol: "https:",
      origin: "https://pc.test:8443",
    },
    document: { querySelector: () => ({ content: "" }) },
    fetch: (...args) => transport(...args),
  };
  vm.runInNewContext(code, context);
  exports.configureClient(() => session);
  return {
    api: exports,
    copies,
    queue,
    setSession: (value) => (session = { ...session, ...value }),
    fetch: (fn) => (transport = fn),
  };
}
test("HTTPS uses one origin and a false Internet flag does not block a reachable LAN API", async () => {
  const c = client();
  let calls = 0;
  c.fetch(async (url, opt) => {
    calls++;
    assert.equal(url, "https://pc.test:8443/movimientos/carga-buque");
    assert.equal(opt.headers["X-Alfaro-Database-Epoch"], "0");
    return new Response('{"id":"confirmed"}');
  });
  assert.equal(
    (
      await c.api.req("/movimientos/carga-buque", {
        method: "POST",
        body: "{}",
      })
    ).id,
    "confirmed",
  );
  assert.equal(calls, 1);
});
test("private copies survive network loss but a real permission denial never returns cached data", async () => {
  const c = client();
  c.fetch(async () => new Response('[{"code":"P1"}]'));
  await c.api.req("/catalogos/productos");
  c.fetch(async () => {
    throw new TypeError("network");
  });
  assert.equal((await c.api.req("/catalogos/productos"))[0].code, "P1");
  c.api.setServerAvailable(true);
  c.fetch(
    async () => new Response('{"detail":"No autorizado"}', { status: 403 }),
  );
  await assert.rejects(
    c.api.req("/catalogos/productos"),
    (e) => e.status === 403,
  );
});
test("cached copies are isolated by account, permission scope and database generation", async () => {
  const c = client();
  c.fetch(async () => new Response('[{"code":"private"}]'));
  await c.api.req("/catalogos/productos");
  c.api.setServerAvailable(false);
  for (const change of [
    { username: "OTHER" },
    { username: "ADMIN", scope: "reader" },
    { username: "ADMIN", scope: "admin", databaseEpoch: "restored" },
  ]) {
    c.setSession(change);
    await assert.rejects(
      c.api.req("/catalogos/productos"),
      (e) => e instanceof c.api.OfflineError,
    );
  }
});
test("a potentially committed stock POST is never enqueued or automatically replayed", async () => {
  const c = client();
  let calls = 0;
  c.fetch(async () => {
    calls++;
    throw new TypeError("lost response");
  });
  await assert.rejects(
    c.api.req("/movimientos/recepcion", { method: "POST", body: "{}" }),
  );
  assert.equal(calls, 1);
  assert.equal(c.queue.length, 0);
  await assert.rejects(
    c.api.req("/movimientos/recepcion", { method: "POST", body: "{}" }),
    (e) => e instanceof c.api.OfflineError,
  );
  assert.equal(calls, 1);
});
test("overview copies remain private and never mask a revoked permission", async () => {
  const c = client(), path = '/dashboard?desde=2026-11-01&hasta=2026-11-30';
  c.fetch(async () => new Response('{"recibido_mt":26}'));
  await c.api.req(path);
  c.api.setServerAvailable(false);
  assert.equal((await c.api.req(path)).recibido_mt, 26);
  c.setSession({scope:'simplified'});
  await assert.rejects(c.api.req(path), e => e instanceof c.api.OfflineError);
  c.setSession({scope:'admin'});
  c.api.setServerAvailable(true);
  c.fetch(async () => new Response('{"detail":"No autorizado"}', {status:403}));
  await assert.rejects(c.api.req(path), e => e.status===403);
});
test("safe catalog PUT keeps the existing queue behavior on network loss", async () => {
  const c = client();
  c.fetch(async () => {
    throw new TypeError("network");
  });
  await assert.rejects(
    c.api.req("/catalogos/productos/P1", {
      method: "PUT",
      body: '{"name_es":"Frijol"}',
    }),
    (e) => e instanceof c.api.QueuedEdit,
  );
  assert.equal(c.queue.length, 1);
  assert.equal(c.queue[0].databaseEpoch, "0");
});
test("report files can be cached but full database backups never enter the offline copy store", async () => {
  const c = client();
  c.fetch(async () => new Response("private-backup"));
  await c.api.readFileBlob("/administracion/respaldos/exportar");
  assert.equal(c.copies.size, 0);
  await c.api.readFileBlob("/reportes/inventario/pdf?bodega=W");
  assert.equal(c.copies.size, 1);
  c.api.setServerAvailable(false);
  assert.equal(
    await (
      await c.api.readFileBlob("/reportes/inventario/pdf?bodega=W")
    ).text(),
    "private-backup",
  );
  await assert.rejects(
    c.api.readFileBlob("/administracion/respaldos/exportar"),
    (e) => e instanceof c.api.OfflineError,
  );
});


test("unified report previews and files retain private offline copies after route migration", async () => {
  const c = client(), preview = "/documentos/vista?tipo=inventario&bodega=W", file = "/documentos/export/pdf?tipo=inventario&bodega=W";
  c.fetch(async () => new Response('{"sheets":[{"name":"Stock"}]}'));
  await c.api.req(preview);
  c.fetch(async () => new Response("%PDF-QA"));
  await c.api.readFileBlob(file);
  c.api.setServerAvailable(false);
  assert.equal((await c.api.req(preview)).sheets[0].name, "Stock");
  assert.equal(await (await c.api.readFileBlob(file)).text(), "%PDF-QA");
  c.setSession({scope:"other-operation"});
  await assert.rejects(c.api.req(preview), e => e instanceof c.api.OfflineError);
  await assert.rejects(c.api.readFileBlob(file), e => e instanceof c.api.OfflineError);
  c.setSession({scope:"admin"});c.api.setServerAvailable(true);
  c.fetch(async () => new Response('{"detail":"No autorizado"}', {status:403}));
  await assert.rejects(c.api.req(preview), e => e.status===403);
  await assert.rejects(c.api.readFileBlob(file), e => e.status===403);
});
