from pydantic import BaseModel, Field, SecretStr
from typing import Optional
from datetime import date, time, datetime
from decimal import Decimal

# --- Catalogos ---
class WarehouseCreate(BaseModel):
    code: str = Field(..., example="ALM-01")
    name: str
    type: str = Field(..., example="ALMACEN") # ALMACEN/BUQUE
    active: bool = True

class ProductCreate(BaseModel):
    code: str = Field(..., example="PRD-001")
    name_es: str
    name_en: Optional[str] = None
    product_type: str = "REGULAR"
    piezas_por_palet: Optional[Decimal] = None
    peso_mt_por_palet: Optional[Decimal] = None
    unidad: str = "PIEZAS"
    largo_m: Optional[Decimal] = Field(None, gt=0, allow_inf_nan=False)
    ancho_m: Optional[Decimal] = Field(None, gt=0, allow_inf_nan=False)
    alto_m: Optional[Decimal] = Field(None, gt=0, allow_inf_nan=False)

class OperationCreate(BaseModel):
    code: str = Field(..., example="OP-2026-001")
    buque_viaje: str
    fecha_inicio: Optional[date] = None
    responsable: str
    terminal_muelle: Optional[str] = None


class ProductUpdate(BaseModel):
    name_es: Optional[str] = None
    name_en: Optional[str] = None
    product_type: Optional[str] = None
    piezas_por_palet: Optional[Decimal] = None
    peso_mt_por_palet: Optional[Decimal] = None
    unidad: Optional[str] = None
    active: Optional[bool] = None
    largo_m: Optional[Decimal] = Field(None, gt=0, allow_inf_nan=False)
    ancho_m: Optional[Decimal] = Field(None, gt=0, allow_inf_nan=False)
    alto_m: Optional[Decimal] = Field(None, gt=0, allow_inf_nan=False)

class WarehouseUpdate(BaseModel):
    name: Optional[str] = None
    type: Optional[str] = None
    active: Optional[bool] = None
    observaciones: Optional[str] = None

class OperationUpdate(BaseModel):
    buque_viaje: Optional[str] = None
    fecha_inicio: Optional[date] = None
    responsable: Optional[str] = None
    terminal_muelle: Optional[str] = None
    observaciones: Optional[str] = None
    estado: Optional[str] = None

class MovementVoidRequest(BaseModel):
    usuario: str = "SISTEMA"
    motivo: str = Field(..., min_length=2)

class MovementDeleteRequest(MovementVoidRequest):
    password: SecretStr = Field(..., min_length=1, max_length=128)

# --- Recepcion Contextual (REEMPLAZA VBA RegistrarRecepcion) ---
class RecepcionRequest(BaseModel):
    weigh_ticket_id: Optional[str] = Field(default=None,max_length=100)
    """Equivalente a RECEPCION D5-D13 en V8"""
    folio_operacion: str = Field(..., description="D5 - debe existir y ACTIVA")
    folio_producto: str = Field(..., description="D6")
    bodega_destino_id: str = Field(..., description="D7 - debe ser ALMACEN y activa")
    palets: Decimal = Field(0, ge=0, description="D8")
    piezas: Decimal = Field(0, ge=0, description="D9")
    peso_mt: Decimal = Field(0, ge=0, description="D10")
    id_palet_mixto: Optional[str] = Field(None, description="D11 - requerido si producto MIXTO")
    responsable: str = Field(..., description="D12")
    observaciones: Optional[str] = Field(None, description="D13")

    class Config:
        json_schema_extra = {
            "example": {
                "folio_operacion": "OP-2026-001",
                "folio_producto": "PRD-001",
                "bodega_destino_id": "ALM-02",
                "palets": 1,
                "piezas": 45,
                "peso_mt": 1.125,
                "responsable": "CHONTAL",
                "observaciones": "Recepción contextual"
            }
        }

# --- Carga a Buque (REEMPLAZA VBA RegistrarCargaBuque + StockDisponible) ---
class CargaBuqueRequest(BaseModel):
    """Equivalente a CARGA_BUQUE D5-D14 + validación stock"""
    folio_operacion: str
    folio_producto: str
    bodega_origen_id: str = Field(..., description="D7 ALMACEN")
    bodega_destino_id: str = Field(..., description="D8 BODEGA BUQUE")
    palets: Decimal = Field(0, ge=0)
    piezas: Decimal = Field(0, ge=0)
    peso_mt: Decimal = Field(0, ge=0)
    id_palet_mixto: Optional[str] = Field(None, description="Solo para producto MIXTO; para REGULAR usar null")
    responsable: str
    observaciones: Optional[str] = None

    class Config:
        json_schema_extra = {
            "example": {
                "folio_operacion": "OP-2026-001",
                "folio_producto": "PRD-001",
                "bodega_origen_id": "ALM-01",
                "bodega_destino_id": "BUQ-02",
                "palets": 1,
                "piezas": 45,
                "peso_mt": 1.125,
                "id_palet_mixto": None,
                "responsable": "CHONTAL",
                "observaciones": "NA"
            }
        }

# --- Mixtos ---
class ComponenteMixtoRequest(BaseModel):
    """Equivalente a PALETS_MIXTOS D5-D13 -> DETALLE_MIXTOS"""
    folio_operacion: str
    parent_product_code: str = Field(..., description="Debe ser TIPO=MIXTO")
    id_palet_mixto: str = Field(..., example="PM-010")
    componente_code: str
    descripcion_componente: str
    piezas: Decimal = Field(0, ge=0)
    peso_mt: Decimal = Field(0, ge=0)
    responsable: str

# --- Responses ---
class StockDisponibleResponse(BaseModel):
    producto_id: str
    bodega_id: str
    id_palet_mixto: Optional[str] = None
    stock_palets: Decimal
    stock_piezas: Decimal
    stock_peso_mt: Decimal

class MovementResponse(BaseModel):
    id: str
    fecha: date
    tipo_movimiento: str
    folio_producto: str
    bodega_origen_id: Optional[str]
    bodega_destino_id: Optional[str]
    peso_mt: Decimal
    estado: str


# Usuarios y autenticación
class LoginRequest(BaseModel):
    username: str
    password: str

class TokenResponse(BaseModel):
    database_epoch: str = "0"
    permissions: list[str] = Field(default_factory=lambda:["recepcion","carga","bascula"])
    simplified: bool = False
    operation_code: Optional[str] = None
    operation_name: Optional[str] = None
    access_token: str
    token_type: str = "bearer"
    username: str
    role: str

class UserCreate(BaseModel):
    permissions: list[str] = Field(default_factory=lambda:["recepcion","carga","bascula"])
    simplified: bool = False
    operation_code: Optional[str] = None
    username: str
    password: str = Field(..., min_length=6)
    role: str = "OPERADOR"

class UserUpdate(BaseModel):
    permissions: Optional[list[str]] = None
    simplified: Optional[bool] = None
    operation_code: Optional[str] = None
    password: Optional[str] = Field(None, min_length=6)
    role: Optional[str] = None
    active: Optional[bool] = None

class UserResponse(BaseModel):
    database_epoch: str = "0"
    permissions: list[str] = Field(default_factory=lambda:["recepcion","carga","bascula"])
    simplified: bool = False
    operation_code: Optional[str] = None
    operation_name: Optional[str] = None
    username: str
    role: str
    active: bool

    class Config:
        from_attributes = True
