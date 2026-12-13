export type Decimal = number | string;
export type Role = 'ADMIN' | 'SUPERVISOR' | 'OPERADOR' | 'CONSULTA';
export interface User {
    database_epoch?: string;
    simplified?: boolean;
    operation_code?: string|null;
    operation_name?: string|null;
    permissions?: string[];
    username: string;
    role: Role;
    active: boolean;
}
export interface Product {
    code: string;
    name_es: string;
    product_type: string;
    piezas_por_palet?: Decimal | null;
    peso_mt_por_palet?: Decimal | null;
    unidad: string;
    active: boolean;
    largo_m: Decimal | null;
    ancho_m: Decimal | null;
    alto_m: Decimal | null;
}
export interface Warehouse {
    code: string;
    name: string;
    type: string;
    active: boolean;
}
export interface Operation {
    code: string;
    buque_viaje: string;
    terminal_muelle: string;
    estado: string;
}
export interface Movement {
    id: string;
    fecha: string;
    folio_operacion: string;
    tipo_movimiento: string;
    folio_producto: string;
    bodega_origen_id: string | null;
    bodega_destino_id: string | null;
    peso_mt: Decimal;
    estado: string;
}
export interface Stock {
    stock_palets: Decimal;
    stock_piezas: Decimal;
    stock_peso_mt: Decimal;
}
export type InventoryCell = string | number | null;
export interface InventoryReport {
    fecha: string;
    lugar: string;
    sections: {
        code: string;
        title: string;
        rows: InventoryCell[][];
        totals: InventoryCell[];
    }[];
}
