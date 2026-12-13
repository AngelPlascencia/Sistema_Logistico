from sqlalchemy import text
from .database import engine

PRODUCT_DIMENSIONS_PATCH = """
ALTER TABLE products ADD COLUMN IF NOT EXISTS largo_m NUMERIC;
ALTER TABLE products ADD COLUMN IF NOT EXISTS ancho_m NUMERIC;
ALTER TABLE products ADD COLUMN IF NOT EXISTS alto_m NUMERIC;
"""

REFERENCE_DATA_PATCH = r"""
INSERT INTO inventory_movement_types
(code,effect,is_entrada,is_salida,requires_origin,requires_destination)
VALUES
('SALDO INICIAL',1,true,false,false,true),
('RECEPCION BODEGA',1,true,false,false,true),
('CARGA A BUQUE',-1,false,true,true,true),
('DEVOLUCION BUQUE',1,true,false,true,true),
('TRANSFERENCIA BODEGA',0,true,true,true,true),
('AJUSTE ENTRADA',1,true,false,false,true),
('AJUSTE SALIDA',-1,false,true,true,false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO users (username,password_hash,role,active)
VALUES
('SISTEMA','PENDIENTE_CONFIGURAR','ADMIN',true)
ON CONFLICT (username) DO NOTHING;
"""

STOCK_VIEWS_PATCH = r"""
CREATE OR REPLACE VIEW v_stock_disponible AS
WITH ledger AS (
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

CREATE OR REPLACE VIEW v_inventario_bodegas AS
SELECT
  bodega_id,
  producto_id,
  stock_palets AS "PALETS ENTRADA",
  0::numeric AS "PALETS SALIDA",
  stock_palets AS "STOCK PALETS",
  stock_piezas AS "PIEZAS ENTRADA",
  0::numeric AS "PIEZAS SALIDA",
  stock_piezas AS "STOCK PIEZAS",
  stock_peso_mt AS "PESO ENTRADA MT",
  0::numeric AS "PESO SALIDA MT",
  stock_peso_mt AS "STOCK PESO MT",
  CASE WHEN stock_peso_mt=0 THEN 'SIN STOCK' ELSE 'CON STOCK' END AS "ESTADO"
FROM v_stock_disponible
WHERE bodega_tipo='ALMACEN';

CREATE OR REPLACE VIEW v_cantidades_en_buque AS
SELECT * FROM v_stock_disponible WHERE bodega_tipo='BUQUE';

CREATE OR REPLACE FUNCTION stock_disponible(
  p_producto TEXT,
  p_bodega TEXT,
  p_id_mixto TEXT DEFAULT '',
  p_col TEXT DEFAULT 'peso_mt'
)
RETURNS NUMERIC AS $$
  SELECT CASE
    WHEN lower(p_col)='palets' THEN COALESCE(stock_palets,0)
    WHEN lower(p_col)='piezas' THEN COALESCE(stock_piezas,0)
    ELSE COALESCE(stock_peso_mt,0)
  END
  FROM v_stock_disponible
  WHERE UPPER(BTRIM(producto_id))=UPPER(BTRIM(p_producto))
    AND UPPER(BTRIM(bodega_id))=UPPER(BTRIM(p_bodega))
    AND COALESCE(NULLIF(BTRIM(id_palet_mixto),''),'')=
        COALESCE(NULLIF(BTRIM(p_id_mixto),''),'')
$$ LANGUAGE SQL STABLE;
"""

STOCK_TRIGGER_PATCH = r"""
CREATE OR REPLACE FUNCTION trg_valida_stock() RETURNS TRIGGER AS $$
DECLARE
  v_palets NUMERIC := 0;
  v_piezas NUMERIC := 0;
  v_peso NUMERIC := 0;
BEGIN
  IF NEW.estado = 'VALIDO'
     AND NEW.tipo_movimiento IN ('CARGA A BUQUE','TRANSFERENCIA BODEGA','AJUSTE SALIDA')
     AND NEW.bodega_origen_id IS NOT NULL THEN

    SELECT
      COALESCE(stock_palets,0),
      COALESCE(stock_piezas,0),
      COALESCE(stock_peso_mt,0)
    INTO v_palets, v_piezas, v_peso
    FROM v_stock_disponible
    WHERE UPPER(BTRIM(bodega_id)) = UPPER(BTRIM(NEW.bodega_origen_id))
      AND UPPER(BTRIM(producto_id)) = UPPER(BTRIM(NEW.folio_producto))
      AND COALESCE(NULLIF(BTRIM(id_palet_mixto),''),'') =
          COALESCE(NULLIF(BTRIM(NEW.id_palet_mixto),''),'');

    IF NEW.palets > 0 AND COALESCE(v_palets,0) + 0.000001 < NEW.palets THEN
      RAISE EXCEPTION 'STOCK_INSUFICIENTE_PALETS: bodega %, producto %, disponible %, solicitado %',
        NEW.bodega_origen_id, NEW.folio_producto, COALESCE(v_palets,0), NEW.palets;
    END IF;

    IF NEW.piezas > 0 AND COALESCE(v_piezas,0) + 0.000001 < NEW.piezas THEN
      RAISE EXCEPTION 'STOCK_INSUFICIENTE_PIEZAS: bodega %, producto %, disponible %, solicitado %',
        NEW.bodega_origen_id, NEW.folio_producto, COALESCE(v_piezas,0), NEW.piezas;
    END IF;

    IF NEW.peso_mt > 0 AND COALESCE(v_peso,0) + 0.000001 < NEW.peso_mt THEN
      RAISE EXCEPTION 'STOCK_INSUFICIENTE_PESO: bodega %, producto %, disponible %, solicitado %',
        NEW.bodega_origen_id, NEW.folio_producto, COALESCE(v_peso,0), NEW.peso_mt;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS valida_stock ON inventory_movements;
CREATE TRIGGER valida_stock
BEFORE INSERT OR UPDATE ON inventory_movements
FOR EACH ROW EXECUTE FUNCTION trg_valida_stock();
"""

def apply_runtime_patches():
    """Parches idempotentes para bases nuevas, vacías o ya existentes."""
    with engine.begin() as conn:
        conn.execute(text(PRODUCT_DIMENSIONS_PATCH))
        # 1) Restaurar referencias requeridas por llaves foráneas.
        conn.execute(text(REFERENCE_DATA_PATCH))
        # 2) Crear/reparar las vistas antes del trigger que depende de ellas.
        # CREATE OR REPLACE VIEW must preserve existing column types. The stable
        # DDL uses integer zeros; older runtime patches used numeric zeros.
        column_types = dict(conn.execute(text("""
            SELECT a.attname, pg_catalog.format_type(a.atttypid, a.atttypmod)
            FROM pg_catalog.pg_attribute a
            WHERE a.attrelid = to_regclass('v_inventario_bodegas')
              AND a.attname IN ('PALETS SALIDA', 'PIEZAS SALIDA', 'PESO SALIDA MT')
              AND a.attnum > 0 AND NOT a.attisdropped
        """)).all())
        views_patch = STOCK_VIEWS_PATCH
        for column in ('PALETS SALIDA', 'PIEZAS SALIDA', 'PESO SALIDA MT'):
            column_type = column_types.get(column, 'integer')
            views_patch = views_patch.replace(
                f'0::numeric AS "{column}"', f'0::{column_type} AS "{column}"'
            )
        conn.execute(text(views_patch))
        # 3) Reinstalar el trigger con la lógica vigente.
        conn.execute(text(STOCK_TRIGGER_PATCH))
