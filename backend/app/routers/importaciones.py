"""Two-step, ADMIN-only legacy Excel import; no VBA, no automatic replay."""
from dataclasses import dataclass, field
from threading import RLock
from time import monotonic
from uuid import uuid4
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from ..database import get_db, MAINTENANCE_LOCK
from ..security import require_roles
from ..models import SystemRuntimeState
from ..excel_import import MAX_BYTES, parse_excel, inspect_plan, apply_plan, fingerprint, canonical

router=APIRouter(prefix='/administracion/importaciones/excel',tags=['Importación Excel'])
@dataclass
class Stage:
 owner:str
 epoch:str
 plan:dict
 signature:str
 expires:float
 busy:bool=False
 choices:dict=field(default_factory=dict)
 revision:int=0

stages:dict[str,Stage]={}
guard=RLock()

def cleanup():
 for key,item in list(stages.items()):
  if not item.busy and item.expires<monotonic(): del stages[key]

def epoch(db):
 runtime=db.get(SystemRuntimeState,1)
 return runtime.auth_epoch if runtime else '0'

@router.post('/analizar')
async def analyze(request:Request,response:Response,db:Session=Depends(get_db),user=Depends(require_roles('ADMIN'))):
 response.headers['Cache-Control']='no-store'
 filename=request.query_params.get('nombre','')
 if not filename.lower().endswith(('.xlsx','.xlsm')): raise HTTPException(422,'Selecciona un archivo .xlsx o .xlsm compatible.')
 length=request.headers.get('content-length')
 if length and (not length.isdigit() or int(length)>MAX_BYTES): raise HTTPException(413,'El límite del Excel es 40 MB.')
 content=bytearray()
 async for chunk in request.stream():
  content.extend(chunk)
  if len(content)>MAX_BYTES: raise HTTPException(413,'El límite del Excel es 40 MB.')
 try:
  plan=await run_in_threadpool(parse_excel,bytes(content))
 except ValueError as error: raise HTTPException(422,str(error))
 except Exception: raise HTTPException(422,'No se pudo leer el libro. Comprueba que sea un Excel válido y que no esté cifrado.')
 preview,_=await run_in_threadpool(inspect_plan,plan,db)
 with guard:
  cleanup()
  # Replace this account's previous preview; no stale executable import is retained.
  for key,item in list(stages.items()):
   if item.owner==user.username and not item.busy: del stages[key]
  if len(stages)>=4: raise HTTPException(429,'Hay importaciones pendientes. Espera unos minutos.')
  key=uuid4().hex
  stages[key]=Stage(user.username,epoch(db),plan,fingerprint(preview),monotonic()+900)
 return response_preview(preview,key,0)

def response_preview(preview,key,revision):
 return canonical(dict(preview,id=key,revision=revision,expires_in=900,rows=preview['rows'][:250],row_count=len(preview['rows']),stock=preview['stock'][:250],stock_count=len(preview['stock'])))

class ProductDecision(BaseModel):
 model_config=ConfigDict(extra='forbid')
 target:str=Field(max_length=120)
 fields:dict[str,str]=Field(default_factory=dict,max_length=5)
 quantities:dict[str,str]=Field(default_factory=dict,max_length=3)
 reviewed:bool=False

class ResolveRequest(BaseModel):
 model_config=ConfigDict(extra='forbid')
 id:str=Field(pattern=r'^[0-9a-f]{32}$')
 revision:int=Field(ge=0)
 decisions:dict[str,ProductDecision]=Field(max_length=10000)

@router.post('/resolver')
def resolve(body:ResolveRequest,response:Response,db:Session=Depends(get_db),user=Depends(require_roles('ADMIN'))):
 response.headers['Cache-Control']='no-store'
 with guard:
  cleanup();item=stages.get(body.id)
  if not item or item.owner!=user.username: raise HTTPException(404,'La vista previa expiró. Analiza el Excel de nuevo.')
  if item.busy or item.revision!=body.revision: raise HTTPException(409,'La vista previa cambió. Analiza el Excel de nuevo.')
  item.busy=True
 try:
  if item.epoch!=epoch(db): raise HTTPException(409,'La base fue restaurada. Analiza el Excel de nuevo.')
  choices={key:value.model_dump() for key,value in body.decisions.items()}
  preview,_=inspect_plan(item.plan,db,choices)
  with guard:
   item.choices=choices;item.signature=fingerprint(preview);item.revision+=1;item.expires=monotonic()+900
  return response_preview(preview,body.id,item.revision)
 except ValueError as error: raise HTTPException(422,str(error))
 finally:
  with guard: item.busy=False

class Confirmation(BaseModel):
 model_config=ConfigDict(extra='forbid')
 id:str=Field(pattern=r'^[0-9a-f]{32}$')
 confirmation:str
 revision:int=Field(default=0,ge=0)

@router.post('/confirmar')
def confirm(body:Confirmation,response:Response,db:Session=Depends(get_db),user=Depends(require_roles('ADMIN'))):
 response.headers['Cache-Control']='no-store'
 if body.confirmation!='IMPORTAR': raise HTTPException(400,'Escribe IMPORTAR para confirmar.')
 with guard:
  cleanup();item=stages.get(body.id)
  if not item or item.owner!=user.username: raise HTTPException(404,'La vista previa expiró. Selecciona y analiza el Excel otra vez.')
  if item.busy or item.revision!=body.revision: raise HTTPException(409,'La vista previa cambió o ya se está procesando. Revisa de nuevo las decisiones.')
  item.busy=True
 try:
  # Exclusive maintenance lock prevents stock/catalog edits or restore during commit.
  if not db.execute(text('SELECT pg_try_advisory_xact_lock(:key)'),{'key':MAINTENANCE_LOCK}).scalar_one(): raise HTTPException(409,'Hay operaciones en curso. Espera a que terminen y vuelve a confirmar.')
  db.refresh(user)
  if not user.active or user.role!='ADMIN': raise HTTPException(403,'Tu acceso ADMIN cambió. Inicia sesión otra vez.')
  if item.epoch!=epoch(db): raise HTTPException(409,'La base fue restaurada. Analiza el Excel otra vez.')
  result=apply_plan(item.plan,db,user.username,item.signature,item.choices)
  db.commit()
  with guard: stages.pop(body.id,None)
  return result
 except ValueError as error:
  db.rollback();raise HTTPException(409,str(error))
 except IntegrityError:
  db.rollback();raise HTTPException(409,'No se guardó ningún registro. Hay datos incompatibles; vuelve a analizar el Excel.')
 except Exception:
  db.rollback();raise
 finally:
  with guard: item.busy=False

@router.delete('/{key}',status_code=204)
def discard(key:str,user=Depends(require_roles('ADMIN'))):
 with guard:
  cleanup();item=stages.get(key)
  if item and item.owner==user.username:
   if item.busy: raise HTTPException(409,'La importación sigue en curso.')
   del stages[key]
 return Response(status_code=204)
