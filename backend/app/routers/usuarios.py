from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..database import get_db
from .. import models, schemas
from ..security import hash_password, require_roles
from ..access import user_payload

router = APIRouter(prefix="/usuarios", tags=["Usuarios"])
ROLES = {"ADMIN", "SUPERVISOR", "OPERADOR", "CONSULTA"}

def _active_admin_count(db: Session) -> int:
    return db.query(models.User).filter(models.User.role == "ADMIN", models.User.active == True).count()

def _protect_last_admin(db: Session, user, new_role=None, new_active=None):
    loses_admin = user.role == "ADMIN" and ((new_role is not None and new_role != "ADMIN") or new_active is False)
    if loses_admin and user.active and _active_admin_count(db) <= 1:
        raise HTTPException(409, "Debe existir al menos un ADMIN activo")


@router.get("", response_model=list[schemas.UserResponse])
def list_users(db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN", "SUPERVISOR"))):
    return [user_payload(db,u) for u in db.query(models.User).order_by(models.User.username).all()]

@router.post("", response_model=schemas.UserResponse, status_code=201)
def create_user(data: schemas.UserCreate, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN"))):
    username = data.username.strip().upper()
    role = data.role.upper()
    if role not in ROLES:
        raise HTTPException(400, f"Rol inválido. Use: {', '.join(sorted(ROLES))}")
    if db.query(models.User).filter(func.upper(models.User.username) == username.strip().upper()).first():
        raise HTTPException(409, "El usuario ya existe")
    user = models.User(username=username, password_hash=hash_password(data.password), role=role, active=True)
    db.add(user);db.flush();set_access(db,user,data.model_dump(),_.username)
    db.commit();db.refresh(user)
    return user_payload(db,user)

@router.put("/{username}", response_model=schemas.UserResponse)
def update_user(username: str, data: schemas.UserUpdate, db: Session = Depends(get_db), current = Depends(require_roles("ADMIN"))):
    user = db.query(models.User).filter(func.upper(models.User.username) == username.strip().upper()).first()
    if not user:
        raise HTTPException(404, "Usuario no existe")
    values = data.model_dump(exclude_unset=True)
    role = None
    if "role" in values and values["role"]:
        role = values["role"].upper()
        if role not in ROLES:
            raise HTTPException(400, f"Rol inválido. Use: {', '.join(sorted(ROLES))}")
        _protect_last_admin(db, user, new_role=role, new_active=values.get("active"))
        user.role = role
    if values.get("password"):
        user.password_hash = hash_password(values["password"])
    if "active" in values and values["active"] is not None:
        if user.username == current.username and values["active"] is False:
            raise HTTPException(409, "No puedes desactivar tu propio usuario")
        _protect_last_admin(db, user, new_role=role, new_active=values["active"])
        user.active = values["active"]
    set_access(db,user,values,current.username)
    db.commit(); db.refresh(user)
    return user_payload(db,user)

@router.delete("/{username}", response_model=schemas.UserResponse)
def disable_user(username: str, db: Session = Depends(get_db), current = Depends(require_roles("ADMIN"))):
    user = db.query(models.User).filter(func.upper(models.User.username) == username.strip().upper()).first()
    if not user:
        raise HTTPException(404, "Usuario no existe")
    if user.username == current.username:
        raise HTTPException(409, "No puedes desactivar tu propio usuario")
    _protect_last_admin(db, user, new_active=False)
    user.active = False
    db.commit(); db.refresh(user)
    return user_payload(db,user)


def set_access(db,user,values,actor):
    previous=db.get(models.UserOperationAccess,user.username)
    simplified=values.get('simplified') if values.get('simplified') is not None else previous is not None
    if not simplified:
        if previous:
            db.delete(previous)
            db.add(models.UserAccessRevision(username=user.username,operation_code=None,simplified=False,permissions=[],changed_by=actor))
        return
    if user.role!='OPERADOR':raise HTTPException(422,'El perfil simplificado requiere rol OPERADOR.')
    operation=values.get('operation_code',previous.operation_code if previous else None) or None
    if operation:
        op=db.get(models.Operation,operation)
        if not op or op.estado!='ACTIVA':raise HTTPException(422,'Selecciona una operación activa.')
    permissions=values.get('permissions')
    if permissions is None:permissions=previous.permissions if previous else ['recepcion','carga','bascula']
    if not permissions or set(permissions)-{'recepcion','carga','bascula'}:raise HTTPException(422,'Habilita al menos una tarea válida.')
    permissions=sorted(set(permissions))
    if previous and previous.operation_code==operation and previous.permissions==permissions:return
    if previous:previous.operation_code=operation;previous.permissions=permissions;previous.assigned_by=actor
    else:db.add(models.UserOperationAccess(username=user.username,operation_code=operation,permissions=permissions,assigned_by=actor))
    db.add(models.UserAccessRevision(username=user.username,operation_code=operation,simplified=True,permissions=permissions,changed_by=actor))
