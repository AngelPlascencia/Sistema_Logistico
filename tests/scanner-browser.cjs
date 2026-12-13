/* Native dialogs, real local OCR and saving against a disposable database/API. */
const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
const API = process.env.ALFARO_E2E_API_URL,
  UI = process.env.ALFARO_E2E_UI_URL;
assert.ok(
  API && UI && /^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME || ""),
  "Use disposable services",
);
(async () => {
  const login = await fetch(API + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "QA_GUI",
      password: "BasculaGuiTest2026",
    }),
  });
  assert.ok(login.ok);
  const token = (await login.json()).access_token;
  const browser = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    args: ["--no-sandbox", "--no-proxy-server"],
  });
  try {
    const c = await browser.newContext({
        viewport: { width: 1440, height: 1050 },
        serviceWorkers: "block",
      }),
      p = await c.newPage(),
      errors = [];
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(e.message));
    await c.route(UI + "/**", async (route) => {
      const response = await route.fetch();
      await route.fulfill(
        route.request().resourceType() === "document"
          ? {
              response,
              body: (await response.text()).replace(
                'name="alfaro-api-base" content=""',
                `name="alfaro-api-base" content="${API}"`,
              ),
            }
          : { response },
      );
    });
    await c.route(API + "/**", async (r) =>
      r.fulfill({ response: await r.fetch() }),
    );
    await p.goto(UI);
    await p.fill("#loginUser", "QA_GUI");
    await p.fill("#loginPass", "BasculaGuiTest2026");
    await p.click("#loginButton");
    await p.waitForSelector("#loginDialog", { state: "hidden" });
    await p.waitForFunction(
      () => !document.querySelector("#loginButton").disabled,
    );
    let nativeDialogs = 0;
    p.on("dialog", async (d) => {
      nativeDialogs++;
      await d.dismiss();
    });
    let choosers = 0;
    p.on("filechooser", () => choosers++);
    await p.click("#wb-scan-unit");
    await p.waitForSelector("#wbScanPicker[open]");
    assert.equal(choosers, 0);
    await p.keyboard.press("Escape");
    assert.equal(await p.locator("#wbScanPicker").isVisible(), false);
    await p.click("#wb-scan-unit");
    const data = await p.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 1200;
      c.height = 1400;
      const x = c.getContext("2d");
      x.fillStyle = "white";
      x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = "black";
      x.font = "32px sans-serif";
      const lines = [
        "TICKET DE BASCULA",
        "Folio: 11310",
        "Fecha de Entrada: 25/10/2026 09:41",
        "Fecha de Salida: 25/10/2026 12:14",
        "Placas: QA12345",
        "Origen/Destino: ALMACEN BODEGAS",
        "Transportista: NA",
        "Conductor: CONDUCTOR DE PRUEBA",
        "Cliente/Proveedor: ASIPONA PAJARITOS",
        "Producto: FRIJOL",
        "Peso Bruto: 43,090 kg",
        "Peso Tara: 16,530 kg",
        "Peso Neto: 26,560 kg",
        "Observaciones: CAJA QA98765",
      ];
      lines.forEach((v, i) => x.fillText(v, 80, 100 + i * 75));
      return c.toDataURL().split(",")[1];
    });
    const png = Buffer.from(data, "base64");
    await p.setInputFiles("#wb-scan-files", [
      { name: "ticket-principal.png", mimeType: "image/png", buffer: png },
      { name: "otra-imagen.png", mimeType: "image/png", buffer: png },
    ]);
    assert.equal(await p.locator(".scan-picture").count(), 2);
    await p.fill("#wb-scan-search", "principal");
    assert.equal(await p.locator(".scan-picture").count(), 1);
    assert.equal(await p.locator("#wb-scan-use").isEnabled(), false);
    await p.click(".scan-picture");
    assert.equal(await p.locator("#wb-scan-use").isEnabled(), true);
    await p.setInputFiles("#wb-scan-files", {
      name: "archivo.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not an image"),
    });
    assert.match(await p.locator("#wb-scan-error").innerText(), /JPG/);
    assert.equal(await p.locator(".scan-picture").count(), 2);
    await p.locator(".scan-picture").first().click(); // Choose the first valid image.
    await p.screenshot({ path: "/tmp/alfaro-scan-picker.png", fullPage: true });
    await p.click("#wb-scan-use");
    await p.waitForSelector("#wbScanReview[open]");
    assert.equal(await p.locator("#wbScanReview #wb-form").count(), 1);
    assert.equal(await p.locator("#wb-numero_unidad").isVisible(), false);
    assert.equal(
      await p.locator("#wbScanReview .wb-scan-section>.row>label").isVisible(),
      true,
    );
    assert.equal(await p.locator("#wb-ocr-reviewed").isVisible(), true);
    // Rotation and drag/crop still address the original canvas inside the dialog.
    await p.click('[data-action=wbRotate][data-direction="90"]');
    await p.click('[data-action=wbRotate][data-direction="-90"]');
    await p.locator("#wb-photo-preview").scrollIntoViewIfNeeded();
    const box = await p.locator("#wb-photo-preview").boundingBox();
    await p.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8);
    await p.mouse.up();
    assert.ok(Number(await p.inputValue("#wb-crop-w")) < 100);
    await p.click("[data-action=wbResetCrop]");
    assert.equal(Number(await p.inputValue("#wb-crop-w")), 100);
    await p.evaluate(()=>{globalThis.ocrSamples=[];new MutationObserver(()=>{const bar=document.querySelector('#wb-ocr-progress progress');if(bar.hasAttribute('value'))globalThis.ocrSamples.push(bar.value);}).observe(document.querySelector('#wb-ocr-progress'),{subtree:true,attributes:true});});
    await p.click("#wb-read-photo");
    await p.waitForFunction(
      () => !document.querySelector("#wb-read-photo").disabled,
      null,
      { timeout: 120000 },
    );
    assert.equal(await p.inputValue("#wb-folio_bascula"), "11310");
    assert.equal(Number(await p.inputValue("#wb-peso_neto_kg")), 26560);
    const progress=await p.evaluate(()=>globalThis.ocrSamples);
    assert.ok(progress.length>5);
    assert.equal(progress.at(-1),100);
    assert.ok(progress.every((v,i)=>i===0||v>=progress[i-1]),'One monotonic OCR progress');
    console.log("Real local OCR completed inside modal with one monotonic progress.");
    await p.click('[data-calendar="wb-fecha_entrada"]');
    await p.waitForSelector("#calendarDialog[open]");
    await p.keyboard.press("Escape");
    assert.equal(await p.locator("#wbScanReview").isVisible(), true);
    for (const width of [1440, 768, 320]) {
      await p.setViewportSize({ width, height: 1050 });
      await p.waitForTimeout(250);
      const r = await p.locator("#wbScanReview").boundingBox();
      assert.ok(r.x >= 0 && r.x + r.width <= width + 1);
      assert.ok(
        await p
          .locator("#wbScanReview")
          .evaluate((e) => e.scrollWidth <= e.clientWidth),
      );
      const saveBox = await p.locator("#wb-save").boundingBox();
      assert.ok(
        saveBox.y >= r.y && saveBox.y + saveBox.height <= r.y + r.height,
      );
      await p.screenshot({
        path: `/tmp/alfaro-scan-review-${width}.png`,
        fullPage: true,
      });
    }
    // Modal confirmation retains edits; replacing the image does not clear captured values.
    await p.fill("#wb-conductor", "Conductor revisado");
    await p.click("[data-action=scanCloseReview]");
    await p.waitForSelector("#wbScanDiscard[open]");
    await p.click("[data-action=scanKeepEditing]");
    assert.equal(await p.inputValue("#wb-conductor"), "Conductor revisado");
    await p.click("#wbScanReview [data-action=wbChoosePhoto]");
    await p.locator(".scan-picture").last().click();
    await p.click("#wb-scan-use");
    await p.waitForSelector("#wbScanPicker", { state: "hidden" });
    assert.equal(await p.inputValue("#wb-conductor"), "Conductor revisado");
    // The same API contract saves the complete scale-only ticket without stock movements.
    for (const [id, value] of [
      ["folio_bascula", "SCAN-" + Date.now()],
      ["placas", "QA12345"],
      ["conductor", "Conductor revisado"],
      ["fecha_salida", "2026-10-25"],
      ["hora_entrada", "09:41"],
      ["hora_salida", "12:14"],
      ["peso_bruto_kg", "43090"],
      ["peso_tara_kg", "16530"],
    ])
      await p.fill("#wb-" + id, value);
    await p.check("#wb-ocr-reviewed");
    const saving = p.waitForResponse(
      (r) => r.url() === API + "/bascula" && r.request().method() === "POST",
    );
    await p.click("#wb-save");
    const saved = await saving;
    assert.equal(saved.status(), 200, await saved.text());
    const ticket = await saved.json();
    assert.equal(Number(ticket.data.peso_neto_kg), 26560);
    assert.deepEqual(ticket.bascula_pendiente, []);
    await p.waitForSelector("#wbScanReview", { state: "hidden" });
    assert.equal(await p.locator("#bascula>#wb-form").count(), 1);
    assert.equal(await p.locator("#wb-query-panel").isVisible(), true);
    const actual = await fetch(API + "/bascula/" + ticket.id, {
      headers: { Authorization: "Bearer " + token },
    });
    assert.ok(actual.ok);
    assert.equal((await actual.json()).data.conductor, "Conductor revisado");
    await p.click("#wb-scan-unit");
    assert.equal(await p.locator(".scan-picture").count(), 2);
    await p.locator(".scan-picture").first().click();
    await p.click("#wb-scan-remove");
    assert.equal(await p.locator(".scan-picture").count(), 1);
    await p.keyboard.press("Escape");
    await p.click("#wb-new");
    await p.fill("#wb-conductor", "Captura anterior");
    assert.equal(await p.locator('#wbScanReview[open]').count(),1);
    const photoButton=await p.locator('#wbScanReview [data-action=wbChoosePhoto]').boundingBox();
    const unitSection=await p.locator('#wb-folio_bascula').evaluate(e=>e.closest('fieldset').getBoundingClientRect().toJSON());
    assert.ok(unitSection.y>=photoButton.y+photoButton.height,'Unit fields follow photo button');
    assert.ok(Math.abs(unitSection.x-photoButton.x)<20,'No left column reserved for OCR');
    await p.keyboard.press('Escape');
    await p.waitForSelector('#wbScanDiscard[open]');
    await p.click('[data-action=scanKeepEditing]');
    assert.equal(await p.inputValue('#wb-conductor'),'Captura anterior');
    await p.click('[data-action=scanCloseReview]');
    await p.click('[data-action=scanDiscard]');
    assert.equal(nativeDialogs, 0);
    await p.click("[data-action=logout]");
    assert.equal(await p.locator(".scan-picture").count(), 0);
    assert.equal(await p.locator("dialog.scan-dialog[open]").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "PWA image picker, validation/search/remove, review/crop/rotation, real OCR, nested calendar, dirty confirmation, replacement, responsive layout, API save and logout cleanup passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
