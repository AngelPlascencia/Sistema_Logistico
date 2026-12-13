"""Operation-scoped access for the simplified warehouse profile."""
import re
from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session
from .database import get_db
from .models import UserOperationAccess, Operation, Product, Warehouse, MixedPallet
from .security import get_current_user


def profile(db, user):
    return db.get(UserOperationAccess,user.username)


def assigned_operation(db,user):
    access=profile(db,user)
    if access is None:return None
    operation=db.get(Operation,access.operation_code) if access.operation_code else None
    if not operation or operation.estado!='ACTIVA':
        raise HTTPException(403,'ADMIN debe asignarte una operación activa para poder entrar.')
    return operation


def user_payload(db,user):
    access=profile(db,user)
    operation=db.get(Operation,access.operation_code) if access and access.operation_code else None
    from .models import SystemRuntimeState
    runtime = db.get(SystemRuntimeState, 1)
    return {'database_epoch':runtime.auth_epoch if runtime else '0','username':user.username,'role':user.role,'active':user.active,'simplified':access is not None,
        'permissions':access.permissions if access else ['recepcion','carga','bascula'],
        'operation_code':access.operation_code if access else None,'operation_name':operation.buque_viaje if operation else None}


def require_scope(db,user,operation_code,task=None):
    access=db.query(UserOperationAccess).filter(UserOperationAccess.username==user.username).populate_existing().with_for_update().first()
    if access and task and task not in access.permissions:raise HTTPException(403,'ADMIN no ha habilitado esta tarea para tu usuario.')
    operation=assigned_operation(db,user)
    if operation and operation.code!=operation_code:
        raise HTTPException(403,'Solo puedes registrar en la operación que ADMIN te asignó.')
    return operation


def require_ticket_scope(db,user,ticket):
    operation=assigned_operation(db,user)
    if operation and (ticket.data.get('operacion')!=operation.code or ticket.created_by!=user.username):
        raise HTTPException(403,'Esta unidad no pertenece a tus capturas de la operación asignada.')


def restrict_routes(request:Request,db:Session=Depends(get_db),user=Depends(get_current_user)):
    access=profile(db,user)
    if access is None:return
    path=request.url.path.rstrip('/');method=request.method
    if path=='/bascula/productos' and method=='POST':
        if 'recepcion' not in access.permissions:raise HTTPException(403,'No tienes habilitada recepción.')
        return
    if path.startswith('/bascula/importaciones/excel/'):
        if 'bascula' not in access.permissions:raise HTTPException(403,'ADMIN no ha habilitado báscula para tu usuario.')
        return
    allowed={('POST','/movimientos/recepcion'),('POST','/movimientos/carga-buque'),
        ('GET','/movimientos/stock/disponible'),('GET','/bascula'),('POST','/bascula'),('POST','/bascula/calcular'),
        ('GET','/bascula/recepciones'),('GET','/bascula/preferencias/captura')}
    if path=='/movimientos' and method=='GET' or method=='DELETE' and re.fullmatch(r'/movimientos/[^/]+',path):
        if not set(access.permissions)&{'recepcion','carga'}:raise HTTPException(403,'No tienes habilitados movimientos de recepción o carga.')
        return
    capture_route=(method,path) in {('GET','/bascula'),('POST','/bascula'),('POST','/bascula/calcular'),('GET','/bascula/recepciones'),('GET','/bascula/preferencias/captura')} or method in ('GET','PUT') and re.fullmatch(r'/bascula/[0-9a-fA-F-]{36}',path)
    if capture_route:
        if not set(access.permissions)&{'recepcion','bascula'}:raise HTTPException(403,'No tienes habilitada recepción o báscula.')
        return
    if method=='POST' and re.fullmatch(r'/bascula/[0-9a-fA-F-]{36}/recepcion',path):
        if 'recepcion' not in access.permissions:raise HTTPException(403,'No tienes habilitada recepción.')
        return
    permission='bascula' if path.startswith('/bascula') else 'recepcion' if path=='/movimientos/recepcion' else 'carga'
    if permission not in access.permissions:raise HTTPException(403,'ADMIN no ha habilitado esta tarea para tu usuario.')
    if (method,path) in allowed:return
    if method in ('GET','PUT') and re.fullmatch(r'/bascula/[0-9a-fA-F-]{36}',path):return
    raise HTTPException(403,'Esta función está reservada para administración.')


def operator_context(db,user):
    operation=assigned_operation(db,user)
    if not operation:raise HTTPException(403,'Este acceso corresponde al perfil simplificado.')
    return {'operation':operation,'mixed':db.query(MixedPallet).filter(MixedPallet.operation_code==operation.code).all(),'products':db.query(Product).filter(Product.active==True).order_by(Product.name_es).all(),
        'warehouses':db.query(Warehouse).filter(Warehouse.active==True).order_by(Warehouse.name).all()}


def require_capture_scope(db,user,operation_code):
    access=profile(db,user)
    if access and not set(access.permissions)&{'recepcion','bascula'}:raise HTTPException(403,'No tienes habilitada recepción o báscula.')
    return require_scope(db,user,operation_code)
