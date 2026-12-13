import type { User, Product, Warehouse, Operation } from './types';
export const state: {
    currentUser: User | null;
    products: Product[];
    warehouses: Warehouse[];
    operations: Operation[];
    adminProducts: Product[];
    adminWarehouses: Warehouse[];
    inventoryWarehouses: Warehouse[];
    users: User[];
    mixed:{id:string;parent_product_code:string}[];
} = {
    mixed:[],currentUser: null, products: [], warehouses: [], operations: [], adminProducts: [], adminWarehouses: [], inventoryWarehouses: [], users: []
};
export const canOperate = () => !!state.currentUser && ['ADMIN', 'SUPERVISOR', 'OPERADOR'].includes(state.currentUser.role);
export const canAdmin = () => !!state.currentUser && ['ADMIN', 'SUPERVISOR'].includes(state.currentUser.role);
export const canVoid = () => canAdmin() || state.currentUser?.username==='BODEGA2'&&isSimplified();

export const isSimplified = () => state.currentUser?.simplified===true;
export const hasTask = (task:string) => !isSimplified()||!!state.currentUser?.permissions?.includes(task);
