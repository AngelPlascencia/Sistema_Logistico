"""Read the legacy inventory ledger without running VBA or evaluating formulas."""
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from io import BytesIO
import json
from uuid import uuid4
import unicodedata
from zipfile import ZipFile, BadZipFile
from zoneinfo import ZoneInfo

from openpyxl import load_workbook
from sqlalchemy import MetaData, Table, select, text

MAX_BYTES = 40 * 1024 * 1024
MAX_ROWS = 10000
LOCAL_TIME = ZoneInfo('America/Mexico_City')
# Sheet, header row, database table and ordered legacy column names.
SPECS = [
 ('PRODUCTOS',5,'products',['FOLIO PRODUCTO','PRODUCTO ES','PRODUCT EN','TIPO','ID PALET MIXTO','PIEZAS / PALET','PESO MT / PALET','ACTIVO','UNIDAD','OBSERVACIONES']),
 ('BODEGAS',5,'warehouses',['ID BODEGA','NOMBRE','TIPO','ACTIVO','OBSERVACIONES']),
 ('OPERACIONES',5,'operations',['FOLIO OPERACIÓN','BUQUE / VIAJE','FECHA INICIO','FECHA CIERRE','RESPONSABLE','ESTADO','TERMINAL / MUELLE','OBSERVACIONES']),
 ('MOVIMIENTOS',4,'inventory_movements',['ID MOVIMIENTO','FECHA','HORA','FOLIO OPERACIÓN','TIPO MOVIMIENTO','BODEGA ORIGEN','BODEGA DESTINO','FOLIO PRODUCTO','ID PALET MIXTO','PALETS','PIEZAS','PESO MT','RESPONSABLE','OBSERVACIONES','ESTADO','TIMESTAMP','USUARIO']),
 ('DETALLE_MIXTOS',4,'mixed_pallet_details',['ID DETALLE','FOLIO OPERACIÓN','FOLIO PRODUCTO PADRE','ID PALET MIXTO','FOLIO COMPONENTE','DESCRIPCIÓN COMPONENTE','PIEZAS','PESO MT','RESPONSABLE','TIMESTAMP','ACTIVO','OBSERVACIONES']),
]
ORDER = ['products','warehouses','operations','mixed_pallets','mixed_pallet_details','inventory_movements']

def norm(value):
 return ''.join(c for c in unicodedata.normalize('NFD',str(value or '').strip().upper()) if not unicodedata.combining(c))

def string(value, required=False, limit=2000):
 if isinstance(value,str) and value.startswith('='): raise ValueError('Hay una fórmula en un dato base; reemplázala por su valor antes de importar.')
 result = str(value).strip() if value is not None else ''
 if required and not result: raise ValueError('Falta un dato obligatorio.')
 if len(result)>limit: raise ValueError(f'Un valor supera {limit} caracteres.')
 return result or None

def number(value, optional=False):
 if value in (None,''): return None if optional else Decimal(0)
 try: result=Decimal(str(value))
 except (InvalidOperation,ValueError): raise ValueError('Cantidad o peso inválido.')
 if not result.is_finite() or result<0 or result>Decimal('1000000000'): raise ValueError('Las cantidades deben ser finitas, positivas o cero y menores a 1 000 000 000.')
 return result

def flag(value):
 if norm(value) not in ('SI','NO','TRUE','FALSE','1','0'): raise ValueError('ACTIVO debe indicar SI o NO.')
 return norm(value) in ('SI','TRUE','1')

def day(value, required=False):
 if value in (None,''):
  if required: raise ValueError('Falta la fecha del movimiento.')
  return None
 if isinstance(value,datetime): return value.date()
 if isinstance(value,date): return value
 for fmt in ('%Y-%m-%d','%d/%m/%Y'):
  try: return datetime.strptime(str(value),fmt).date()
  except ValueError: pass
 raise ValueError('Fecha inválida. Usa una fecha de Excel, AAAA-MM-DD o DD/MM/AAAA.')

def clock(value):
 if value in (None,''): return time(0)
 if isinstance(value,datetime): return value.time().replace(tzinfo=None)
 if isinstance(value,time): return value.replace(tzinfo=None)
 if isinstance(value,(int,float)) and 0<=value<1: return (datetime(2000,1,1)+timedelta(seconds=round(value*86400))).time()
 try: return time.fromisoformat(str(value))
 except ValueError: raise ValueError('Hora inválida.')

def stamp(value, fallback):
 if value in (None,''): return fallback.replace(tzinfo=LOCAL_TIME)
 try: result=value if isinstance(value,datetime) else datetime.fromisoformat(str(value))
 except ValueError: raise ValueError('TIMESTAMP inválido.')
 return result if result.tzinfo else result.replace(tzinfo=LOCAL_TIME)

def parse_excel(content):
 if len(content)>MAX_BYTES: raise ValueError('El límite del Excel es 40 MB.')
 try:
  with ZipFile(BytesIO(content)) as archive:
   xml=[i for i in archive.infolist() if i.filename.endswith(('.xml','.rels'))]
   if len(archive.infolist())>5000 or sum(i.file_size for i in xml)>50*1024*1024: raise ValueError('El libro supera el límite de contenido XML (50 MB).')
  book=load_workbook(BytesIO(content),read_only=True,data_only=False,keep_links=False,keep_vba=False)
 except (BadZipFile,KeyError,OSError): raise ValueError('Archivo Excel inválido o dañado.')
 records=[]; errors=[]; warnings=[]; skipped=0
 try:
  for sheet,header,table,columns in SPECS:
   if sheet not in book.sheetnames:
    if sheet=='DETALLE_MIXTOS': continue
    raise ValueError(f'Falta la hoja {sheet}. Usa el formato de inventario compatible.')
   ws=book[sheet]
   if ws.max_row and ws.max_row>MAX_ROWS+header: raise ValueError(f'{sheet}: máximo {MAX_ROWS} filas por hoja.')
   headings=next(ws.iter_rows(min_row=header,max_row=header,max_col=len(columns),values_only=True))
   if [norm(x) for x in headings]!=[norm(x) for x in columns]: raise ValueError(f'{sheet}: los encabezados de la fila {header} no corresponden al formato esperado.')
   dimension_columns={}
   if table=='products':
    extra=next(ws.iter_rows(min_row=header,max_row=header,max_col=30,values_only=True))
    for index,label in enumerate(extra[len(columns):],len(columns)):
     label=''.join(c for c in norm(label) if c.isalnum())
     if label in ('LARGO','LARGOM','ANCHO','ANCHOM','ALTO','ALTOM'):
      dimension_columns[index]={'LARGO':'largo_m','ANCHO':'ancho_m','ALTO':'alto_m'}[label.removesuffix('M')]
   seen=set()
   for rownum,values in enumerate(ws.iter_rows(min_row=header+1,max_row=min(ws.max_row or MAX_ROWS,MAX_ROWS+header),max_col=30 if table=='products' else len(columns),values_only=True),header+1):
    if not any(v is not None for v in values[:len(columns)]): continue
    # Formula bridge rows are not physical inventory or importable history.
    if table=='inventory_movements' and (str(values[0] or '').startswith('SYS-SHARED-') or norm(values[14])=='SISTEMA'):
     skipped+=1;continue
    if values[0] in (None,''):
     # Ignore formatted empty rows and reject partially captured base records.
     errors.append(f'{sheet}, fila {rownum}: falta el identificador.');continue
    try:
     for value in values[:len(columns)]: string(value)
     key=string(values[0],True,120)
     if key in seen: raise ValueError(f'Identificador repetido en el libro: {key}.')
     seen.add(key)
     v=values
     if table=='products':
      kind=norm(v[3]); kind=kind or 'REGULAR'
      if kind not in ('REGULAR','MIXTO'): raise ValueError('TIPO de producto inválido.')
      data=dict(code=key,name_es=string(v[1],True,180),name_en=string(v[2],limit=180),product_type=kind,id_palet_mixto_default=string(v[4]) if kind=='MIXTO' else None,piezas_por_palet=number(v[5],True),peso_mt_por_palet=number(v[6],True),active=flag(v[7]),unidad=string(v[8]) or 'PIEZAS',observaciones=string(v[9]))
      for index,field in dimension_columns.items():
       if values[index] not in (None,''):
        value=number(values[index])
        if value<=0: raise ValueError('Las dimensiones del palet deben ser mayores a cero, en metros.')
        data[field]=value
     elif table=='warehouses':
      kind=norm(v[2]);kind='BUQUE' if kind=='BODEGA BUQUE' else kind
      if kind not in ('ALMACEN','BUQUE'): raise ValueError('TIPO de bodega inválido.')
      data=dict(code=key,name=string(v[1],True,180),type=kind,active=flag(v[3]),observaciones=string(v[4]))
     elif table=='operations':
      state=norm(v[5])
      if state not in ('ACTIVA','CERRADA'): raise ValueError('ESTADO de operación inválido.')
      data=dict(code=key,buque_viaje=string(v[1],True,180),fecha_inicio=day(v[2]),fecha_cierre=day(v[3]),responsable=string(v[4]),estado=state,terminal_muelle=string(v[6]),observaciones=string(v[7]))
      if data['fecha_inicio'] and data['fecha_cierre'] and data['fecha_cierre']<data['fecha_inicio']: raise ValueError('La fecha de cierre es anterior al inicio.')
     elif table=='inventory_movements':
      state=norm(v[14]); fecha=day(v[1],True);hora=clock(v[2])
      if state not in ('VALIDO','ANULADO'): raise ValueError('ESTADO debe ser VALIDO o ANULADO.')
      data=dict(id=key,fecha=fecha,hora=hora,folio_operacion=string(v[3],True,120),tipo_movimiento=norm(v[4]),bodega_origen_id=string(v[5]),bodega_destino_id=string(v[6]),folio_producto=string(v[7],True,120),id_palet_mixto=string(v[8]),palets=number(v[9]),piezas=number(v[10]),peso_mt=number(v[11]),responsable=string(v[12]),observaciones=string(v[13]),estado=state,created_at=stamp(v[15],datetime.combine(fecha,hora)))
      original=string(v[16]);data['observaciones']=((data['observaciones']+'\n') if data['observaciones'] else '')+'[Importado de Excel'+('; usuario original: '+original if original else '')+']'
      if not any(data[k]>0 for k in ('palets','piezas','peso_mt')): raise ValueError('El movimiento no tiene cantidades mayores a cero.')
     else:
      data=dict(id=key,folio_operacion=string(v[1],True,120),parent_product_code=string(v[2],True,120),id_palet_mixto=string(v[3],True,120),componente_code=string(v[4],True,120),descripcion_componente=string(v[5]),piezas=number(v[6]),peso_mt=number(v[7]),responsable=string(v[8]),active=flag(v[10]),observaciones=string(v[11]))
      if v[9]: data['created_at']=stamp(v[9],datetime(2000,1,1))
     records.append(dict(sheet=sheet,row=rownum,table=table,id=key,data=data))
    except (ValueError,TypeError,IndexError) as error: errors.append(f'{sheet}, fila {rownum}: {error}')
  # Physical mixed pallets are inferred only from actual movement/detail rows, never a form.
  mixed={}
  for item in list(records):
   d=item['data'];mid=d.get('id_palet_mixto')
   if not mid: continue
   parent=d.get('parent_product_code',d.get('folio_producto'));op=d['folio_operacion']
   value=dict(id=mid,parent_product_code=parent,operation_code=op)
   if mid in mixed and mixed[mid]['data']!=value: errors.append(f'Palet mixto {mid}: producto padre u operación incompatibles.')
   elif mid not in mixed: mixed[mid]=dict(sheet=item['sheet'],row=item['row'],table='mixed_pallets',id=mid,data=value)
  records.extend(mixed.values())
  warnings.append('Se recalculan inventarios desde MOVIMIENTOS. No se importan formularios, reportes, macros ni fórmulas.')
  if skipped: warnings.append(f'Se excluyeron {skipped} filas calculadas SYS-SHARED/SISTEMA para evitar duplicar stock.')
  warnings.append('No se crean usuarios ni contraseñas del Excel. El ADMIN que confirma queda como autor de la importación; el usuario original se conserva en las observaciones del movimiento.')
  return dict(records=records,errors=errors,warnings=warnings,skipped_system=skipped,sha256=sha256(content).hexdigest(),seed=uuid4().hex,import_at=datetime.now(LOCAL_TIME).isoformat())
 finally: book.close()

def canonical(value):
 if isinstance(value,Decimal): return format(value.normalize(),'f')
 if isinstance(value,(datetime,date,time)): return value.isoformat()
 if isinstance(value,dict): return {k:canonical(v) for k,v in value.items()}
 if isinstance(value,(list,tuple)): return [canonical(v) for v in value]
 return value

def fingerprint(value):
 return sha256(json.dumps(canonical(value),sort_keys=True,ensure_ascii=False).encode()).hexdigest()

def inspect_plan(plan,db,choices=None):
 metadata=MetaData();tables={name:Table(name,metadata,autoload_with=db.connection()) for name in ORDER}
 existing={name:{str(r['id' if name in ('inventory_movements','mixed_pallets','mixed_pallet_details') else 'code']):dict(r) for r in db.execute(select(t)).mappings()} for name,t in tables.items() if name!='inventory_movements'}
 ids=[r['id'] for r in plan['records'] if r['table']=='inventory_movements']
 existing['inventory_movements']={r['id']:dict(r) for r in db.execute(select(tables['inventory_movements']).where(tables['inventory_movements'].c.id.in_(ids))).mappings()} if ids else {}
 from .excel_resolution import resolve_products, project_quantities
 records,cards,policies,updates,resolution_errors,pending=resolve_products(plan,existing,choices or {})
 records,incoming_stock,current_stock=project_quantities(records,policies,existing,db,plan)
 transformed_ids=[r['id'] for r in records if r['table']=='inventory_movements']
 if transformed_ids:
  existing['inventory_movements'].update({r['id']:dict(r) for r in db.execute(select(tables['inventory_movements']).where(tables['inventory_movements'].c.id.in_(transformed_ids))).mappings()})
 merged={name:dict(rows) for name,rows in existing.items()}; actions=[];errors=list(plan['errors'])+resolution_errors;counts={name:{'new':0,'existing':0,'conflict':0,'updated':0} for name in ORDER}
 for item in sorted(records,key=lambda r:ORDER.index(r['table'])):
  name=item['table'];data=item['data'];old=existing[name].get(item['id']);action='new'
  if old:
   changed=[key for key,value in data.items() if not equivalent(old.get(key),value)]
   action='updated' if name=='products' and updates.get(item['id']) else 'conflict' if changed else 'existing'
   if changed and action=='conflict': errors.append(f"{item['sheet']}, fila {item['row']}: {item['id']} ya existe con datos distintos ({', '.join(changed)}). No se sobrescribe.")
  counts[name][action]+=1
  if not old or action=='updated': merged[name][item['id']]=data
  actions.append({**item,'action':action})
 movement_types={r['code']:dict(r) for r in db.execute(text('SELECT * FROM inventory_movement_types')).mappings()}
 for item in actions:
  d=item['data'];name=item['table'];message=None
  def has(table,key): return bool(key) and key in merged[table]
  if name=='mixed_pallets':
   if not has('products',d['parent_product_code']) or not has('operations',d['operation_code']): message='El palet mixto referencia producto u operación inexistente.'
   elif merged['products'][d['parent_product_code']]['product_type']!='MIXTO': message='El producto padre del palet no es MIXTO.'
  elif name=='mixed_pallet_details':
   if not has('products',d['componente_code']) or not has('mixed_pallets',d['id_palet_mixto']): message='Componente o palet mixto inexistente.'
  elif name=='inventory_movements':
   kind=movement_types.get(d['tipo_movimiento']);origin=d['bodega_origen_id'];dest=d['bodega_destino_id'];product=merged['products'].get(d['folio_producto'])
   if not kind: message='Tipo de movimiento desconocido.'
   elif not has('operations',d['folio_operacion']) or not product: message='Producto u operación inexistente.'
   elif origin==dest and origin: message='Origen y destino no pueden ser iguales.'
   elif bool(origin)!=bool(kind['requires_origin']) or bool(dest)!=bool(kind['requires_destination']): message='Origen/destino incompatibles con el tipo de movimiento.'
   elif any(code and not has('warehouses',code) for code in (origin,dest)): message='Bodega inexistente.'
   elif d['tipo_movimiento']=='RECEPCION BODEGA' and merged['warehouses'][dest]['type']!='ALMACEN': message='La recepción requiere un almacén como destino.'
   elif d['tipo_movimiento']=='CARGA A BUQUE' and (merged['warehouses'][origin]['type']!='ALMACEN' or merged['warehouses'][dest]['type']!='BUQUE'): message='La carga requiere almacén de origen y buque de destino.'
   elif d['tipo_movimiento']=='DEVOLUCION BUQUE' and (merged['warehouses'][origin]['type']!='BUQUE' or merged['warehouses'][dest]['type']!='ALMACEN'): message='La devolución requiere buque de origen y almacén de destino.'
   elif d['tipo_movimiento']=='TRANSFERENCIA BODEGA' and any(merged['warehouses'][code]['type']!='ALMACEN' for code in (origin,dest)): message='La transferencia requiere dos almacenes.'
   elif product['product_type']=='MIXTO' and d['palets']>1: message='Cada identificador mixto representa un palet físico; no puede mover más de un palet.'
   elif product['product_type']=='MIXTO' and not has('mixed_pallets',d['id_palet_mixto']): message='Falta el identificador físico del palet mixto.'
   elif product['product_type']!='MIXTO' and d['id_palet_mixto']: message='Un producto regular no admite identificador de palet mixto.'
  if message: errors.append(f"{item['sheet']}, fila {item['row']}: {message}")
 # The existing ledger is the sole stock source, including previously imported records.
 before={};delta=defaultdict(lambda:[Decimal(0),Decimal(0),Decimal(0)])
 for item in actions:
  d=item['data']
  if item['table']!='inventory_movements' or item['action']!='new' or d['estado']!='VALIDO': continue
  for code,sign in ((d['bodega_origen_id'],-1),(d['bodega_destino_id'],1)):
   if code:
    key=(d['folio_producto'],code,d['id_palet_mixto'] or '')
    for i,col in enumerate(('palets','piezas','peso_mt')): delta[key][i]+=sign*d[col]
 for row in db.execute(text('SELECT producto_id,bodega_id,COALESCE(id_palet_mixto,\'\') AS mixto,SUM(stock_palets) AS stock_palets,SUM(stock_piezas) AS stock_piezas,SUM(stock_peso_mt) AS stock_peso_mt FROM v_stock_disponible GROUP BY producto_id,bodega_id,COALESCE(id_palet_mixto,\'\')')).mappings():
  before[(row['producto_id'],row['bodega_id'],row['mixto'])]=[row[k] or Decimal(0) for k in ('stock_palets','stock_piezas','stock_peso_mt')]
 stock=[]
 for key in sorted(set(delta)|set(incoming_stock)):
  change=delta[key]
  prev=before.get(key,[Decimal(0)]*3);after=[a+b for a,b in zip(prev,change)]
  if any(v<0 for v in after): errors.append(f'Stock insuficiente en {key[1]} para {key[0]}: la importación dejaría cantidades negativas.')
  stock.append(dict(product=key[0],warehouse=key[1],mixed=key[2],before=prev,incoming=incoming_stock.get(key),after=after))
 preview=dict(counts=counts,errors=errors[:200],error_count=len(errors),warnings=plan['warnings'],skipped_system=plan['skipped_system'],rows=actions,stock=stock,sha256=plan['sha256'],products=cards,pending_decisions=pending)
 return preview,tables

def equivalent(left,right):
 if left is None or left=='': return right is None or right==''
 if isinstance(left,datetime) and isinstance(right,datetime):
  if left.tzinfo is None: left=left.replace(tzinfo=LOCAL_TIME)
  return left==right
 return left==right

def apply_plan(plan,db,username,expected,choices=None):
 preview,tables=inspect_plan(plan,db,choices)
 if fingerprint(preview)!=expected: raise ValueError('La base cambió desde la vista previa. Vuelve a analizar el Excel.')
 if preview['error_count']: raise ValueError('Corrige los errores antes de importar.')
 for name in ORDER:
  for item in preview['rows']:
   if item['table']!=name: continue
   if item['action']=='updated' and name=='products':
    from .excel_resolution import FIELDS
    changes={k:v for k,v in item['data'].items() if k in FIELDS}
    db.execute(tables[name].update().where(tables[name].c.code==item['id']).values(**changes))
    continue
   if item['action']!='new': continue
   values=dict(item['data'])
   if 'created_by' in tables[name].c: values['created_by']=username
   db.execute(tables[name].insert().values(**values))
 return dict(counts=preview['counts'],sha256=plan['sha256'])
