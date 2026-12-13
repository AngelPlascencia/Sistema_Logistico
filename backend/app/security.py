import os
from datetime import datetime, timedelta, timezone
from typing import Iterable
import bcrypt
from jose import JWTError, jwt
from fastapi import Depends, HTTPException, status, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from .database import get_db
from . import models

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "480"))
bearer = HTTPBearer(auto_error=True)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str | None) -> bool:
    if not password_hash or password_hash == "PENDIENTE_CONFIGURAR":
        return False
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def create_access_token(username: str, role: str, db_epoch: str = '0') -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": username,
        "db_epoch": db_epoch,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=JWT_EXPIRE_MINUTES)).timestamp()),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(bearer),
    db: Session = Depends(get_db),
):
    try:
        payload = jwt.decode(credentials.credentials, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        username = payload.get("sub")
        if not username:
            raise JWTError("token sin usuario")
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido o expirado")
    runtime = db.get(models.SystemRuntimeState, 1)
    if payload.get('db_epoch', '0') != (runtime.auth_epoch if runtime else '0'):
        raise HTTPException(401, 'La base fue restaurada. Inicia sesión otra vez.')
    if runtime and runtime.auth_epoch != '0' and request.method == 'PUT' and request.url.path.startswith(('/catalogos/productos/','/catalogos/bodegas/')) and request.headers.get('X-Alfaro-Database-Epoch') != runtime.auth_epoch:
        raise HTTPException(409, 'La base fue restaurada. Recarga la aplicación antes de guardar cambios de catálogo.')
    user = db.query(models.User).filter(models.User.username == username, models.User.active == True).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Usuario inactivo o inexistente")
    from .access import assigned_operation
    assigned_operation(db,user)
    return user


def require_roles(*roles: str):
    allowed = {r.upper() for r in roles}
    def dependency(user = Depends(get_current_user)):
        if (user.role or "").upper() not in allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Rol requerido: {', '.join(sorted(allowed))}")
        return user
    return dependency


def ensure_bootstrap_admin():
    """Configura el admin de desarrollo sin pisar una contraseña ya definida."""
    from .database import SessionLocal
    username = os.environ["ALFARO_ADMIN_USER"].strip()
    password = os.environ["ALFARO_ADMIN_PASSWORD"]
    db = SessionLocal()
    try:
        runtime = db.get(models.SystemRuntimeState, 1)
        if runtime and runtime.restored_at:
            return  # A restore owns the accounts; do not recreate the target PC admin.
        user = db.query(models.User).filter(models.User.username == username).first()
        if not user:
            user = models.User(username=username, role="ADMIN", active=True, password_hash=hash_password(password))
            db.add(user)
        elif not user.password_hash or user.password_hash == "PENDIENTE_CONFIGURAR":
            user.password_hash = hash_password(password)
            user.role = user.role or "ADMIN"
            user.active = True
        db.commit()
    finally:
        db.close()
