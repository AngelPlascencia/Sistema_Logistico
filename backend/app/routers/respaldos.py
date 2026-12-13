"""ADMIN-only export, inspect and transactional replacement of application data."""
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import RLock
from time import monotonic
from uuid import uuid4
from zipfile import BadZipFile
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from ..database import get_db, MAINTENANCE_LOCK
from ..security import require_roles, verify_password
from ..backup import MAX_UPLOAD, export_archive, validate_archive, restore_archive

router = APIRouter(prefix='/administracion/respaldos', tags=['Respaldos'])

@dataclass
class Staged:
    path: Path
    owner: str
    expires: float
    busy: bool = False

staged: dict[str, Staged] = {}
stage_lock = RLock()


def cleanup():
    for key, item in list(staged.items()):
        if not item.busy and item.expires < monotonic():
            item.path.unlink(missing_ok=True); del staged[key]


@router.get('/exportar')
def export(user=Depends(require_roles('ADMIN'))):
    try:
        path = export_archive()
    except ValueError as error:
        raise HTTPException(413, str(error))
    return FileResponse(path, media_type='application/octet-stream',
                        filename='ALFARO_'+datetime.now().strftime('%Y%m%d_%H%M%S')+'.alfaro',
                        headers={'Cache-Control': 'no-store'}, background=BackgroundTask(path.unlink, missing_ok=True))


@router.post('/validar')
async def inspect_backup(request: Request, db: Session = Depends(get_db), user=Depends(require_roles('ADMIN'))):
    length = request.headers.get('content-length')
    if length and (not length.isdigit() or int(length) > MAX_UPLOAD):
        raise HTTPException(413, 'El límite del respaldo es 256 MB.')
    with stage_lock:
        cleanup()
        if len(staged) >= 4: raise HTTPException(429, 'Hay demasiados respaldos pendientes. Espera 15 minutos e inténtalo otra vez.')
        file = NamedTemporaryFile(prefix='alfaro-import-', suffix='.alfaro', delete=False)
        path = Path(file.name); key = uuid4().hex
        staged[key] = Staged(path, user.username, monotonic()+900, True)
    try:
        size = 0
        with file:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_UPLOAD: raise HTTPException(413, 'El límite del respaldo es 256 MB.')
                file.write(chunk)
        manifest, _, _ = await run_in_threadpool(validate_archive, path, db.connection())
        with stage_lock: staged[key].busy = False
        return {'id': key, 'created_at': manifest.get('created_at'), 'version': manifest.get('version'),
                'tables': [{'name': r['name'], 'rows': r['rows']} for r in manifest['tables']],
                'expires_in': 900}
    except (ValueError, KeyError, TypeError, AttributeError, BadZipFile, RuntimeError, EOFError):
        raise HTTPException(422, 'Respaldo inválido, dañado o incompatible. Usa un archivo .alfaro exportado desde la misma versión de la PWA.')
    finally:
        with stage_lock:
            item = staged.get(key)
            if item and item.busy:
                file.close(); path.unlink(missing_ok=True); del staged[key]


class RestoreRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: str = Field(pattern=r'^[0-9a-f]{32}$')
    password: str = Field(min_length=1, max_length=128)
    confirmation: str


@router.post('/restaurar')
def restore(data: RestoreRequest, db: Session = Depends(get_db), user=Depends(require_roles('ADMIN'))):
    if data.confirmation != 'RESTAURAR': raise HTTPException(400, 'Escribe RESTAURAR para confirmar el reemplazo.')
    if not verify_password(data.password, user.password_hash): raise HTTPException(403, 'Contraseña de ADMIN incorrecta.')
    with stage_lock:
        cleanup(); item = staged.get(data.id)
        if not item or item.owner != user.username: raise HTTPException(404, 'La validación expiró. Selecciona el respaldo otra vez.')
        if item.busy: raise HTTPException(409, 'Este respaldo ya se está procesando.')
        item.busy = True
    success = False
    try:
        if not db.execute(text('SELECT pg_try_advisory_xact_lock(:key)'), {'key': MAINTENANCE_LOCK}).scalar_one():
            raise HTTPException(409, 'Hay operaciones en curso. Espera a que terminen y vuelve a restaurar.')
        db.refresh(user)
        if not user.active or user.role != 'ADMIN' or not verify_password(data.password,user.password_hash):
            raise HTTPException(403,'El acceso ADMIN cambió. Inicia sesión y valida el respaldo otra vez.')
        result = restore_archive(item.path, db, user.username)
        success = True
        return result
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise HTTPException(422, 'No se pudo restaurar. La base anterior se conservó completa. Comprueba el archivo y la versión.')
    finally:
        with stage_lock:
            if success:
                # Inspections from the previous database must not linger or be reused.
                for key, old in list(staged.items()):
                    if not old.busy or key == data.id:
                        try: old.path.unlink(missing_ok=True)
                        except OSError: pass
                        del staged[key]
            else: item.busy = False


@router.delete('/validar/{key}', status_code=204)
def discard(key: str, user=Depends(require_roles('ADMIN'))):
    with stage_lock:
        cleanup(); item = staged.get(key)
        if item and item.owner == user.username and not item.busy:
            item.path.unlink(missing_ok=True); del staged[key]
