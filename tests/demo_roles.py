"""Run after node demo/build.mjs. No live API or user data needed."""
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
html=Path(__file__).resolve().parents[1]/'demo/ALFARO_ADMIN_DEMO.html'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path='/usr/bin/chromium')
    page=browser.new_page()
    page.set_default_timeout(4000)
    page.on('pageerror',lambda err: print(str(err)[:180]))
    page.route('**/*',lambda route:route.fulfill(path=html,content_type='text/html'))
    page.goto('http://localhost:3000/')
    page.get_by_text('Usar valores predeterminados').click()
    page.wait_for_selector('#initialSetupDialog',state='hidden')
    for role,task in [('SUPERVISOR',''),('CONSULTA',''),('OPERADOR',''),('OPERADOR','carga'),('OPERADOR','recepcion'),('OPERADOR','bascula'),('ADMIN','')]:
        page.click('#demoRole')
        page.check(f'#rolePicker [value="{role}"]')
        page.select_option('#rolePicker select',index=int(bool(task))) if role=='OPERADOR' else None
        if task:
            for box in page.locator('#rolePicker [name=tasks]').all():
                box.set_checked(box.input_value()==task)
        with page.expect_navigation():
            page.click('#rolePicker [type=submit]')
        expect(page.locator('#demoRole')).to_contain_text(role)
        page.wait_for_timeout(400)
        routes=page.locator('#tasks button:visible').evaluate_all('(buttons)=>buttons.map(b=>b.dataset.route)')
        assert ('/sistema/usuarios' in routes)==(role in ('ADMIN','SUPERVISOR'))
        assert ('/operacion/carga' in routes)==(role!='CONSULTA' and task in ('','carga'))
        assert ('/inventario' in routes)==(not task)
        if role=='CONSULTA':
            assert page.evaluate("""async()=> (await fetch('https://demo.alfaro.invalid/movimientos/recepcion',{method:'POST',body:'{}'})).status""")==403
        if task:
            context=page.evaluate("""async()=> (await fetch('https://demo.alfaro.invalid/auth/operator-context')).json()""")
            assert context['operation']['estado']=='ACTIVA'
        print(role,task,'OK')
    page.set_viewport_size({'width':320,'height':720})
    page.click('#demoRole')
    expect(page.locator('#rolePicker')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    browser.close()
