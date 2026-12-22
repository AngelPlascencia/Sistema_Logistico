"""Run with python tests/pajaritos_browser.py after node demo/build.mjs."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

html = Path(__file__).resolve().parents[1] / "demo" / "ALFARO_ADMIN_DEMO.html"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path="/usr/bin/chromium")
    page = browser.new_page()
    page.route("http://localhost:3000/", lambda route: route.fulfill(
        path=html, content_type="text/html"))
    page.goto("http://localhost:3000/")
    page.get_by_text("Usar valores predeterminados").click()
    buttons = page.locator("#tasks button")
    expect(buttons).to_have_count(10)
    for button in buttons.all():
        button.click()
        expect(button).to_have_attribute("aria-current", "page")
        if button.get_attribute("data-route").startswith("/operacion/"):
            expect(page.locator(".module-tabs:visible")).to_have_count(0)
    expect(page.locator(".system-navigation button:visible")).to_have_count(2)
    page.locator('.system-navigation [data-route$="panel=backup"]').click()
    expect(page.locator("#backupPanel")).to_be_visible()
    page.set_viewport_size({"width": 390, "height": 844})
    expect(page.locator("#tasks")).to_be_hidden()
    page.locator("#nav-bascula").click()
    page.locator('.module-tabs [data-route="/operacion/nueva"]').click(timeout=3000)
    expect(page.get_by_text("Folio báscula", exact=True).first).to_be_visible(timeout=2500)
    assert page.evaluate("document.documentElement.scrollWidth") <= 390
    for width in (320, 390, 768):
        page.set_viewport_size({"width":width,"height":844})
        status = page.locator("#health")
        expect(status).to_be_visible()
        expect(status).to_have_text("Sin conexión")
        assert status.evaluate("e => e.scrollWidth <= e.clientWidth")
        page.locator(".task-picker summary").click()
        expect(page.locator("#tasks button:visible")).to_have_count(10)
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        page.locator('#tasks [data-route="/inventario"]').click()
        expect(page.locator("#tasks")).to_be_hidden()
        expect(page.locator("#inv-bodega")).to_be_visible()
    browser.close()
