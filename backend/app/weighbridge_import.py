"""Read scale sheets into reviewed tickets; never write merchandise or stock."""
from copy import deepcopy
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
from io import BytesIO
import re
from uuid import UUID, uuid4, uuid5
from zipfile import ZipFile, BadZipFile
from openpyxl import load_workbook
from pydantic import ValidationError
from sqlalchemy import or_,and_
from fastapi import HTTPException
from .weighbridge import WeighCapture, missing_scale_fields
from .weighbridge_units import folio_key
from .models import WeighTicket, WeighTicketCancellation
from .access import profile

MAX_BYTES=12*1024*1024
HOUR_MODES=('auto','keep','repair12','daytime12')
HOUR_FIELDS=('hora_entrada','hora_salida')
FIELDS=['folio_bascula','fecha_entrada','hora_entrada','fecha_salida','hora_salida','placas','origen_destino','transportista','conductor','cliente_proveedor','producto','peso_bruto_kg','peso_tara_kg','peso_neto_kg','peso_remisiones_kg','observaciones']
COLUMNS={1:'folio_bascula',2:'fecha_entrada',3:'hora_entrada',4:'fecha_salida',5:'hora_salida',6:'placas',7:'origen_destino',8:'transportista',9:'conductor',10:'cliente_proveedor',11:'producto',12:'peso_bruto_kg',14:'peso_tara_kg',16:'peso_neto_kg',18:'peso_remisiones_kg',20:'observaciones'}
HEADERS=['Nº DE UNIDAD','FOLIO BASCULA','FECHA DE ENTRADA','HORA DE ENTRADA','FECHA DE SALIDA','HORA DE SALIDA','PLACAS','ORIGEN/DESTINO','TRANSPORTISTA','CONDUCTOR','CLIENTE/PROVEEDOR','PRODUCTO','PESO BRUTO','UNIDAD','PESO TARA','UNIDAD','PESO NETO','UNIDAD','PESO REMISIONES','UNIDAD','OBSERVACIONES (PLACAS CAJA)']

def normalized(value):
 from .excel_import import norm
 return re.sub(r'[^A-Z0-9]','',norm(value).replace('º','O').replace('°','O'))

def scale_header_matches(value,index):
 # Excel tables suffix duplicate labels; accept only the suffix for this column.
 if str(value or '').strip().startswith('='):return False
 aliases={0:('Nº DE UNIDAD','Nº UNIDAD','N° DE UNIDAD','N° UNIDAD','N DE UNIDAD','N UNIDAD','NO DE UNIDAD','NO UNIDAD','NUMERO DE UNIDAD'),15:('UNIDAD','UNIDAD2'),17:('UNIDAD','UNIDAD3'),19:('UNIDAD','UNIDAD4')}
 return normalized(value) in {normalized(label) for label in aliases.get(index,(HEADERS[index],))}

def raw_value(value):
 if isinstance(value,datetime):return value.date().isoformat()
 if isinstance(value,(date,time)):return value.isoformat()
 if isinstance(value,(int,float,Decimal)):return str(int(value)) if value==int(value) else str(value)
 return str(value or '').strip()

def parse_scale_excel(content):
 if len(content)>MAX_BYTES:raise ValueError('El Excel de báscula no puede superar 12 MB.')
 try:
  with ZipFile(BytesIO(content)) as z:
   if len(z.infolist())>3000 or sum(i.file_size for i in z.infolist() if i.filename.endswith(('.xml','.rels')))>25*1024*1024:raise ValueError('El contenido del libro es demasiado grande.')
  book=load_workbook(BytesIO(content),read_only=True,data_only=False,keep_links=False)
 except (BadZipFile,KeyError,OSError):raise ValueError('Archivo Excel inválido o dañado.')
 try:
  if 'INVENTARIO BASCULA' not in book.sheetnames:raise ValueError('Falta la hoja INVENTARIO BASCULA.')
  sheet=book['INVENTARIO BASCULA']
  if sheet.max_row and sheet.max_row>2000:raise ValueError('El formato de báscula admite hasta 2000 filas de hoja y 500 unidades por importación.')
  headers=next(sheet.iter_rows(min_row=3,max_row=3,max_col=21,values_only=True))
  for index,value in enumerate(headers):
   if not scale_header_matches(value,index):raise ValueError(f'Los encabezados de la fila 3 no corresponden al formato compatible: columna {chr(65+index)}, se esperaba «{HEADERS[index]}» y se encontró «{str(value or "Sin encabezado")[:100]}».')
  context={key:raw_value(sheet[address].value) for key,address in [('lugar','J1'),('ubicacion','O1'),('empresa','O2')]}
  if any(value.startswith('=') or len(value)>180 for value in context.values()):raise ValueError('Revisa el lugar, ubicación y empresa del encabezado.')
  rows=[]
  for rownum,cells in enumerate(sheet.iter_rows(min_row=4,max_col=21),4):
   values=tuple(c.value for c in cells)
   if normalized(values[0]) in ('TOTAL','TOTALES'):break
   if not any(v is not None for v in values):continue
   raw={field:raw_value(values[index]) for index,field in COLUMNS.items()}
   row_errors=[]
   for col in (13,15,17,19):
    if values[col] not in (None,'') and normalized(values[col]) not in ('KG','KGS'):row_errors.append('Los pesos deben estar expresados en KG.')
   explicit_hours=[key for col,key in COLUMNS.items() if key in HOUR_FIELDS and re.search(r'am/pm|a/p',str(cells[col].number_format or ''),re.I)]
   rows.append(dict(row=rownum,raw=raw,source_errors=row_errors,explicit_hours=explicit_hours))
   if len(rows)>500:raise ValueError('Máximo 500 unidades por importación.')
  if not rows:raise ValueError('El Excel no contiene unidades de báscula.')
  document_date=None;raw_date=sheet['J2'].value
  if isinstance(raw_date,(date,datetime)):document_date=raw_date.date() if isinstance(raw_date,datetime) else raw_date
  elif isinstance(raw_date,str):
   from .weighbridge_format import MONTHS
   text=re.sub(r'\s+',' ',raw_date.upper())
   match=re.search(r'(\d{1,2}) DE ([A-Z]+) DE (\d{4})',text)
   if match and match[2] in MONTHS:
    try:document_date=date(int(match[3]),MONTHS.index(match[2])+1,int(match[1]))
    except ValueError:pass
  return dict(seed=uuid4().hex,context=context,rows=rows,document_date=document_date.isoformat() if document_date else None)
 finally:book.close()

def interpret_hours(data,raw,hour_mode='keep',locked_hours=()):
 if hour_mode not in HOUR_MODES:raise ValueError('Elige una interpretación de horas válida.')
 if hour_mode=='auto':
  for mode in ('keep','repair12','daytime12'):
   candidate=deepcopy(data);warnings=interpret_hours(candidate,raw,mode,locked_hours)
   entry_day,exit_day=candidate.get('fecha_entrada'),candidate.get('fecha_salida')
   entry,exit=candidate.get('hora_entrada'),candidate.get('hora_salida')
   if not entry_day or not exit_day or exit_day>entry_day or exit_day==entry_day and (entry is None or exit is None or exit>=entry):
    data.update(candidate);return warnings
  raise ValueError('La salida es anterior a la entrada. Revisa las fechas y horas.')
 if hour_mode=='keep':return []
 locked=set(locked_hours)
 for key in HOUR_FIELDS:
  if re.search(r'[ap]\.?\s*m\.?\s*$',str(raw.get(key,'')),re.I):locked.add(key)
 if hour_mode=='daytime12':
  warnings=[]
  for key in HOUR_FIELDS:
   value=data.get(key)
   if value is not None and key not in locked and 1<=value.hour<=7:
    adjusted=value.replace(hour=value.hour+12);data[key]=adjusted
    label='entrada' if key=='hora_entrada' else 'salida'
    warnings.append(f'Hora de {label} ajustada: {value.isoformat()} → {adjusted.isoformat()} (jornada: 12–7 PM / 8–11 AM).')
  return warnings
 entry,exit=data.get('hora_entrada'),data.get('hora_salida')
 if entry is None or exit is None:return []
 def candidates(key,value):
  return {value,value.replace(hour=value.hour%12),value.replace(hour=value.hour%12+12)} if key not in locked and 1<=value.hour<=12 else {value}
 warnings=[]
 same_day=data.get('fecha_entrada')==data.get('fecha_salida') and data.get('fecha_salida') is not None
 if same_day and exit<entry and 'hora_salida' not in locked and 1<=exit.hour<12:
  adjusted=exit.replace(hour=exit.hour+12)
  if adjusted>=entry:
   data['hora_salida']=adjusted
   warnings.append(f'Hora de salida ajustada: {exit.isoformat()} → {adjusted.isoformat()} (12 h sin AM/PM).')
 # No date rollover or silent change of the entry hour. Show alternatives that remain unknown.
 combinations=[(a,b) for a in candidates('hora_entrada',entry) for b in candidates('hora_salida',exit) if not same_day or b>=a]
 if len(combinations)>1:
  warnings.append('AM/PM ambiguo: revisa entrada y salida. Se conservan las horas indicadas salvo el ajuste de salida señalado.')
 return warnings

def convert_fields(raw,hour_mode='keep',locked_hours=()):
 from .excel_import import day,clock
 data={};warnings=[]
 for key in FIELDS:
  value=raw.get(key,'')
  if isinstance(value,str) and value.startswith('='):raise ValueError(f'{key}: reemplaza la fórmula por un valor antes de importar.')
  if key in ('fecha_entrada','fecha_salida'):
   if isinstance(value,str) and value and not re.fullmatch(r'\d{4}-\d{2}-\d{2}',value):
    original=value;value=re.sub(r'[.\-]','/',value)
    if original!=value:warnings.append(f'{key}: se normalizó la fecha {original}.')
   data[key]=day(value,key=='fecha_entrada')
  elif key in ('hora_entrada','hora_salida'):
   if isinstance(value,str):
    explicit=re.fullmatch(r'\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?\s*',value,re.I)
    if explicit:
     h,m,sec,period=explicit.groups()
     if not 1<=int(h)<=12:raise ValueError('Hora de 12 horas inválida.')
     value=f'{int(h)%12+(12 if period.lower()=="p" else 0):02d}:{m}:{sec or "00"}'
    else:
     plain=re.fullmatch(r'\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*',value)
     if plain:value=f'{int(plain[1]):02d}:{plain[2]}:{plain[3] or "00"}'
   data[key]=clock(float(value) if isinstance(value,str) and re.fullmatch(r'0(?:\.\d+)?',value) else value) if value not in (None,'') else None
  elif key.startswith('peso_'):
   if value in (None,'','-','—','N/A'):data[key]=None
   else:
    try:data[key]=Decimal(str(value).replace(',',''))
    except InvalidOperation:raise ValueError(f'{key}: peso inválido.')
  else:data[key]=str(value or '').strip()
 warnings.extend(interpret_hours(data,raw,hour_mode,locked_hours))
 return data,warnings

def inspect_scale_plan(plan,db,user,operation=None,warehouse=None,policy='fill_empty',corrections=None,excluded=None,hour_mode='keep'):
 if hour_mode not in HOUR_MODES:raise ValueError('Formato de horas no válido.')
 if policy not in ('fill_empty','skip','replace'):raise ValueError('Elige conservar, completar o sobrescribir folios existentes.')
 if policy=='replace' and user.role not in ('ADMIN','SUPERVISOR'):raise ValueError('Solo ADMIN o SUPERVISOR puede sobrescribir datos existentes.')
 corrections=corrections or {};excluded=set(excluded or []);known={str(r['row']) for r in plan['rows']}
 if set(corrections)-known or excluded-{int(n) for n in known}:raise ValueError('Hay cambios para filas que no pertenecen al archivo.')
 assigned=profile(db,user)
 from calendar import monthrange
 months=set()
 for row in plan['rows']:
  raw={**row['raw'],**corrections.get(str(row['row']),{})}
  try:
   value=raw.get('fecha_entrada','');value=re.sub(r'[.\-]','/',value) if isinstance(value,str) and not re.fullmatch(r'\d{4}-\d{2}-\d{2}',value) else value
   from .excel_import import day
   parsed=day(value,True);months.add((parsed.year,parsed.month))
  except (ValueError,TypeError):pass
 conditions=[and_(WeighTicket.fecha>=date(y,m,1),WeighTicket.fecha<=date(y,m,monthrange(y,m)[1])) for y,m in months]
 existing=db.query(WeighTicket).filter(or_(*conditions),~db.query(WeighTicketCancellation).filter(WeighTicketCancellation.ticket_id==WeighTicket.id).exists()).all() if conditions else []
 keyed={}
 for ticket in existing:
  if ticket.data.get('folio_bascula'):keyed.setdefault((ticket.fecha.year,ticket.fecha.month,folio_key(ticket.data['folio_bascula'])),[]).append(ticket)
 rows=[];seen=set();counts=dict(new=0,fill=0,existing=0,excluded=0,invalid=0);stamp=[]
 for source in plan['rows']:
  number=source['row'];raw=deepcopy(source['raw']);edits=corrections.get(str(number),{})
  if set(edits)-set(FIELDS):raise ValueError('Solo se pueden corregir campos de báscula del archivo.')
  raw.update(edits)
  result=dict(row=number,raw=raw,action='invalid',errors=[],warnings=[],missing=[],changes={},id=None,revision=0,data=None,number=None,hours={})
  if number in excluded:result['action']='excluded';counts['excluded']+=1;rows.append(result);continue
  try:
   identity,_=convert_fields({k:raw.get(k,'') for k in ('folio_bascula','fecha_entrada')})
   folio=identity['folio_bascula'];entry=identity['fecha_entrada']
   if not folio:raise ValueError('Falta el folio de báscula para identificar la unidad sin duplicarla.')
   key=(entry.year,entry.month,folio_key(folio))
   if key in seen:raise ValueError('El folio está repetido en el mismo mes dentro del archivo.')
   seen.add(key);matches=keyed.get(key,[])
   if len(matches)>1:raise ValueError('Hay varias unidades activas con ese folio. Revisa el registro con ADMIN.')
   if matches:
    ticket=matches[0]
    if assigned and (ticket.data.get('operacion')!=operation or ticket.created_by!=user.username) or user.role=='OPERADOR' and ticket.created_by!=user.username:raise ValueError('Ese folio ya existe fuera de tus capturas. Solicita su revisión a ADMIN.')
    result.update(id=ticket.id,revision=ticket.revision,action='existing')
    saved=WeighCapture.model_validate(ticket.data).model_dump(mode='json');capture=WeighCapture.model_validate(saved)
    if policy=='fill_empty':
     needs_weights=any(saved.get(k) is None and raw.get(k) not in (None,'','-','—','N/A') for k in FIELDS if k.startswith('peso_'))
     if source['source_errors'] and needs_weights:raise ValueError(' '.join(source['source_errors']))
     effective={k:saved[k] if saved.get(k) not in (None,'') else raw.get(k,'') for k in FIELDS}
     locked=set(source.get('explicit_hours',[]))|set(edits)|{k for k in HOUR_FIELDS if saved.get(k) not in (None,'')}
     incoming,warnings=convert_fields(effective,hour_mode,locked);result['hours']={k:raw_value(incoming.get(k)) for k in HOUR_FIELDS};result['warnings']=warnings;merged=deepcopy(saved)
     incoming.update({**plan['context'],'bodega':warehouse,'operacion':operation})
     for field in FIELDS+['lugar','ubicacion','empresa','operacion','bodega']:
      if saved.get(field) in (None,'') and incoming.get(field) not in (None,''):merged[field]=incoming[field];result['changes'][field]=raw_value(incoming[field])
      elif field in FIELDS and saved.get(field) not in (None,'') and raw.get(field) not in (None,'') and raw_value(saved[field])!=raw_value(raw[field]):result['warnings'].append(f'{field}: se conserva el dato existente.')
     capture=WeighCapture.model_validate(merged)
     if result['changes']:result['action']='fill'
    if policy=='replace':
     if source['source_errors']:raise ValueError(' '.join(source['source_errors']))
     incoming,warnings=convert_fields(raw,hour_mode,set(source.get('explicit_hours',[]))|set(edits));merged=deepcopy(saved)
     for field in FIELDS:
      candidate=raw_value(incoming.get(field));previous=raw_value(saved.get(field))
      if candidate!=previous:merged[field]=incoming.get(field);result['changes'][field]=candidate
     if saved.get('recepciones_ids') and merged.get('fecha_entrada')!=saved.get('fecha_entrada') and raw_value(merged.get('fecha_entrada'))!=raw_value(saved.get('fecha_entrada')):raise ValueError('Conserva la fecha de entrada mientras existan recepciones vinculadas.')
     capture=WeighCapture.model_validate(merged);result['warnings']=warnings
     if result['changes']:result['action']='fill'
    stamp.append(dict(id=ticket.id,revision=ticket.revision,data=ticket.data))
   else:
    if source['source_errors']:raise ValueError(' '.join(source['source_errors']))
    data,warnings=convert_fields(raw,hour_mode,set(source.get('explicit_hours',[]))|set(edits));result['warnings']=warnings;result['hours']={k:raw_value(data.get(k)) for k in HOUR_FIELDS}
    capture=WeighCapture(**data,**plan['context'],bodega=warehouse,operacion=operation)
    result.update(id=str(uuid5(UUID(plan['seed']),str(number))),action='new')
   result['hours']={k:raw_value(getattr(capture,k)) for k in HOUR_FIELDS};result['data']=capture.model_dump(mode='json');result['missing']=missing_scale_fields(capture);counts[result['action']]+=1
  except (ValueError,ValidationError,HTTPException) as error:
   if isinstance(error,ValidationError):result['errors']=[(str(e['loc'][0])+': ' if e['loc'] else '')+e['msg'].removeprefix('Value error, ') for e in error.errors(include_url=False,include_input=False)]
   elif isinstance(error,HTTPException):result['errors']=[str(error.detail)]
   else:result['errors']=[str(error)]
   result['action']='invalid';counts['invalid']+=1
  rows.append(result)
 # Same monthly numbering rule as normal capture, including units outside this import.
 numbered={t.id:(t.fecha,dict(t.data)) for t in existing}
 for row in rows:
  if row['data'] and row['action'] in ('new','fill'):numbered[row['id']]=(date.fromisoformat(row['data']['fecha_entrada']),row['data'])
 months={(d.year,d.month) for d,_ in numbered.values()};numbers={}
 for year,month in months:
  tickets=[(key,d,data) for key,(d,data) in numbered.items() if (d.year,d.month)==(year,month)]
  tickets.sort(key=lambda x:(not bool(x[2].get('folio_bascula')),folio_key(x[2].get('folio_bascula','')),x[1],x[2].get('hora_entrada') or '',x[0]))
  numbers.update({key:i+1 for i,(key,_,_) in enumerate(tickets)})
 for row in rows:row['number']=numbers.get(row['id'])
 return dict(rows=rows,counts=counts,context=plan['context'],policy=policy,hour_mode=hour_mode,operation=operation,warehouse=warehouse,document_date=plan.get('document_date'),_existing=stamp)
