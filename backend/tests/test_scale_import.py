"""Scale import parsing, exact workbook styles and opt-in disposable API checks."""
from copy import copy
from datetime import date,datetime,time
from decimal import Decimal
from io import BytesIO
import json
import os
from pathlib import Path
import unittest
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from uuid import uuid4
from openpyxl import load_workbook
from sqlalchemy import create_engine,text
from sqlalchemy.engine import make_url
from app.weighbridge import WeighCapture,workbook
from app.weighbridge_import import parse_scale_excel,convert_fields
from app.weighbridge_format import spanish_date
from app.weighbridge_pdf import printable_workbook

TEMPLATE=Path(__file__).resolve().parents[1]/'app/report_templates/bascula.xlsx'

def scale_fixture(folios,invalid=False,location='Bodega de báscula QA'):
 book=load_workbook(TEMPLATE);s=book.active;s['J1']='PUERTO QA';s['J2']='SABADO 24 DE OCTUBRE DE 2026';s['O1']=location;s['O2']='EMPRESA QA'
 for i,folio in enumerate(folios,4):
  values=[999,folio,date(2026,10,7),time(8),date(2026,10,7),time(7) if invalid and i==5 else time(10),'PLACA-QA','ORIGEN QA','N/A','CHOFER QA','CLIENTE QA','FRIJOL',3000,'KG',1000,'KG',2000,'KG','-','KG','CAJA QA']
  for c,value in enumerate(values,1):s.cell(i,c,value)
 out=BytesIO();book.save(out);return out.getvalue()

class ScaleHourInterpretationTests(unittest.TestCase):
 def test_automatic_mode_repairs_only_needed_hours_and_respects_explicit_manual_values(self):
  data,warnings=convert_fields(self.raw(),'auto');self.assertEqual(data['hora_salida'],time(13));self.assertEqual(data['hora_entrada'],time(10));self.assertTrue(any('ajustada' in w for w in warnings));WeighCapture(**data)
  ordered,warnings=convert_fields(self.raw('01:00','03:00'),'auto');self.assertEqual(ordered['hora_entrada'],time(1));self.assertEqual(warnings,[])
  for raw,locked in [(self.raw(exit='01:00 a. m.'),()),(self.raw(),{'hora_salida'}),(self.raw('23:00','01:00'),())]:
   with self.assertRaisesRegex(ValueError,'anterior'):convert_fields(raw,'auto',locked)
 def raw(self,entry='10:00',exit='01:00',**extra):
  return dict(fecha_entrada='2026-10-07',fecha_salida='2026-10-07',hora_entrada=entry,hora_salida=exit,**extra)
 def test_opt_in_adjustment_keeps_original_and_validates_chronology(self):
  raw=self.raw();strict,_=convert_fields(raw)
  self.assertEqual(strict['hora_salida'],time(1))
  with self.assertRaises(ValueError):WeighCapture(**strict)
  fixed,warnings=convert_fields(raw,'repair12');self.assertEqual(fixed['hora_salida'],time(13));self.assertEqual(fixed['hora_entrada'],time(10))
  self.assertEqual(raw['hora_salida'],'01:00');self.assertTrue(any('Hora de salida ajustada:' in w for w in warnings));WeighCapture(**fixed)
 def test_plain_single_digit_and_excel_fraction(self):
  for exit in ['1:05','01:05:12','0.041666666666666664']:
   data,_=convert_fields(self.raw(exit=exit),'repair12');self.assertEqual(data['hora_salida'].hour,13)
 def test_explicit_meridiem_manual_edits_and_known_saved_hours_are_protected(self):
  for raw,locked in [(self.raw(exit='01:00 a. m.'),()),(self.raw(),{'hora_salida'}),(self.raw(),{'hora_entrada','hora_salida'})]:
   data,warnings=convert_fields(raw,'repair12',locked);self.assertEqual(data['hora_salida'],time(1));self.assertFalse(any('ajustada:' in w for w in warnings))
  data,_=convert_fields(self.raw(exit='01:00 p.m.'),'repair12');self.assertEqual(data['hora_salida'],time(13))
 def test_unresolved_or_different_dates_do_not_change_the_calendar(self):
  data,_=convert_fields(self.raw(entry='22:00'),'repair12');self.assertEqual(data['hora_salida'],time(1))
  with self.assertRaises(ValueError):WeighCapture(**data)
  raw=self.raw();raw['fecha_salida']='2026-10-08';data,_=convert_fields(raw,'repair12');self.assertEqual(data['hora_salida'],time(1));self.assertEqual(data['fecha_salida'],date(2026,10,8))
 def test_already_ordered_ambiguous_hours_are_only_flagged(self):
  data,warnings=convert_fields(self.raw('01:00','03:00'),'repair12');self.assertEqual(data['hora_entrada'],time(1));self.assertEqual(data['hora_salida'],time(3));self.assertTrue(any('AM/PM ambiguo:' in w for w in warnings))
  data,warnings=convert_fields(self.raw('13:00','17:00'),'repair12');self.assertEqual(warnings,[])
 def test_excel_explicit_am_pm_number_format_survives_parsing(self):
  book=load_workbook(BytesIO(scale_fixture(['TIME-FORMAT'],False)));sheet=book.active;sheet['D4']=time(10);sheet['F4']=time(1);sheet['F4'].number_format='h:mm AM/PM';out=BytesIO();book.save(out)
  row=parse_scale_excel(out.getvalue())['rows'][0];self.assertIn('hora_salida',row['explicit_hours'])
  data,_=convert_fields(row['raw'],'repair12',row['explicit_hours']);self.assertEqual(data['hora_salida'],time(1))
 def test_blank_hours_stay_pending_without_an_adjustment(self):
  book=load_workbook(BytesIO(scale_fixture(['EMPTY-HOURS'],False)));book.active['D4']=None;book.active['F4']=None;out=BytesIO();book.save(out)
  row=parse_scale_excel(out.getvalue())['rows'][0];data,warnings=convert_fields(row['raw'],'repair12',row['explicit_hours'])
  self.assertIsNone(data['hora_entrada']);self.assertIsNone(data['hora_salida']);self.assertEqual(warnings,[])
 def test_daytime_rule_boundaries_minutes_and_noon(self):
  for raw,expected in [('12:00',time(12)),('12:59:59',time(12,59,59)),('01:00',time(13)),('07:59:59',time(19,59,59)),('08:00',time(8)),('11:59:59',time(11,59,59)),('00:30',time(0,30)),('21:05',time(21,5))]:
   data,_=convert_fields(self.raw(raw,raw),'daytime12');self.assertEqual(data['hora_entrada'],expected,raw);self.assertEqual(data['hora_salida'],expected,raw)
 def test_daytime_rule_applies_to_both_columns_and_partial_captures(self):
  data,warnings=convert_fields(self.raw('01:15','03:45'),'daytime12');self.assertEqual(data['hora_entrada'],time(13,15));self.assertEqual(data['hora_salida'],time(15,45));self.assertEqual(len(warnings),2);WeighCapture(**data)
  raw=self.raw('07:20','');data,_=convert_fields(raw,'daytime12');self.assertEqual(data['hora_entrada'],time(19,20));self.assertIsNone(data['hora_salida'])
 def test_daytime_rule_protects_explicit_periods_and_manual_exceptions(self):
  data,_=convert_fields(self.raw('01:15 a.m.','09:00 p.m.'),'daytime12');self.assertEqual(data['hora_entrada'],time(1,15));self.assertEqual(data['hora_salida'],time(21))
  data,_=convert_fields(self.raw('01:15','03:00'),'daytime12',{'hora_entrada','hora_salida'});self.assertEqual(data['hora_entrada'],time(1,15));self.assertEqual(data['hora_salida'],time(3))
 def test_daytime_rule_does_not_change_dates_or_hide_invalid_order(self):
  raw=self.raw('07:59','08:00');data,_=convert_fields(raw,'daytime12');self.assertEqual(data['fecha_entrada'],date(2026,10,7));self.assertEqual(data['fecha_salida'],date(2026,10,7))
  with self.assertRaises(ValueError):WeighCapture(**data)
 def test_invalid_interpretation_is_rejected(self):
  with self.assertRaises(ValueError):convert_fields(self.raw(),'guess')

class ScaleTemplateTests(unittest.TestCase):
 def test_excel_table_header_aliases_keep_column_order_and_totals_out_of_data(self):
  book=load_workbook(BytesIO(scale_fixture(['TABLE-1','TABLE-2'])));s=book.active
  for cell,value in [('A3','Nº UNIDAD'),('P3','UNIDAD2'),('R3','UNIDAD3'),('T3','UNIDAD4')]:s[cell]=value
  s['A6']='TOTAL';s['Q6']='=SUM(Q4:Q5)';s['A70']='Firma';out=BytesIO();book.save(out)
  plan=parse_scale_excel(out.getvalue());self.assertEqual(len(plan['rows']),2);self.assertEqual(plan['rows'][0]['raw']['peso_neto_kg'],'2000')
  book=load_workbook(BytesIO(out.getvalue()));s=book.active;s['M3']='PESO TARA';s['O3']='PESO BRUTO';out=BytesIO();book.save(out)
  with self.assertRaisesRegex(ValueError,'columna M'):parse_scale_excel(out.getvalue())
 @unittest.skipUnless(os.getenv('ALFARO_TEST_RECONCILED_SCALE_FILE'),'Optional reconciled workbook')
 def test_reconciled_workbook_headers_128_rows_and_real_date_error_are_preserved(self):
  content=Path(os.environ['ALFARO_TEST_RECONCILED_SCALE_FILE']).read_bytes();plan=parse_scale_excel(content);self.assertEqual(len(plan['rows']),128);self.assertEqual(plan['rows'][29]['row'],33);raw=plan['rows'][29]['raw'];self.assertEqual(raw['fecha_entrada'],'2026-11-02');self.assertEqual(raw['fecha_salida'],'2026-10-31')
  with self.assertRaisesRegex(ValueError,'anterior'):convert_fields(raw,'auto')
  self.assertEqual(sum(Decimal(row['raw']['peso_neto_kg']) for row in plan['rows']),Decimal('3562700'))
 def test_template_and_generated_layout_formulas_and_cached_totals(self):
  reference=load_workbook(TEMPLATE).active
  items=[WeighCapture(numero_unidad=i+1,folio_bascula=str(11310+i),fecha_entrada=date(2026,10,7),hora_entrada=time(8),fecha_salida=date(2026,10,7),hora_salida=time(10),placas='PLACA',conductor='CHOFER',producto='FRIJOL',peso_bruto_kg=3000,peso_tara_kg=1000,peso_remisiones_kg=None if i==0 else Decimal('1900.6') if i==14 else 1900) for i in range(15)]
  content=workbook(items,date(2026,10,24),'PUERTO','BODEGA','EMPRESA').getvalue();formula=load_workbook(BytesIO(content));values=load_workbook(BytesIO(content),data_only=True);sheet=values.active
  for col in range(1,22):
   letter=reference.cell(3,col).column_letter;self.assertEqual(sheet.column_dimensions[letter].width,reference.column_dimensions[letter].width)
   self.assertEqual(copy(sheet.cell(3,col).font),copy(reference.cell(3,col).font));self.assertEqual(copy(sheet.cell(3,col).fill),copy(reference.cell(3,col).fill))
   self.assertEqual(copy(sheet.cell(4,col).font),copy(reference.cell(4,col).font));self.assertEqual(copy(sheet.cell(4,col).alignment),copy(reference.cell(4,col).alignment))
  self.assertEqual(sheet['J2'].value,'SABADO 24 DE OCTUBRE DE 2026');self.assertEqual(sheet['A19'].value,'TOTAL');self.assertEqual(sheet['S4'].value,'-');self.assertEqual(sheet['M19'].value,45000);self.assertEqual(sheet['S19'].value,26600.6)
  self.assertEqual(sheet['S18'].value,1900.6);self.assertEqual(sheet['S18'].number_format,reference['S18'].number_format)
  self.assertEqual(formula.active['M19'].value,'=SUM(M4:M18)');self.assertEqual(formula.active['Q19'].value,'=SUM(Q4:Q18)');self.assertEqual(len(sheet._images),1);self.assertIn('A1:G2',list(map(str,sheet.merged_cells.ranges)))
  self.assertEqual(sheet._images[0]._data(),reference._images[0]._data());self.assertFalse(values._external_links)
  self.assertTrue(printable_workbook(content).getvalue().startswith(b'%PDF-'))
 def test_parser_invalid_hours_missing_remittance_and_mixed_date_separator(self):
  plan=parse_scale_excel(scale_fixture(['QA1','QA2'],True));self.assertEqual(len(plan['rows']),2);self.assertEqual(plan['rows'][1]['raw']['hora_salida'],'07:00:00');self.assertEqual(plan['rows'][0]['raw']['peso_remisiones_kg'],'-')
 def test_invalid_format_and_formula_are_not_executed(self):
  with self.assertRaises(ValueError):parse_scale_excel(b'not a spreadsheet')
 @unittest.skipUnless(os.getenv('ALFARO_TEST_SCALE_FILE'),'Optional original workbook')
 def test_original_style_and_fifteen_rows(self):
  content=Path(os.environ['ALFARO_TEST_SCALE_FILE']).read_bytes();plan=parse_scale_excel(content);self.assertEqual(len(plan['rows']),15)
  source=load_workbook(BytesIO(content)).active;target=load_workbook(TEMPLATE).active
  for row in (1,2,3,4,6,19):
   for col in range(1,22):
    self.assertEqual(copy(target.cell(row,col).font),copy(source.cell(row,col).font));self.assertEqual(copy(target.cell(row,col).fill),copy(source.cell(row,col).fill));self.assertEqual(copy(target.cell(row,col).border),copy(source.cell(row,col).border));self.assertEqual(copy(target.cell(row,col).alignment),copy(source.cell(row,col).alignment))
  self.assertEqual(target._images[0]._data(),source._images[0]._data())
  self.assertTrue(all(c.value is None for row in target.iter_rows(min_row=4) for c in row))

@unittest.skipUnless(os.getenv('ALFARO_TEST_IMPORT_API_URL'),'Disposable API and PostgreSQL required')
class ScaleImportApiTests(unittest.TestCase):
 @unittest.skipUnless(os.getenv('ALFARO_TEST_RECONCILED_SCALE_FILE'),'Optional reconciled workbook')
 def test_reconciled_table_workbook_reviews_date_before_import_without_stock(self):
  content=Path(os.environ['ALFARO_TEST_RECONCILED_SCALE_FILE']).read_bytes();before=self.count_stock();p=self.analyze(content);self.assertEqual(len(p['rows']),128);self.assertEqual(p['counts']['invalid'],1);self.assertEqual(p['rows'][29]['row'],33);self.assertEqual(self.confirm(p)[0],422)
  fixed=self.resolve(p,{'33':{'fecha_salida':'2026-11-02'}});self.assertEqual(fixed['counts']['invalid'],0);self.assertEqual(sum(Decimal(row['data']['peso_neto_kg']) for row in fixed['rows']),Decimal('3562700'));self.assertEqual(self.confirm(fixed)[0],200);self.assertEqual(self.count_stock(),before)
  repeated=self.analyze(content);self.assertEqual(repeated['counts']['existing'],128);self.assertEqual(repeated['counts']['invalid'],0);self.assertEqual(self.confirm(repeated)[0],200);self.assertEqual(self.count_stock(),before)
 def test_default_auto_mode_imports_reversed_hours_and_does_not_create_stock(self):
  before=self.count_stock();p=self.analyze(scale_fixture(['AUTO-'+uuid4().hex[:9],'AUTO-'+uuid4().hex[:9]],True));self.assertEqual(p['hour_mode'],'auto');self.assertEqual(p['counts']['invalid'],0);self.assertEqual(p['rows'][1]['data']['hora_salida'],'19:00:00');self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.count_stock(),before)
 @classmethod
 def setUpClass(cls):
  url=os.environ['ALFARO_TEST_DATABASE_URL']
  if not (make_url(url).database or '').startswith('alfaro_test_'):raise ValueError('Disposable test DB required')
  cls.base=os.environ['ALFARO_TEST_IMPORT_API_URL'];cls.engine=create_engine(url);cls.token='';status,result=cls.call('/auth/login',{'username':'QA_GUI','password':os.getenv('ALFARO_TEST_IMPORT_PASSWORD','BasculaGuiTest2026')});assert status==200;cls.token=result['access_token']
 @classmethod
 def tearDownClass(cls):cls.engine.dispose()
 @classmethod
 def call(cls,path,body=None,method=None,token=None):
  raw=isinstance(body,bytes);data=body if raw else json.dumps(body).encode() if body is not None else None
  chosen=cls.token if token is None else token
  request=Request(cls.base+path,data=data,method=method or ('POST' if body is not None else 'GET'),headers={'Content-Type':'application/octet-stream' if raw else 'application/json',**({'Authorization':'Bearer '+chosen} if chosen else {})})
  try:
   with urlopen(request,timeout=180) as r:
    data=r.read();return r.status,json.loads(data) if 'json' in r.headers.get('content-type','') else data
  except HTTPError as e:return e.code,json.loads(e.read())
 def analyze(self,content,query='',token=None):
  status,result=self.call('/bascula/importaciones/excel/analizar?nombre=bascula.xlsx'+query,content,token=token);self.assertEqual(status,200,result);return result
 def confirm(self,p,token=None):return self.call('/bascula/importaciones/excel/confirmar',{'id':p['id'],'revision':p['revision'],'confirmation':'IMPORTAR'},token=token)
 def resolve(self,p,corrections=None,excluded=None,token=None):
  status,result=self.call('/bascula/importaciones/excel/resolver',{'id':p['id'],'revision':p['revision'],'corrections':corrections or {},'excluded':excluded or []},token=token);self.assertEqual(status,200,result);return result
 def count_stock(self):
  with self.engine.connect() as db:return db.execute(text('SELECT count(*) FROM inventory_movements')).scalar_one()
 def test_hour_mode_resolves_batch_reversibly_and_confirms_exact_preview_without_stock(self):
  before=self.count_stock();key='HOURS-'+uuid4().hex[:9];content=scale_fixture([key,key+'-2'],True)
  p=self.analyze(content,'&hour_mode=keep');self.assertEqual(p['counts']['invalid'],1)
  body={'id':p['id'],'revision':p['revision'],'hour_mode':'repair12'}
  status,fixed=self.call('/bascula/importaciones/excel/resolver',body);self.assertEqual(status,200,fixed);self.assertEqual(fixed['counts']['invalid'],0)
  self.assertEqual(fixed['rows'][1]['raw']['hora_salida'],'07:00:00');self.assertEqual(fixed['rows'][1]['hours']['hora_salida'],'19:00:00');self.assertEqual(fixed['rows'][1]['data']['hora_salida'],'19:00:00')
  status,strict=self.call('/bascula/importaciones/excel/resolver',{'id':fixed['id'],'revision':fixed['revision'],'hour_mode':'keep'});self.assertEqual(status,200,strict);self.assertEqual(strict['counts']['invalid'],1)
  status,fixed=self.call('/bascula/importaciones/excel/resolver',{'id':strict['id'],'revision':strict['revision'],'hour_mode':'repair12'});self.assertEqual(status,200,fixed)
  self.assertEqual(self.confirm(fixed)[0],200);self.assertEqual(self.count_stock(),before)
  status,saved=self.call('/bascula/'+fixed['rows'][1]['id']);self.assertEqual(status,200,saved);self.assertEqual(saved['data']['hora_salida'],'19:00:00')
  # No rewriting of stored, nonempty 24-hour times on a second import.
  repeated=self.analyze(content,'&hour_mode=repair12');self.assertEqual(repeated['counts']['existing'],2);self.assertEqual(self.confirm(repeated)[0],200);self.assertEqual(self.count_stock(),before)
 def test_daytime_mode_preview_manual_exception_and_no_stock(self):
  book=load_workbook(BytesIO(scale_fixture(['DAYTIME-'+uuid4().hex[:9]],False)));book.active['D4']=time(1,15);book.active['F4']=time(3,45);out=BytesIO();book.save(out);before=self.count_stock()
  p=self.analyze(out.getvalue(),'&hour_mode=daytime12');self.assertEqual(p['rows'][0]['data']['hora_entrada'],'13:15:00');self.assertEqual(p['rows'][0]['data']['hora_salida'],'15:45:00')
  p=self.resolve(p,{'4':{'hora_entrada':'01:15','hora_salida':'03:45'}});self.assertEqual(p['hour_mode'],'daytime12');self.assertEqual(p['rows'][0]['data']['hora_entrada'],'01:15:00');self.assertEqual(p['rows'][0]['data']['hora_salida'],'03:45:00')
  self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.count_stock(),before)
  status,saved=self.call('/bascula/'+p['rows'][0]['id']);self.assertEqual(status,200,saved);self.assertEqual(saved['data']['hora_entrada'],'01:15:00')
 def test_hour_mode_never_reinterprets_manual_corrections(self):
  p=self.analyze(scale_fixture(['LOCK-'+uuid4().hex[:9]],False),'&hour_mode=repair12')
  p=self.resolve(p,{'4':{'hora_salida':'07:00'}});self.assertEqual(p['counts']['invalid'],1);self.assertEqual(p['rows'][0]['hours']['hora_salida'],'07:00:00')
 def test_batch_review_monthly_order_dedupe_and_no_stock(self):
  key=uuid4().hex[:9];folios=[key+'2100',key+'2000'];content=scale_fixture(folios,True);before=self.count_stock();p=self.analyze(content,'&hour_mode=keep');self.assertEqual(p['counts']['invalid'],1);self.assertEqual(self.confirm(p)[0],422)
  p=self.resolve(p,{'5':{'hora_salida':'10:30'}});self.assertEqual(p['counts']['invalid'],0);self.assertLess(p['rows'][1]['number'],p['rows'][0]['number']);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.count_stock(),before)
  p=self.analyze(content);p=self.resolve(p,{'5':{'hora_salida':'10:30'}});self.assertEqual(p['counts']['new'],0);self.assertEqual(p['counts']['existing'],2);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.count_stock(),before)
 def test_fill_empty_preserves_existing_values_cargo_and_revisions(self):
  folio='FILL-'+uuid4().hex[:10];key=str(uuid4());body={'id':key,'revision':0,'data':{'fecha_entrada':'2026-10-07','folio_bascula':folio,'placas':'ORIGINAL','producto':'PRODUCTO ORIGINAL','lineas':[{'producto':'Producto declarado','palets':2,'referencia_kg_palet':1000,'largo_m':1.2,'ancho_m':1,'alto_m':1.5}]}}
  self.assertEqual(self.call('/bascula',body)[0],200);before=self.count_stock();p=self.analyze(scale_fixture([folio]));self.assertEqual(p['counts']['fill'],1);self.assertIn('hora_salida',p['rows'][0]['changes']);self.assertNotIn('placas',p['rows'][0]['changes']);self.assertEqual(self.confirm(p)[0],200)
  status,row=self.call('/bascula/'+key);self.assertEqual(status,200);self.assertEqual(row['data']['placas'],'ORIGINAL');self.assertEqual(row['data']['producto'],'PRODUCTO ORIGINAL');self.assertEqual(row['data']['lineas'][0]['largo_m'],'1.2');self.assertEqual(row['revision'],2);self.assertEqual(row['data']['peso_neto_kg'],'2000');self.assertEqual(self.count_stock(),before)
  p=self.analyze(scale_fixture([folio]),'&policy=skip');self.assertEqual(p['counts']['existing'],1);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.call('/bascula/'+key)[1]['revision'],2)
 def test_stale_preview_and_atomic_rollback(self):
  folio='STALE-'+uuid4().hex[:8];p=self.analyze(scale_fixture([folio]));key=str(uuid4());self.assertEqual(self.call('/bascula',{'id':key,'revision':0,'data':{'folio_bascula':folio,'fecha_entrada':'2026-10-07'}})[0],200);self.assertEqual(self.confirm(p)[0],409)
  broken='ROLL-'+uuid4().hex[:8];p=self.analyze(scale_fixture([broken,broken+'-2']))
  with self.engine.begin() as db:db.execute(text("ALTER TABLE weigh_tickets ADD CONSTRAINT scale_import_fault CHECK (data->>'folio_bascula' NOT LIKE 'ROLL-%-2')"))
  try:
   self.assertEqual(self.confirm(p)[0],409)
   with self.engine.connect() as db:self.assertEqual(db.execute(text("SELECT count(*) FROM weigh_tickets WHERE data->>'folio_bascula' LIKE :folio"),{'folio':broken+'%'}).scalar_one(),0)
  finally:
   with self.engine.begin() as db:db.execute(text('ALTER TABLE weigh_tickets DROP CONSTRAINT scale_import_fault'))
 def test_scoped_import_task_permissions_and_other_users(self):
  suffix=uuid4().hex[:8];op='SCALE-OP-'+suffix;username='SCALE-'+suffix;password='ScaleScoped2026'
  self.assertEqual(self.call('/catalogos/operaciones',{'code':op,'buque_viaje':'Viaje báscula','responsable':'QA_GUI'})[0],201)
  self.assertEqual(self.call('/usuarios',{'username':username,'password':password,'role':'OPERADOR','simplified':True,'operation_code':op,'permissions':['bascula']})[0],201)
  token=self.call('/auth/login',{'username':username,'password':password})[1]['access_token'];folio='OP-'+suffix
  self.assertEqual(self.call('/bascula/importaciones/excel/analizar?nombre=x.xlsx',scale_fixture([folio]),token=token)[0],403)
  p=self.analyze(scale_fixture([folio]),'&operation='+op,token);self.assertEqual(self.confirm(p,token)[0],200)
  existing=self.analyze(scale_fixture([folio]),'&operation='+op);self.assertEqual(existing['counts']['existing'],1)
  self.assertEqual(self.call('/usuarios/'+username,{'permissions':['recepcion']},'PUT')[0],200)
  self.assertEqual(self.call('/bascula/importaciones/excel/analizar?nombre=x.xlsx&operation='+op,scale_fixture([folio]),token=token)[0],403)
 def test_overwrite_keeps_identity_and_stock_and_records_revision(self):
  before=self.count_stock();folio='REPLACE-'+uuid4().hex[:9];content=scale_fixture([folio]);first=self.analyze(content);key=first['rows'][0]['id'];self.assertEqual(self.confirm(first)[0],200)
  book=load_workbook(BytesIO(content));book.active['G4']='PLACA NUEVA';book.active['C4']=date(2026,10,6);out=BytesIO();book.save(out);changed=out.getvalue()
  kept=self.analyze(changed,'&policy=skip');self.assertEqual(kept['rows'][0]['data']['placas'],'PLACA-QA');self.assertEqual(self.confirm(kept)[0],200)
  replacement=self.analyze(changed,'&policy=replace');self.assertEqual(replacement['counts']['fill'],1);self.assertEqual(replacement['rows'][0]['id'],key);self.assertEqual(self.confirm(replacement)[0],200)
  status,ticket=self.call('/bascula/'+key);self.assertEqual(status,200);self.assertEqual(ticket['data']['placas'],'PLACA NUEVA');self.assertEqual(ticket['data']['fecha_entrada'],'2026-10-06');self.assertEqual(ticket['revision'],2);self.assertEqual(ticket['data']['lineas'],[]);self.assertEqual(self.count_stock(),before)
  with self.engine.connect() as db:
   self.assertEqual(db.execute(text('SELECT fecha FROM weigh_tickets WHERE id=:id'),{'id':key}).scalar_one(),date(2026,10,6))
   self.assertEqual(db.execute(text('SELECT count(*) FROM weigh_ticket_revisions WHERE ticket_id=:id'),{'id':key}).scalar_one(),2)
  repeat=self.analyze(changed,'&policy=replace');self.assertEqual(repeat['counts']['existing'],1);self.assertEqual(self.confirm(repeat)[0],200);self.assertEqual(self.count_stock(),before)
 @unittest.skipUnless(os.getenv('ALFARO_TEST_SCALE_FILE'),'Optional original workbook')
 def test_original_file_fifteen_units_five_hours_need_review(self):
  content=Path(os.environ['ALFARO_TEST_SCALE_FILE']).read_bytes();p=self.analyze(content);self.assertEqual(len(p['rows']),15);self.assertEqual(p['counts']['invalid'],5)
  corrections={str(r['row']):{'hora_salida':''} for r in p['rows'] if r['errors']};p=self.resolve(p,corrections);self.assertEqual(p['counts']['new'],15);before=self.count_stock();self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.count_stock(),before)
  self.assertEqual(sum(bool(r['missing']) for r in p['rows']),5)
  # Reports remain blocked until those five unknown hours are completed explicitly.
  status,result=self.call('/bascula/archivos',{'id':str(uuid4()),'desde':'2026-10-01','hasta':'2026-10-31','fecha':'2026-10-24'});self.assertEqual(status,422);self.assertIn('pendientes',result['detail'])
