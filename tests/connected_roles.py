"""Smoke test against a disposable, initialized Compose-style database."""
import os
from uuid import uuid4
from playwright.sync_api import sync_playwright, expect

url = os.environ['ALFARO_E2E_UI_URL'].rstrip('/')
if not os.environ.get('ALFARO_E2E_DATABASE_NAME', '').startswith('alfaro_test_'):
    raise RuntimeError('Se requiere una base desechable alfaro_test_*')

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'))
    api = p.request.new_context(base_url=url)
    admin = dict(username=os.environ['ALFARO_ADMIN_USER'], password=os.environ['ALFARO_ADMIN_PASSWORD'])
    auth = api.post('/api/auth/login', data=admin)
    assert auth.ok, auth.status
    headers = {'Authorization':'Bearer '+auth.json()['access_token']}
    for role in ('ADMIN', 'SUPERVISOR', 'OPERADOR', 'CONSULTA'):
        credentials = admin
        if role != 'ADMIN':
            credentials = dict(username='QA'+uuid4().hex[:8].upper(),password=uuid4().hex)
            created = api.post('/api/usuarios',headers=headers,data=dict(**credentials,role=role,simplified=False))
            assert created.status == 201, created.status
        page = browser.new_page(viewport={'width':1366,'height':768})
        page.goto(url)
        page.fill('#loginUser', credentials['username'])
        page.fill('#loginPass', credentials['password'])
        with page.expect_response(url+'/api/auth/login') as login:
            page.click('#loginButton')
        session = login.value.json()
        assert session['role'] == role
        expect(page.locator('#health')).to_have_text('En línea')
        expect(page.locator('#tasks [data-route="/inicio"]')).to_be_visible()
        managers = role in ('ADMIN','SUPERVISOR')
        response = api.get('/api/usuarios', headers={'Authorization':'Bearer '+session['access_token']})
        assert response.status == (200 if managers else 403)
        for path,visible in [('sistema/usuarios',managers),('sistema/catalogos',managers),
                             ('operacion/nueva',role!='CONSULTA'),('operacion/carga',role!='CONSULTA')]:
            assert page.locator(f'#tasks [data-route="/{path}"]').is_visible() == visible, (role,path)
        page.locator('#tasks [data-route="/inventario"]').click()
        expect(page.locator('#inv-bodega')).to_be_visible()
        page.close()
        print(role,'OK')
    browser.close()
