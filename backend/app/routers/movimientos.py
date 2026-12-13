from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError, DBAPIError
from ..database import get_db
from .. import schemas, crud, models
from ..security import require_roles, get_current_user, verify_password
from ..access import require_scope, assigned_operation, profile
from ..receipt_link import prepare_receipt_link, finish_receipt_link

router = APIRouter(prefix="/movimientos", tags=["Movimientos"])

@router.post("/recepcion", response_model=schemas.MovementResponse)
def recepcion_contextual(data: schemas.RecepcionRequest, db: Session = Depends(get_db), user = Depends(require_roles("ADMIN","SUPERVISOR","OPERADOR"))):
    """
    Reemplaza VBA RegistrarRecepcion
    RECEPCION D5-D13 → MOVIMIENTOS
    """
    require_scope(db,user,data.folio_operacion,'recepcion')
    try:
        ticket=prepare_receipt_link(db,user,data)
        mov = crud.registrar_recepcion(db, data, usuario=user.username,commit=ticket is None)
        if ticket:finish_receipt_link(db,user,ticket,mov)
        return mov
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except (IntegrityError, DBAPIError) as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=f"Base de datos rechazó la recepción: {getattr(e, 'orig', e)}")

@router.post("/carga-buque", response_model=schemas.MovementResponse)
def carga_buque(data: schemas.CargaBuqueRequest, db: Session = Depends(get_db), user = Depends(require_roles("ADMIN","SUPERVISOR","OPERADOR"))):
    """
    Reemplaza VBA RegistrarCargaBuque + StockDisponible
    Valida stock en origen ALM antes de permitir CARGA A BUQUE
    """
    require_scope(db,user,data.folio_operacion,'carga')
    try:
        mov = crud.registrar_carga_buque(db, data, usuario=user.username)
        return mov
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except (IntegrityError, DBAPIError) as e:
        db.rollback()
        raw = str(getattr(e, "orig", e))
        if "foreign key" in raw.lower():
            detail = "Falta un registro de referencia requerido (usuario, tipo de movimiento, operación, producto o bodega). " + raw
        else:
            detail = raw
        raise HTTPException(status_code=409, detail=detail)

@router.get("/stock/disponible", response_model=schemas.StockDisponibleResponse)
def get_stock(producto: str, bodega: str, id_mixto: str = "", columna: str = "peso_mt", db: Session = Depends(get_db)):
    """
    Reemplaza VBA StockDisponible()
    Versión V1 compartida entre operaciones (sin filtro operación) - corrige puente SYS-SHARED
    """
    stock_p = crud.stock_disponible(db, producto, bodega, id_mixto, "palets")
    stock_pz = crud.stock_disponible(db, producto, bodega, id_mixto, "piezas")
    stock_peso = crud.stock_disponible(db, producto, bodega, id_mixto, "peso_mt")
    return {
        "producto_id": producto,
        "bodega_id": bodega,
        "id_palet_mixto": id_mixto,
        "stock_palets": stock_p,
        "stock_piezas": stock_pz,
        "stock_peso_mt": stock_peso
    }


@router.get("")
def get_movimientos(
    estado: str | None = None,
    folio_operacion: str | None = None,
    tipo: str | None = None,
    db: Session = Depends(get_db), user=Depends(get_current_user)
):
    operation=assigned_operation(db,user)
    if operation:
        folio_operacion=operation.code
        access=profile(db,user);allowed=[]
        if "recepcion" in access.permissions:allowed.append("RECEPCION BODEGA")
        if "carga" in access.permissions:allowed.append("CARGA A BUQUE")
        return [m for m in crud.listar_movimientos(db,estado,folio_operacion,tipo) if m.tipo_movimiento in allowed]
    return crud.listar_movimientos(db, estado, folio_operacion, tipo)

@router.delete("/{movement_id}")
def delete_movimiento(
    movement_id: str,
    payload: schemas.MovementDeleteRequest,
    db: Session = Depends(get_db),
    user = Depends(get_current_user)
):
    """Anulación lógica: conserva historial y hace que las vistas de stock lo excluyan."""
    if user.role not in ('ADMIN','SUPERVISOR'):
        movement=db.get(models.InventoryMovement,movement_id)
        if user.username!='BODEGA2' or not assigned_operation(db,user):raise HTTPException(403,'Solo ADMIN/SUPERVISOR o BODEGA2 en su operación pueden anular.')
        if not movement:raise HTTPException(404,'Movimiento no encontrado.')
        task={'RECEPCION BODEGA':'recepcion','CARGA A BUQUE':'carga'}.get(movement.tipo_movimiento)
        if not task:raise HTTPException(403,'Este tipo de movimiento no está habilitado para BODEGA2.')
        require_scope(db,user,movement.folio_operacion,task)
    if not verify_password(payload.password.get_secret_value(),user.password_hash):
        raise HTTPException(403,'Contraseña incorrecta. El movimiento no fue eliminado.')
    try:
        return crud.anular_movimiento(db, movement_id, user.username, payload.motivo)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(e))


@router.post('/{movement_id}/reactivar')
def reactivate(movement_id:str,payload:schemas.MovementVoidRequest,db:Session=Depends(get_db),user=Depends(require_roles('ADMIN','SUPERVISOR'))):
    try:return crud.reactivar_movimiento(db,movement_id,user.username,payload.motivo)
    except ValueError as exc:
        db.rollback();raise HTTPException(409,str(exc))
