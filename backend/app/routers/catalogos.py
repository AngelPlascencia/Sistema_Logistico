
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from ..database import get_db
from .. import models, schemas, crud
from ..security import require_roles

router = APIRouter(prefix="/catalogos", tags=["Catalogos"])

# --- LISTADOS (V8: Q:U listas desplegables) ---
@router.get("/bodegas")
def list_bodegas(include_inactive: bool = False, db: Session = Depends(get_db)):
    q = db.query(models.Warehouse)
    if not include_inactive:
        q = q.filter(models.Warehouse.active==True)
    return q.order_by(models.Warehouse.code).all()

@router.get("/productos")
def list_productos(include_inactive: bool = False, db: Session = Depends(get_db)):
    q = db.query(models.Product)
    if not include_inactive:
        q = q.filter(models.Product.active==True)
    return q.order_by(models.Product.code).all()

@router.get("/operaciones")
def list_operaciones(db: Session = Depends(get_db)):
    return db.query(models.Operation).all()

@router.get("/mixtos")
def list_mixtos(db: Session = Depends(get_db)):
    return db.query(models.MixedPallet).all()

@router.get("/mixtos/{pm_id}/componentes")
def list_componentes(pm_id: str, db: Session = Depends(get_db)):
    return db.query(models.MixedPalletDetail).filter(models.MixedPalletDetail.id_palet_mixto==pm_id, models.MixedPalletDetail.active==True).all()

@router.get("/inventario/bodegas")
def inventario_bodegas(db: Session = Depends(get_db)):
    from sqlalchemy import text
    try:
        result = db.execute(text("SELECT * FROM v_inventario_bodegas")).mappings().all()
        return list(result)
    except:
        # Fallback si vista no existe (dev)
        return []

@router.get("/inventario/buque")
def inventario_buque(db: Session = Depends(get_db)):
    from sqlalchemy import text
    try:
        result = db.execute(text("SELECT * FROM v_cantidades_en_buque")).mappings().all()
        return list(result)
    except:
        return []

# --- ALTAS (VBA AgregarOperacion, AgregarProducto, AgregarBodega) ---
@router.post("/productos", status_code=201)
def crear_producto(data: schemas.ProductCreate, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    """Reemplaza VBA AgregarProducto - folio unico, tipo REGULAR/MIXTO"""
    try:
        return crud.agregar_producto(db, data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/bodegas", status_code=201)
def crear_bodega(data: schemas.WarehouseCreate, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    """Reemplaza VBA AgregarBodega - ID unico, tipo ALMACEN/BUQUE"""
    try:
        return crud.agregar_bodega(db, data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/operaciones", status_code=201)
def crear_operacion(data: schemas.OperationCreate, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    """Reemplaza VBA AgregarOperacion - folio unico"""
    try:
        return crud.agregar_operacion(db, data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

# --- MIXTOS (VBA RegistrarComponenteMixto + nuevo Crear Palet) ---
@router.post("/mixtos/pallets", status_code=201)
def crear_palet_mixto(parent_product_code: str, operation_code: str, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR","OPERADOR"))):
    """Crea nuevo ID PM-xxx - En V8 era manual, ahora auto-generado"""
    try:
        return crud.crear_palet_mixto(db, parent_product_code, operation_code)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/mixtos/componentes", status_code=201)
def agregar_componente(data: schemas.ComponenteMixtoRequest, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR","OPERADOR"))):
    """Reemplaza VBA RegistrarComponenteMixto - PALETS_MIXTOS D5-D13 -> DETALLE_MIXTOS"""
    try:
        return crud.registrar_componente_mixto(db, data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.delete("/mixtos/componentes/{id}")
def anular_componente(id: str, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    comp = db.query(models.MixedPalletDetail).filter(models.MixedPalletDetail.id==id).first()
    if not comp:
        raise HTTPException(404, "Componente no existe")
    comp.active = False
    db.commit()
    return {"ok": True, "id": id}


# =========================
# Edición y baja lógica
# =========================
@router.put("/productos/{code}")
def update_producto(code: str, data: schemas.ProductUpdate, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    try:
        return crud.editar_producto(db, code, data)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(e))

@router.delete("/productos/{code}")
def delete_producto(code: str, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    try:
        return crud.eliminar_producto(db, code)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(e))

@router.put("/bodegas/{code}")
def update_bodega(code: str, data: schemas.WarehouseUpdate, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    try:
        return crud.editar_bodega(db, code, data)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(e))

@router.delete("/bodegas/{code}")
def delete_bodega(code: str, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    try:
        return crud.eliminar_bodega(db, code)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(e))

@router.put("/operaciones/{code}")
def update_operacion(code: str, data: schemas.OperationUpdate, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    try:
        return crud.editar_operacion(db, code, data)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(e))

@router.delete("/operaciones/{code}")
def delete_operacion(code: str, db: Session = Depends(get_db), _ = Depends(require_roles("ADMIN","SUPERVISOR"))):
    try:
        return crud.eliminar_operacion(db, code)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(e))
