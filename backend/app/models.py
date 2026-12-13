from sqlalchemy import Column, String, Numeric, Boolean, Date, Time, DateTime, Text, ForeignKey, CheckConstraint, JSON, Integer, LargeBinary
from sqlalchemy.sql import func
from .database import Base
import datetime

class Operation(Base):
    __tablename__ = "operations"
    code = Column(String, primary_key=True) # OP-2026-001
    buque_viaje = Column(String)
    fecha_inicio = Column(Date)
    fecha_cierre = Column(Date)
    responsable = Column(String)
    estado = Column(String, default="ACTIVA") # ACTIVA/CERRADA
    terminal_muelle = Column(String)
    observaciones = Column(Text)

class Warehouse(Base):
    __tablename__ = "warehouses"
    code = Column(String, primary_key=True) # ALM-01, BUQ-01
    name = Column(String)
    type = Column(String) # ALMACEN / BUQUE
    active = Column(Boolean, default=True)
    observaciones = Column(Text)

class Product(Base):
    __tablename__ = "products"
    code = Column(String, primary_key=True) # PRD-001
    name_es = Column(String)
    name_en = Column(String)
    product_type = Column(String, default="REGULAR") # REGULAR/MIXTO
    piezas_por_palet = Column(Numeric)
    peso_mt_por_palet = Column(Numeric)
    active = Column(Boolean, default=True)
    unidad = Column(String, default="PIEZAS")
    largo_m = Column(Numeric, nullable=True)
    ancho_m = Column(Numeric, nullable=True)
    alto_m = Column(Numeric, nullable=True)

class InventoryMovementType(Base):
    __tablename__ = "inventory_movement_types"
    code = Column(String, primary_key=True)
    effect = Column(Numeric)
    is_entrada = Column(Boolean)
    is_salida = Column(Boolean)
    requires_origin = Column(Boolean)
    requires_destination = Column(Boolean)

class User(Base):
    __tablename__ = "users"
    username = Column(String, primary_key=True)
    password_hash = Column(String)
    role = Column(String, default="OPERADOR") # ADMIN, OPERADOR, SUPERVISOR, CONSULTA
    active = Column(Boolean, default=True)

class InventoryMovement(Base):
    __tablename__ = "inventory_movements"
    id = Column(String, primary_key=True) # MOV-yyyymmdd-hhnnss-xxxxx
    fecha = Column(Date, default=datetime.date.today)
    hora = Column(Time, default=lambda: datetime.datetime.now().time())
    folio_operacion = Column(String, ForeignKey("operations.code"))
    tipo_movimiento = Column(String, ForeignKey("inventory_movement_types.code"))
    bodega_origen_id = Column(String, ForeignKey("warehouses.code"), nullable=True)
    bodega_destino_id = Column(String, ForeignKey("warehouses.code"), nullable=True)
    folio_producto = Column(String, ForeignKey("products.code"))
    id_palet_mixto = Column(String, nullable=True)
    palets = Column(Numeric, default=0)
    piezas = Column(Numeric, default=0)
    peso_mt = Column(Numeric, default=0)
    responsable = Column(String)
    observaciones = Column(Text)
    estado = Column(String, default="VALIDO")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    created_by = Column(String, ForeignKey("users.username"))

    __table_args__ = (
        CheckConstraint("id NOT LIKE 'SYS-SHARED-%'", name="chk_not_system"),
        CheckConstraint("palets>=0 AND piezas>=0 AND peso_mt>=0", name="chk_non_negative"),
    )

class MixedPallet(Base):
    __tablename__ = "mixed_pallets"
    id = Column(String, primary_key=True) # PM-010
    parent_product_code = Column(String, ForeignKey("products.code"))
    operation_code = Column(String, ForeignKey("operations.code"))

class MixedPalletDetail(Base):
    __tablename__ = "mixed_pallet_details"
    id = Column(String, primary_key=True) # MIX-yyyymmdd-hhnnss-xxxxx
    folio_operacion = Column(String, ForeignKey("operations.code"))
    parent_product_code = Column(String, ForeignKey("products.code"))
    id_palet_mixto = Column(String, ForeignKey("mixed_pallets.id"))
    componente_code = Column(String, ForeignKey("products.code"))
    descripcion_componente = Column(String)
    piezas = Column(Numeric, default=0)
    peso_mt = Column(Numeric, default=0)
    responsable = Column(String)
    active = Column(Boolean, default=True)

# Independent weighbridge documents. These never write inventory_movements.
class WeighTicket(Base):
    __tablename__ = 'weigh_tickets'
    id = Column(String, primary_key=True)
    fecha = Column(Date, nullable=False, index=True)
    data = Column(JSON, nullable=False)
    revision = Column(Integer, nullable=False, default=1)
    created_by = Column(String, ForeignKey('users.username'), nullable=False)
    updated_by = Column(String, ForeignKey('users.username'), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class WeighTicketRevision(Base):
    __tablename__ = 'weigh_ticket_revisions'
    ticket_id = Column(String, ForeignKey('weigh_tickets.id'), primary_key=True)
    revision = Column(Integer, primary_key=True)
    data = Column(JSON, nullable=False)
    changed_by = Column(String, ForeignKey('users.username'), nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now())

class WeighCaptureDefaults(Base):
    __tablename__ = 'weigh_capture_defaults'
    username = Column(String, ForeignKey('users.username'), primary_key=True)
    data = Column(JSON, nullable=False)

# Descriptive floor plans, independent from the stock ledger.
class SpatialPlan(Base):
    __tablename__ = 'spatial_plans'
    warehouse_code = Column(String, ForeignKey('warehouses.code'), primary_key=True)
    data = Column(JSON, nullable=False)
    revision = Column(Integer, nullable=False)
    updated_by = Column(String, ForeignKey('users.username'), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class SpatialPlanRevision(Base):
    __tablename__ = 'spatial_plan_revisions'
    warehouse_code = Column(String, ForeignKey('warehouses.code'), primary_key=True)
    revision = Column(Integer, primary_key=True)
    data = Column(JSON, nullable=False)
    changed_by = Column(String, ForeignKey('users.username'), nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now())

class WeighTicketCancellation(Base):
    __tablename__ = 'weigh_ticket_cancellations'
    ticket_id = Column(String, ForeignKey('weigh_tickets.id'), primary_key=True)
    revision = Column(Integer, nullable=False)
    motivo = Column(Text, nullable=False)
    changed_by = Column(String, ForeignKey('users.username'), nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now())


class WeighReportFile(Base):
    __tablename__ = 'weigh_report_files'
    id = Column(String, primary_key=True)
    fecha = Column(Date, nullable=False, index=True)
    desde = Column(Date, nullable=False)
    hasta = Column(Date, nullable=False)
    parameters = Column(JSON, nullable=False)
    sources = Column(JSON, nullable=False)
    xlsx = Column(LargeBinary, nullable=False)
    pdf = Column(LargeBinary, nullable=False)
    created_by = Column(String, ForeignKey('users.username'), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class WeighReportFileCancellation(Base):
    __tablename__ = 'weigh_report_file_cancellations'
    file_id = Column(String, ForeignKey('weigh_report_files.id'), primary_key=True)
    changed_by = Column(String, ForeignKey('users.username'), nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now())


class WeighTicketReceipt(Base):
    __tablename__ = 'weigh_ticket_receipts'
    movement_id = Column(String, ForeignKey('inventory_movements.id'), primary_key=True)
    ticket_id = Column(String, ForeignKey('weigh_tickets.id'), nullable=False, index=True)
    created_by = Column(String, ForeignKey('users.username'), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class UserOperationAccess(Base):
    __tablename__ = 'user_operation_access'
    username = Column(String, ForeignKey('users.username'), primary_key=True)
    operation_code = Column(String, ForeignKey('operations.code'), nullable=True)
    permissions = Column(JSON, nullable=False, default=lambda:['recepcion','carga','bascula'])
    assigned_by = Column(String, ForeignKey('users.username'), nullable=False)
    assigned_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class UserAccessRevision(Base):
    __tablename__ = 'user_access_revisions'
    id = Column(Integer, primary_key=True, autoincrement=True)
    username = Column(String, ForeignKey('users.username'), nullable=False)
    operation_code = Column(String, nullable=True)
    simplified = Column(Boolean, nullable=False)
    permissions = Column(JSON, nullable=False, default=list)
    changed_by = Column(String, ForeignKey('users.username'), nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now())


class UnitReceiptConfirmation(Base):
    __tablename__ = 'unit_receipt_confirmations'
    ticket_id = Column(String, ForeignKey('weigh_tickets.id'), primary_key=True)
    data = Column(JSON, nullable=False)
    created_by = Column(String, ForeignKey('users.username'), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class ApplicationAppearance(Base):
    __tablename__ = 'application_appearance'
    id = Column(Integer, primary_key=True)
    fondo = Column(String(7), nullable=False)
    tinta = Column(String(7), nullable=False)
    changed_by = Column(String, ForeignKey('users.username'), nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class SystemRuntimeState(Base):
    __tablename__ = 'system_runtime_state'
    id = Column(Integer, primary_key=True, autoincrement=False)
    auth_epoch = Column(String(32), nullable=False, default='0')
    restored_by = Column(String, nullable=True)
    restored_at = Column(DateTime(timezone=True), nullable=True)
