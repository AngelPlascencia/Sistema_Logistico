"""Reviewed, scoped Excel import into weigh tickets; stock is never written here."""
from dataclasses import dataclass,field
from typing import Literal
from threading import RLock
from time import monotonic
from fastapi import APIRouter,Depends,HTTPException,Request,Response
from pydantic import BaseModel,Field,ConfigDict
from sqlalchemy import text
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
from ..database import get_db,MAINTENANCE_LOCK
from ..security import require_roles
from ..access import require_scope
from ..models import SystemRuntimeState,WeighTicket,WeighTicketRevision,Warehouse,Operation
from ..weighbridge import WeighCapture
from ..weighbridge_import import parse_scale_excel,inspect_scale_plan,MAX_BYTES,FIELDS,normalized
from ..excel_import import fingerprint
from ..routers.bascula import validate_links
from ..unit_reception import guard_merchandise_edit
from ..weighbridge_units import lock_months,validate_folio

router=APIRouter(prefix='/bascula/importaciones/excel',tags=['Importar báscula'])
writer=require_roles('ADMIN','SUPERVISOR','OPERADOR')
@dataclass
class Stage:
 owner:str
 epoch:str
 plan:dict
 operation:str|None
 warehouse:str|None
 policy:str
 signature:str
 expires:float
 revision:int=0
 corrections:dict=field(default_factory=dict)
 excluded:list=field(default_factory=list)
 hour_mode:str='auto'
 busy:bool=False

stages={};guard=RLock()
def cleanup():
 for key,item in list(stages.items()):
  if not item.busy and item.expires<monotonic():del stages[key]
def epoch(db):
 row=db.get(SystemRuntimeState,1);return row.auth_epoch if row else '0'
def context(db,user,operation,warehouse):
 require_scope(db,user,operation,'bascula')
 for model,value,label in ((Warehouse,warehouse,'Ubicación'),(Operation,operation,'Operación')):
  if value and not db.get(model,value):raise HTTPException(422,f'{label} inexistente.')
def response_preview(preview,key,item):
 return {**{k:v for k,v in preview.items() if not k.startswith('_')},'id':key,'revision':item.revision,'expires_in':900}
def get_stage(key,user):
 cleanup();item=stages.get(key)
 if not item or item.owner!=user.username:raise HTTPException(404,'La vista previa venció. Selecciona el Excel otra vez.')
 if item.busy:raise HTTPException(409,'La importación se está procesando.')
 return item

@router.post('/analizar')
async def analyze(request:Request,response:Response,operation:str|None=None,warehouse:str|None=None,policy:str='fill_empty',hour_mode:Literal['auto','keep','repair12','daytime12']='auto',db:Session=Depends(get_db),user=Depends(writer)):
 response.headers['Cache-Control']='no-store';context(db,user,operation,warehouse)
 if not request.query_params.get('nombre','').lower().endswith('.xlsx'):raise HTTPException(422,'Selecciona un archivo .xlsx de inventario de báscula.')
 length=request.headers.get('content-length')
 if length and (not length.isdigit() or int(length)>MAX_BYTES):raise HTTPException(413,'Máximo 12 MB por archivo de báscula.')
 content=bytearray()
 async for chunk in request.stream():
  content.extend(chunk)
  if len(content)>MAX_BYTES:raise HTTPException(413,'Máximo 12 MB por archivo de báscula.')
 try:plan=await run_in_threadpool(parse_scale_excel,bytes(content))
 except ValueError as error:raise HTTPException(422,str(error))
 except Exception:raise HTTPException(422,'El libro está dañado o no es un Excel compatible.')
 if not warehouse and plan['context']['ubicacion']:
  options=db.query(Warehouse).filter(Warehouse.active==True).all();matches=[w for w in options if normalized(w.name)==normalized(plan['context']['ubicacion'])]
  if len(matches)==1:warehouse=matches[0].code
 try:preview=inspect_scale_plan(plan,db,user,operation,warehouse,policy,hour_mode=hour_mode)
 except ValueError as error:raise HTTPException(422,str(error))
 with guard:
  cleanup()
  for key,item in list(stages.items()):
   if item.owner==user.username and not item.busy:del stages[key]
  if len(stages)>=6:raise HTTPException(429,'Hay importaciones pendientes. Espera unos minutos.')
  key=plan['seed'];item=Stage(user.username,epoch(db),plan,operation,warehouse,policy,fingerprint(preview),monotonic()+900,hour_mode=hour_mode);stages[key]=item
 return response_preview(preview,key,item)

class ResolveRequest(BaseModel):
 model_config=ConfigDict(extra='forbid')
 id:str=Field(pattern=r'^[0-9a-f]{32}$')
 revision:int=Field(ge=0)
 corrections:dict[str,dict[str,str|None]]=Field(default_factory=dict,max_length=500)
 excluded:list[int]=Field(default_factory=list,max_length=500)
 hour_mode:Literal['auto','keep','repair12','daytime12']|None=None

@router.post('/resolver')
def resolve(body:ResolveRequest,response:Response,db:Session=Depends(get_db),user=Depends(writer)):
 response.headers['Cache-Control']='no-store'
 with guard:
  item=get_stage(body.id,user)
  if item.revision!=body.revision:raise HTTPException(409,'La vista previa cambió. Analiza el archivo de nuevo.')
  item.busy=True
 try:
  context(db,user,item.operation,item.warehouse)
  if item.epoch!=epoch(db):raise HTTPException(409,'La base fue restaurada. Analiza el archivo de nuevo.')
  if any(set(values)-set(FIELDS) or any(v is not None and len(v)>2000 for v in values.values()) for values in body.corrections.values()):raise ValueError('Hay campos o valores de corrección inválidos.')
  hour_mode=body.hour_mode if body.hour_mode is not None else item.hour_mode
  preview=inspect_scale_plan(item.plan,db,user,item.operation,item.warehouse,item.policy,body.corrections,body.excluded,hour_mode)
  with guard:item.hour_mode=hour_mode;item.corrections=body.corrections;item.excluded=body.excluded;item.signature=fingerprint(preview);item.revision+=1;item.expires=monotonic()+900
  return response_preview(preview,body.id,item)
 except ValueError as error:raise HTTPException(422,str(error))
 finally:
  with guard:item.busy=False

class Confirmation(BaseModel):
 model_config=ConfigDict(extra='forbid')
 id:str=Field(pattern=r'^[0-9a-f]{32}$')
 revision:int=Field(ge=0)
 confirmation:str

@router.post('/confirmar')
def confirm(body:Confirmation,response:Response,db:Session=Depends(get_db),user=Depends(writer)):
 response.headers['Cache-Control']='no-store'
 if body.confirmation!='IMPORTAR':raise HTTPException(400,'Escribe IMPORTAR para confirmar.')
 with guard:
  item=get_stage(body.id,user)
  if item.revision!=body.revision:raise HTTPException(409,'Revisa la versión actual de la vista previa.')
  item.busy=True
 try:
  if not db.execute(text('SELECT pg_try_advisory_xact_lock(:key)'),{'key':MAINTENANCE_LOCK}).scalar_one():raise HTTPException(409,'Hay operaciones en curso. Espera y vuelve a confirmar.')
  db.refresh(user)
  if not user.active or user.role not in ('ADMIN','SUPERVISOR','OPERADOR'):raise HTTPException(403,'Tu acceso cambió. Inicia sesión otra vez.')
  context(db,user,item.operation,item.warehouse)
  if item.epoch!=epoch(db):raise HTTPException(409,'La base fue restaurada. Analiza el archivo de nuevo.')
  preview=inspect_scale_plan(item.plan,db,user,item.operation,item.warehouse,item.policy,item.corrections,item.excluded,item.hour_mode)
  if fingerprint(preview)!=item.signature:raise HTTPException(409,'Los datos cambiaron desde la vista previa. Revisa el archivo otra vez.')
  if preview['counts']['invalid']:raise HTTPException(422,'Corrige o excluye las filas con errores antes de importar.')
  captures=[WeighCapture.model_validate(r['data']) for r in preview['rows'] if r['action'] in ('new','fill')]
  lock_months(db,[c.fecha_entrada for c in captures])
  for row in preview['rows']:
   if row['action'] not in ('new','fill'):continue
   data=WeighCapture.model_validate(row['data']);validate_links(data,db,fill_defaults=False);validate_folio(db,data,row['id'])
   if row['action']=='new':
    ticket=WeighTicket(id=row['id'],fecha=data.fecha_entrada,data={**data.model_dump(mode='json'),'numero_unidad':1},revision=1,created_by=user.username,updated_by=user.username);db.add(ticket)
   else:
    ticket=db.query(WeighTicket).filter(WeighTicket.id==row['id']).with_for_update().one()
    guard_merchandise_edit(db,ticket,data)
    ticket.fecha=data.fecha_entrada;ticket.data={**data.model_dump(mode='json'),'numero_unidad':1};ticket.revision+=1;ticket.updated_by=user.username
   db.flush();db.add(WeighTicketRevision(ticket_id=ticket.id,revision=ticket.revision,data=ticket.data,changed_by=user.username))
  db.commit();stages.pop(body.id,None)
  return {'counts':preview['counts'],'document_date':item.plan.get('document_date'),'desde':min((r['data']['fecha_entrada'] for r in preview['rows'] if r['data']),default=None),'hasta':max((r['data']['fecha_entrada'] for r in preview['rows'] if r['data']),default=None)}
 except IntegrityError:
  db.rollback();raise HTTPException(409,'No se importaron unidades. Hay registros incompatibles; analiza el Excel de nuevo.')
 except Exception:
  db.rollback();raise
 finally:
  with guard:item.busy=False

@router.delete('/{key}',status_code=204)
def cancel(key:str,db:Session=Depends(get_db),user=Depends(writer)):
 with guard:
  cleanup();item=stages.get(key)
  if item and item.owner==user.username:
   if item.busy:raise HTTPException(409,'La importación sigue en curso.')
   context(db,user,item.operation,item.warehouse);del stages[key]
 return Response(status_code=204)
