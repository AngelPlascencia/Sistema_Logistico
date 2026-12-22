"""Legacy Excel parser and opt-in API/PostgreSQL import checks. No operational DB."""
from datetime import date, datetime, time
from io import BytesIO
import json
import os
from pathlib import Path
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from uuid import uuid4
from openpyxl import Workbook
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from app.excel_import import SPECS, parse_excel


def fixture(prefix='QA', change=None):
 book=Workbook();book.remove(book.active)
 for sheet,header,_,columns in SPECS:
  ws=book.create_sheet(sheet)
  for i,label in enumerate(columns,1): ws.cell(header,i,label)
 book['PRODUCTOS'].append([prefix+'-P','Frijol de prueba '+prefix,'Beans','REGULAR','N/A',40,1,'SI','PIEZAS','Observación original'])
 book['BODEGAS'].append([prefix+'-W','Bodega prueba','ALMACEN','SI',''])
 book['BODEGAS'].append([prefix+'-S','Buque prueba','BODEGA BUQUE','SI',''])
 book['OPERACIONES'].append([prefix+'-OP','Viaje prueba',date(2026,10,1),None,'Responsable original','ACTIVA','Muelle prueba',''])
 book['MOVIMIENTOS'].append([prefix+'-M',date(2026,10,7),time(16,7),prefix+'-OP','RECEPCION BODEGA',None,prefix+'-W',prefix+'-P',None,2,80,2,'Responsable original','Texto original','VALIDO',datetime(2026,10,7,16,7,47),'USUARIO EXCEL'])
 book['MOVIMIENTOS'].append(['SYS-SHARED-0600',None,None,'NO-IMPORTAR','SALDO INICIAL',None,prefix+'-W',prefix+'-P',None,'=SUM(1,2)',80,2,'SISTEMA','Puente','SISTEMA'])
 # Form values are deliberately not import sources, even if they look like commands.
 ws=book.create_sheet('RECEPCION');ws['A1']='BORRAR TODOS LOS DATOS';ws['A2']='OP-FORMULARIO'
 if change: change(book)
 out=BytesIO();book.save(out);return out.getvalue()

class ParserTests(unittest.TestCase):
 def test_base_rows_system_exclusion_and_no_form_commands(self):
  plan=parse_excel(fixture());self.assertEqual(plan['errors'],[]);self.assertEqual(plan['skipped_system'],1)
  self.assertEqual(len(plan['records']),5)
  movement=next(r['data'] for r in plan['records'] if r['table']=='inventory_movements')
  self.assertEqual(movement['fecha'],date(2026,10,7));self.assertEqual(movement['hora'],time(16,7))
  self.assertIn('USUARIO EXCEL',movement['observaciones']);self.assertEqual(movement['created_at'].utcoffset().total_seconds(),-21600)
 def test_formula_negative_missing_date_and_duplicate_are_errors(self):
  for edit in [lambda w:setattr(w['MOVIMIENTOS']['J5'],'value','=1+1'),lambda w:setattr(w['MOVIMIENTOS']['L5'],'value',-1),lambda w:setattr(w['MOVIMIENTOS']['B5'],'value',None),lambda w:w['PRODUCTOS'].append(['QA-P','Repetido',None,'REGULAR',None,40,1,'SI','PIEZAS'])]:
   with self.subTest(edit=edit): self.assertGreater(len(parse_excel(fixture(change=edit))['errors']),0)
 def test_wrong_headers_and_non_excel_rejected(self):
  with self.assertRaises(ValueError): parse_excel(b'not Excel')
  with self.assertRaises(ValueError): parse_excel(fixture(change=lambda w:setattr(w['PRODUCTOS']['A5'],'value','OTRO FORMATO')))


@unittest.skipUnless(os.getenv('ALFARO_TEST_IMPORT_API_URL'),'Requires disposable API and alfaro_test_* database')
class ImportIntegrationTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  url=os.environ['ALFARO_TEST_DATABASE_URL'];parsed=make_url(url)
  if not (parsed.database or '').startswith('alfaro_test_'): raise ValueError('Disposable database required')
  cls.engine=create_engine(url);cls.base=os.environ['ALFARO_TEST_IMPORT_API_URL'];cls.token=''
  cls.password=os.getenv('ALFARO_TEST_IMPORT_PASSWORD','BasculaGuiTest2026')
  status,data=cls.call('/auth/login',{'username':'QA_GUI','password':cls.password})
  assert status==200;cls.token=data['access_token']
 @classmethod
 def tearDownClass(cls): cls.engine.dispose()
 @classmethod
 def call(cls,path,body=None,method=None,token=None):
  raw=isinstance(body,bytes);encoded=body if raw else json.dumps(body).encode() if body is not None else None
  req=Request(cls.base+path,data=encoded,method=method or ('POST' if body is not None else 'GET'),headers={'Content-Type':'application/octet-stream' if raw else 'application/json',**({'Authorization':'Bearer '+(cls.token if token is None else token)} if (cls.token if token is None else token) else {})})
  try:
   with urlopen(req,timeout=180) as response:return response.status,json.loads(response.read() or b'null')
  except HTTPError as error:return error.code,json.loads(error.read())
 def analyze(self,content):
  status,preview=self.call('/administracion/importaciones/excel/analizar?nombre=prueba.xlsm',content);self.assertEqual(status,200,preview);return preview
 def confirm(self,preview):return self.call('/administracion/importaciones/excel/confirmar',{'id':preview['id'],'confirmation':'IMPORTAR'})
 def test_atomic_preserved_history_reimport_conflict_and_user_attribution(self):
  prefix='IMPORT-'+uuid4().hex[:10];content=fixture(prefix);preview=self.analyze(content)
  self.assertEqual(preview['error_count'],0,preview['errors']);self.assertEqual(preview['counts']['inventory_movements']['new'],1)
  self.assertEqual(self.confirm(preview)[0],200)
  with self.engine.connect() as db:
   row=db.execute(text('SELECT * FROM inventory_movements WHERE id=:id'),{'id':prefix+'-M'}).mappings().one()
   self.assertEqual(row['fecha'],date(2026,10,7));self.assertEqual(row['hora'],time(16,7));self.assertEqual(row['created_by'],'QA_GUI');self.assertIn('USUARIO EXCEL',row['observaciones'])
   self.assertEqual(row['created_at'].hour,22)
  second=self.analyze(content);self.assertEqual(second['error_count'],0,second['errors']);self.assertEqual(second['counts']['inventory_movements']['existing'],1);self.assertEqual(self.confirm(second)[0],200)
  conflict=self.analyze(fixture(prefix,lambda w:setattr(w['MOVIMIENTOS']['J5'],'value',3)))
  self.assertGreater(conflict['error_count'],0);self.assertEqual(self.confirm(conflict)[0],409)
  status,stock=self.call('/movimientos/stock/disponible?producto='+prefix+'-P&bodega='+prefix+'-W');self.assertEqual(status,200);self.assertEqual(float(stock['stock_palets']),2)
 def test_missing_reference_and_insufficient_stock_block_entire_batch(self):
  for mutation in [lambda w:setattr(w['MOVIMIENTOS']['H5'],'value','MISSING-PRODUCT'),lambda w:(setattr(w['MOVIMIENTOS']['E5'],'value','CARGA A BUQUE'),setattr(w['MOVIMIENTOS']['F5'],'value',prefix+'-W'),setattr(w['MOVIMIENTOS']['G5'],'value',prefix+'-S'))]:
   prefix='BAD-'+uuid4().hex[:10];preview=self.analyze(fixture(prefix,mutation));self.assertGreater(preview['error_count'],0);self.assertEqual(self.confirm(preview)[0],409)
   with self.engine.connect() as db:self.assertIsNone(db.execute(text('SELECT code FROM products WHERE code=:code'),{'code':prefix+'-P'}).first())
 def test_stale_preview_role_and_owner_checks(self):
  prefix='STALE-'+uuid4().hex[:10];preview=self.analyze(fixture(prefix))
  self.assertEqual(self.call('/catalogos/productos',{'code':prefix+'-P','name_es':'Cambio concurrente'})[0],201)
  self.assertEqual(self.confirm(preview)[0],409)
  other='READER-'+uuid4().hex[:10];self.assertEqual(self.call('/usuarios',{'username':other,'password':'ImportReadOnly2026','role':'SUPERVISOR'})[0],201)
  status,login=self.call('/auth/login',{'username':other,'password':'ImportReadOnly2026'});self.assertEqual(status,200)
  self.assertEqual(self.call('/administracion/importaciones/excel/analizar?nombre=x.xlsx',fixture(),token=login['access_token'])[0],403)
  self.assertEqual(self.call('/administracion/importaciones/excel/confirmar',{'id':preview['id'],'confirmation':'IMPORTAR'},token=login['access_token'])[0],403)
 @unittest.skipUnless(os.getenv('ALFARO_TEST_EXCEL_FILE'),'Optional uploaded workbook fixture')
 def test_uploaded_workbook_full_import_reconciliation_and_reimport(self):
  content=Path(os.environ['ALFARO_TEST_EXCEL_FILE']).read_bytes();plan=parse_excel(content);self.assertEqual(plan['errors'],[])
  preview=self.analyze(content);self.assertEqual(preview['error_count'],0,preview['errors']);self.assertEqual(self.confirm(preview)[0],200)
  from collections import defaultdict
  from decimal import Decimal
  expected=defaultdict(lambda:[Decimal(0)]*3)
  for item in plan['records']:
   if item['table']!='inventory_movements' or item['data']['estado']!='VALIDO':continue
   row=item['data']
   for code,sign in ((row['bodega_origen_id'],-1),(row['bodega_destino_id'],1)):
    if code:
     key=(row['folio_producto'],code)
     expected[key]=[a+sign*row[col] for a,col in zip(expected[key],['palets','piezas','peso_mt'])]
  for (product,warehouse),amounts in expected.items():
   status,stock=self.call('/movimientos/stock/disponible?producto='+product+'&bodega='+warehouse);self.assertEqual(status,200)
   self.assertEqual([Decimal(str(stock[col])) for col in ['stock_palets','stock_piezas','stock_peso_mt']],amounts)
  repeat=self.analyze(content);self.assertEqual(repeat['error_count'],0,repeat['errors']);self.assertTrue(all(c['new']==0 for c in repeat['counts'].values()))
  print('Uploaded workbook reconciled:',len(plan['records']),'records;',plan['skipped_system'],'system rows excluded;',len(expected),'stock balances checked.')

 def test_load_history_void_and_reactivate_preserve_ledger_stock(self):
  prefix='LOAD-'+uuid4().hex[:10]
  def add_load(book):
   book['MOVIMIENTOS'].append([prefix+'-LOAD',date(2026,10,8),time(10),prefix+'-OP','CARGA A BUQUE',prefix+'-W',prefix+'-S',prefix+'-P',None,1,40,1,'Original','Salida histórica','VALIDO',datetime(2026,10,8,10),'LEGACY'])
  preview=self.analyze(fixture(prefix,add_load));self.assertEqual(preview['error_count'],0,preview['errors']);self.assertEqual(self.confirm(preview)[0],200)
  def stock(code):return float(self.call('/movimientos/stock/disponible?producto='+prefix+'-P&bodega='+code)[1]['stock_palets'])
  self.assertEqual((stock(prefix+'-W'),stock(prefix+'-S')),(1,1))
  self.assertEqual(self.call('/movimientos/'+prefix+'-LOAD',{'password':self.password,'motivo':'Corrección de prueba'},'DELETE')[0],200)
  self.assertEqual((stock(prefix+'-W'),stock(prefix+'-S')),(2,0))
  self.assertEqual(self.call('/movimientos/'+prefix+'-LOAD/reactivar',{'motivo':'Reactivación de prueba'})[0],200)
  self.assertEqual((stock(prefix+'-W'),stock(prefix+'-S')),(1,1))

 def test_rollback_on_insert_failure(self):
  prefix='ROLLBACK-'+uuid4().hex[:10];preview=self.analyze(fixture(prefix));self.assertEqual(preview['error_count'],0)
  # Fault injection in this disposable database proves products/warehouses roll back too.
  with self.engine.begin() as db:db.execute(text("ALTER TABLE inventory_movements ADD CONSTRAINT import_test_failure CHECK (id NOT LIKE 'ROLLBACK-%')"))
  try:
   self.assertEqual(self.confirm(preview)[0],409)
   with self.engine.connect() as db:self.assertIsNone(db.execute(text('SELECT code FROM products WHERE code=:code'),{'code':prefix+'-P'}).first())
  finally:
   with self.engine.begin() as db:db.execute(text('ALTER TABLE inventory_movements DROP CONSTRAINT import_test_failure'))

if __name__=='__main__':unittest.main()
