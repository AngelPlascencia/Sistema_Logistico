"""Product comparison decisions against disposable PostgreSQL/API only."""
from datetime import date, time
from io import BytesIO
import os
import unittest
from uuid import uuid4
from openpyxl import load_workbook
from sqlalchemy import text
import test_excel_import as baseline
fixture=baseline.fixture

@unittest.skipUnless(os.getenv('ALFARO_TEST_IMPORT_API_URL'),'Requires disposable API and database')
class ProductResolutionTests(baseline.ImportIntegrationTests):
 # Reuse HTTP helpers, not the inherited test methods.
 def resolve(self,preview,source,target,quantities=None,fields=None,revision=None):
  choice={source:dict(target=target,fields=fields or {},quantities=quantities or {k:'add' for k in ('palets','piezas','peso_mt')},reviewed=True)}
  status,result=self.call('/administracion/importaciones/excel/resolver',{'id':preview['id'],'revision':preview['revision'] if revision is None else revision,'decisions':choice})
  self.assertEqual(status,200,result);return result
 def confirm(self,preview):return self.call('/administracion/importaciones/excel/confirmar',{'id':preview['id'],'revision':preview['revision'],'confirmation':'IMPORTAR'})
 def amounts(self,product,warehouse):
  status,row=self.call('/movimientos/stock/disponible?producto='+product+'&bodega='+warehouse);self.assertEqual(status,200)
  return [float(row[k]) for k in ('stock_palets','stock_piezas','stock_peso_mt')]
 def initial(self):
  prefix='RES-'+uuid4().hex[:9];content=fixture(prefix);preview=self.analyze(content);self.assertEqual(preview['error_count'],0,preview['errors']);self.assertEqual(self.confirm(preview)[0],200);return prefix,content
 def test_name_first_different_folio_and_specification_decisions(self):
  prefix,content=self.initial();source=prefix+'-EXCEL';target=prefix+'-P'
  with self.engine.begin() as db:db.execute(text('UPDATE products SET largo_m=1.2,ancho_m=1,alto_m=1.5 WHERE code=:code'),{'code':target})
  def change(w):
   w['PRODUCTOS']['A6']=source;w['PRODUCTOS']['G6']=1.3;w['PRODUCTOS']['B6']='  FRIJOL  DE PRUEBA '+prefix.lower()+'  '
   for cell,value in [('K5','LARGO (M)'),('L5','ANCHO (M)'),('M5','ALTO (M)'),('K6',1.8),('L6',1.1),('M6',2)]:w['PRODUCTOS'][cell]=value
   w['MOVIMIENTOS']['H5']=source;w['MOVIMIENTOS']['A5']=prefix+'-NEXT'
  preview=self.analyze(fixture(prefix,change));self.assertGreater(preview['pending_decisions'],0);self.assertEqual(preview['products'][0]['target'],target)
  result=self.resolve(preview,source,target,fields={'peso_mt_por_palet':'incoming','largo_m':'incoming','ancho_m':'keep','alto_m':'keep'})
  self.assertEqual(result['error_count'],0,result['errors']);self.assertEqual(result['counts']['products']['updated'],1);self.assertEqual(self.confirm(result)[0],200)
  self.assertEqual(self.amounts(target,prefix+'-W'),[4,160,4])
  with self.engine.connect() as db:
   row=db.execute(text('SELECT * FROM products WHERE code=:code'),{'code':target}).mappings().one()
   self.assertEqual(float(row['largo_m']),1.8);self.assertEqual(float(row['ancho_m']),1);self.assertEqual(float(row['alto_m']),1.5);self.assertEqual(float(row['peso_mt_por_palet']),1.3)
   self.assertIsNone(db.execute(text('SELECT code FROM products WHERE code=:code'),{'code':source}).first())
 def test_same_folio_different_name_gets_next_code_and_references(self):
  prefix,content=self.initial();code=prefix+'-P'
  with self.engine.begin() as db:
   db.execute(text("INSERT INTO products(code,name_es,product_type,active,unidad) VALUES('PRD-450','Producto reservado','REGULAR',true,'PIEZAS') ON CONFLICT DO NOTHING"))
  def change(w):w['PRODUCTOS']['B6']='Otro producto '+prefix
  preview=self.analyze(fixture(prefix,change));self.assertEqual(preview['error_count'],0,preview['errors']);card=preview['products'][0];self.assertTrue(card['renumbered']);self.assertRegex(card['target'],r'^PRD-\d+$');self.assertGreater(int(card['target'][4:]),450)
  self.assertEqual(self.confirm(preview)[0],200);self.assertEqual(self.amounts(code,prefix+'-W'),[2,80,2]);self.assertEqual(self.amounts(card['target'],prefix+'-W'),[2,80,2])
  repeat=self.analyze(fixture(prefix,change));repeat=self.resolve(repeat,code,card['target']);self.assertEqual(repeat['error_count'],0,repeat['errors']);self.assertEqual(repeat['counts']['inventory_movements']['new'],0)
 def test_keep_and_add_individual_metrics_and_reimport(self):
  prefix,content=self.initial()
  def change(w):w['MOVIMIENTOS']['A5']=prefix+'-SECOND'
  content=fixture(prefix,change);p=self.analyze(content);p=self.resolve(p,prefix+'-P',prefix+'-P',{'palets':'keep','piezas':'add','peso_mt':'keep'})
  self.assertEqual(p['error_count'],0,p['errors']);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(prefix+'-P',prefix+'-W'),[2,160,2])
  p=self.analyze(content);p=self.resolve(p,prefix+'-P',prefix+'-P',{'palets':'keep','piezas':'add','peso_mt':'keep'});self.assertEqual(p['counts']['inventory_movements']['new'],0);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(prefix+'-P',prefix+'-W'),[2,160,2])
  # Switching to add must add only the previously unimported metrics of this source.
  p=self.analyze(content);p=self.resolve(p,prefix+'-P',prefix+'-P');self.assertEqual(p['error_count'],0,p['errors']);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(prefix+'-P',prefix+'-W'),[4,160,4])
 def test_replace_with_adjustments_preserves_originals_and_is_idempotent(self):
  prefix,content=self.initial();pid=prefix+'-P';wid=prefix+'-W'
  def change(w):w['MOVIMIENTOS']['J5']=1;w['MOVIMIENTOS']['K5']=20;w['MOVIMIENTOS']['L5']=1.5
  content=fixture(prefix,change);p=self.analyze(content);self.assertGreater(p['pending_decisions'],0);p=self.resolve(p,pid,pid,{k:'replace' for k in ('palets','piezas','peso_mt')})
  self.assertEqual(p['error_count'],0,p['errors']);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(pid,wid),[1,20,1.5])
  with self.engine.connect() as db:
   row=db.execute(text('SELECT palets,piezas,peso_mt,estado FROM inventory_movements WHERE id=:id'),{'id':prefix+'-M'}).one();self.assertEqual([float(x) for x in row[:3]],[2,80,2]);self.assertEqual(row[3],'VALIDO')
   adjustments=db.execute(text("SELECT id FROM inventory_movements WHERE folio_producto=:p AND tipo_movimiento LIKE 'AJUSTE%'"),{'p':pid}).scalars().all();self.assertEqual(len(adjustments),1)
  p=self.analyze(content);p=self.resolve(p,pid,pid,{k:'replace' for k in ('palets','piezas','peso_mt')});self.assertEqual(p['counts']['inventory_movements']['new'],0);self.assertEqual(self.confirm(p)[0],200)
  self.assertEqual(self.call('/movimientos/'+adjustments[0],{'password':self.password,'motivo':'Revertir conciliación'},'DELETE')[0],200);self.assertEqual(self.amounts(pid,wid),[2,80,2])
  p=self.analyze(content);p=self.resolve(p,pid,pid,{k:'replace' for k in ('palets','piezas','peso_mt')});self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(pid,wid),[1,20,1.5])
 def test_stale_revision_and_catalog_stock_change_cannot_commit(self):
  prefix,content=self.initial();p=self.analyze(content);resolved=self.resolve(p,prefix+'-P',prefix+'-P',{'palets':'replace','piezas':'keep','peso_mt':'keep'})
  self.assertEqual(self.confirm(p)[0],409)
  with self.engine.begin() as db:db.execute(text('UPDATE products SET largo_m=3 WHERE code=:p'),{'p':prefix+'-P'})
  self.assertEqual(self.confirm(resolved)[0],409)

 def test_mixed_direction_adjustments_and_independent_policy(self):
  prefix,content=self.initial();pid=prefix+'-P';wid=prefix+'-W'
  def change(w):w['MOVIMIENTOS']['J5']=4;w['MOVIMIENTOS']['K5']=20;w['MOVIMIENTOS']['L5']=3
  p=self.analyze(fixture(prefix,change));p=self.resolve(p,pid,pid,{k:'replace' for k in ('palets','piezas','peso_mt')});self.assertEqual(p['error_count'],0,p['errors']);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(pid,wid),[4,20,3])
  with self.engine.connect() as db:
   types=db.execute(text("SELECT tipo_movimiento FROM inventory_movements WHERE folio_producto=:p AND tipo_movimiento LIKE 'AJUSTE%' ORDER BY tipo_movimiento"),{'p':pid}).scalars().all();self.assertEqual(types,['AJUSTE ENTRADA','AJUSTE SALIDA'])

 def test_multiple_same_names_choose_target_or_create_independent(self):
  prefix,content=self.initial();pid=prefix+'-P';other=prefix+'-OTHER'
  status,_=self.call('/catalogos/productos',{'code':other,'name_es':'Frijol de prueba '+prefix,'peso_mt_por_palet':1,'piezas_por_palet':40});self.assertEqual(status,201)
  p=self.analyze(content);self.assertGreater(p['pending_decisions'],0);self.assertEqual(len(p['products'][0]['candidates']),2)
  p=self.resolve(p,pid,other);self.assertEqual(p['error_count'],0,p['errors']);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(other,prefix+'-W'),[2,80,2]);self.assertEqual(self.amounts(pid,prefix+'-W'),[2,80,2])
  p=self.analyze(content);p=self.resolve(p,pid,'__new__');new_code=p['products'][0]['target'];self.assertNotIn(new_code,[pid,other]);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(new_code,prefix+'-W'),[2,80,2])

 def test_unrelated_target_and_absent_dimensions_are_rejected(self):
  prefix,content=self.initial();pid=prefix+'-P';p=self.analyze(content)
  body={'id':p['id'],'revision':p['revision'],'decisions':{pid:{'target':'NO-SUCH-PRODUCT','fields':{},'quantities':{k:'add' for k in ('palets','piezas','peso_mt')},'reviewed':True}}}
  self.assertEqual(self.call('/administracion/importaciones/excel/resolver',body)[0],422)
  body['decisions'][pid]['target']=pid;body['decisions'][pid]['fields']={'largo_m':'incoming'};self.assertEqual(self.call('/administracion/importaciones/excel/resolver',body)[0],422)
  self.assertEqual(self.amounts(pid,prefix+'-W'),[2,80,2])

 def test_name_match_takes_priority_over_an_occupied_different_folio(self):
  prefix,content=self.initial();pid=prefix+'-P';source=prefix+'-OTHER'
  self.assertEqual(self.call('/catalogos/productos',{'code':source,'name_es':'Producto distinto '+prefix})[0],201)
  def change(w):w['PRODUCTOS']['A6']=source;w['MOVIMIENTOS']['H5']=source;w['MOVIMIENTOS']['A5']=prefix+'-NEW'
  p=self.analyze(fixture(prefix,change));self.assertEqual(p['products'][0]['target'],pid);self.assertFalse(p['products'][0]['create']);p=self.resolve(p,source,pid);self.assertEqual(p['error_count'],0,p['errors']);self.assertEqual(self.confirm(p)[0],200);self.assertEqual(self.amounts(pid,prefix+'-W'),[4,160,4])
  with self.engine.connect() as db:self.assertEqual(db.execute(text('SELECT name_es FROM products WHERE code=:c'),{'c':source}).scalar_one(),'Producto distinto '+prefix)

 def test_stock_change_after_resolution_requires_new_preview(self):
  prefix,content=self.initial();pid=prefix+'-P';wid=prefix+'-W'
  def change(w):w['MOVIMIENTOS']['J5']=1
  p=self.analyze(fixture(prefix,change));p=self.resolve(p,pid,pid,{'palets':'replace','piezas':'keep','peso_mt':'keep'})
  self.assertEqual(self.call('/movimientos/recepcion',{'folio_operacion':prefix+'-OP','folio_producto':pid,'bodega_destino_id':wid,'palets':1,'piezas':0,'peso_mt':0,'responsable':'QA_GUI'})[0],200)
  self.assertEqual(self.confirm(p)[0],409);self.assertEqual(self.amounts(pid,wid),[3,80,2])

 @unittest.skipUnless(os.getenv('ALFARO_TEST_EXCEL_FILE'),'Optional uploaded workbook conflict fixture')
 def test_z_uploaded_workbook_name_collisions_and_remapping(self):
  from app.excel_import import parse_excel
  from pathlib import Path
  from collections import defaultdict
  from decimal import Decimal
  content=Path(os.environ['ALFARO_TEST_EXCEL_FILE']).read_bytes();plan=parse_excel(content);products=[r for r in plan['records'] if r['table']=='products']
  # Baseline integration already imported this private fixture into this disposable DB.
  with self.engine.begin() as db:
   for index,item in enumerate(products[:6]):
    if index<3:db.execute(text('UPDATE products SET name_es=:name WHERE code=:code'),{'name':'Producto anterior distinto '+item['id'],'code':item['id']})
    else:db.execute(text('UPDATE products SET peso_mt_por_palet=99,largo_m=2 WHERE code=:code'),{'code':item['id']})
  p=self.analyze(content);self.assertEqual(p['pending_decisions'],3)
  choices={item['source']:dict(target='__new__' if item['create'] else item['target'],fields={'peso_mt_por_palet':'incoming'} if item['needs_review'] else {},quantities={k:'add' for k in ('palets','piezas','peso_mt')},reviewed=True) for item in p['products']}
  status,p=self.call('/administracion/importaciones/excel/resolver',{'id':p['id'],'revision':p['revision'],'decisions':choices});self.assertEqual(status,200,p);self.assertEqual(p['error_count'],0,p['errors']);mapping={item['source']:item['target'] for item in p['products']};self.assertEqual(sum(item['renumbered'] for item in p['products']),3)
  self.assertEqual(self.confirm(p)[0],200)
  expected=defaultdict(lambda:[Decimal(0)]*3)
  for item in plan['records']:
   if item['table']!='inventory_movements' or item['data']['estado']!='VALIDO':continue
   d=item['data']
   for warehouse,sign in ((d['bodega_origen_id'],-1),(d['bodega_destino_id'],1)):
    if warehouse:
     key=(mapping[d['folio_producto']],warehouse)
     expected[key]=[a+sign*d[k] for a,k in zip(expected[key],('palets','piezas','peso_mt'))]
  for (product,warehouse),amounts in expected.items():self.assertEqual(self.amounts(product,warehouse),[float(v) for v in amounts])
  with self.engine.connect() as db:
   for item in products[:3]:self.assertEqual(db.execute(text('SELECT name_es FROM products WHERE code=:c'),{'c':item['id']}).scalar_one(),'Producto anterior distinto '+item['id'])
   for item in products[3:6]:self.assertEqual(float(db.execute(text('SELECT largo_m FROM products WHERE code=:c'),{'c':item['id']}).scalar_one()),2)
  print('Uploaded workbook: 3 automatic new folios, 3 name/spec decisions and 13 reconciled stock balances passed.')

# Prevent unittest from also collecting the inherited baseline test suite here.
for _name in list(vars(baseline.ImportIntegrationTests)):
 if _name.startswith('test_') and _name not in vars(ProductResolutionTests): setattr(ProductResolutionTests,_name,None)

