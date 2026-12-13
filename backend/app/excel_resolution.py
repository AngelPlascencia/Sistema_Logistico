"""Product-name matching and explicit import decisions; stock always stays in the ledger."""
from collections import defaultdict
from copy import deepcopy
from datetime import datetime
from decimal import Decimal
from hashlib import sha256
import json
import re
from sqlalchemy import text

FIELDS=('piezas_por_palet','peso_mt_por_palet','largo_m','ancho_m','alto_m')
METRICS=('palets','piezas','peso_mt')
POLICIES=('add','keep','replace')


def name_key(value):
 from .excel_import import norm
 return ' '.join(norm(value).split())


def next_code(source,occupied):
 match=re.fullmatch(r'(.*?)(\d+)',source)
 prefix,width=(match[1],max(3,len(match[2]))) if match else ('PRD-',3)
 width=max([width]+[len(code[len(prefix):]) for code in occupied if code.startswith(prefix) and code[len(prefix):].isdigit()])
 numbers=[int(code[len(prefix):]) for code in occupied if code.startswith(prefix) and code[len(prefix):].isdigit()]
 number=max(numbers,default=0)+1
 code=prefix+str(number).zfill(width)
 while code in occupied:
  number+=1;code=prefix+str(number).zfill(width)
 occupied.add(code)
 return code


def stable_id(prefix,value):
 from .excel_import import canonical
 return prefix+'-'+sha256(json.dumps(canonical(value),sort_keys=True,ensure_ascii=False).encode()).hexdigest()[:40]


def clean_observations(value):
 return re.sub(r'\n?\[(?:EXCEL-SOURCE:|Cantidades originales Excel:|Movimiento Excel:)[^\]]*\]','',value or '')

def same_record(left,right):
 from .excel_import import equivalent
 return all(clean_observations(left.get(k))==clean_observations(v) if k=='observaciones' else equivalent(left.get(k),v) for k,v in right.items())

def source_token(data):
 return stable_id('SOURCE',{**data,'observaciones':clean_observations(data.get('observaciones'))})



def resolve_products(plan,existing,choices):
 """Return a transformed copy. Never mutate source rows or existing database records."""
 records=deepcopy(plan['records']);errors=[];cards=[];mapping={};policies={};updates={};pending=0
 products=[r for r in records if r['table']=='products'];known={r['id'] for r in products}
 if set(choices)-known: raise ValueError('Hay decisiones para productos que no están en este archivo.')
 occupied=set(existing['products'])|known;new_targets=set()
 for item in products:
  source=item['id'];incoming=item['data'];candidates=sorted((p for p in existing['products'].values() if name_key(p['name_es'])==name_key(incoming['name_es'])),key=lambda p:p['code'])
  decision=choices.get(source,{})
  if set(decision)-{'target','fields','quantities','reviewed'}: raise ValueError('Decisión de producto inválida.')
  fields=decision.get('fields',{});quantity=decision.get('quantities',{})
  if set(fields)-set(FIELDS) or any(v not in ('keep','incoming') for v in fields.values()): raise ValueError('Decisión de medidas o peso inválida.')
  if set(quantity)-set(METRICS) or any(v not in POLICIES for v in quantity.values()): raise ValueError('Decisión de cantidades inválida.')
  exact=next((p for p in candidates if p['code']==source),None)
  old=exact or (candidates[0] if len(candidates)==1 else None)
  target=decision.get('target',old['code'] if old else '__new__')
  if target!='__new__':
   old=next((p for p in candidates if p['code']==target),None)
   if old is None: raise ValueError('El producto de destino no coincide con el nombre del Excel.')
  else: old=None
  needs_review=bool(candidates) and (len(candidates)>1 or old is None or old['code']!=source or any(incoming.get(k) is not None and old.get(k)!=incoming[k] for k in FIELDS) or old['product_type']!=incoming['product_type'])
  # A conflicting movement on this same physical product also requires a stock decision.
  if old:
   for movement in (r for r in records if r['table']=='inventory_movements' and r['data']['folio_producto']==source):
    current=existing['inventory_movements'].get(movement['id'])
    mapped={**movement['data'],'folio_producto':old['code']}
    if current is None or not same_record(current,mapped): needs_review=True
  reviewed=decision.get('reviewed') is True
  if needs_review and not reviewed:
   pending+=1;errors.append(f"Producto {incoming['name_es']} ({source}): revisa la coincidencia por nombre y confirma sus decisiones.")
  if reviewed and set(quantity)!=set(METRICS): raise ValueError('Decide palets, piezas y peso antes de marcar el producto revisado.')
  if old:
   target=old['code']
   if old['product_type']!=incoming['product_type']:
    errors.append(f"{source}: el tipo de producto es distinto. Elige crear un producto independiente.")
   changes={}
   for key,selection in fields.items():
    if selection=='incoming':
     if incoming.get(key) is None: raise ValueError('No se puede reemplazar un dato con un valor ausente en el Excel.')
     if old.get(key)!=incoming[key]: changes[key]=incoming[key]
   prior=updates.setdefault(target,{})
   for key,value in changes.items():
    if key in prior and prior[key]!=value: errors.append(f'{target}: dos filas del Excel intentan asignar valores diferentes a {key}.')
    prior[key]=value
   # Only explicitly selected specification fields may change. Existing identity stays intact.
   item['data']={k:old.get(k) for k in incoming}
   item['data']['code']=target
   item['data'].update(changes)
  else:
   target=source if source not in existing['products'] and source not in new_targets else next_code(source,occupied)
   new_targets.add(target);item['data']['code']=target
  mapping[source]=target;item['source_id']=source;item['id']=target
  policy={key:quantity.get(key,'add') for key in METRICS}
  if target in policies and policies[target]!=policy: errors.append(f'{target}: las filas que usan el mismo producto deben tener las mismas decisiones de cantidades.')
  policies[target]=policy
  cards.append(dict(source=source,name=incoming['name_es'],incoming=incoming,candidates=[{k:p.get(k) for k in ('code','name_es','product_type',*FIELDS)} for p in candidates],target=target,create=old is None,renumbered=old is None and source!=target,occupied_name=existing['products'].get(source,{}).get('name_es'),needs_review=needs_review,reviewed=reviewed,fields=fields,quantities=policy))
 # Multiple source rows may explicitly use the same existing product: update it once.
 unique=[];seen=set()
 for item in records:
  if item['table']=='products':
   if item['id'] in seen: continue
   seen.add(item['id'])
   if item['id'] in updates:item['data'].update(updates[item['id']])
  else:
   for field in ('folio_producto','parent_product_code','componente_code'):
    if field in item['data']: item['data'][field]=mapping.get(item['data'][field],item['data'][field])
  unique.append(item)
 # A legacy mixed-pallet identifier may belong to another product/operation in this DB.
 mixed_map={}
 for item in unique:
  if item['table']=='mixed_pallets':
   old=existing['mixed_pallets'].get(item['id'])
   if old and not same_record(old,item['data']):
    mixed_map[item['id']]=stable_id('PM-IMP',item['data']);item['id']=mixed_map[item['id']];item['data']['id']=item['id']
 for item in unique:
  for field in ('id_palet_mixto','id_palet_mixto_default'):
   if field in item['data']:item['data'][field]=mixed_map.get(item['data'][field],item['data'][field])
  if item['table']=='mixed_pallet_details':
   old=existing['mixed_pallet_details'].get(item['id'])
   if old and not same_record(old,item['data']):
    item['source_id']=item['id'];item['id']=stable_id('MIX-IMP',item['data']);item['data']['id']=item['id']
 return unique,cards,policies,updates,errors,pending


def project_quantities(records,policies,existing,db,plan):
 """Apply keep/add decisions and produce current-date ledger adjustments for replacement."""
 from .excel_import import LOCAL_TIME
 before={}
 for row in db.execute(text("SELECT producto_id,bodega_id,COALESCE(id_palet_mixto,'') AS mixto,SUM(stock_palets) AS palets,SUM(stock_piezas) AS piezas,SUM(stock_peso_mt) AS peso_mt FROM v_stock_disponible GROUP BY producto_id,bodega_id,COALESCE(id_palet_mixto,'')")).mappings():
  before[(row['producto_id'],row['bodega_id'],row['mixto'])]=[row[k] or Decimal(0) for k in METRICS]
 incoming=defaultdict(lambda:[Decimal(0)]*3);delta=defaultdict(lambda:[Decimal(0)]*3);operation={};output=[]
 for item in records:
  if item['table']!='inventory_movements':output.append(item);continue
  d=item['data'];product=d['folio_producto'];policy=policies.get(product,{k:'add' for k in METRICS})
  for warehouse,sign in ((d['bodega_origen_id'],-1),(d['bodega_destino_id'],1)):
   if warehouse:
    key=(product,warehouse,d['id_palet_mixto'] or '');operation[key]=d['folio_operacion'];incoming[key]
    if d['estado']=='VALIDO':
     for i,col in enumerate(METRICS):incoming[key][i]+=sign*d[col]
  original=deepcopy(d);token=source_token(original);marker='[EXCEL-SOURCE:'+token+']'
  old=existing['inventory_movements'].get(item['id'])
  prior_rows=list(db.execute(text("SELECT * FROM inventory_movements WHERE observaciones LIKE :marker AND estado='VALIDO' ORDER BY id"),{'marker':'%'+marker+'%'}).mappings())
  if not prior_rows and old and same_record(old,original): prior_rows=[old]
  contributed=[sum((row[col] or Decimal(0) for row in prior_rows),Decimal(0)) for col in METRICS]
  for i,col in enumerate(METRICS):
   d[col]=max(Decimal(0),d[col]-contributed[i]) if policy[col]=='add' else Decimal(0)
  if not any(d[k]>0 for k in METRICS):
   if prior_rows:
    stored=prior_rows[0];item['id']=stored['id'];item['data']=dict(stored);output.append(item)
   continue
  d['observaciones']=(d.get('observaciones') or '')+'\n'+marker
  if any(policy[k]!='add' for k in METRICS) or any(contributed):
   d['observaciones']+='\n[Cantidades originales Excel: '+', '.join(f'{k}={original[k]}' for k in METRICS)+']'
  if old and not same_record(old,d):
   item['source_id']=item['id'];item['id']=stable_id('MOV-IMP',d);d['id']=item['id'];d['observaciones']+='\n[Movimiento Excel: '+item['source_id']+']'
  stored=db.execute(text('SELECT * FROM inventory_movements WHERE id=:id'),{'id':item['id']}).mappings().first() if item['id'] not in existing['inventory_movements'] else old
  is_new=stored is None
  output.append(item)
  if is_new and d['estado']=='VALIDO':
   for warehouse,sign in ((d['bodega_origen_id'],-1),(d['bodega_destino_id'],1)):
    if warehouse:
     key=(product,warehouse,d['id_palet_mixto'] or '')
     for i,col in enumerate(METRICS):delta[key][i]+=sign*d[col]
 for key,target in sorted(incoming.items()):
  policy=policies.get(key[0],{k:'add' for k in METRICS});current=before.get(key,[Decimal(0)]*3)
  after=[a+b for a,b in zip(current,delta[key])]
  differences=[target[i]-after[i] if policy[col]=='replace' else Decimal(0) for i,col in enumerate(METRICS)]
  for sign,kind in ((1,'AJUSTE ENTRADA'),(-1,'AJUSTE SALIDA')):
   amounts=[max(Decimal(0),sign*d) for d in differences]
   if not any(amounts):continue
   # Stable for this preview, unique for a new, explicitly confirmed reconciliation.
   identity=dict(seed=plan['seed'],product=key[0],warehouse=key[1],mixed=key[2],kind=kind,amounts=amounts)
   mid=stable_id('AJ-IMP',identity)
   now=datetime.fromisoformat(plan['import_at'])
   d=dict(id=mid,fecha=now.date(),hora=now.time().replace(tzinfo=None),folio_operacion=operation[key],tipo_movimiento=kind,bodega_origen_id=key[1] if sign<0 else None,bodega_destino_id=key[1] if sign>0 else None,folio_producto=key[0],id_palet_mixto=key[2] or None,palets=amounts[0],piezas=amounts[1],peso_mt=amounts[2],responsable='ADMIN · importación Excel',estado='VALIDO',created_at=now,observaciones='Conciliación de inventario con Excel. Se conserva el historial. SHA256: '+plan['sha256']+'\nAntes: '+str(current)+'; saldo Excel: '+str(target)+'; decisiones: '+str(policy))
   output.append(dict(sheet='AJUSTES DE IMPORTACIÓN',row=0,table='inventory_movements',id=mid,data=d))
 return output,incoming,before
