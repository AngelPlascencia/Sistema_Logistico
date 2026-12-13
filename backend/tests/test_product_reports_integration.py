"""Opt-in HTTP/PostgreSQL checks against an EMPTY disposable test database.

Set ALFARO_TEST_DATABASE_URL to a database named alfaro_test_*. The suite starts
its own API on a free loopback port; it never uses the normal application DB.
Set ALFARO_TEST_LEGACY=1 to simulate products from before the dimension columns.
"""
import json
import os
from io import BytesIO
import socket
import subprocess
import sys
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4

from openpyxl import load_workbook
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.database import Base
from app import models


@unittest.skipUnless(os.getenv('ALFARO_TEST_DATABASE_URL'), 'Requires a disposable PostgreSQL database')
class ProductReportIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        url = os.environ['ALFARO_TEST_DATABASE_URL']
        if not (make_url(url).database or '').startswith('alfaro_test_'):
            raise ValueError('Integration tests require an alfaro_test_* database')
        cls.engine = create_engine(url)
        with cls.engine.connect() as connection:
            tables = connection.scalar(text("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"))
            if tables:
                raise ValueError('The disposable test database must be empty')
        Base.metadata.create_all(cls.engine, tables=[t for t in Base.metadata.sorted_tables if t.name not in ('spatial_plans','spatial_plan_revisions','weigh_ticket_cancellations','weigh_report_files','weigh_report_file_cancellations','weigh_ticket_receipts','user_operation_access','user_access_revisions','unit_receipt_confirmations','application_appearance','system_runtime_state')])
        with cls.engine.begin() as connection:
            if os.getenv('ALFARO_TEST_LEGACY') == '1':
                for key in ('largo_m', 'ancho_m', 'alto_m'):
                    connection.execute(text(f'ALTER TABLE products DROP COLUMN {key}'))
            connection.execute(text("INSERT INTO products (code,name_es,product_type,active,unidad) VALUES ('LEGACY','Producto existente','REGULAR',true,'PIEZAS')"))
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        cls.base = f'http://127.0.0.1:{port}'
        cls.password = uuid4().hex
        environment = dict(os.environ, DATABASE_URL=url, ALFARO_ADMIN_USER='QA_ADMIN',
                           ALFARO_ADMIN_PASSWORD=cls.password, PYTHONDONTWRITEBYTECODE='1')
        cls.server = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'app.main:app',
                                       '--host', '127.0.0.1', '--port', str(port)],
                                      env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                try:
                    if cls.call('/health')[1]['status'] == 'ok':
                        break
                except (URLError, OSError):
                    if cls.server.poll() is not None:
                        raise RuntimeError('The test API did not start')
                    time.sleep(.1)
            else:
                raise RuntimeError('The test API was not ready')
            status, login = cls.call('/auth/login', 'POST', {'username': 'QA_ADMIN', 'password': cls.password})
            if status != 200:
                raise RuntimeError('Test administrator login failed')
            cls.token = login['access_token']
            for op in ('QA-OP', 'QA-OP-2'):
                cls.call('/catalogos/operaciones', 'POST', dict(code=op, buque_viaje='QA VESSEL', responsable='QA_ADMIN'))
            for code, kind in [('ALM-02', 'ALMACEN'), ('BUQ-01', 'BUQUE'), ('ALM-EMPTY', 'ALMACEN')]:
                cls.call('/catalogos/bodegas', 'POST', dict(code=code, name='BODEGA 2' if code == 'ALM-02' else code, type=kind))
        except Exception:
            cls.stop_server()
            raise

    @classmethod
    def stop_server(cls):
        cls.server.terminate()
        cls.server.wait(timeout=10)
        cls.engine.dispose()

    @classmethod
    def tearDownClass(cls):
        cls.stop_server()

    @classmethod
    def call(cls, path, method='GET', body=None, token=None):
        if method=='DELETE' and path.startswith('/movimientos/') and body is not None and 'password' not in body:
            body={**body,'password':cls.password}
        headers = {'Content-Type': 'application/json'}
        selected = token if token is not None else getattr(cls, 'token', '')
        if selected:
            headers['Authorization'] = 'Bearer ' + selected
        request = Request(cls.base + path, method=method, headers=headers,
                          data=json.dumps(body).encode() if body is not None else None)
        try:
            response = urlopen(request, timeout=10)
        except HTTPError as error:
            response = error
        with response:
            content = response.read()
            return response.status, json.loads(content) if 'json' in response.headers.get('Content-Type', '') else content

    def setUp(self):
        self.code = 'QA-' + uuid4().hex[:10]
        status, _ = self.call('/catalogos/productos', 'POST', dict(
            code=self.code, name_es='Producto QA', largo_m='1.1', ancho_m='1.2', alto_m='1.1'))
        self.assertEqual(status, 201)

    def stock(self, bodega):
        status, data = self.call(f'/movimientos/stock/disponible?producto={self.code}&bodega={bodega}')
        self.assertEqual(status, 200)
        return tuple(float(data[key]) for key in ('stock_palets', 'stock_piezas', 'stock_peso_mt'))

    def receive(self, count=10, operation='QA-OP'):
        status, data = self.call('/movimientos/recepcion', 'POST', dict(
            folio_operacion=operation, folio_producto=self.code, bodega_destino_id='ALM-02',
            palets=count, piezas=count*40, peso_mt=count, responsable='QA_ADMIN'))
        self.assertEqual(status, 200)
        return data['id']

    def test_dashboard_read_only_filters_and_scope(self):
        from datetime import date
        location = 'QA-W-' + uuid4().hex[:8]
        self.assertEqual(self.call('/catalogos/bodegas', 'POST', dict(code=location, name='QA overview', type='ALMACEN'))[0], 201)
        path = f'/dashboard?desde={date.today()}&hasta={date.today()}&bodega={location}'
        self.assertIn(self.call(path, token='')[0], (401, 403))
        self.assertEqual(self.call(path)[1]['recibido_mt'], 0)
        self.assertEqual(self.call('/movimientos/recepcion', 'POST', dict(folio_operacion='QA-OP',
            folio_producto=self.code, bodega_destino_id=location, palets=26, piezas=1040,
            peso_mt='26', responsable='QA_ADMIN'))[0], 200)
        result = self.call(path)[1]
        self.assertEqual(float(result['recibido_mt']), 26)
        self.assertEqual(float(result['ubicaciones'][0]['peso_mt']), 26)
        self.assertEqual(float(result['productos'][0]['peso_mt']), 26)
        result = self.call(path+'&operacion=QA-OP-2')[1]
        self.assertEqual(float(result['recibido_mt']), 0)
        self.assertEqual(float(result['productos'][0]['peso_mt']), 26)
        for simple in (False, True):
            username = 'DASH-' + uuid4().hex[:8]
            self.assertEqual(self.call('/usuarios', 'POST', dict(username=username, password=self.password,
                role='OPERADOR' if simple else 'CONSULTA', simplified=simple,
                operation_code='QA-OP' if simple else None, permissions=['recepcion']))[0], 201)
            token = self.call('/auth/login', 'POST', dict(username=username, password=self.password))[1]['access_token']
            self.assertEqual(self.call(path, token=token)[0], 403 if simple else 200)
        self.assertEqual(self.call('/dashboard?desde=2026-11-30&hasta=2026-11-01')[0], 422)

    def export(self, operation='QA-OP', bodega='ALM-02'):
        status, data = self.call(f'/reportes/inventario/excel?operacion={operation}&bodega={bodega}&fecha=2026-10-09&lugar=QA')
        self.assertEqual(status, 200)
        return load_workbook(BytesIO(data)).active

    def own_row(self, sheet):
        return next(row for row in sheet.iter_rows(min_row=5) if row[8].value == self.code)

    def test_shared_appearance_permissions_validation_and_stock(self):
        before = self.stock('ALM-02')
        self.assertEqual(self.call('/configuracion/apariencia', token='')[0], 401)
        palette = {'fondo': '#f7f7f7', 'tinta': '#202020'}
        self.assertEqual(self.call('/configuracion/apariencia', 'PUT', palette), (200, palette))
        for role in ('SUPERVISOR', 'OPERADOR', 'CONSULTA'):
            username = 'PALETTE-' + role + '-' + uuid4().hex[:8]
            self.assertEqual(self.call('/usuarios', 'POST', dict(username=username, password=self.password, role=role))[0], 201)
            token = self.call('/auth/login', 'POST', dict(username=username, password=self.password))[1]['access_token']
            self.assertEqual(self.call('/configuracion/apariencia', token=token), (200, palette))
            self.assertEqual(self.call('/configuracion/apariencia', 'PUT', palette, token=token)[0], 403)
        username = 'PALETTE-SIMPLE-' + uuid4().hex[:8]
        self.call('/usuarios', 'POST', dict(username=username, password=self.password, role='OPERADOR', simplified=True, operation_code='QA-OP', permissions=['carga']))
        token = self.call('/auth/login', 'POST', dict(username=username, password=self.password))[1]['access_token']
        self.assertEqual(self.call('/configuracion/apariencia', token=token), (200, palette))
        self.assertEqual(self.call('/configuracion/apariencia', 'PUT', palette, token=token)[0], 403)
        for bad in ({'fondo': 'red', 'tinta': '#111111'}, {'fondo': '#ffffff', 'tinta': '#eeeeee'}, {'fondo': '#fff', 'tinta': '#111111'}, {**palette, 'css': 'unsafe'}):
            self.assertEqual(self.call('/configuracion/apariencia', 'PUT', bad)[0], 422)
            self.assertEqual(self.call('/configuracion/apariencia')[1], palette)
        self.assertEqual(self.call('/configuracion/apariencia')[1], palette)
        self.assertEqual(self.stock('ALM-02'), before)
        self.assertEqual(self.call('/configuracion/apariencia', 'PUT', {'fondo': '#ffffff', 'tinta': '#111111'})[0], 200)

    def test_existing_product_survives_and_patch_is_idempotent(self):
        from app.db_patches import PRODUCT_DIMENSIONS_PATCH
        with self.engine.begin() as connection:
            connection.execute(text(PRODUCT_DIMENSIONS_PATCH))
            connection.execute(text(PRODUCT_DIMENSIONS_PATCH))
        products = self.call('/catalogos/productos')[1]
        legacy = next(product for product in products if product['code'] == 'LEGACY')
        self.assertEqual(legacy['name_es'], 'Producto existente')
        self.assertTrue(legacy['active'])
        self.assertTrue(all(legacy[key] is None for key in ('largo_m', 'ancho_m', 'alto_m')))
        self.assertEqual(self.call('/auth/me')[1]['role'], 'ADMIN')

    def test_dimensions_persist_validate_and_can_be_cleared(self):
        for value in [0, -1, 'NaN', 'Infinity']:
            self.assertEqual(self.call('/catalogos/productos/' + self.code, 'PUT', {'largo_m': value})[0], 422)
        self.assertEqual(self.call('/catalogos/productos/' + self.code, 'PUT', {'largo_m': '2.5'})[0], 200)
        product = next(p for p in self.call('/catalogos/productos')[1] if p['code'] == self.code)
        self.assertEqual(float(product['largo_m']), 2.5)
        self.assertEqual(self.call('/catalogos/productos/' + self.code, 'PUT', {'largo_m': None})[1]['largo_m'], None)

    def test_receipt_loading_void_and_dimension_edits_preserve_stock(self):
        receipt = self.receive()
        self.assertEqual(self.stock('ALM-02'), (10, 400, 10))
        status, load = self.call('/movimientos/carga-buque', 'POST', dict(
            folio_operacion='QA-OP', folio_producto=self.code, bodega_origen_id='ALM-02',
            bodega_destino_id='BUQ-01', palets=4, piezas=160, peso_mt=4, responsable='QA_ADMIN'))
        self.assertEqual(status, 200)
        self.assertEqual(self.stock('ALM-02'), (6, 240, 6))
        self.assertEqual(self.stock('BUQ-01'), (4, 160, 4))
        row = self.own_row(self.export())
        self.assertEqual([cell.value for cell in row[1:4]], [6, 240, 6])
        self.assertAlmostEqual(row[7].value, 8.712)
        self.call('/catalogos/productos/' + self.code, 'PUT', {'largo_m': 2})
        self.assertEqual(self.stock('ALM-02'), (6, 240, 6))
        self.assertAlmostEqual(self.own_row(self.export())[7].value, 15.84)
        self.assertEqual(self.call('/movimientos/' + load['id'], 'DELETE', {'motivo': 'QA reversión'})[0], 200)
        self.assertEqual(self.stock('ALM-02'), (10, 400, 10))
        self.assertEqual(self.stock('BUQ-01'), (0, 0, 0))
        self.assertEqual(self.call('/movimientos/' + receipt, 'DELETE', {'motivo': 'QA reversión'})[0], 200)
        self.assertEqual(self.stock('ALM-02'), (0, 0, 0))
        self.assertFalse(any(row[8].value == self.code for row in self.export().iter_rows(min_row=5)))

    def test_operation_filter_and_all_operations_aggregate_without_duplicates(self):
        self.receive(2)
        self.receive(3, 'QA-OP-2')
        self.assertEqual(self.own_row(self.export())[1].value, 2)
        all_operations = self.export(operation='')
        self.assertEqual(self.own_row(all_operations)[1].value, 5)
        self.assertEqual(sum(row[8].value == self.code for row in all_operations), 1)
        for suffix in ['bodega=NO-EXISTE', 'operacion=NO-EXISTE']:
            self.assertEqual(self.call('/reportes/inventario/excel?' + suffix)[0], 404)
        self.assertEqual(self.call('/reportes/inventario/pdf?fecha=invalid')[0], 422)
        empty = self.export(bodega='ALM-EMPTY')
        self.assertEqual(empty['B73'].value, 0)

    def test_on_screen_inventory_matches_excel_filters_totals_and_pending_volume(self):
        receipt = self.receive(2)
        self.receive(3, 'QA-OP-2')
        query = '/reportes/inventario?bodega=ALM-02&fecha=2026-10-09&lugar=QA'
        status, data = self.call(query + '&operacion=QA-OP')
        self.assertEqual(status, 200)
        self.assertEqual((data['fecha'], data['lugar']), ('2026-10-09', 'QA'))
        section = data['sections'][0]
        self.assertEqual(section['title'], 'INVENTARIO BODEGA #2')
        row = next(row for row in section['rows'] if row[8] == self.code)
        excel = self.export()
        for index, cell in enumerate(self.own_row(excel)):
            if index in (0, 8):
                self.assertEqual(row[index], cell.value)
            else:
                self.assertAlmostEqual(float(row[index]), float(cell.value))
        for index in (1, 2, 3, 7):
            self.assertAlmostEqual(float(section['totals'][index]), excel.cell(73, index+1).value)
        all_rows = self.call(query)[1]['sections'][0]['rows']
        self.assertEqual(sum(row[8] == self.code for row in all_rows), 1)
        self.assertEqual(float(next(row for row in all_rows if row[8] == self.code)[1]), 5)
        self.call('/catalogos/productos/' + self.code, 'PUT', {'alto_m': None})
        section = self.call(query)[1]['sections'][0]
        self.assertIsNone(next(row for row in section['rows'] if row[8] == self.code)[7])
        self.assertIsNone(section['totals'][7])
        self.assertEqual(self.stock('ALM-02'), (5, 200, 5))
        self.call('/movimientos/' + receipt, 'DELETE', {'usuario': 'QA_ADMIN', 'motivo': 'QA'})
        rows = self.call(query + '&operacion=QA-OP')[1]['sections'][0]['rows']
        self.assertFalse(any(row[8] == self.code for row in rows))
        empty = self.call('/reportes/inventario?bodega=ALM-EMPTY')[1]['sections'][0]
        self.assertEqual(empty['rows'], [])
        self.assertEqual([float(empty['totals'][i]) for i in (1, 2, 3, 7)], [0, 0, 0, 0])
        for suffix in ('bodega=NO-EXISTE', 'operacion=NO-EXISTE'):
            self.assertEqual(self.call('/reportes/inventario?' + suffix)[0], 404)
        self.assertEqual(self.call('/reportes/inventario?fecha=invalid')[0], 422)

    def test_roles_retain_catalog_permissions(self):
        for role in ['SUPERVISOR', 'OPERADOR', 'CONSULTA']:
            name = (role + '-' + uuid4().hex[:8]).upper()
            password = uuid4().hex
            self.assertEqual(self.call('/usuarios', 'POST', dict(username=name, password=password, role=role))[0], 201)
            status, login = self.call('/auth/login', 'POST', dict(username=name, password=password))
            self.assertEqual(status, 200)
            expected = 200 if role == 'SUPERVISOR' else 403
            self.assertEqual(self.call('/catalogos/productos/' + self.code, 'PUT', {'alto_m': 1.5}, login['access_token'])[0], expected)

    def test_reactivation_of_product_warehouse_and_user(self):
        for active in [False, True]:
            self.assertEqual(self.call('/catalogos/productos/' + self.code, 'PUT', {'active': active})[1]['active'], active)
        code = 'WH-' + uuid4().hex[:8]
        self.call('/catalogos/bodegas', 'POST', dict(code=code, name='QA', type='ALMACEN'))
        for active in [False, True]:
            self.assertEqual(self.call('/catalogos/bodegas/' + code, 'PUT', {'active': active})[1]['active'], active)
        username = ('QA-' + uuid4().hex[:8]).upper()
        self.call('/usuarios', 'POST', dict(username=username, password=uuid4().hex, role='OPERADOR'))
        for active in [False, True]:
            self.assertEqual(self.call('/usuarios/' + username, 'PUT', {'active': active})[1]['active'], active)

    def test_downloads_keep_movement_columns_and_valid_pdf_content(self):
        self.receive()
        for path in ['/reportes/inventario/pdf?bodega=ALM-02', '/reportes/movimientos/pdf', '/reportes/carga-buque/pdf?folio_operacion=QA-OP']:
            status, content = self.call(path)
            self.assertEqual(status, 200)
            self.assertTrue(content.startswith(b'%PDF-'), path)
        status, content = self.call('/reportes/movimientos/excel')
        self.assertEqual(status, 200)
        sheet = load_workbook(BytesIO(content)).active
        self.assertEqual([cell.value for cell in sheet[4]], [
            'ID', 'Fecha', 'Hora', 'Operación', 'Tipo', 'Producto', 'Origen',
            'Destino', 'Palets', 'Piezas', 'MT', 'Responsable', 'Estado', 'Observaciones'])

    def spatial_fixture(self, count=26):
        warehouse='QA-SP-'+uuid4().hex[:10]
        self.assertEqual(self.call('/catalogos/bodegas','POST',dict(code=warehouse,name='Plano QA',type='ALMACEN'))[0],201)
        status,movement=self.call('/movimientos/recepcion','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,
            bodega_destino_id=warehouse,palets=count,piezas=count*40,peso_mt=count,responsable='QA_ADMIN'))
        self.assertEqual(status,200,movement)
        with self.engine.begin() as connection:
            connection.execute(text("UPDATE inventory_movements SET fecha='2020-01-01' WHERE id=:id"),{'id':movement['id']})
        body={'revision':0,'data':{'geometria':dict(ancho_m=12,largo_m=15),
            'elementos':[dict(id='p'+str(i),tipo='PALET',movimiento_id=movement['id'],nombre='Palet QA',
                ancho_m=1.2,largo_m=1.2,fila=i//5,columna=i%5) for i in range(count)]}}
        return warehouse,movement['id'],body

    def test_spatial_historical_movements_revision_stock_and_exit_reconciliation(self):
        warehouse,movement,body=self.spatial_fixture()
        initial=self.call('/croquis/'+warehouse)[1]
        self.assertEqual(initial['revision'],0);self.assertIsNone(initial['data'])
        self.assertEqual(initial['entradas'][0]['fecha'],'2020-01-01')
        self.assertEqual(initial['entradas'][0]['disponibles'],26)
        before=self.stock(warehouse)
        status,saved=self.call('/croquis/'+warehouse,'PUT',body)
        self.assertEqual(self.stock(warehouse),before)
        self.assertEqual(status,200,saved);self.assertEqual(saved['revision'],1)
        self.assertEqual(saved['stock'][0]['pendientes'],0)
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],409)
        status,loading=self.call('/movimientos/carga-buque','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,
            bodega_origen_id=warehouse,bodega_destino_id='BUQ-01',palets=6,piezas=240,peso_mt=6,responsable='QA_ADMIN'))
        self.assertEqual(status,200,loading)
        fresh=self.call('/croquis/'+warehouse)[1]
        self.assertEqual(len(fresh['data']['elementos']),26)  # Never guess which physical pallets left.
        self.assertEqual(fresh['stock'][0]['retirar'],6)
        body['revision']=1
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],422)
        body['data']['elementos']=body['data']['elementos'][:20]
        status,updated=self.call('/croquis/'+warehouse,'PUT',body)
        self.assertEqual(status,200,updated);self.assertEqual(updated['stock'][0]['retirar'],0)
        self.assertEqual(updated['stock'][0]['stock_palets'],20)
        self.assertEqual(self.call('/croquis/BUQ-01')[1]['data'],None)
        self.assertTrue(any(e['id']==loading['id'] for e in self.call('/croquis/BUQ-01')[1]['entradas']))
        with self.engine.connect() as connection:
            self.assertEqual(connection.scalar(text('SELECT count(*) FROM spatial_plan_revisions WHERE warehouse_code=:code'),{'code':warehouse}),2)
        self.assertEqual(self.call('/movimientos/'+loading['id'],'DELETE',{'motivo':'QA'})[0],200)
        self.assertEqual(self.call('/croquis/'+warehouse)[1]['stock'][0]['pendientes'],6)

    def test_spatial_product_palette_roundtrip_preserves_stock_and_rejects_css(self):
        warehouse,movement,body=self.spatial_fixture(1)
        key=json.dumps([self.code,''],separators=(',',':'))
        body['data']['colores']={key:'#234567'}
        stock=self.stock(warehouse)
        status,saved=self.call('/croquis/'+warehouse,'PUT',body);self.assertEqual(status,200,saved)
        self.assertEqual(self.call('/croquis/'+warehouse)[1]['data']['colores'],{key:'#234567'})
        self.assertEqual(self.stock(warehouse),stock)
        body['revision']=saved['revision'];body['data']['colores']={key:'url(javascript:x)'}
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],422)
        self.assertEqual(self.call('/croquis/'+warehouse)[1]['revision'],saved['revision'])
        body['data'].pop('colores')
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],200)
        self.assertEqual(self.stock(warehouse),stock)

    def test_spatial_rejects_wrong_sources_collisions_overallocation_and_void_entries(self):
        warehouse,movement,body=self.spatial_fixture(2)
        broken=json.loads(json.dumps(body));broken['data']['elementos'][1]['columna']=0
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',broken)[0],422)
        broken=json.loads(json.dumps(body));broken['data']['elementos'][0]['movimiento_id']='UNKNOWN'
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',broken)[0],422)
        broken=json.loads(json.dumps(body));broken['data']['elementos'].append(dict(broken['data']['elementos'][0],id='extra',columna=4))
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',broken)[0],422)
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],200)
        self.assertEqual(self.call('/movimientos/'+movement,'DELETE',{'motivo':'QA'})[0],200)
        fresh=self.call('/croquis/'+warehouse)[1]
        self.assertEqual(len(fresh['elementos_sin_entrada_valida']),2)
        body['revision']=1
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],422)
        body['data']['elementos']=[]
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],200)

    def test_spatial_roles_read_only_and_inactive_location(self):
        warehouse,movement,body=self.spatial_fixture(1)
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],200)
        for role in ('CONSULTA','OPERADOR','SUPERVISOR'):
            username=('SP-'+uuid4().hex[:8]).upper();password=uuid4().hex
            self.call('/usuarios','POST',dict(username=username,password=password,role=role))
            token=self.call('/auth/login','POST',dict(username=username,password=password))[1]['access_token']
            self.assertEqual(self.call('/croquis/'+warehouse,token=token)[0],200)
            body['revision']=self.call('/croquis/'+warehouse)[1]['revision']
            self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body,token=token)[0],403 if role=='CONSULTA' else 200)
        self.assertEqual(self.call('/movimientos/'+movement,'DELETE',{'motivo':'QA'})[0],200)
        body['revision']=self.call('/croquis/'+warehouse)[1]['revision'];body['data']['elementos']=[]
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],200)
        self.assertEqual(self.call('/catalogos/bodegas/'+warehouse,'PUT',{'active':False})[0],200)
        body['revision']=self.call('/croquis/'+warehouse)[1]['revision']
        self.assertEqual(self.call('/croquis/'+warehouse,'PUT',body)[0],422)
        self.assertEqual(self.call('/croquis/'+warehouse)[0],200)

    def test_weighbridge_archive_is_immutable_after_edits_and_logical_removal(self):
        warehouse='QA-FILE-'+uuid4().hex[:8]
        self.call('/catalogos/bodegas','POST',dict(code=warehouse,name='Reporte QA',type='ALMACEN'))
        capture=dict(numero_unidad=1,folio_bascula='QA-FILE',fecha_entrada='2026-10-07',placas='QA-ARCHIVE',peso_neto_kg='26560',bodega=warehouse)
        body=dict(id=str(uuid4()),revision=0,data=capture)
        body['data'].update(hora_entrada='08:00',fecha_salida=body['data']['fecha_entrada'],hora_salida='09:00',conductor='QA',peso_bruto_kg=body['data'].get('peso_bruto_kg',body['data'].get('peso_neto_kg')),peso_tara_kg=body['data'].get('peso_tara_kg','0'))
        self.assertEqual(self.call('/bascula','POST',body)[0],200)
        report=dict(id=str(uuid4()),desde='2026-10-07',hasta='2026-10-17',fecha='2026-10-17',bodega=warehouse,ubicacion='BODEGA QA')
        status,archived=self.call('/bascula/archivos','POST',report)
        self.assertEqual(status,200,archived);self.assertEqual(archived['unidades'],1)
        original={ext:self.call('/bascula/archivos/'+report['id']+'/'+ext)[1] for ext in ('xlsx','pdf')}
        self.assertTrue(original['pdf'].startswith(b'%PDF-'))
        sheet=load_workbook(BytesIO(original['xlsx'])).active
        self.assertEqual(sheet['J2'].value,'SABADO 17 DE OCTUBRE DE 2026')
        self.assertEqual(sheet['C4'].value.date().isoformat(),'2026-10-07')
        self.assertEqual(self.call('/bascula/archivos','POST',report)[1]['id'],report['id'])
        body['revision']=1;body['data']['peso_neto_kg']='26000';body['data']['peso_bruto_kg']='26000'
        self.assertEqual(self.call('/bascula/'+body['id'],'PUT',body)[0],200)
        before=self.stock(warehouse)
        self.assertEqual(self.call('/bascula/'+body['id'],'DELETE',dict(revision=1,motivo='Dato duplicado'))[0],409)
        self.assertEqual(self.call('/bascula/'+body['id'],'DELETE',dict(revision=2,motivo='Dato duplicado'))[0],200)
        self.assertEqual(self.stock(warehouse),before)
        self.assertEqual(self.call('/bascula?desde=2026-10-07&hasta=2026-10-17&bodega='+warehouse)[1],[])
        removed=self.call('/bascula/'+body['id'])[1]
        self.assertEqual(removed['estado'],'ELIMINADA');self.assertEqual(removed['eliminacion']['motivo'],'Dato duplicado')
        self.assertEqual(self.call('/bascula/'+body['id'],'PUT',body)[0],409)
        self.assertEqual(self.call('/bascula','POST',body)[0],409)
        self.assertEqual(self.call('/bascula/archivos','POST',dict(report,id=str(uuid4())))[0],422)
        self.assertEqual(self.call('/bascula?desde=2026-10-07&hasta=2026-10-17&bodega='+warehouse+'&incluir_eliminadas=true')[1][0]['estado'],'ELIMINADA')
        for ext,content in original.items():self.assertEqual(self.call('/bascula/archivos/'+report['id']+'/'+ext)[1],content)
        history=self.call('/bascula/archivos?fecha=2026-10-17')[1]
        self.assertTrue(any(r['id']==report['id'] for r in history['items']))
        with self.engine.connect() as connection:
            self.assertEqual(connection.scalar(text('SELECT count(*) FROM weigh_ticket_revisions WHERE ticket_id=:id'),{'id':body['id']}),3)

    def test_weighbridge_removal_permissions_and_history_filters(self):
        body=dict(id=str(uuid4()),revision=0,data=dict(numero_unidad=1,folio_bascula='QA-DELETE',fecha_entrada='2026-10-17',placas='QA',peso_neto_kg='10000'))
        self.assertEqual(self.call('/bascula','POST',body)[0],200)
        for role in ('CONSULTA','OPERADOR'):
            username=('FILE-'+uuid4().hex[:8]).upper();password=uuid4().hex
            self.call('/usuarios','POST',dict(username=username,password=password,role=role))
            token=self.call('/auth/login','POST',dict(username=username,password=password))[1]['access_token']
            self.assertEqual(self.call('/bascula/'+body['id'],'DELETE',dict(revision=1,motivo='Prueba de permiso'),token=token)[0],403)
            self.assertEqual(self.call('/bascula/archivos?fecha=2020-01-01',token=token)[1]['items'],[])
            if role=='OPERADOR':
                own=dict(body,id=str(uuid4()),data=dict(body['data'],folio_bascula=body['data']['folio_bascula']+'-'+uuid4().hex[:6]))
                self.assertEqual(self.call('/bascula','POST',own,token=token)[0],200)
                self.assertEqual(self.call('/bascula/'+own['id'],'DELETE',dict(revision=1,motivo='Prueba propia'),token=token)[0],200)

    def test_monthly_folio_numbering_reorders_backdated_capture_and_keeps_archived_original(self):
        def create(folio,day):
            body=dict(id=str(uuid4()),revision=0,data=dict(folio_bascula=folio,fecha_entrada=day,placas='QA-MONTH',peso_neto_kg='26560'))
            body['data'].update(hora_entrada='08:00',fecha_salida=body['data']['fecha_entrada'],hora_salida='09:00',conductor='QA',peso_bruto_kg=body['data'].get('peso_bruto_kg',body['data'].get('peso_neto_kg')),peso_tara_kg=body['data'].get('peso_tara_kg','0'))
            status,result=self.call('/bascula','POST',body);self.assertEqual(status,200,result);return body,result
        first,result=create('10020','2027-02-10');self.assertEqual(result['data']['numero_unidad'],1)
        report=dict(id=str(uuid4()),desde='2027-02-01',hasta='2027-02-28',fecha='2027-02-28')
        self.assertEqual(self.call('/bascula/archivos','POST',report)[0],200)
        original=self.call('/bascula/archivos/'+report['id']+'/xlsx')[1]
        earlier,_=create('10010','2027-02-09')
        latest=self.call('/bascula/'+first['id'])[1];self.assertEqual(latest['data']['numero_unidad'],2)
        filtered=self.call('/bascula?desde=2027-02-10&hasta=2027-02-10')[1]
        self.assertEqual(filtered[0]['data']['numero_unidad'],2)  # Period filters do not reset the monthly sequence.
        other,_=create('10020','2027-03-01')
        self.assertEqual(self.call('/bascula/'+other['id'])[1]['data']['numero_unidad'],1)
        duplicate=dict(first,id=str(uuid4()))
        self.assertEqual(self.call('/bascula','POST',duplicate)[0],409)
        self.assertEqual(self.call('/bascula/archivos/'+report['id']+'/xlsx')[1],original)
        self.assertEqual(load_workbook(BytesIO(original)).active['A4'].value,1)
        self.assertEqual(self.call('/bascula/'+earlier['id'],'DELETE',dict(revision=1,motivo='QA'))[0],422)
        self.assertEqual(self.call('/bascula/'+earlier['id'],'DELETE',dict(revision=1,motivo='QA anulado'))[0],200)
        self.assertEqual(self.call('/bascula/'+first['id'])[1]['data']['numero_unidad'],1)

    def test_receipt_links_pallet_pieces_dimensions_tons_and_period_inventory(self):
        warehouse='QA-UNIT-'+uuid4().hex[:8]
        self.call('/catalogos/bodegas','POST',dict(code=warehouse,name='Unidad QA',type='ALMACEN'))
        self.call('/catalogos/productos/'+self.code,'PUT',dict(largo_m='1.1',ancho_m='1.2',alto_m='1.3'))
        status,movement=self.call('/movimientos/recepcion','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,
            bodega_destino_id=warehouse,palets=26,piezas=1035,peso_mt='26.56',responsable='QA_ADMIN'))
        self.assertEqual(status,200,movement)
        with self.engine.begin() as connection:
            connection.execute(text("UPDATE inventory_movements SET fecha='2027-04-07' WHERE id=:id"),{'id':movement['id']})
        body=dict(id=str(uuid4()),revision=0,data=dict(folio_bascula='20001',fecha_entrada='2027-04-07',placas='QA-LINK',
            peso_bruto_kg='43090',peso_tara_kg='16530',peso_remisiones_kg='26000',bodega=warehouse,operacion='QA-OP',
            recepciones_ids=[movement['id']],metodo='IGUAL',lineas=[dict(producto='Frijol QA',producto_code=self.code,palets=26,referencia_kg_palet='1000',piezas_por_palet=40,piezas_detalle=[40]*25+[35])]))
        body['data'].update(hora_entrada='08:00',fecha_salida=body['data']['fecha_entrada'],hora_salida='09:00',conductor='QA',peso_bruto_kg=body['data'].get('peso_bruto_kg',body['data'].get('peso_neto_kg')),peso_tara_kg=body['data'].get('peso_tara_kg','0'))
        before=self.stock(warehouse);status,saved=self.call('/bascula','POST',body)
        self.assertEqual(status,200,saved);self.assertEqual(self.stock(warehouse),before)
        summary=saved['resumen'];self.assertEqual(summary['palets_descargados'],'26');self.assertEqual(summary['piezas_descargadas'],'1035')
        self.assertEqual(summary['neto_mt'],'26.56');self.assertEqual(summary['remisiones_mt'],'26')
        self.assertEqual(summary['promedio_bascula_kg'],'1021.538')
        self.assertEqual(saved['desglose']['palets'][-1]['piezas'],35);self.assertEqual(saved['desglose']['palets'][0]['alto_m'],'1.3')
        second=dict(body,id=str(uuid4()),data=dict(body['data'],folio_bascula='20002'))
        self.assertEqual(self.call('/bascula','POST',second)[0],409)
        report=dict(id=str(uuid4()),desde='2027-04-01',hasta='2027-04-30',fecha='2027-04-30',bodega=warehouse)
        self.assertEqual(self.call('/bascula/archivos','POST',report)[0],200)
        preview=self.call('/bascula/archivos/'+report['id']+'/vista?hoja=1')[1]
        self.assertTrue(any(c['value']=='35' for row in preview['rows'] for c in row['cells']))
        xlsx=self.call('/reportes/inventario/excel?bodega='+warehouse+'&desde=2027-04-01&hasta=2027-04-30&modo=entradas')[1]
        book=load_workbook(BytesIO(xlsx));self.assertIn('UNIDADES RECIBIDAS',book.sheetnames);self.assertIn('DESGLOSE POR PALET',book.sheetnames)
        self.assertEqual(book['DESGLOSE POR PALET'].max_row,27)
        pdf=self.call('/reportes/inventario/pdf?bodega='+warehouse+'&desde=2027-04-01&hasta=2027-04-30&modo=entradas')
        self.assertEqual(pdf[0],200,pdf[1][:200]);self.assertTrue(pdf[1].startswith(b'%PDF-'))
        old=self.call('/reportes/inventario?bodega='+warehouse+'&hasta=2027-04-06')[1]
        self.assertEqual(old['sections'][0]['rows'],[])
        current=self.call('/reportes/inventario?bodega='+warehouse+'&desde=2027-04-07&hasta=2027-04-07&modo=entradas')[1]
        self.assertEqual(float(current['sections'][0]['rows'][0][1]),26)
        self.assertEqual(self.call('/movimientos/'+movement['id'],'DELETE',{'motivo':'QA recepcion anulada'})[0],200)
        self.assertEqual(float(self.call('/bascula/'+body['id'])[1]['resumen']['palets_descargados']),0)
        self.assertEqual(self.stock(warehouse),(0,0,0))
        candidates=self.call('/bascula/recepciones?ticket_id='+body['id'])[1]
        self.assertTrue(any(r['id']==movement['id'] and r['estado']=='ANULADO' for r in candidates))
        body['revision']=saved['revision'];body['data']['recepciones_ids']=[]
        self.assertEqual(self.call('/bascula/'+body['id'],'PUT',body)[0],200)

    def test_mixed_unit_added_product_refreshes_list_average_and_exports(self):
        warehouse='QA-MIX-UNIT-'+uuid4().hex[:8]
        corn='QA-CORN-'+uuid4().hex[:8]
        self.assertEqual(self.call('/catalogos/bodegas','POST',dict(code=warehouse,name='Bodega mixta',type='ALMACEN'))[0],201)
        self.assertEqual(self.call('/catalogos/productos','POST',dict(code=corn,name_es='Harina de maíz QA'))[0],201)
        movements=[]
        for code,count in [(self.code,25),(corn,1)]:
            status,movement=self.call('/movimientos/recepcion','POST',dict(folio_operacion='QA-OP',folio_producto=code,
                bodega_destino_id=warehouse,palets=count,piezas=count*40,peso_mt=count,responsable='QA_ADMIN'))
            self.assertEqual(status,200,movement);movements.append(movement['id'])
        first=dict(producto='Lenteja QA',producto_code=self.code,palets=25,referencia_kg_palet='1000',largo_m='1.1',ancho_m='1.2',alto_m='1.3')
        second=dict(producto='Harina de maíz QA',producto_code=corn,palets=1,referencia_kg_palet='1000',largo_m='1.1',ancho_m='1.2',alto_m='1.3')
        body=dict(id=str(uuid4()),revision=0,data=dict(folio_bascula='MIX-'+uuid4().hex[:8],fecha_entrada='2027-05-07',hora_entrada='08:00',
            fecha_salida='2027-05-07',hora_salida='09:00',conductor='QA',placas='MIX-QA',peso_bruto_kg='43090',peso_tara_kg='16530',
            bodega=warehouse,operacion='QA-OP',metodo='PROPORCIONAL',lineas=[first],recepciones_ids=[movements[0]]))
        status,saved=self.call('/bascula','POST',body);self.assertEqual(status,200,saved)
        self.assertEqual(saved['resumen']['promedio_bascula_kg'],'1062.400')
        before=self.stock(warehouse)
        body.update(revision=saved['revision']);body['data']['lineas'].append(second)
        status,saved=self.call('/bascula/'+body['id'],'PUT',body);self.assertEqual(status,200,saved)
        listed=self.call('/bascula?desde=2027-05-07&hasta=2027-05-07&bodega='+warehouse)[1]
        for ticket in (saved,self.call('/bascula/'+body['id'])[1],listed[0]):
            self.assertEqual(ticket['resumen']['palets_declarados'],26)
            self.assertEqual(ticket['resumen']['palets_descargados'],'25')
            self.assertEqual(ticket['resumen']['promedio_bascula_kg'],'1021.538')
        self.assertEqual(len(saved['desglose']['palets']),26);self.assertEqual(self.stock(warehouse),before)
        # Explicitly link the already existing corn receipt: do not create stock again.
        body.update(revision=saved['revision']);body['data']['recepciones_ids']=movements
        status,saved=self.call('/bascula/'+body['id'],'PUT',body);self.assertEqual(status,200,saved)
        self.assertEqual(saved['resumen']['palets_descargados'],'26');self.assertEqual(saved['resumen']['promedio_bascula_kg'],'1021.538')
        self.assertEqual(self.stock(warehouse),before)
        params='?desde=2027-05-07&hasta=2027-05-07&fecha=2027-05-07&bodega='+warehouse
        status,content=self.call('/bascula/export.xlsx'+params);self.assertEqual(status,200)
        sheet=load_workbook(BytesIO(content))['UNIDADES RECIBIDAS']
        headers=[c.value for c in sheet[1]];values=[c.value for c in sheet[2]]
        self.assertEqual(float(values[headers.index('PALETS DECLARADOS')]),26)
        self.assertEqual(float(values[headers.index('PROMEDIO BÁSCULA KG/PALET')]),1021.538)

    def test_append_product_to_confirmed_unit_preserves_prior_movements(self):
        warehouse='QA-APPEND-'+uuid4().hex[:8];corn='QA-APPEND-CORN-'+uuid4().hex[:8]
        self.call('/catalogos/bodegas','POST',dict(code=warehouse,name='Unidad confirmada',type='ALMACEN'))
        self.call('/catalogos/productos','POST',dict(code=corn,name_es='Harina de maíz'))
        first=dict(producto='Lenteja',producto_code=self.code,palets=25,referencia_kg_palet='1000',largo_m='1.1',ancho_m='1.2',alto_m='1.3')
        second=dict(producto='Harina de maíz',producto_code=corn,palets=1,referencia_kg_palet='1000',largo_m='1.1',ancho_m='1.2',alto_m='1.3')
        body=dict(id=str(uuid4()),revision=0,data=dict(fecha_entrada='2028-03-07',peso_neto_kg='26560',operacion='QA-OP',bodega=warehouse,metodo='PROPORCIONAL',lineas=[first]))
        status,ticket=self.call('/bascula','POST',body);self.assertEqual(status,200,ticket)
        status,received=self.call('/bascula/'+ticket['id']+'/recepcion','POST',dict(revision=ticket['revision']));self.assertEqual(status,200,received)
        original=received['data']['recepciones_ids'][0];before=self.stock(warehouse)
        body.update(revision=received['revision'],data=received['data']);body['data']['lineas'].append(second)
        status,pending=self.call('/bascula/'+ticket['id'],'PUT',body);self.assertEqual(status,200,pending)
        self.assertEqual(self.stock(warehouse),before)
        self.assertEqual(pending['resumen']['palets_descargados'],'25');self.assertEqual(pending['resumen']['promedio_bascula_kg'],'1021.538')
        self.assertEqual(self.call('/bascula/'+ticket['id']+'/recepcion','POST',dict(revision=received['revision']))[0],409)
        status,complete=self.call('/bascula/'+ticket['id']+'/recepcion','POST',dict(revision=pending['revision']));self.assertEqual(status,200,complete)
        self.assertEqual(len(complete['data']['recepciones_ids']),2);self.assertEqual(complete['data']['recepciones_ids'][0],original)
        self.assertEqual(complete['resumen']['palets_descargados'],'26');self.assertEqual(complete['resumen']['promedio_bascula_kg'],'1021.538')
        self.assertEqual(self.stock(warehouse),before)
        self.assertEqual(float(self.call('/movimientos/stock/disponible?producto='+corn+'&bodega='+warehouse)[1]['stock_palets']),1)
        repeat=self.call('/bascula/'+ticket['id']+'/recepcion','POST',dict(revision=pending['revision']))
        self.assertEqual(repeat[0],200);self.assertEqual(repeat[1]['revision'],complete['revision'])
        with self.engine.connect() as db:
            rows=db.execute(text('SELECT id,estado FROM inventory_movements WHERE bodega_destino_id=:w'),{'w':warehouse}).all()
            self.assertEqual(len(rows),2);self.assertTrue(all(r.estado=='VALIDO' for r in rows))
        body.update(revision=complete['revision'],data=complete['data']);body['data']['lineas'][0]['palets']=24
        self.assertEqual(self.call('/bascula/'+ticket['id'],'PUT',body)[0],409)
        second_id=complete['data']['recepciones_ids'][1]
        self.assertEqual(self.call('/movimientos/'+second_id,'DELETE',dict(motivo='Corregir solo harina'))[0],200)
        body['data']['lineas'][0]['palets']=25;body['data']['lineas'][1]['referencia_kg_palet']='900'
        status,edited=self.call('/bascula/'+ticket['id'],'PUT',body);self.assertEqual(status,200,edited)
        status,corrected=self.call('/bascula/'+ticket['id']+'/recepcion','POST',dict(revision=edited['revision']));self.assertEqual(status,200,corrected)
        self.assertEqual(corrected['data']['recepciones_ids'][0],original);self.assertNotIn(second_id,corrected['data']['recepciones_ids'])
        self.assertEqual(corrected['resumen']['palets_descargados'],'26')
        self.assertEqual(float(self.call('/movimientos/stock/disponible?producto='+corn+'&bodega='+warehouse)[1]['stock_peso_mt']),.9)
        with self.engine.connect() as db:
            self.assertEqual(db.execute(text('SELECT estado FROM inventory_movements WHERE id=:id'),{'id':original}).scalar_one(),'VALIDO')

    def test_movement_delete_password_audit_and_consumed_stock(self):
        warehouse='QA-DELETE-'+uuid4().hex[:8];ship='QA-DELETE-SHIP-'+uuid4().hex[:8]
        for code,kind in [(warehouse,'ALMACEN'),(ship,'BUQUE')]:self.call('/catalogos/bodegas','POST',dict(code=code,name=code,type=kind))
        status,receipt=self.call('/movimientos/recepcion','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,bodega_destino_id=warehouse,palets=2,piezas=80,peso_mt=2,responsable='QA_ADMIN'))
        self.assertEqual(status,200,receipt);path='/movimientos/'+receipt['id'];before=self.stock(warehouse)
        self.assertEqual(self.call(path,'DELETE',dict(motivo='Corrección',password=None))[0],422)
        self.assertEqual(self.call(path,'DELETE',dict(motivo='Corrección',password='incorrecta'))[0],403)
        self.assertEqual(self.stock(warehouse),before)
        status,load=self.call('/movimientos/carga-buque','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,bodega_origen_id=warehouse,bodega_destino_id=ship,palets=1,piezas=40,peso_mt=1,responsable='QA_ADMIN'));self.assertEqual(status,200,load)
        self.assertEqual(self.call(path,'DELETE',dict(motivo='Corrección',password=self.password))[0],409)
        self.assertEqual(self.stock(warehouse),(1,40,1))
        self.assertEqual(self.call('/movimientos/'+load['id'],'DELETE',dict(motivo='Revertir salida',password=self.password))[0],200)
        self.assertEqual(self.call(path,'DELETE',dict(motivo='Corrección',password=self.password))[0],200)
        self.assertEqual(self.stock(warehouse),(0,0,0))
        self.assertEqual(self.call(path,'DELETE',dict(motivo='Repetido',password=self.password))[0],409)
        with self.engine.connect() as db:
            row=db.execute(text('SELECT estado,observaciones FROM inventory_movements WHERE id=:id'),{'id':receipt['id']}).one()
            self.assertEqual(row.estado,'ANULADO');self.assertIn('QA_ADMIN',row.observaciones);self.assertIn('Corrección',row.observaciones);self.assertNotIn(self.password,row.observaciones)

    def test_create_product_inside_receiving_scope_and_defaults(self):
        name='Harina rápida '+uuid4().hex[:8]
        payload=dict(name_es=name,operation='QA-OP',referencia_kg_palet='1000',piezas_por_palet=40,largo_m='1.1',ancho_m='1.2',alto_m='1.3')
        before=self.stock('ALM-02');status,product=self.call('/bascula/productos','POST',payload)
        self.assertEqual(status,201,product);self.assertTrue(product['code'].startswith('PRD-'));self.assertEqual(float(product['peso_mt_por_palet']),1)
        self.assertEqual(product['product_type'],'REGULAR');self.assertEqual(float(product['largo_m']),1.1);self.assertEqual(self.stock('ALM-02'),before)
        created=[]
        for tasks,expected in [(['recepcion'],201),(['bascula'],403),(['carga'],403)]:
            username='QA-QUICK-'+uuid4().hex[:8]
            self.call('/usuarios','POST',dict(username=username,password=self.password,role='OPERADOR',simplified=True,operation_code='QA-OP',permissions=tasks))
            token=self.call('/auth/login','POST',dict(username=username,password=self.password))[1]['access_token']
            status,result=self.call('/bascula/productos','POST',payload,token)
            self.assertEqual(status,expected,result)
            if status==201:
                created.append(result['code']);self.assertNotEqual(result['code'],product['code'])
                self.assertEqual(self.call('/bascula/productos','POST',dict(payload,operation='QA-OP-2'),token)[0],403)
                self.assertEqual(self.call('/catalogos/productos','POST',dict(code='NOT-ALLOWED',name_es=name),token)[0],403)
        self.assertEqual(len(created),1)
        self.assertEqual(self.call('/bascula/productos','POST',dict(payload,referencia_kg_palet='-1'))[0],422)
        self.assertEqual(self.call('/bascula/productos','POST',dict(payload,name_es='   '))[0],422)
        self.assertEqual(self.call('/bascula/productos','POST',dict(payload,code=product['code']))[0],422)
        self.assertEqual(self.stock('ALM-02'),before)

    def test_unified_document_engine_filters_versions_and_permissions(self):
        from urllib.parse import urlencode
        warehouse='QA-DOC-'+uuid4().hex[:8];ship='QA-DOC-SHIP-'+uuid4().hex[:8]
        for code,kind in [(warehouse,'ALMACEN'),(ship,'BUQUE')]:self.call('/catalogos/bodegas','POST',dict(code=code,name=code,type=kind))
        _,receipt=self.call('/movimientos/recepcion','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,bodega_destino_id=warehouse,palets=2,piezas=80,peso_mt=2,responsable='QA_ADMIN'))
        _,load=self.call('/movimientos/carga-buque','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,bodega_origen_id=warehouse,bodega_destino_id=ship,palets=1,piezas=40,peso_mt=1,responsable='QA_ADMIN'))
        with self.engine.begin() as db:db.execute(text("UPDATE inventory_movements SET fecha='2028-06-05' WHERE id IN (:a,:b)"),{'a':receipt['id'],'b':load['id']})
        data=dict(folio_bascula='DOC-'+uuid4().hex[:8],fecha_entrada='2028-06-05',hora_entrada='08:00',fecha_salida='2028-06-05',hora_salida='09:00',placas='DOC',conductor='QA',peso_bruto_kg='3000',peso_tara_kg='1000',bodega=warehouse,operacion='QA-OP')
        data['recepciones_ids']=[receipt['id']]
        status,ticket=self.call('/bascula','POST',dict(id=str(uuid4()),revision=0,data=data));self.assertEqual(status,200,ticket)
        before=self.stock(warehouse);saved=[]
        common=dict(desde='2028-06-05',hasta='2028-06-05',fecha='2028-06-30',operacion='QA-OP',lugar='QA',ubicacion=warehouse,empresa='Empresa QA')
        for kind in ['inventario','bascula','movimientos','manifiesto']:
            params=dict(common,tipo=kind,bodega=warehouse if kind in ('inventario','bascula') else ship)
            query='?'+urlencode(params)
            status,preview=self.call('/documentos/vista'+query);self.assertEqual(status,200,preview);self.assertTrue(preview['sheets'])
            status,xlsx=self.call('/documentos/export/xlsx'+query);self.assertEqual(status,200);self.assertTrue(load_workbook(BytesIO(xlsx)).sheetnames)
            status,pdf=self.call('/documentos/export/pdf'+query);self.assertEqual(status,200);self.assertTrue(pdf.startswith(b'%PDF-'))
            body=dict(params,id=str(uuid4()));status,meta=self.call('/documentos/archivos','POST',body);self.assertEqual(status,200,meta);self.assertEqual(meta['tipo'],kind)
            self.assertEqual(self.call('/documentos/archivos','POST',body)[1]['id'],meta['id'])
            saved.append((meta['id'],self.call('/bascula/archivos/'+meta['id']+'/xlsx')[1]))
        self.assertEqual(self.stock(warehouse),before)
        self.assertEqual(self.call('/documentos/vista?'+urlencode(dict(common,tipo='manifiesto')))[0],200)
        self.assertEqual(self.call('/documentos/vista?'+urlencode(dict(common,tipo='manifiesto',operacion='')))[0],422)
        self.assertEqual(self.call('/documentos/vista?'+urlencode(dict(common,tipo='inventario',desde='2028-07-01')))[0],422)
        only=dict(common,tipo='movimientos',producto=self.code,identificador=load['id'],estado='VALIDO')
        content=self.call('/documentos/export/xlsx?'+urlencode(only))[1];sheet=load_workbook(BytesIO(content)).active
        values=[c.value for row in sheet for c in row];self.assertIn(load['id'],values);self.assertNotIn(receipt['id'],values)
        scoped=dict(common,tipo='movimientos',ticket_id=ticket['id'])
        sheet=load_workbook(BytesIO(self.call('/documentos/export/xlsx?'+urlencode(scoped))[1])).active
        values=[c.value for row in sheet for c in row];self.assertIn(receipt['id'],values);self.assertNotIn(load['id'],values)
        user='QA-DOC-READ-'+uuid4().hex[:8];self.call('/usuarios','POST',dict(username=user,password=self.password,role='OPERADOR',simplified=True,operation_code='QA-OP',permissions=['bascula']))
        token=self.call('/auth/login','POST',dict(username=user,password=self.password))[1]['access_token']
        self.assertEqual(self.call('/documentos/vista?'+urlencode(dict(common,tipo='bascula')),token=token)[0],403)
        self.assertEqual(self.call('/documentos/archivos','POST',dict(common,tipo='inventario',id=str(uuid4())),token)[0],403)
        self.call('/movimientos/'+load['id'],'DELETE',dict(motivo='Nueva versión de prueba'))
        for key,original in saved:self.assertEqual(self.call('/bascula/archivos/'+key+'/xlsx')[1],original)

    def test_weighbridge_save_revision_export_and_stock_untouched(self):
        body=dict(id=str(uuid4()),revision=0,data=dict(numero_unidad=1,folio_bascula='QA-'+uuid4().hex[:8],
            fecha_entrada='2026-10-19',placas='QA',peso_neto_kg='26538',metodo='IGUAL',
            lineas=[dict(producto='Frijol',palets=26)],bodega='ALM-02',operacion='QA-OP'))
        before=self.stock('ALM-02')
        body['data'].update(hora_entrada='08:00',fecha_salida=body['data']['fecha_entrada'],hora_salida='09:00',conductor='QA',peso_bruto_kg=body['data'].get('peso_bruto_kg',body['data'].get('peso_neto_kg')),peso_tara_kg=body['data'].get('peso_tara_kg','0'))
        status,saved=self.call('/bascula','POST',body)
        self.assertEqual(status,200,saved)
        self.assertEqual(len(saved['desglose']['palets']),26)
        self.assertEqual(self.call('/bascula','POST',body)[0],200)  # Same ID is idempotent.
        listed=self.call('/bascula?desde=2026-10-19&hasta=2026-10-19&bodega=ALM-02&operacion=QA-OP')[1]
        self.assertEqual(sum(x['id']==body['id'] for x in listed),1)
        body['revision']=1;body['data']['observaciones']='Revisado'
        updated=self.call('/bascula/'+body['id'],'PUT',body)
        self.assertEqual(updated[0],200,updated)
        self.assertEqual(updated[1]['revision'],2)
        self.assertEqual(self.call('/bascula/'+body['id'],'PUT',body)[0],409)
        status,content=self.call('/bascula/export.xlsx?desde=2026-10-19&hasta=2026-10-19&fecha=2026-10-19&id='+body['id'])
        self.assertEqual(status,200)
        book=load_workbook(BytesIO(content));self.assertEqual(book.active['Q4'].value,26538)
        self.assertEqual(book['DESGLOSE POR PALET'].max_row,27)
        with self.engine.connect() as c:
            self.assertEqual(c.execute(text('SELECT count(*) FROM weigh_ticket_revisions WHERE ticket_id=:id'),{'id':body['id']}).scalar(),2)
        self.assertEqual(self.stock('ALM-02'),before)

    def test_weighbridge_permissions_ocr_and_invalid_mixed_weights(self):
        data=dict(numero_unidad=2,folio_bascula='QA-'+uuid4().hex[:8],fecha_entrada='2026-10-19',
                  placas='QA',peso_neto_kg='26538',fuente='FOTO',ocr_revisado=False)
        body=dict(id=str(uuid4()),revision=0,data=data)
        self.assertEqual(self.call('/bascula','POST',body)[0],422)
        data['ocr_revisado']=True
        data['metodo']='PROPORCIONAL';data['lineas']=[dict(producto='Uno',palets=10),dict(producto='Dos',palets=16)]
        self.assertEqual(self.call('/bascula','POST',body)[0],422)
        data['metodo']='PENDIENTE'
        self.assertEqual(self.call('/bascula','POST',body)[0],200)
        for role in ('SUPERVISOR','OPERADOR','CONSULTA'):
            name=('WB-'+uuid4().hex[:8]).upper();password=uuid4().hex
            self.call('/usuarios','POST',dict(username=name,password=password,role=role))
            token=self.call('/auth/login','POST',dict(username=name,password=password))[1]['access_token']
            self.assertEqual(self.call('/bascula/'+body['id'],token=token)[0],200)
            own=dict(body,id=str(uuid4()),data=dict(body['data'],folio_bascula=body['data']['folio_bascula']+'-'+uuid4().hex[:6]))
            self.assertEqual(self.call('/bascula','POST',own,token)[0],403 if role=='CONSULTA' else 200)
            editing=dict(body,revision=1)
            self.assertEqual(self.call('/bascula/'+body['id'],'PUT',editing,token)[0],200 if role=='SUPERVISOR' else 403)
        self.assertEqual(self.call('/bascula?desde=2026-10-20&hasta=2026-10-19')[0],422)


    def test_weighbridge_fixed_context_is_private_and_never_includes_weights(self):
        values={'cliente_proveedor':'ASIPONA','origen_destino':'RESGUARDO-ASIPONA','empresa':'ALFARO'}
        status,saved=self.call('/bascula/preferencias/captura','PUT',{'valores':values})
        self.assertEqual(status,200,saved)
        self.assertEqual(self.call('/bascula/preferencias/captura')[1]['valores'],values)
        for key in ('peso_neto_kg','peso_tara_kg','peso_bruto_kg','placas','conductor','folio_bascula'):
            self.assertEqual(self.call('/bascula/preferencias/captura','PUT',{'valores':{key:'123'}})[0],422)
        name=('FIX-'+uuid4().hex[:8]).upper();password=uuid4().hex
        self.call('/usuarios','POST',dict(username=name,password=password,role='OPERADOR'))
        token=self.call('/auth/login','POST',dict(username=name,password=password))[1]['access_token']
        self.assertEqual(self.call('/bascula/preferencias/captura',token=token)[1]['valores'],{})
        self.assertEqual(self.call('/bascula/preferencias/captura','PUT',{'valores':{'empresa':'Otra'}},token)[0],200)
        self.assertEqual(self.call('/bascula/preferencias/captura')[1]['valores'],values)

    def test_simplified_profile_assignment_permissions_and_revocation(self):
        name='QA-LIMIT-'+uuid4().hex[:8];password='WarehouseAccessTest2026'
        status,user=self.call('/usuarios','POST',dict(username=name,password=password,role='OPERADOR',simplified=True))
        self.assertEqual(status,201,user)
        self.assertEqual(self.call('/auth/login','POST',dict(username=name,password=password))[0],403)
        self.assertEqual(self.call('/usuarios/'+name,'PUT',dict(operation_code='QA-OP'))[0],200)
        status,identity=self.call('/auth/login','POST',dict(username=name,password=password));self.assertEqual(status,200,identity)
        token=identity['access_token'];self.assertTrue(identity['simplified']);self.assertEqual(identity['operation_code'],'QA-OP')
        self.assertEqual(self.call('/auth/me',token=token)[1]['operation_code'],'QA-OP')
        self.assertEqual(self.call('/auth/operator-context',token=token)[1]['operation']['code'],'QA-OP')
        for path in ['/usuarios','/catalogos/operaciones','/catalogos/productos','/reportes/inventario/excel','/reportes/inventario/vista','/bascula/archivos','/croquis/ALM-02']:
            self.assertEqual(self.call(path,token=token)[0],403,path)
        receipt=dict(folio_operacion='QA-OP-2',folio_producto=self.code,bodega_destino_id='ALM-02',palets=2,piezas=20,peso_mt=2,responsable=name)
        self.assertEqual(self.call('/movimientos/recepcion','POST',receipt,token)[0],403)
        receipt['folio_operacion']='QA-OP';status,movement=self.call('/movimientos/recepcion','POST',receipt,token)
        self.assertEqual(status,200,movement)
        other=dict(id=str(uuid4()),revision=0,data=dict(folio_bascula='QA-SCOPE-'+uuid4().hex[:8],fecha_entrada='2026-10-19',placas='QA',peso_neto_kg=2000,operacion='QA-OP-2'))
        self.assertEqual(self.call('/bascula','POST',other,token)[0],403)
        other['data']['operacion']='QA-OP';status,ticket=self.call('/bascula','POST',other,token);self.assertEqual(status,200,ticket)
        receiver='QA-RECEIVER-'+uuid4().hex[:8]
        self.assertEqual(self.call('/usuarios','POST',dict(username=receiver,password=password,role='OPERADOR',simplified=True,operation_code='QA-OP',permissions=['recepcion']))[0],201)
        receiver_token=self.call('/auth/login','POST',dict(username=receiver,password=password))[1]['access_token']
        available=self.call('/auth/reception-units',token=receiver_token)[1]
        self.assertTrue(any(u['id']==ticket['id'] for u in available))
        self.assertEqual(self.call('/movimientos/recepcion','POST',dict(receipt,weigh_ticket_id=ticket['id']),receiver_token)[0],200)
        self.assertEqual(len(self.call('/bascula/'+ticket['id'],token=token)[1]['data']['recepciones_ids']),1)
        self.assertEqual(self.call('/bascula/'+ticket['id'],token=receiver_token)[0],403)
        self.assertIn(self.call('/catalogos/productos',token='')[0],(401,403))
        self.assertEqual(self.call('/usuarios/'+name,'PUT',dict(permissions=['recepcion']))[0],200)
        self.assertEqual(self.call('/bascula?desde=2026-10-01&hasta=2026-10-31',token=token)[0],200)
        self.assertTrue(all(m['folio_operacion']=='QA-OP' for m in self.call('/movimientos',token=token)[1]))
        self.assertEqual(self.call('/auth/reception-units?operacion=QA-OP-2',token=token)[0],200)
        self.assertEqual(self.call('/usuarios/'+name,'PUT',dict(operation_code='QA-OP-2',permissions=['bascula']))[0],200)
        self.assertEqual(self.call('/bascula/'+ticket['id'],token=token)[0],403)
        self.assertEqual(self.call('/movimientos/recepcion','POST',dict(receipt,folio_operacion='QA-OP-2'),token)[0],403)
        with self.engine.begin() as connection:connection.execute(text("UPDATE operations SET estado='CERRADA' WHERE code='QA-OP-2'"))
        try:self.assertEqual(self.call('/auth/me',token=token)[0],403)
        finally:
            with self.engine.begin() as connection:connection.execute(text("UPDATE operations SET estado='ACTIVA' WHERE code='QA-OP-2'"))
        self.assertEqual(self.call('/usuarios/'+name,'PUT',dict(operation_code=None))[0],200)
        self.assertEqual(self.call('/auth/me',token=token)[0],403)
        self.assertEqual(self.call('/auth/login','POST',dict(username=name,password=password))[0],403)

    def test_receipt_reuses_scale_ticket_data_and_links_atomically(self):
        body=dict(id=str(uuid4()),revision=0,data=dict(folio_bascula='QA-REUSE-'+uuid4().hex[:8],fecha_entrada='2026-10-19',placas='QA-REUSE',peso_neto_kg='26560',operacion='QA-OP',bodega='ALM-02',metodo='IGUAL',lineas=[dict(producto='Frijol QA',producto_code=self.code,palets=26,referencia_kg_palet='1000',piezas_por_palet=40,piezas_detalle=[40]*25+[35])]))
        self.assertEqual(self.call('/bascula','POST',body)[0],200)
        available=self.call('/auth/reception-units?operacion=QA-OP')[1];unit=next(u for u in available if u['id']==body['id'])
        self.assertEqual(unit['productos'][0]['palets'],26);self.assertEqual(unit['productos'][0]['piezas'],1035);self.assertEqual(float(unit['productos'][0]['peso_mt']),26)
        receipt=dict(weigh_ticket_id=body['id'],folio_operacion='QA-OP',folio_producto=self.code,bodega_destino_id='ALM-02',palets=13,piezas=520,peso_mt='13',responsable='QA_ADMIN')
        self.assertEqual(self.call('/movimientos/recepcion','POST',receipt)[0],200)
        ticket=self.call('/bascula/'+body['id'])[1];self.assertEqual(ticket['revision'],2);self.assertEqual(float(ticket['resumen']['palets_descargados']),13)
        unit=next(u for u in self.call('/auth/reception-units?operacion=QA-OP')[1] if u['id']==body['id'])
        self.assertEqual(float(unit['productos'][0]['palets']),13);self.assertEqual(float(unit['productos'][0]['piezas']),515)
        before=self.stock('ALM-02')
        self.assertEqual(self.call('/movimientos/recepcion','POST',dict(receipt,folio_operacion='QA-OP-2'))[0],422)
        self.assertEqual(self.stock('ALM-02'),before)
        receipt.update(piezas=515)
        self.assertEqual(self.call('/movimientos/recepcion','POST',receipt)[0],200)
        self.assertEqual(float(self.call('/bascula/'+body['id'])[1]['resumen']['piezas_descargadas']),1035)

    def test_reactivation_preserves_audit_and_checks_stock_and_roles(self):
        warehouse='QA-RESTORE-'+uuid4().hex[:8]
        self.call('/catalogos/bodegas','POST',dict(code=warehouse,name='Restore QA',type='ALMACEN'))
        receipt=self.call('/movimientos/recepcion','POST',dict(folio_operacion='QA-OP',folio_producto=self.code,bodega_destino_id=warehouse,palets=10,piezas=100,peso_mt=10,responsable='QA_ADMIN'))[1]
        load=dict(folio_operacion='QA-OP',folio_producto=self.code,bodega_origen_id=warehouse,bodega_destino_id='BUQ-01',palets=6,piezas=60,peso_mt=6,responsable='QA_ADMIN')
        first=self.call('/movimientos/carga-buque','POST',load)[1]
        self.assertEqual(self.call('/movimientos/'+first['id'],'DELETE',dict(motivo='Corregir prueba'))[0],200)
        status,restored=self.call('/movimientos/'+first['id']+'/reactivar','POST',dict(motivo='Confirmado contra documento'))
        self.assertEqual(status,200,restored);self.assertIn('[ANULADO',restored['observaciones']);self.assertIn('[REACTIVADO',restored['observaciones']);self.assertEqual(self.stock(warehouse),(4,40,4))
        self.assertEqual(self.call('/movimientos/'+first['id']+'/reactivar','POST',dict(motivo='Duplicado'))[0],409)
        self.call('/movimientos/'+first['id'],'DELETE',dict(motivo='Prueba de saldo'))
        second=self.call('/movimientos/carga-buque','POST',dict(load,palets=8,piezas=80,peso_mt=8))[1]
        self.assertEqual(self.call('/movimientos/'+first['id']+'/reactivar','POST',dict(motivo='Sin saldo'))[0],409)
        self.assertEqual(self.stock(warehouse),(2,20,2))
        self.call('/movimientos/'+second['id'],'DELETE',dict(motivo='Liberar saldo'))
        self.assertEqual(self.call('/movimientos/'+first['id']+'/reactivar','POST',dict(motivo='Saldo disponible'))[0],200)
        for role in ['OPERADOR','CONSULTA']:
            name='QA-RESTORE-'+uuid4().hex[:8];password='RestoreRoleTest2026';self.call('/usuarios','POST',dict(username=name,password=password,role=role))
            token=self.call('/auth/login','POST',dict(username=name,password=password))[1]['access_token']
            self.assertEqual(self.call('/movimientos/'+first['id']+'/reactivar','POST',dict(motivo='No autorizado'),token)[0],403)

    def test_report_file_deletion_is_audited_idempotent_and_does_not_delete_units(self):
        data=dict(folio_bascula='QA-FILE-'+uuid4().hex[:8],fecha_entrada='2028-01-05',hora_entrada='08:00',
                  fecha_salida='2028-01-05',hora_salida='09:00',placas='QA-FILE',conductor='QA',
                  peso_bruto_kg='30000',peso_tara_kg='10000',peso_neto_kg='20000')
        ticket=dict(id=str(uuid4()),revision=0,data=data)
        self.assertEqual(self.call('/bascula','POST',ticket)[0],200)
        report=dict(id=str(uuid4()),desde='2028-01-05',hasta='2028-01-05',fecha='2028-01-05',ticket_id=ticket['id'])
        status,result=self.call('/bascula/archivos','POST',report);self.assertEqual(status,200,result)
        for role in ('CONSULTA','OPERADOR'):
            name='QA-ARCHIVE-'+uuid4().hex[:8];password=uuid4().hex
            self.call('/usuarios','POST',dict(username=name,password=password,role=role))
            token=self.call('/auth/login','POST',dict(username=name,password=password))[1]['access_token']
            self.assertEqual(self.call('/bascula/archivos/'+report['id'],'DELETE',token=token)[0],403)
        for _ in range(2):self.assertEqual(self.call('/bascula/archivos/'+report['id'],'DELETE')[0],200)
        history=self.call('/bascula/archivos?fecha=2028-01-05')[1]
        self.assertNotIn(report['id'],[r['id'] for r in history['items']])
        for ext in ('vista','xlsx','pdf'):
            self.assertEqual(self.call('/bascula/archivos/'+report['id']+'/'+ext)[0],404)
        self.assertEqual(self.call('/bascula/archivos','POST',report)[0],409)
        self.assertEqual(self.call('/bascula/'+ticket['id'])[1]['data']['folio_bascula'],data['folio_bascula'])
        with self.engine.connect() as connection:
            self.assertEqual(connection.scalar(text('SELECT changed_by FROM weigh_report_file_cancellations WHERE file_id=:id'),{'id':report['id']}),'QA_ADMIN')
            self.assertGreater(connection.scalar(text('SELECT octet_length(xlsx) FROM weigh_report_files WHERE id=:id'),{'id':report['id']}),0)

    def test_z_account_configuration_preserves_history_and_keeps_two_active_users(self):
        from sqlalchemy.orm import Session
        from app.configure_users import configure
        with Session(self.engine) as db:configure(db,'AdminSetupTest2026','WarehouseSetupTest2026')
        self.assertEqual(self.call('/auth/login','POST',dict(username='QA_ADMIN',password=self.password))[0],401)
        status,admin=self.call('/auth/login','POST',dict(username='ADMIN',password='AdminSetupTest2026'));self.assertEqual(status,200,admin)
        users=self.call('/usuarios',token=admin['access_token'])[1]
        self.assertEqual({u['username'] for u in users if u['active']},{'ADMIN','BODEGA2'})
        self.assertEqual(self.call('/auth/login','POST',dict(username='BODEGA2',password='WarehouseSetupTest2026'))[0],403)
        with self.engine.connect() as connection:self.assertGreater(connection.scalar(text('SELECT count(*) FROM inventory_movements')),0)


if __name__ == '__main__':
    unittest.main()
