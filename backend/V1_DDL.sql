-- ============================================================
-- SISTEMA LOGISTICO V1 - ESQUEMA BASE DE INICIALIZACIÓN
-- Fuente: SISTEMA_LOGISTICO_V8_RECEPCION_CONTEXTUAL.xlsm
-- Fecha congelación: 2026-09-25
-- Auditorías: 6,7,8,9,10 cerradas
-- v1.9.1: ejemplos separados en seeds/demo.sql; estructura histórica conservada.
-- ============================================================

-- 1. CATÁLOGOS
CREATE TABLE operations (
  code TEXT PRIMARY KEY, -- OP-2026-001
  buque_viaje TEXT,
  fecha_inicio DATE,
  fecha_cierre DATE,
  responsable TEXT,
  estado TEXT CHECK (estado IN ('ACTIVA','CERRADA')) DEFAULT 'ACTIVA',
  terminal_muelle TEXT,
  observaciones TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE warehouses (
  code TEXT PRIMARY KEY, -- ALM-01, BUQ-01
  name TEXT,
  type TEXT CHECK (type IN ('ALMACEN','BUQUE')),
  active BOOLEAN DEFAULT true,
  observaciones TEXT
);

CREATE TABLE products (
  code TEXT PRIMARY KEY, -- PRD-001
  name_es TEXT,
  name_en TEXT,
  product_type TEXT CHECK (product_type IN ('REGULAR','MIXTO')) DEFAULT 'REGULAR',
  piezas_por_palet NUMERIC,
  peso_mt_por_palet NUMERIC,
  peso_mt_por_pieza NUMERIC GENERATED ALWAYS AS (peso_mt_por_palet / NULLIF(piezas_por_palet,0)) STORED,
  active BOOLEAN DEFAULT true,
  unidad TEXT DEFAULT 'PIEZAS',
  id_palet_mixto_default TEXT,
  observaciones TEXT
);

CREATE TABLE inventory_movement_types (
  code TEXT PRIMARY KEY,
  effect INT CHECK (effect IN (-1,0,1)),
  is_entrada BOOLEAN,
  is_salida BOOLEAN,
  requires_origin BOOLEAN,
  requires_destination BOOLEAN
);

INSERT INTO inventory_movement_types VALUES
('SALDO INICIAL',1,true,false,false,true),
('RECEPCION BODEGA',1,true,false,false,true),
('CARGA A BUQUE',-1,false,true,true,true),
('DEVOLUCION BUQUE',1,true,false,true,true),
('TRANSFERENCIA BODEGA',0,true,true,true,true),
('AJUSTE ENTRADA',1,true,false,false,true),
('AJUSTE SALIDA',-1,false,true,true,false)
ON CONFLICT DO NOTHING;

CREATE TABLE users (
  username TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  role TEXT CHECK (role IN ('ADMIN','OPERADOR','SUPERVISOR','CONSULTA')) DEFAULT 'OPERADOR',
  active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. NÚCLEO TRANSACCIONAL (reemplaza MOVIMIENTOS)
CREATE TABLE inventory_movements (
  id TEXT PRIMARY KEY, -- MOV-yyyymmdd-hhnnss-xxxxx o UUID
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  hora TIME DEFAULT CURRENT_TIME,
  folio_operacion TEXT REFERENCES operations(code),
  tipo_movimiento TEXT REFERENCES inventory_movement_types(code) NOT NULL,
  bodega_origen_id TEXT REFERENCES warehouses(code),
  bodega_destino_id TEXT REFERENCES warehouses(code),
  folio_producto TEXT REFERENCES products(code) NOT NULL,
  id_palet_mixto TEXT,
  palets NUMERIC DEFAULT 0 CHECK (palets>=0),
  piezas NUMERIC DEFAULT 0 CHECK (piezas>=0),
  peso_mt NUMERIC DEFAULT 0 CHECK (peso_mt>=0),
  responsable TEXT,
  observaciones TEXT,
  estado TEXT DEFAULT 'VALIDO' CHECK (estado IN ('VALIDO','ANULADO')),
  created_at TIMESTAMPTZ DEFAULT now(),
  created_by TEXT REFERENCES users(username),
  CONSTRAINT chk_not_system CHECK (id NOT LIKE 'SYS-SHARED-%' AND COALESCE(estado,'')!='SISTEMA'),
  CONSTRAINT chk_cantidades CHECK (palets>0 OR piezas>0 OR peso_mt>0)
);

CREATE INDEX idx_mov_destino ON inventory_movements(bodega_destino_id);
CREATE INDEX idx_mov_origen ON inventory_movements(bodega_origen_id);
CREATE INDEX idx_mov_producto ON inventory_movements(folio_producto);
CREATE INDEX idx_mov_operacion ON inventory_movements(folio_operacion);
CREATE INDEX idx_mov_tipo ON inventory_movements(tipo_movimiento);

-- 3. PALETS MIXTOS (reemplaza DETALLE_MIXTOS + PALETS_MIXTOS)
CREATE TABLE mixed_pallets (
  id TEXT PRIMARY KEY, -- PM-010
  parent_product_code TEXT REFERENCES products(code),
  operation_code TEXT REFERENCES operations(code),
  created_at TIMESTAMPTZ DEFAULT now(),
  created_by TEXT REFERENCES users(username)
);

CREATE TABLE mixed_pallet_details (
  id TEXT PRIMARY KEY, -- MIX-yyyymmdd-hhnnss-xxxxx
  folio_operacion TEXT REFERENCES operations(code),
  parent_product_code TEXT REFERENCES products(code),
  id_palet_mixto TEXT REFERENCES mixed_pallets(id) ON DELETE CASCADE,
  componente_code TEXT REFERENCES products(code),
  descripcion_componente TEXT,
  piezas NUMERIC DEFAULT 0 CHECK (piezas>=0),
  peso_mt NUMERIC DEFAULT 0 CHECK (peso_mt>=0),
  responsable TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  active BOOLEAN DEFAULT true,
  observaciones TEXT
);

-- 4. VISTAS QUE REEMPLAZAN 2600 FÓRMULAS DE EXCEL
CREATE OR REPLACE VIEW v_stock_disponible AS
WITH ledger AS (
  -- Todo movimiento hacia un destino SUMA inventario en ese destino.
  SELECT
    m.bodega_destino_id AS bodega_id,
    m.folio_producto AS producto_id,
    m.id_palet_mixto,
    m.palets AS palets,
    m.piezas AS piezas,
    m.peso_mt AS peso_mt
  FROM inventory_movements m
  WHERE m.estado='VALIDO' AND m.bodega_destino_id IS NOT NULL

  UNION ALL

  -- Todo movimiento desde un origen RESTA inventario en ese origen.
  SELECT
    m.bodega_origen_id AS bodega_id,
    m.folio_producto AS producto_id,
    m.id_palet_mixto,
    -m.palets AS palets,
    -m.piezas AS piezas,
    -m.peso_mt AS peso_mt
  FROM inventory_movements m
  WHERE m.estado='VALIDO' AND m.bodega_origen_id IS NOT NULL
)
SELECT
  w.code AS bodega_id,
  w.type AS bodega_tipo,
  l.producto_id,
  l.id_palet_mixto,
  SUM(l.palets) AS stock_palets,
  SUM(l.piezas) AS stock_piezas,
  SUM(l.peso_mt) AS stock_peso_mt
FROM ledger l
JOIN warehouses w ON w.code=l.bodega_id
GROUP BY w.code, w.type, l.producto_id, l.id_palet_mixto;

-- Vista compatible con INVENTARIO_BODEGAS (reemplaza 2600 fórmulas)
CREATE OR REPLACE VIEW v_inventario_bodegas AS
SELECT 
  bodega_id,
  producto_id,
  stock_palets as "PALETS ENTRADA" , -- se calcula como stock actual, no entrada/salida separada en V1 (simplificado)
  0 as "PALETS SALIDA",
  stock_palets as "STOCK PALETS",
  stock_piezas as "PIEZAS ENTRADA",
  0 as "PIEZAS SALIDA",
  stock_piezas as "STOCK PIEZAS",
  stock_peso_mt as "PESO ENTRADA MT",
  0 as "PESO SALIDA MT",
  stock_peso_mt as "STOCK PESO MT",
  CASE WHEN stock_peso_mt=0 THEN 'SIN STOCK' ELSE 'CON STOCK' END as "ESTADO"
FROM v_stock_disponible
WHERE bodega_tipo='ALMACEN';

CREATE OR REPLACE VIEW v_cantidades_en_buque AS
SELECT * FROM v_stock_disponible WHERE bodega_tipo='BUQUE';

-- 5. FUNCIONES (reemplazan VBA)

-- StockDisponible VBA -> SQL
CREATE OR REPLACE FUNCTION stock_disponible(p_producto TEXT, p_bodega TEXT, p_id_mixto TEXT DEFAULT '', p_col TEXT DEFAULT 'peso_mt')
RETURNS NUMERIC AS $$
  SELECT CASE 
    WHEN lower(p_col)='palets' THEN COALESCE(stock_palets,0)
    WHEN lower(p_col)='piezas' THEN COALESCE(stock_piezas,0)
    ELSE COALESCE(stock_peso_mt,0)
  END
  FROM v_stock_disponible
  WHERE producto_id=p_producto AND bodega_id=p_bodega AND COALESCE(id_palet_mixto,'')=COALESCE(p_id_mixto,'')
$$ LANGUAGE SQL STABLE;

-- Validación de tipos
CREATE OR REPLACE FUNCTION es_entrada(p_tipo TEXT) RETURNS BOOLEAN AS $$
  SELECT is_entrada FROM inventory_movement_types WHERE code=p_tipo
$$ LANGUAGE SQL;

CREATE OR REPLACE FUNCTION es_salida(p_tipo TEXT) RETURNS BOOLEAN AS $$
  SELECT is_salida FROM inventory_movement_types WHERE code=p_tipo
$$ LANGUAGE SQL;

-- 6. TRIGGER validación stock (palets + piezas + peso; misma lógica que API)
CREATE OR REPLACE FUNCTION trg_valida_stock() RETURNS TRIGGER AS $$
DECLARE
  v_palets NUMERIC := 0;
  v_piezas NUMERIC := 0;
  v_peso NUMERIC := 0;
BEGIN
  IF NEW.tipo_movimiento IN ('CARGA A BUQUE','TRANSFERENCIA BODEGA','AJUSTE SALIDA') AND NEW.bodega_origen_id IS NOT NULL THEN
    SELECT COALESCE(stock_palets,0), COALESCE(stock_piezas,0), COALESCE(stock_peso_mt,0)
      INTO v_palets, v_piezas, v_peso
    FROM v_stock_disponible
    WHERE UPPER(BTRIM(bodega_id))=UPPER(BTRIM(NEW.bodega_origen_id))
      AND UPPER(BTRIM(producto_id))=UPPER(BTRIM(NEW.folio_producto))
      AND COALESCE(NULLIF(BTRIM(id_palet_mixto),''),'')=COALESCE(NULLIF(BTRIM(NEW.id_palet_mixto),''),'');

    IF NEW.palets > 0 AND COALESCE(v_palets,0)+0.000001 < NEW.palets THEN
      RAISE EXCEPTION 'STOCK_INSUFICIENTE_PALETS: bodega %, producto %, disponible %, solicitado %', NEW.bodega_origen_id, NEW.folio_producto, COALESCE(v_palets,0), NEW.palets;
    END IF;
    IF NEW.piezas > 0 AND COALESCE(v_piezas,0)+0.000001 < NEW.piezas THEN
      RAISE EXCEPTION 'STOCK_INSUFICIENTE_PIEZAS: bodega %, producto %, disponible %, solicitado %', NEW.bodega_origen_id, NEW.folio_producto, COALESCE(v_piezas,0), NEW.piezas;
    END IF;
    IF NEW.peso_mt > 0 AND COALESCE(v_peso,0)+0.000001 < NEW.peso_mt THEN
      RAISE EXCEPTION 'STOCK_INSUFICIENTE_PESO: bodega %, producto %, disponible %, solicitado %', NEW.bodega_origen_id, NEW.folio_producto, COALESCE(v_peso,0), NEW.peso_mt;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS valida_stock ON inventory_movements;
CREATE TRIGGER valida_stock BEFORE INSERT OR UPDATE ON inventory_movements FOR EACH ROW EXECUTE FUNCTION trg_valida_stock();

-- 7. Identidad técnica requerida por las referencias de auditoría.
-- No permite iniciar sesión. El administrador real se configura desde .env
-- por ensure_bootstrap_admin en la API. Los catálogos empiezan vacíos.
INSERT INTO users (username,password_hash,role,active) VALUES
('SISTEMA','PENDIENTE_CONFIGURAR','ADMIN',true)
ON CONFLICT (username) DO NOTHING;

-- Los ejemplos opcionales están en seeds/demo.sql; nunca se cargan aquí.
