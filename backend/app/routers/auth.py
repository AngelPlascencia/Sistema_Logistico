from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from ..database import get_db
from .. import models, schemas
from ..security import verify_password, create_access_token, get_current_user

from ..access import assigned_operation, user_payload, operator_context

router = APIRouter(prefix="/auth", tags=["Autenticación"])

@router.post("/login", response_model=schemas.TokenResponse)
def login(data: schemas.LoginRequest, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(func.upper(models.User.username) == data.username.strip().upper()).first()
    if not user or not user.active or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Usuario o contraseña incorrectos")
    assigned_operation(db,user)
    runtime = db.get(models.SystemRuntimeState, 1)
    return {
        **user_payload(db,user),
        "access_token": create_access_token(user.username, user.role, runtime.auth_epoch if runtime else '0'),
        "token_type": "bearer",
        "username": user.username,
        "role": user.role,
    }

@router.get("/me", response_model=schemas.UserResponse)
def me(db:Session=Depends(get_db),user = Depends(get_current_user)):
    return user_payload(db,user)

@router.get("/operator-context")
def context(db:Session=Depends(get_db),user=Depends(get_current_user)):
    return operator_context(db,user)


@router.get('/reception-units')
def units(operacion:str|None=None,db:Session=Depends(get_db),user=Depends(get_current_user)):
    from ..receipt_link import available_units
    return available_units(db,user,operacion)
