/* Run only against a disposable alfaro_test_* API/database. No production fixtures. */
const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
const API = process.env.ALFARO_E2E_API_URL,
  UI = process.env.ALFARO_E2E_UI_URL;
assert.ok(
  API && UI && /^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME || ""),
  "Disposable API/UI/database URLs required",
);
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox", "--no-proxy-server"],
  });
  try {
    const c = await browser.newContext({
        serviceWorkers: "block",
        viewport: { width: 1440, height: 1100 },
        locale: "es-MX",
      }),
      errors = [];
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
    await c.route(API + "/**", async (route) =>
      route.fulfill({ response: await route.fetch() }),
    );
    const p = await c.newPage();
    p.setDefaultTimeout(10000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(UI);
    await p.fill("#loginUser", "QA_GUI");
    await p.fill("#loginPass", "BasculaGuiTest2026");
    await p.click("#loginButton");
    await p.waitForSelector("#loginDialog", { state: "hidden" });
    await p.waitForFunction(
      () => document.querySelector("#wb-bodega").options.length > 1,
    );
    async function nav(id) {
      if (!(await p.locator(".sidebar").isVisible()))
        await p.click('[data-action="spNavigation"]');
      await p.click("#nav-" + id);
    }
    async function click(action) {
      await p.click(`[data-action="${action}"]`);
    }
    async function date(value) {
      await p.click(`#calendar-grid [data-date="${value}"]`);
    }
    async function jump(year, month) {
      await p.fill("#calendar-year", String(year));
      await p.locator("#calendar-year").press("Tab");
      if (await p.locator("#calendar-month").isVisible())
        await p.selectOption("#calendar-month", String(month));
    }
    async function period(mode) {
      await p.click(`[data-action="calendarMode"][data-mode="${mode}"]`);
    }
    await p.click('[data-calendar="wb-period"]');
    await period("range");
    await jump(2026, 12);
    await date("2026-12-29");
    await p.click('[data-action="calendarNavigate"][data-step="1"]');
    await date("2027-01-03");
    await click("calendarApply");
    assert.equal(await p.inputValue("#wb-from"), "2026-12-29");
    assert.equal(await p.inputValue("#wb-to"), "2027-01-03");
    await p.click('[data-calendar="wb-period"]');
    await period("month");
    await jump(2024, 2);
    await date("2024-02-01");
    await click("calendarApply");
    assert.equal(await p.inputValue("#wb-from"), "2024-02-01");
    assert.equal(await p.inputValue("#wb-to"), "2024-02-29");
    assert.equal(await p.inputValue("#wb-period-mode"), "month");
    await p.click('[data-calendar="wb-period"]');
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("Space");
    await click("calendarApply");
    assert.equal(await p.inputValue("#wb-from"), "2024-03-01");
    assert.equal(await p.inputValue("#wb-to"), "2024-03-31");
    await p.click('[data-calendar="wb-period"]');
    await period("day");
    await jump(2026, 10);
    await date("2026-10-22");
    await click("calendarApply");
    assert.equal(await p.inputValue("#wb-from"), "2026-10-22");
    assert.equal(await p.inputValue("#wb-to"), "2026-10-22");
    // ESC cancels; reverse date selection stays chronological; today has a visible marker.
    await p.click('[data-calendar="wb-period"]');
    await period("range");
    await date("2026-10-25");
    await date("2026-10-19");
    await p.keyboard.press("Escape");
    assert.equal(await p.inputValue("#wb-from"), "2026-10-22");
    await p.click('[data-calendar="wb-period"]');
    await period("day");
    await click("calendarToday");
    assert.equal(
      await p.locator('#calendar-grid [aria-current="date"]').count(),
      1,
    );
    await p.keyboard.press("ArrowLeft");
    await p.keyboard.press("ArrowRight");
    await click("calendarApply");
    await click("wbNew");
    await p.click('[data-calendar="wb-fecha_entrada"]');
    assert.equal(await p.locator("#calendar-modes").isVisible(), false);
    await jump(2026, 10);
    await date("2026-10-20");
    await click("calendarApply");
    assert.equal(await p.inputValue("#wb-fecha_entrada"), "2026-10-20");
    // Full image restores selection after dragging outside; rotation glyph matches actual pixels.
    const image = await p.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 400;
      canvas.height = 200;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, 200, 200);
      ctx.fillStyle = "#0000ff";
      ctx.fillRect(200, 0, 200, 200);
      return canvas.toDataURL().split(",")[1];
    });
    await p.setInputFiles("#wb-photo", {
      name: "orientation.png",
      mimeType: "image/png",
      buffer: Buffer.from(image, "base64"),
    });
    await p.waitForSelector("#wb-photo-editor:not([hidden])");
    const canvas = p.locator("#wb-photo-preview");
    const b = await canvas.boundingBox();
    await p.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.2);
    await p.mouse.down();
    await p.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.7);
    await p.mouse.move(b.x + b.width + 20, b.y + b.height + 20);
    await p.mouse.up();
    await click("wbResetCrop");
    await p.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.5);
    for (const [id, value] of [
      ["x", "0.0"],
      ["y", "0.0"],
      ["w", "100.0"],
      ["h", "100.0"],
    ])
      assert.equal(await p.inputValue("#wb-crop-" + id), value);
    async function pixel(x, y) {
      return canvas.evaluate(
        (e, { x, y }) =>
          Array.from(
            e.getContext("2d").getImageData(e.width * x, e.height * y, 1, 1)
              .data,
          ),
        { x, y },
      );
    }
    await p.click('[data-action="wbRotate"][data-direction="90"]');
    assert.deepEqual((await pixel(0.5, 0.25)).slice(0, 3), [255, 0, 0]);
    assert.deepEqual((await pixel(0.5, 0.75)).slice(0, 3), [0, 0, 255]);
    assert.match(
      await p
        .locator('[data-action="wbRotate"][data-direction="90"] svg')
        .getAttribute("style"),
      /scaleX/,
    );
    await p.click('[data-action="wbRotate"][data-direction="-90"]');
    assert.deepEqual((await pixel(0.25, 0.5)).slice(0, 3), [255, 0, 0]);
    await p.click('[data-action="wbRotate"][data-direction="-90"]');
    assert.deepEqual((await pixel(0.5, 0.25)).slice(0, 3), [0, 0, 255]);
    assert.equal(
      await p
        .locator('[data-action="wbRotate"][data-direction="-90"] svg')
        .getAttribute("style"),
      null,
    );
    await nav("inventario");
    await p.click('[data-calendar="inv-period"]');
    await period("range");
    await jump(2026, 10);
    await date("2026-10-28");
    await date("2026-10-05");
    await click("calendarApply");
    assert.equal(await p.inputValue("#inv-desde"), "2026-10-05");
    assert.equal(await p.inputValue("#inv-hasta"), "2026-10-28");
    // A single report document date never offers an arbitrary range.
    await p
      .locator("#rep-fecha")
      .evaluate(
        (e) => e.closest("details") && (e.closest("details").open = true),
      );
    // Croquis keeps selected failed location and retries it, including empty locations.
    await nav("croquis");
    await p.waitForSelector("#sp-content:not([hidden])");
    const options = await p
      .locator("#sp-location option")
      .evaluateAll((nodes) => nodes.map((e) => e.value).filter(Boolean));
    assert.ok(options.length >= 2);
    let fail = true,
      requests = [];
    await p.route(API + "/croquis/**", async (route) => {
      requests.push(
        decodeURIComponent(
          new URL(route.request().url()).pathname.split("/").pop(),
        ),
      );
      if (fail)
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Interrupción de prueba" }),
        });
      else await route.fallback();
    });
    const current = await p.inputValue("#sp-location"),
      chosen = options.find((o) => o !== current);
    await p.selectOption("#sp-location", chosen);
    await p.waitForSelector("#sp-load-error:not([hidden])");
    assert.equal(await p.inputValue("#sp-location"), chosen);
    assert.match(await p.locator("#sp-load-error").innerText(), /Recargar/);
    fail = false;
    await click("spReload");
    await p.waitForSelector("#sp-content:not([hidden])");
    assert.equal(requests.at(-1), chosen);
    assert.equal(await p.locator("#sp-ancho_m").isEnabled(), true);
    for (const location of options.slice(0, 2)) {
      await p.selectOption("#sp-location", location);
      await p.waitForSelector("#sp-content:not([hidden])");
      assert.equal(await p.locator("#sp-ancho_m").isEnabled(), true);
      assert.equal(await p.inputValue("#sp-location"), location);
    }
    // Reopening after catalog refresh must recover the location list without reload.
    await p.evaluate(() => {
      document.querySelector("#sp-location").replaceChildren();
      document.dispatchEvent(new Event("alfaro:catalogs-ready"));
    });
    await p.waitForSelector("#sp-content:not([hidden])");
    assert.ok((await p.locator("#sp-location option").count()) > 2);
    await nav("bascula");
    await p.click('[data-calendar="wb-period"]');
    await period("day");
    await click("calendarToday");
    await p.waitForTimeout(250);
    await p.screenshot({
      path: "/tmp/alfaro-calendar-desktop.png",
      fullPage: true,
    });
    await p.keyboard.press("Escape");
    for (const width of [320, 768]) {
      await p.setViewportSize({ width, height: 900 });
      await p.click('[data-calendar="wb-period"]');
      await p.waitForTimeout(250);
      const box = await p.locator("#calendarDialog").boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
      await p.screenshot({
        path: `/tmp/alfaro-calendar-${width}.png`,
        fullPage: true,
      });
      await p.keyboard.press("Escape");
    }
    // A late catalog response populates an already-open Croquis tab.
    const late = await c.newPage();
    late.setDefaultTimeout(10000);
    late.on("pageerror", (e) => errors.push(e.message));
    let releaseCatalog;
    const catalogGate = new Promise((resolve) => (releaseCatalog = resolve));
    await late.route(
      API + "/catalogos/bodegas?include_inactive=true",
      async (route) => {
        await catalogGate;
        await route.fallback();
      },
    );
    await late.goto(UI);
    await late.fill("#loginUser", "QA_GUI");
    await late.fill("#loginPass", "BasculaGuiTest2026");
    await late.click("#loginButton");
    await late.waitForSelector("#loginDialog", { state: "hidden" });
    await late.click('[data-action="spNavigation"]');
    await late.click("#nav-croquis");
    await late.waitForSelector("#sp-load-error:not([hidden])");
    releaseCatalog();
    await late.waitForSelector("#sp-content:not([hidden])");
    assert.ok((await late.locator("#sp-location option").count()) > 2);
    await late.close();
    assert.deepEqual(errors, []);
    console.log(
      "Calendars: single/range/month, leap day, reverse range, ESC, today, keyboard, mobile; OCR: full crop, outside release, actual clockwise/counterclockwise pixels and icons; Croquis: empty locations, error recovery and catalog refresh passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
