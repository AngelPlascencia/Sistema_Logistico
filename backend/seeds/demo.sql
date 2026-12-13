-- Datos de demostración opcionales. No se ejecutan al iniciar PostgreSQL.
-- Solo catálogos: no crea usuarios, movimientos ni stock.
-- ON CONFLICT conserva los registros existentes, sin sobrescribirlos.
BEGIN;

INSERT INTO warehouses (code,name,type,active) VALUES
('ALM-01','BODEGA 1','ALMACEN',true),
('ALM-02','BODEGA 2','ALMACEN',true),
('ALM-03','BODEGA 3','ALMACEN',true),
('BUQ-01','BODEGA BUQUE 1','BUQUE',true),
('BUQ-02','BODEGA BUQUE 2','BUQUE',true),
('BUQ-03','BODEGA BUQUE 3','BUQUE',true),
('BUQ-04','BODEGA BUQUE 4','BUQUE',true),
('BUQ-05','BODEGA BUQUE 5','BUQUE',true),
('BUQ-06','BODEGA BUQUE 6','BUQUE',true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO products (code,name_es,product_type,piezas_por_palet,peso_mt_por_palet,unidad,active) VALUES
('PRD-001','LECHEEE','REGULAR',45,1.125,'PIEZAS',true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO operations (code,buque_viaje,fecha_inicio,responsable,estado,terminal_muelle) VALUES
('OP-2026-001','MV CARMITA · VOYAGE 01','2026-09-03','CHONTAL','ACTIVA','ASIPONA PAJARITOS · MUELLE 2 NORTE'),
('OP-2026-002','MV CARMITA · VOYAGE 02','2026-09-03','CHONTAL','ACTIVA','ASIPONA PAJARITOS · MUELLE 02')
ON CONFLICT (code) DO NOTHING;

COMMIT;
