/* Real HTTPS reverse proxy, service worker/cache/IDB and disposable PostgreSQL only. */
const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
const API = process.env.ALFARO_E2E_API_URL,
  UI = process.env.ALFARO_E2E_UI_URL;
assert.ok(
  API &&
    UI?.startsWith("https://") &&
    /^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME || ""),
  "Disposable HTTPS UI/API/database required",
);
(async () => {
  let token = "";
  async function api(path, method = "GET", body) {
    const r = await fetch(API + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.ok(
      r.ok,
      path + " " + r.status + " " + (!r.ok ? await r.text() : ""),
    );
    return r.json();
  }
  token = (
    await api("/auth/login", "POST", {
      username: "QA_GUI",
      password: "BasculaGuiTest2026",
    })
  ).access_token;
  const stamp = Date.now(),
    w = "OFF-W-" + stamp,
    s = "OFF-S-" + stamp,
    op = "OFF-OP-" + stamp,
    product = "OFF-P-" + stamp,
    other = "OFF-OTHER-" + stamp;
  await api("/catalogos/bodegas", "POST", {
    code: w,
    name: "Bodega sin Internet",
    type: "ALMACEN",
  });
  await api("/catalogos/bodegas", "POST", {
    code: s,
    name: "Buque offline",
    type: "BUQUE",
  });
  await api("/catalogos/operaciones", "POST", {
    code: op,
    buque_viaje: "Viaje offline",
    responsable: "QA_GUI",
  });
  await api("/catalogos/productos", "POST", {
    code: product,
    name_es: "Frijol offline",
    largo_m: 1.2,
    ancho_m: 1.2,
    alto_m: 1,
  });
  await api("/usuarios", "POST", {
    username: other,
    password: "OfflineOther2026",
    role: "ADMIN",
  });
  await api("/movimientos/recepcion", "POST", {
    folio_operacion: op,
    folio_producto: product,
    bodega_destino_id: w,
    palets: 26,
    piezas: 1040,
    peso_mt: 26,
    responsable: "QA_GUI",
  });
  await api("/croquis/" + w, "PUT", {
    revision: 0,
    data: {
      geometria: {
        ancho_m: 12,
        largo_m: 12,
        margen_m: 0.5,
        separacion_m: 0.1,
        celda_ancho_m: 1.2,
        celda_largo_m: 1.2,
      },
      elementos: [],
    },
  });
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: [
      "--no-sandbox",
      "--no-proxy-server",
      "--ignore-certificate-errors",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });
  try {
    const c = await browser.newContext({
        ignoreHTTPSErrors: true,
        serviceWorkers: "allow",
        viewport: { width: 1440, height: 1100 },
      }),
      p = await c.newPage(),
      errors = [];
    p.setDefaultTimeout(15000);
    p.on("pageerror", (e) => errors.push(e.message));
    // The OS can report "no Internet" while the local API is reachable.
    await c.addInitScript(() =>
      Object.defineProperty(navigator, "onLine", { get: () => false }),
    );
    async function nav(id) {
      if (!(await p.locator(".sidebar").isVisible()))
        await p.click("[data-action=spNavigation]");
      await p.click("#nav-" + id);
    }
    async function tools() {
      if (!(await p.locator(".sidebar").isVisible()))
        await p.click("[data-action=spNavigation]");
      await p.click("[data-action=openOfflineTools]");
      await p.waitForSelector("#offlineDialog[open]");
    }
    async function closeTools() {
      await p.click("[data-action=closeOfflineTools]");
    }
    async function draftCount() {
      return p.evaluate(async () => {
        const db = await new Promise((r, j) => {
          const q = indexedDB.open("alfaro-local-work", 1);
          q.onsuccess = () => r(q.result);
          q.onerror = j;
        });
        const rows = await new Promise((r) => {
          const tx = db.transaction("records");
          const q = tx.objectStore("records").getAll();
          q.onsuccess = () => r(q.result);
        });
        db.close();
        return rows.filter((x) => x.kind === "draft").length;
      });
    }
    await p.goto(UI);
    await p.fill("#loginUser", "QA_GUI");
    await p.fill("#loginPass", "BasculaGuiTest2026");
    await p.click("#loginButton");
    await p.waitForSelector("#loginDialog", { state: "hidden" });
    await p.waitForFunction(
      () => document.querySelector("#r-prod").options.length > 0,
    );
    await p.waitForFunction(() => navigator.serviceWorker.controller !== null);
    assert.equal(await p.locator("#offlineBanner").isVisible(), false);
    assert.equal(await p.evaluate(() => navigator.onLine), false);
    await tools();
    await p.waitForFunction(
      () =>
        document
          .querySelector("#offline-ready-status")
          .textContent.includes("preparados"),
      null,
      { timeout: 120000 },
    );
    await closeTools();
    console.log(
      "HTTPS same-origin API and complete shell/OCR preparation passed with navigator.onLine=false.",
    );
    await nav("inventario");
    await p.selectOption("#inv-bodega", w);
    await p.click("#inventoryRefresh");
    await p.waitForSelector(
      "#inventoryDocumentViewer .document-spreadsheet table",
    );
    await nav("croquis");
    await p.selectOption("#sp-location", w);
    await p.waitForSelector("#sp-content:not([hidden])");
    await nav("operacion");
    for (const [id, value] of [
      ["c-op", op],
      ["c-prod", product],
      ["c-orig", w],
      ["c-dest", s],
    ])
      await p.selectOption("#" + id, value);
    await p.fill("#c-pal", "2");
    await p.fill("#c-pz", "80");
    await p.fill("#c-mt", "2");
    await nav("bascula");
    await p.click("#wb-scan-unit");await p.click("[data-action=scanCamera]");
    await p.waitForSelector("#wbScanCamera[open]");
    await p.waitForFunction(
      () => document.querySelector("#wb-camera-video").videoWidth > 0,
    );
    assert.equal(await p.locator("#wb-camera-capture").isEnabled(), true);
    const track = await p
      .locator("#wb-camera-video")
      .evaluateHandle((v) => v.srcObject.getVideoTracks()[0]);
    await p.click("#wb-camera-capture");
    await p.waitForSelector("#wbScanReview[open]");
    assert.equal(await track.evaluate((t) => t.readyState), "ended");
    await p.fill("#wb-conductor", "CAPTURA LOCAL");
    await p.fill("#wb-placas", "OFF123");
    await c.setOffline(true);
    await p.evaluate(() => dispatchEvent(new Event("offline")));
    await p.waitForSelector("#offlineBanner:not(.hidden)");
    await p.fill("#wb-folio_bascula", "OFF-" + stamp);
    await p.click("#wb-save");
    await p.waitForSelector("#wbScanReview", { state: "hidden" });
    assert.ok((await draftCount()) >= 2);
    const ticketCounts = await api(
      "/bascula?desde=2026-01-01&hasta=2026-12-31",
    );
    assert.ok(
      !ticketCounts.some((t) => t.data.folio_bascula === "OFF-" + stamp),
    );
    const stock = await api(
      "/movimientos/stock/disponible?producto=" + product + "&bodega=" + w,
    );
    assert.equal(Number(stock.stock_palets), 26);
    await nav("croquis");
    await p.selectOption("#sp-location", w);
    await p.waitForSelector("#sp-content:not([hidden])");
    await p.fill("#sp-ancho_m", "13");
    await p.locator("#sp-geometry button").click();
    await p.click("#sp-save");
    assert.ok((await draftCount()) >= 3);
    // Durable copies, session and drafts must survive a full offline navigation/reload.
    p.on("dialog", (d) => d.accept());
    await p.reload();
    await p.waitForSelector("#loginDialog", { state: "hidden" });
    await p.waitForFunction(
      () => document.querySelector("#r-prod").options.length > 0,
    );
    await tools();
    await p.waitForFunction(
      () => document.querySelectorAll(".local-draft").length >= 3,
    );
    await p
      .locator(".local-draft")
      .filter({ hasText: "Unidad · OFF-" })
      .locator("[data-action=restoreLocalDraft]")
      .click();
    await p.waitForSelector("#wbScanReview[open]");
    assert.equal(await p.inputValue("#wb-conductor"), "CAPTURA LOCAL");
    assert.equal(await p.inputValue("#wb-folio_bascula"), "OFF-" + stamp);
    assert.equal(await p.locator("#wb-photo-editor").isVisible(), true);
    await p.click("#wb-save");
    await p.waitForSelector("#wbScanReview", { state: "hidden" });
    // The OCR worker/WASM/language are local cached resources, even if OCR was never used online.
    await p.click("#wb-scan-unit");await p.click("[data-action=scanCamera]");
    await p.waitForFunction(
      () => document.querySelector("#wb-camera-video").videoWidth > 0,
    );
    await p.click("[data-action=scanCameraGallery]");
    const png = await p.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 950;
      const x = canvas.getContext("2d");
      x.fillStyle = "white";
      x.fillRect(0, 0, 1200, 950);
      x.fillStyle = "black";
      x.font = "40px sans-serif";
      [
        "Folio: 11310",
        "Placas: QA12345",
        "Conductor: CONDUCTOR OFFLINE",
        "Peso Bruto: 43,090 kg",
        "Peso Tara: 16,530 kg",
        "Peso Neto: 26,560 kg",
      ].forEach((v, i) => x.fillText(v, 80, 100 + i * 110));
      return canvas.toDataURL().split(",")[1];
    });
    await p.setInputFiles("#wb-scan-files", {
      name: "ocr-offline.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
    await p.click("#wb-scan-use");
    await p.waitForSelector("#wbScanReview[open]");
    await p.click("#wb-read-photo");
    await p.waitForFunction(
      () => !document.querySelector("#wb-read-photo").disabled,
      null,
      { timeout: 120000 },
    );
    assert.equal(await p.inputValue("#wb-folio_bascula"), "11310");
    assert.equal(Number(await p.inputValue("#wb-peso_neto_kg")), 26560);
    await p.click("#wb-save");
    await p.waitForSelector("#wbScanReview", { state: "hidden" });
    console.log(
      "Offline reload, camera, local photo/fields drafts and first-use real offline OCR passed.",
    );
    await nav("inventario");
    await p.selectOption("#inv-bodega", w);
    await p.click("#inventoryRefresh");
    await p.waitForSelector(
      "#inventoryDocumentViewer .document-spreadsheet table",
    );
    assert.match(
      await p.locator("#inventoryStatus").innerText(),
      /Copia guardada/,
    );
    // Another device can change stock while this phone only has an old copy.
    await api("/movimientos/carga-buque", "POST", {
      folio_operacion: op,
      folio_producto: product,
      bodega_origen_id: w,
      bodega_destino_id: s,
      palets: 25,
      piezas: 1000,
      peso_mt: 25,
      responsable: "QA_GUI",
    });
    // Reconnection does not post movements or tickets automatically.
    let posts = 0;
    const watch = (r) => {
      if (
        r.method() === "POST" &&
        new URL(r.url()).pathname.startsWith("/movimientos/")
      )
        posts++;
    };
    p.on("request", watch);
    await c.setOffline(false);
    await p.evaluate(() => dispatchEvent(new Event("online")));
    await p.waitForFunction(() =>
      document.querySelector("#offlineBanner").classList.contains("hidden"),
    );
    await p.waitForTimeout(700);
    assert.equal(posts, 0);
    await tools();
    await p
      .locator(".local-draft")
      .filter({ hasText: "Carga a buque" })
      .locator("[data-action=restoreLocalDraft]")
      .click();
    await p.waitForFunction(
      () => document.querySelector("#c-pal").value === "2",
    );
    assert.equal(await p.inputValue("#c-pal"), "2");
    const rejected = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/movimientos/carga-buque" &&
        r.request().method() === "POST",
    );
    await p.locator("form[data-mode=carga] button[type=submit]").click();
    assert.equal((await rejected).status(), 400);
    await p.waitForFunction(
      () =>
        !document.querySelector("form[data-mode=carga] button[type=submit]")
          .disabled,
    );
    assert.equal(
      Number(
        (
          await api(
            "/movimientos/stock/disponible?producto=" +
              product +
              "&bodega=" +
              w,
          )
        ).stock_palets,
      ),
      1,
    );
    await p.fill("#c-pal", "1");
    await p.fill("#c-pz", "40");
    await p.fill("#c-mt", "1");
    const loading = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/movimientos/carga-buque" &&
        r.request().method() === "POST",
    );
    await p.locator("form[data-mode=carga] button[type=submit]").click();
    assert.equal((await loading).status(), 200);
    assert.equal(
      Number(
        (
          await api(
            "/movimientos/stock/disponible?producto=" +
              product +
              "&bodega=" +
              w,
          )
        ).stock_palets,
      ),
      0,
    );
    assert.equal(posts, 2);
    await tools();
    assert.equal(
      await p
        .locator(".local-draft")
        .filter({ hasText: "Carga a buque" })
        .count(),
      0,
    );
    await p
      .locator(".local-draft")
      .filter({ hasText: "Unidad · OFF-" })
      .locator("[data-action=restoreLocalDraft]")
      .click();
    await p.waitForSelector("#wbScanReview[open]");
    for (const [id, value] of [
      ["hora_entrada", "08:00"],
      ["fecha_salida", await p.inputValue("#wb-fecha_entrada")],
      ["hora_salida", "09:00"],
      ["peso_bruto_kg", "3000"],
      ["peso_tara_kg", "1000"],
    ])
      await p.fill("#wb-" + id, value);
    await p.check("#wb-ocr-reviewed");
    const saving = p.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/bascula" &&
        r.request().method() === "POST",
    );
    await p.click("#wb-save");
    assert.equal((await saving).status(), 200);
    await p.waitForSelector("#wbScanReview", { state: "hidden" });
    await p.click("[data-action=logout]");
    await p.fill("#loginUser", other);
    await p.fill("#loginPass", "OfflineOther2026");
    await p.click("#loginButton");
    await p.waitForSelector("#loginDialog", { state: "hidden" });
    await tools();
    assert.equal(await p.locator(".local-draft").count(), 0);
    await closeTools();
    await p.route(UI + "/auth/me", (route) =>
      route.fulfill({
        status: 401,
        json: { detail: "Sesión terminada de prueba" },
      }),
    );
    await p.reload();
    await p.waitForSelector("#loginDialog[open]");
    assert.equal(await p.locator("#appShell").evaluate((e) => e.inert), true);
    assert.deepEqual(errors, []);
    console.log(
      "Manual reconnection confirmation, actual stock validation, draft retirement and account isolation passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
