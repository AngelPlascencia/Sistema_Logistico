
from sqlalchemy.orm import Session
from sqlalchemy import text
from . import models
import datetime
from decimal import Decimal

def generate_id(prefix: str):
    now = datetime.datetime.now()
    return f"{prefix}-{now.strftime('%Y%m%d-%H%M%S')}-{now.microsecond % 100000:05d}"

def generate_pallet_id(db: Session):
    """Genera PM-xxx consecutivo como en V8 PM-010, PM-017 etc"""
    existing = db.query(models.MixedPallet).count()
    # Buscar max numerico
    max_num = 0
    for mp in db.query(models.MixedPallet).all():
        try:
            num = int(mp.id.split('-')[1])
            if num > max_num:
                max_num = num
        except:
            pass
    return f"PM-{max_num+1:03d}"

# --- Validaciones VBA ---
def validar_operacion_activa(db: Session, folio: str):
    op = db.query(models.Operation).filter(models.Operation.code == folio).first()
    if not op:
        raise ValueError(f"Operación {folio} no existe")
    if op.estado != "ACTIVA":
        raise ValueError(f"Operación {folio} debe estar ACTIVA, está {op.estado}")
    return op

def validar_producto_existe(db: Session, folio: str):
    prod = db.query(models.Product).filter(models.Product.code == folio, models.Product.active==True).first()
    if not prod:
        raise ValueError(f"Producto {folio} no existe o inactivo")
    return prod

def validar_bodega(db: Session, code: str, tipo_esperado: str):
    bodega = db.query(models.Warehouse).filter(models.Warehouse.code==code, models.Warehouse.active==True).first()
    if not bodega:
        raise ValueError(f"Bodega {code} no existe o inactiva")
    if bodega.type != tipo_esperado:
        raise ValueError(f"{code} no es tipo {tipo_esperado}, es {bodega.type}")
    return bodega

def validar_cantidades(palets, piezas, peso_mt):
    if palets <0 or piezas<0 or peso_mt<0:
        raise ValueError("Cantidades no pueden ser negativas")
    if palets==0 and piezas==0 and peso_mt==0:
        raise ValueError("Capture al menos una cantidad")

def validar_palet_mixto(db: Session, producto_code: str, id_mixto: str, palets: Decimal):
    prod = db.query(models.Product).filter(models.Product.code==producto_code).first()
    if prod and prod.product_type == "MIXTO":
        if not id_mixto:
            raise ValueError("Producto MIXTO requiere ID físico de palet mixto (VBA ValidarPaletMixto)")
        if palets > 1:
            raise ValueError("Cada ID mixto es un palet físico: registre 1 movimiento por palet (VBA)")

def stock_snapshot(db: Session, producto: str, bodega: str, id_mixto: str = ""):
    """Devuelve palets, piezas y peso desde UNA sola lectura del mismo stock físico."""
    sql = text("""
        SELECT
            COALESCE(stock_palets, 0) AS stock_palets,
            COALESCE(stock_piezas, 0) AS stock_piezas,
            COALESCE(stock_peso_mt, 0) AS stock_peso_mt
        FROM v_stock_disponible
        WHERE UPPER(BTRIM(producto_id)) = UPPER(BTRIM(:producto))
          AND UPPER(BTRIM(bodega_id)) = UPPER(BTRIM(:bodega))
          AND COALESCE(NULLIF(BTRIM(id_palet_mixto), ''), '') = COALESCE(NULLIF(BTRIM(:id_mixto), ''), '')
    """)
    row = db.execute(sql, {
        "producto": producto,
        "bodega": bodega,
        "id_mixto": id_mixto or ""
    }).mappings().first()
    if not row:
        return {
            "stock_palets": Decimal(0),
            "stock_piezas": Decimal(0),
            "stock_peso_mt": Decimal(0),
        }
    return {
        "stock_palets": Decimal(row["stock_palets"] or 0),
        "stock_piezas": Decimal(row["stock_piezas"] or 0),
        "stock_peso_mt": Decimal(row["stock_peso_mt"] or 0),
    }

def stock_disponible(db: Session, producto: str, bodega: str, id_mixto: str = "", columna: str="peso_mt"):
    """Compatibilidad con endpoints existentes; usa el mismo snapshot que carga-buque."""
    snap = stock_snapshot(db, producto, bodega, id_mixto)
    return snap.get(f"stock_{columna.lower()}", snap["stock_peso_mt"])

# --- CRUD CATALOGOS (reemplazan VBA AgregarProducto/Bodega/Operacion) ---
def agregar_producto(db: Session, data):
    """VBA AgregarProducto - folio unico, descripcion, tipo REGULAR/MIXTO"""
    if db.query(models.Product).filter(models.Product.code==data.code).first():
        raise ValueError(f"Producto {data.code} ya existe (VBA ExisteEnTabla)")
    if data.product_type not in ("REGULAR","MIXTO"):
        raise ValueError("TIPO debe ser REGULAR o MIXTO (VBA)")
    prod = models.Product(
        code=data.code,
        name_es=data.name_es,
        name_en=data.name_en,
        product_type=data.product_type,
        piezas_por_palet=data.piezas_por_palet,
        peso_mt_por_palet=data.peso_mt_por_palet,
        unidad=data.unidad,
        largo_m=data.largo_m,
        ancho_m=data.ancho_m,
        alto_m=data.alto_m,
        active=True
    )
    db.add(prod)
    db.commit()
    db.refresh(prod)
    return prod

def agregar_bodega(db: Session, data):
    """VBA AgregarBodega - ID unico, tipo ALMACEN/BODEGA BUQUE"""
    if db.query(models.Warehouse).filter(models.Warehouse.code==data.code).first():
        raise ValueError(f"Bodega {data.code} ya existe")
    if data.type not in ("ALMACEN","BUQUE","BODEGA BUQUE"):
        raise ValueError("TIPO debe ser ALMACEN o BODEGA BUQUE")
    # Normalizar BUQUE
    tipo = "BUQUE" if "BUQUE" in data.type else "ALMACEN"
    wh = models.Warehouse(code=data.code, name=data.name, type=tipo, active=data.active)
    db.add(wh)
    db.commit()
    db.refresh(wh)
    return wh

def agregar_operacion(db: Session, data):
    """VBA AgregarOperacion - folio unico, buque/viaje y responsable"""
    if db.query(models.Operation).filter(models.Operation.code==data.code).first():
        raise ValueError(f"Operación {data.code} ya existe")
    if not data.buque_viaje or not data.responsable:
        raise ValueError("Complete buque/viaje y responsable (VBA)")
    op = models.Operation(
        code=data.code,
        buque_viaje=data.buque_viaje,
        fecha_inicio=data.fecha_inicio,
        responsable=data.responsable,
        estado="ACTIVA",
        terminal_muelle=data.terminal_muelle
    )
    db.add(op)
    db.commit()
    db.refresh(op)
    return op

def crear_palet_mixto(db: Session, parent_product_code: str, operation_code: str):
    """Crea cabecera PM-xxx para luego agregar componentes - nuevo en V1"""
    validar_producto_existe(db, parent_product_code)
    prod = db.query(models.Product).filter(models.Product.code==parent_product_code).first()
    if prod.product_type != "MIXTO":
        raise ValueError("El producto padre debe estar marcado como MIXTO en catálogo PRODUCTOS (VBA)")
    validar_operacion_activa(db, operation_code)
    pm_id = generate_pallet_id(db)
    # Si ya existe PM con ese ID (por concurrencia), genera otro
    while db.query(models.MixedPallet).filter(models.MixedPallet.id==pm_id).first():
        pm_id = generate_pallet_id(db)
    mp = models.MixedPallet(id=pm_id, parent_product_code=parent_product_code, operation_code=operation_code)
    db.add(mp)
    db.commit()
    db.refresh(mp)
    return mp

def registrar_componente_mixto(db: Session, data, usuario="SISTEMA"):
    """VBA RegistrarComponenteMixto - registra fila en DETALLE_MIXTOS"""
    validar_operacion_activa(db, data.folio_operacion)
    prod_padre = db.query(models.Product).filter(models.Product.code==data.parent_product_code).first()
    if not prod_padre or prod_padre.product_type != "MIXTO":
        raise ValueError("Producto padre debe ser MIXTO")
    if not data.id_palet_mixto or not data.componente_code:
        raise ValueError("Complete ID palet mixto y folio componente")
    # Verificar que palet existe o crearlo
    mp = db.query(models.MixedPallet).filter(models.MixedPallet.id==data.id_palet_mixto).first()
    if not mp:
        # Auto-crear cabecera si no existe
        mp = models.MixedPallet(id=data.id_palet_mixto, parent_product_code=data.parent_product_code, operation_code=data.folio_operacion)
        db.add(mp)
        db.flush()
    if data.piezas <0 or data.peso_mt <0 or (data.piezas==0 and data.peso_mt==0):
        raise ValueError("Capture piezas o peso del componente")
    detalle = models.MixedPalletDetail(
        id=generate_id("MIX"),
        folio_operacion=data.folio_operacion,
        parent_product_code=data.parent_product_code,
        id_palet_mixto=data.id_palet_mixto,
        componente_code=data.componente_code,
        descripcion_componente=data.descripcion_componente,
        piezas=data.piezas,
        peso_mt=data.peso_mt,
        responsable=data.responsable
    )
    db.add(detalle)
    db.commit()
    db.refresh(detalle)
    return detalle

# --- CRUD Movimientos ---
def lock_movement_stock(db,product,origin=None,destination=None,mixed=None):
    for warehouse in sorted({w for w in [origin,destination] if w}):
        db.execute(text('SELECT pg_advisory_xact_lock(hashtext(:key))'),{'key':'stock:'+str((product,warehouse,mixed or ''))})

def registrar_recepcion(db: Session, data, usuario: str="SISTEMA",commit=True):
    validar_operacion_activa(db, data.folio_operacion)
    validar_producto_existe(db, data.folio_producto)
    validar_bodega(db, data.bodega_destino_id, "ALMACEN")
    validar_cantidades(data.palets, data.piezas, data.peso_mt)
    validar_palet_mixto(db, data.folio_producto, data.id_palet_mixto, data.palets)
    lock_movement_stock(db,data.folio_producto,destination=data.bodega_destino_id,mixed=data.id_palet_mixto)
    mov = models.InventoryMovement(
        id=generate_id("MOV"),
        folio_operacion=data.folio_operacion,
        tipo_movimiento="RECEPCION BODEGA",
        bodega_destino_id=data.bodega_destino_id,
        folio_producto=data.folio_producto,
        id_palet_mixto=data.id_palet_mixto,
        palets=data.palets,
        piezas=data.piezas,
        peso_mt=data.peso_mt,
        responsable=data.responsable,
        observaciones=data.observaciones,
        created_by=usuario
    )
    db.add(mov)
    if commit:db.commit()
    else:db.flush()
    db.refresh(mov)
    return mov

def registrar_carga_buque(db: Session, data, usuario: str="SISTEMA"):
    validar_operacion_activa(db, data.folio_operacion)
    validar_producto_existe(db, data.folio_producto)
    validar_bodega(db, data.bodega_origen_id, "ALMACEN")
    validar_bodega(db, data.bodega_destino_id, "BUQUE")
    validar_cantidades(data.palets, data.piezas, data.peso_mt)
    validar_palet_mixto(db, data.folio_producto, data.id_palet_mixto, data.palets)
    lock_movement_stock(db,data.folio_producto,data.bodega_origen_id,data.bodega_destino_id,data.id_palet_mixto)
    snap = stock_snapshot(db, data.folio_producto, data.bodega_origen_id, data.id_palet_mixto)
    stock_p = snap["stock_palets"]
    stock_pz = snap["stock_piezas"]
    stock_peso = snap["stock_peso_mt"]

    faltantes = []
    if data.palets > 0 and data.palets > stock_p + Decimal("0.000001"):
        faltantes.append(f"palets: disponible {stock_p}, solicitado {data.palets}")
    if data.piezas > 0 and data.piezas > stock_pz + Decimal("0.000001"):
        faltantes.append(f"piezas: disponible {stock_pz}, solicitado {data.piezas}")
    if data.peso_mt > 0 and data.peso_mt > stock_peso + Decimal("0.000001"):
        faltantes.append(f"peso_mt: disponible {stock_peso}, solicitado {data.peso_mt}")
    if faltantes:
        mixto = data.id_palet_mixto or "SIN-ID-MIXTO"
        raise ValueError(
            f"Stock insuficiente en {data.bodega_origen_id} para {data.folio_producto} "
            f"({mixto}). " + "; ".join(faltantes)
        )
    mov = models.InventoryMovement(
        id=generate_id("MOV"),
        folio_operacion=data.folio_operacion,
        tipo_movimiento="CARGA A BUQUE",
        bodega_origen_id=data.bodega_origen_id,
        bodega_destino_id=data.bodega_destino_id,
        folio_producto=data.folio_producto,
        id_palet_mixto=data.id_palet_mixto,
        palets=data.palets,
        piezas=data.piezas,
        peso_mt=data.peso_mt,
        responsable=data.responsable,
        observaciones=data.observaciones,
        created_by=usuario
    )
    db.add(mov)
    db.commit()
    db.refresh(mov)
    return mov


# =========================
# CRUD y auditoría
# =========================
def _has_valid_movements_for_product(db: Session, code: str) -> bool:
    return db.query(models.InventoryMovement).filter(
        models.InventoryMovement.folio_producto == code,
        models.InventoryMovement.estado == "VALIDO"
    ).first() is not None

def editar_producto(db: Session, code: str, data):
    prod = db.query(models.Product).filter(models.Product.code == code).first()
    if not prod:
        raise ValueError(f"Producto {code} no existe")
    values = data.model_dump(exclude_unset=True)
    if "product_type" in values and values["product_type"] not in ("REGULAR", "MIXTO"):
        raise ValueError("product_type debe ser REGULAR o MIXTO")
    if ("product_type" in values and values["product_type"] != prod.product_type
            and _has_valid_movements_for_product(db, code)):
        raise ValueError("No se puede cambiar el tipo: el producto tiene historial VALIDO")
    if values.get("active") is False and prod.active:
        if _has_valid_movements_for_product(db, code):
            raise ValueError("No se puede desactivar: el producto tiene movimientos VALIDOS")
    # Reactivar es reversible y no altera historial.
    # Código NO se renombra: preserva historial/FK.
    for k, v in values.items():
        setattr(prod, k, v)
    db.commit(); db.refresh(prod)
    return prod

def eliminar_producto(db: Session, code: str):
    prod = db.query(models.Product).filter(models.Product.code == code).first()
    if not prod:
        raise ValueError(f"Producto {code} no existe")
    if _has_valid_movements_for_product(db, code):
        raise ValueError("No se puede desactivar: el producto tiene movimientos VALIDOS")
    prod.active = False
    db.commit(); db.refresh(prod)
    return prod

def editar_bodega(db: Session, code: str, data):
    wh = db.query(models.Warehouse).filter(models.Warehouse.code == code).first()
    if not wh:
        raise ValueError(f"Bodega {code} no existe")
    values = data.model_dump(exclude_unset=True)
    if "type" in values:
        t = (values["type"] or "").upper()
        if t not in ("ALMACEN","BUQUE","BODEGA BUQUE"):
            raise ValueError("type debe ser ALMACEN o BUQUE")
        new_type = "BUQUE" if "BUQUE" in t else "ALMACEN"
        if new_type != wh.type:
            rows = db.execute(text("""
                SELECT COALESCE(SUM(ABS(stock_palets)),0) p,
                       COALESCE(SUM(ABS(stock_piezas)),0) pz,
                       COALESCE(SUM(ABS(stock_peso_mt)),0) mt
                FROM v_stock_disponible WHERE UPPER(BTRIM(bodega_id))=UPPER(BTRIM(:c))
            """), {"c": code}).mappings().first()
            if rows and (Decimal(rows["p"] or 0)>0 or Decimal(rows["pz"] or 0)>0 or Decimal(rows["mt"] or 0)>0):
                raise ValueError("No se puede cambiar el tipo de una bodega que tiene stock")
        values["type"] = new_type
    if values.get("active") is False and wh.active:
        rows = db.execute(text("""
            SELECT COALESCE(SUM(stock_palets),0) p,
                   COALESCE(SUM(stock_piezas),0) pz,
                   COALESCE(SUM(stock_peso_mt),0) mt
            FROM v_stock_disponible WHERE UPPER(BTRIM(bodega_id))=UPPER(BTRIM(:c))
        """), {"c": code}).mappings().first()
        if rows and (abs(Decimal(rows["p"] or 0)) > Decimal("0.000001")
                     or abs(Decimal(rows["pz"] or 0)) > Decimal("0.000001")
                     or abs(Decimal(rows["mt"] or 0)) > Decimal("0.000001")):
            raise ValueError("No se puede desactivar: la bodega aún tiene stock")
    # Reactivar es reversible y no altera historial.
    for k,v in values.items():
        setattr(wh,k,v)
    db.commit(); db.refresh(wh)
    return wh

def eliminar_bodega(db: Session, code: str):
    wh = db.query(models.Warehouse).filter(models.Warehouse.code == code).first()
    if not wh:
        raise ValueError(f"Bodega {code} no existe")
    # No desactivar con stock distinto de cero.
    rows = db.execute(text("""
        SELECT COALESCE(SUM(stock_palets),0) p,
               COALESCE(SUM(stock_piezas),0) pz,
               COALESCE(SUM(stock_peso_mt),0) mt
        FROM v_stock_disponible WHERE UPPER(BTRIM(bodega_id))=UPPER(BTRIM(:c))
    """), {"c": code}).mappings().first()
    if rows and (abs(Decimal(rows["p"] or 0)) > Decimal("0.000001")
                 or abs(Decimal(rows["pz"] or 0)) > Decimal("0.000001")
                 or abs(Decimal(rows["mt"] or 0)) > Decimal("0.000001")):
        raise ValueError("No se puede desactivar: la bodega aún tiene stock")
    wh.active = False
    db.commit(); db.refresh(wh)
    return wh

def editar_operacion(db: Session, code: str, data):
    op = db.query(models.Operation).filter(models.Operation.code == code).first()
    if not op:
        raise ValueError(f"Operación {code} no existe")
    has_movs = db.query(models.InventoryMovement).filter(
        models.InventoryMovement.folio_operacion == code
    ).first() is not None
    if op.estado == "CERRADA" or has_movs:
        raise ValueError("No se puede editar: la operación está CERRADA o ya tiene historial de movimientos")
    values = data.model_dump(exclude_unset=True)
    if "estado" in values and values["estado"] not in ("ACTIVA","CERRADA"):
        raise ValueError("estado debe ser ACTIVA o CERRADA")
    for k,v in values.items():
        setattr(op,k,v)
    db.commit(); db.refresh(op)
    return op

def eliminar_operacion(db: Session, code: str):
    op = db.query(models.Operation).filter(models.Operation.code == code).first()
    if not op:
        raise ValueError(f"Operación {code} no existe")
    has_movs = db.query(models.InventoryMovement).filter(
        models.InventoryMovement.folio_operacion == code
    ).first() is not None
    if op.estado == "CERRADA" or has_movs:
        raise ValueError("No se puede eliminar/desactivar: operación CERRADA o con movimientos")
    # No hay active en operations; se usa CERRADA como baja lógica.
    op.estado = "CERRADA"
    op.fecha_cierre = datetime.date.today()
    obs = (op.observaciones or "").strip()
    op.observaciones = (obs + ("\n" if obs else "") + "BAJA LOGICA V1.5").strip()
    db.commit(); db.refresh(op)
    return op

def listar_movimientos(db: Session, estado: str | None=None, folio_operacion: str | None=None, tipo: str | None=None):
    q = db.query(models.InventoryMovement)
    if estado:
        q = q.filter(models.InventoryMovement.estado == estado)
    if folio_operacion:
        q = q.filter(models.InventoryMovement.folio_operacion == folio_operacion)
    if tipo:
        q = q.filter(models.InventoryMovement.tipo_movimiento == tipo)
    return q.order_by(models.InventoryMovement.fecha.desc(), models.InventoryMovement.hora.desc()).all()

def anular_movimiento(db: Session, movement_id: str, usuario: str, motivo: str):
    mov = db.query(models.InventoryMovement).filter(models.InventoryMovement.id == movement_id).with_for_update().first()
    if not mov:
        raise ValueError("Movimiento no existe")
    if mov.estado != "VALIDO":
        raise ValueError("El movimiento ya está ANULADO")
    op = db.query(models.Operation).filter(models.Operation.code == mov.folio_operacion).first()
    if not op or op.estado != "ACTIVA":
        raise ValueError("Solo se pueden anular movimientos de una operación ACTIVA")
    lock_movement_stock(db,mov.folio_producto,mov.bodega_origen_id,mov.bodega_destino_id,mov.id_palet_mixto)
    if mov.bodega_destino_id:
        snap=stock_snapshot(db,mov.folio_producto,mov.bodega_destino_id,mov.id_palet_mixto)
        for key,amount in [('palets',mov.palets),('piezas',mov.piezas),('peso_mt',mov.peso_mt)]:
            if amount>snap['stock_'+key]+Decimal('0.000001'):
                raise ValueError('No se puede eliminar: la mercancía ya se utilizó en salidas. Revisa y anula primero las salidas correspondientes.')
    stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    audit = f"[ANULADO {stamp} por {usuario}] Motivo: {motivo}"
    mov.observaciones = ((mov.observaciones or "").strip() + ("\n" if mov.observaciones else "") + audit).strip()
    mov.estado = "ANULADO"
    db.commit(); db.refresh(mov)
    return mov


def reactivar_movimiento(db:Session,movement_id:str,usuario:str,motivo:str):
    mov=db.query(models.InventoryMovement).filter(models.InventoryMovement.id==movement_id).with_for_update().first()
    if not mov:raise ValueError('Movimiento no existe')
    if mov.estado!='ANULADO':raise ValueError('El movimiento ya está activo')
    validar_operacion_activa(db,mov.folio_operacion)
    lock_movement_stock(db,mov.folio_producto,mov.bodega_origen_id,mov.bodega_destino_id,mov.id_palet_mixto)
    if mov.bodega_origen_id:
        # Restoring an outgoing entry must consume the stock available now.
        snap=stock_snapshot(db,mov.folio_producto,mov.bodega_origen_id,mov.id_palet_mixto)
        for key,amount in [('palets',mov.palets),('piezas',mov.piezas),('peso_mt',mov.peso_mt)]:
            if amount>snap['stock_'+key]+Decimal('0.000001'):
                raise ValueError('No se puede reactivar: stock insuficiente en origen.')
    stamp=datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    mov.observaciones=((mov.observaciones or '').strip()+f'\n[REACTIVADO {stamp} por {usuario}] Motivo: {motivo}').strip()
    mov.estado='VALIDO';db.commit();db.refresh(mov);return mov
