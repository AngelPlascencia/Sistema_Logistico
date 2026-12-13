const catalogTables: [
    string,
    number
][] = [['p-list', 5], ['w-list', 4], ['o-list', 3], ['u-list', 4]];
import { state, canAdmin, isSimplified } from '../state';
import { el, field, val, esc, errorMessage } from '../ui/dom';
import { msg } from '../ui/toast';
import { emptyRow, skeleton, tableReady, tableError } from '../ui/table';
import { req } from '../api/client';
import type { Product, Warehouse, Operation, User } from '../types';
import { showTab } from '../router';
import { updatePalletPreview, updateProductDetails, loadStockPreview, loadReceiptTickets } from './operations';
import { loadMovs } from './movements';
import { loadInventory, updateManifestButton } from './reports';
let refreshRun=0;
export async function refresh() { const run=++refreshRun,user=state.currentUser;try {
    if(isSimplified()){
        const context=await req<{products:Product[];warehouses:Warehouse[];operation:Operation;mixed:{id:string;parent_product_code:string}[]}>('/auth/operator-context');
        if(run!==refreshRun||user!==state.currentUser)return;
        state.mixed=context.mixed;state.products=context.products;state.warehouses=context.warehouses;state.inventoryWarehouses=context.warehouses;state.operations=[context.operation];fillSelects();return;
    }
    const [products,warehouses,locations,operations]=await Promise.all([req<Product[]>('/catalogos/productos'),req<Warehouse[]>('/catalogos/bodegas'),req<Warehouse[]>('/catalogos/bodegas?include_inactive=true'),req<Operation[]>('/catalogos/operaciones')]);
    if(run!==refreshRun||user!==state.currentUser)return;
    state.products=products;state.warehouses=warehouses;state.inventoryWarehouses=locations;state.operations=operations;
    fillSelects();
    await loadMovs();
    if (canAdmin())
        await loadAdmin();
    if (el('inventario').classList.contains('show'))
        await loadInventory();
}
catch (error) {
    if (canAdmin())
        for (const [id, columns] of catalogTables)
            tableError(id, columns, 'No se pudo cargar el catálogo.');
    throw error;
} }
export function fill<T extends {
    code: string;
}>(id: string, arr: T[], label: (item: T) => string) {
    const select = el<HTMLSelectElement>(id), previous = select.value;
    const all = id === 'rep-op' ? '<option value="">Todas las operaciones</option>' : id === 'rep-bodega' ? '<option value="">Todas las bodegas</option>' : '';
    select.innerHTML = all + arr.map(x => `<option value="${esc(x.code)}">${isSimplified()?esc(label(x)):esc(x.code)+' · '+esc(label(x))}</option>`).join('');
    if (!arr.length && !all)
        select.innerHTML = '<option value="">No hay registros disponibles</option>';
    if ([...select.options].some(x => x.value === previous))
        select.value = previous;
}
export function fillInventoryLocations() {
    const select = el<HTMLSelectElement>('inv-bodega'), previous = select.value;
    select.innerHTML = [['ALMACEN', 'Almacenes'], ['BUQUE', 'Buques']].map(([type, label]) => {
        const items = state.inventoryWarehouses.filter(item => item.type === type);
        return items.length ? `<optgroup label="${label}">${items.map(item => `<option value="${esc(item.code)}">${esc(item.code)} · ${esc(item.name)}${item.active ? '' : ' (Inactivo)'}</option>`).join('')}</optgroup>` : '';
    }).join('');
    select.disabled = !select.options.length;
    if (select.disabled)
        select.innerHTML = '<option value="">No hay ubicaciones disponibles</option>';
    if ([...select.options].some(option => option.value === previous))
        select.value = previous;
}
export function fillSelects() { fillInventoryLocations(); ['r-prod', 'c-prod'].forEach(id => fill(id, state.products, x => x.name_es)); const activeOps = state.operations.filter(x => x.estado === 'ACTIVA'); ['r-op', 'c-op'].forEach(id => fill(id, activeOps, x => x.buque_viaje || '')); fill('rep-op', state.operations, x => x.buque_viaje || ''); fill('rep-bodega', state.adminWarehouses.length ? state.adminWarehouses : state.warehouses, x => x.name); const alm = state.warehouses.filter(x => x.type === 'ALMACEN'), buq = state.warehouses.filter(x => x.type === 'BUQUE'); ['r-dest', 'c-orig'].forEach(id => fill(id, alm, x => x.name)); fill('c-dest', buq, x => x.name); updateProductDetails('r'); updateProductDetails('c'); updateManifestButton(); if (!el('carga-panel').classList.contains('hidden'))
    loadStockPreview(); updatePalletPreview();document.dispatchEvent(new Event('alfaro:catalogs-ready'));void loadReceiptTickets().catch(error=>msg('r-msg',errorMessage(error),false)); }
export async function loadAdmin() {
    const user=state.currentUser;
    if (!canAdmin())
        return;
    for (const [id, columns] of catalogTables)
        skeleton(id, columns);
    try {
        const [products,warehouses]=await Promise.all([req<Product[]>('/catalogos/productos?include_inactive=true'),req<Warehouse[]>('/catalogos/bodegas?include_inactive=true')]);
        if(user!==state.currentUser||!canAdmin())return;state.adminProducts=products;state.adminWarehouses=warehouses;
        renderAdmin();fillUserOperations();
        fill('rep-bodega', state.adminWarehouses, x => x.name);
        await loadUsers();
    }
    catch (error) {
        for (const [id, columns] of catalogTables)
            tableError(id, columns, 'No se pudo cargar. Vuelve a abrir Administración para reintentar.');
        throw error;
    }
    finally {
        for (const [id] of catalogTables)
            tableReady(id);
    }
}
export function recordRow(type: string, key: string, cells: string[]) {
    return `<tr tabindex="0" data-record="${type}" data-key="${esc(key)}" aria-label="Seleccionar ${esc(key)}">${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
}
export function activeStatus(active: boolean, feminine = false) { return active ? (feminine ? 'Activa' : 'Activo') : (feminine ? 'Inactiva' : 'Inactivo'); }
export function renderAdmin() {
    el('p-list').innerHTML = state.adminProducts.map(x => recordRow('product', x.code, [esc(x.code), esc(x.name_es), esc(x.product_type), dimensionSummary(x), activeStatus(x.active)])).join('') || emptyRow(5, 'No hay productos registrados.');
    el('w-list').innerHTML = state.adminWarehouses.map(x => recordRow('warehouse', x.code, [esc(x.code), esc(x.name), esc(x.type), activeStatus(x.active, true)])).join('') || emptyRow(4, 'No hay bodegas registradas.');
    el('o-list').innerHTML = state.operations.map(x => recordRow('operation', x.code, [esc(x.code), esc(x.buque_viaje || ''), esc(x.estado)])).join('') || emptyRow(3, 'No hay operaciones registradas.');
}
export function pickProduct(code: string) { const x = state.adminProducts.find(v => v.code === code); if (!x)
    return; field('p-code').value = x.code; field('p-name').value = x.name_es || ''; field('p-type').value = x.product_type; field('p-unit').value = x.unidad || 'PIEZAS'; (['largo', 'ancho', 'alto'] as const).forEach(key => field('p-' + key).value = String(x[`${key}_m`] ?? '')); updateDimensionPreview(); }
export function pickWarehouse(code: string) { const x = state.adminWarehouses.find(v => v.code === code); if (!x)
    return; field('w-code').value = x.code; field('w-name').value = x.name || ''; field('w-type').value = x.type; }
export function pickOperation(code: string) { const x = state.operations.find(v => v.code === code); if (!x)
    return; field('o-code').value = x.code; field('o-ship').value = x.buque_viaje || ''; field('o-pier').value = x.terminal_muelle || ''; }
export async function editPalletDimensions(code?: string) {
    if (!canAdmin())
        return;
    const prefix = el('mode-carga').getAttribute('aria-selected') === 'true' ? 'c' : 'r';
    const selected = code === undefined ? val(prefix + '-prod') : code;
    const buttons = [el<HTMLButtonElement>('operationDimensionButton'), el<HTMLButtonElement>('reportDimensionButton')];
    buttons.forEach(button => button.disabled = true);
    try {
        await loadAdmin();
        if (!canAdmin())
            return;
        showTab('admin', el('nav-admin'));
        showAdminView('productos');
        const product = state.adminProducts.find(x => x.code === selected) || state.adminProducts.find(x => (['largo_m', 'ancho_m', 'alto_m'] as const).some(key => x[key] == null)) || state.adminProducts[0];
        if (product) {
            pickProduct(product.code);
            document.querySelectorAll<HTMLElement>('#p-list [data-record]').forEach(row => row.classList.toggle('selected', row.dataset.key === product.code));
        }
        el('p-largo').focus({ preventScroll: true });
        document.querySelector('.dimension-editor')!.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    catch (error) {
        msg(code === undefined ? prefix + '-msg' : 'reportMsg', errorMessage(error), false);
    }
    finally {
        buttons.forEach(button => button.disabled = false);
    }
}
export function productDimensions() {
    const result: Record<string, string | null> = {};
    for (const key of ['largo', 'ancho', 'alto']) {
        const input = field('p-' + key);
        if (input.validity.badInput || !input.checkValidity() || (input.value !== '' && (!Number.isFinite(input.valueAsNumber) || input.valueAsNumber <= 0))) {
            input.reportValidity();
            input.focus();
            throw new Error('Las dimensiones deben ser números mayores que cero, en metros.');
        }
        result[key + '_m'] = input.value === '' ? null : input.value;
    }
    return result;
}
export function updateDimensionPreview() {
    const dimensions = ['largo', 'ancho', 'alto'].map(key => field('p-' + key).valueAsNumber);
    const complete = dimensions.every(value => Number.isFinite(value) && value > 0);
    el('p-volume').textContent = complete ? dimensions.reduce((volume, value) => volume * value, 1).toLocaleString('es-MX', { maximumFractionDigits: 6 }) + ' m³' : 'Pendiente';
}
export function dimensionSummary(product: Product) {
    const complete = (['largo_m', 'ancho_m', 'alto_m'] as const).every(key => product[key] != null && Number(product[key]) > 0);
    return complete ? `<span class="dimension-ready">${(['largo_m', 'ancho_m', 'alto_m'] as const).map(key => esc(Number(product[key]).toLocaleString('es-MX', { maximumFractionDigits: 6 }))).join(' × ')}</span>` : '<span class="dimension-pending">Por completar</span>';
}
export async function newProduct() { try {
    await req('/catalogos/productos', { method: 'POST', body: JSON.stringify({ code: val('p-code').toUpperCase(), name_es: val('p-name'), name_en: null, product_type: val('p-type'), piezas_por_palet: null, peso_mt_por_palet: null, unidad: val('p-unit'), ...productDimensions() }) });
    msg('p-msg', 'Producto creado');
    await refresh();
}
catch (e) {
    msg('p-msg', errorMessage(e), false);
} }
export async function editProduct() { try {
    await req('/catalogos/productos/' + encodeURIComponent(val('p-code').toUpperCase()), { method: 'PUT', body: JSON.stringify({ name_es: val('p-name'), product_type: val('p-type'), unidad: val('p-unit'), ...productDimensions() }) });
    msg('p-msg', 'Producto actualizado');
    await refresh();
}
catch (e) {
    msg('p-msg', errorMessage(e), false);
} }
export async function setProductActive(active: boolean) { try {
    await req('/catalogos/productos/' + encodeURIComponent(val('p-code').toUpperCase()), { method: 'PUT', body: JSON.stringify({ active }) });
    msg('p-msg', active ? 'Producto reactivado' : 'Producto desactivado');
    await refresh();
}
catch (e) {
    msg('p-msg', errorMessage(e), false);
} }
export async function newWarehouse() { try {
    await req('/catalogos/bodegas', { method: 'POST', body: JSON.stringify({ code: val('w-code').toUpperCase(), name: val('w-name'), type: val('w-type'), active: true }) });
    msg('w-msg', 'Bodega creada');
    await refresh();
}
catch (e) {
    msg('w-msg', errorMessage(e), false);
} }
export async function editWarehouse() { try {
    await req('/catalogos/bodegas/' + encodeURIComponent(val('w-code').toUpperCase()), { method: 'PUT', body: JSON.stringify({ name: val('w-name'), type: val('w-type') }) });
    msg('w-msg', 'Bodega actualizada');
    await refresh();
}
catch (e) {
    msg('w-msg', errorMessage(e), false);
} }
export async function setWarehouseActive(active: boolean) { try {
    await req('/catalogos/bodegas/' + encodeURIComponent(val('w-code').toUpperCase()), { method: 'PUT', body: JSON.stringify({ active }) });
    msg('w-msg', active ? 'Bodega reactivada' : 'Bodega desactivada');
    await refresh();
}
catch (e) {
    msg('w-msg', errorMessage(e), false);
} }
export async function newOperation() { try {
    await req('/catalogos/operaciones', { method: 'POST', body: JSON.stringify({ code: val('o-code').toUpperCase(), buque_viaje: val('o-ship'), fecha_inicio: null, responsable: (state.currentUser?.username ?? ''), terminal_muelle: val('o-pier') }) });
    msg('o-msg', 'Operación creada');
    await refresh();
}
catch (e) {
    msg('o-msg', errorMessage(e), false);
} }
export async function editOperation() { try {
    await req('/catalogos/operaciones/' + encodeURIComponent(val('o-code').toUpperCase()), { method: 'PUT', body: JSON.stringify({ buque_viaje: val('o-ship'), responsable: (state.currentUser?.username ?? ''), terminal_muelle: val('o-pier') }) });
    msg('o-msg', 'Operación actualizada');
    await refresh();
}
catch (e) {
    msg('o-msg', errorMessage(e), false);
} }
export async function deleteOperation() { try {
    await req('/catalogos/operaciones/' + encodeURIComponent(val('o-code').toUpperCase()), { method: 'DELETE' });
    msg('o-msg', 'Operación cerrada');
    await refresh();
}
catch (e) {
    msg('o-msg', errorMessage(e), false);
} }
export async function loadUsers() {
    const user=state.currentUser;
    if (!canAdmin())
        return;
    skeleton('u-list', 4);
    try {
        const users=await req<User[]>('/usuarios');if(user!==state.currentUser||!canAdmin())return;state.users=users;
        el('u-list').innerHTML = state.users.map(x => recordRow('user', x.username, [esc(x.username),esc(x.role),esc(x.simplified?(x.operation_name||'Sin asignar · bloqueado'):'Acceso completo según rol'),activeStatus(x.active)])).join('') || emptyRow(4, 'No hay usuarios registrados.');
    }
    catch (e) {
        tableError('u-list', 4, 'No se pudieron cargar los usuarios.');
        msg('u-msg', errorMessage(e), false);
    }
    finally {
        tableReady('u-list');
    }
}
export function pickUser(name: string) { const x = state.users.find(v => v.username === name); if (!x)
    return; field('u-name').value = x.username; field('u-role').value = x.role; field('u-pass').value = '';el<HTMLInputElement>('u-simplified').checked=!!x.simplified;fillUserOperations(x.operation_code??'');for(const box of document.querySelectorAll<HTMLInputElement>('[data-user-task]'))box.checked=(x.permissions??['recepcion','carga','bascula']).includes(box.dataset.userTask!); }
export async function createUser() { try {
    await req('/usuarios', { method: 'POST', body: JSON.stringify({ username: val('u-name'), password: val('u-pass'), role: val('u-role'),...userAccessValues() }) });
    msg('u-msg', 'Usuario creado');
    await loadUsers();
}
catch (e) {
    msg('u-msg', errorMessage(e), false);
} }
export async function updateUser() { try {
    const body: {
        role: string;
        password?: string;
    } & Record<string,unknown> = { role: val('u-role'),...userAccessValues() };
    if (val('u-pass'))
        body.password = val('u-pass');
    await req('/usuarios/' + encodeURIComponent(val('u-name').toUpperCase()), { method: 'PUT', body: JSON.stringify(body) });
    msg('u-msg', 'Usuario actualizado');
    await loadUsers();
}
catch (e) {
    msg('u-msg', errorMessage(e), false);
} }
export async function setUserActive(active: boolean) { try {
    await req('/usuarios/' + encodeURIComponent(val('u-name').toUpperCase()), { method: 'PUT', body: JSON.stringify({ active }) });
    msg('u-msg', active ? 'Usuario reactivado' : 'Usuario desactivado');
    await loadUsers();
}
catch (e) {
    msg('u-msg', errorMessage(e), false);
} }
export function showAdminView(view: string) {
 if(document.body.dataset.composed==='true'){document.dispatchEvent(new CustomEvent('alfaro:catalog-view',{detail:view}));return;}
    if (!canAdmin() || ['apariencia','respaldos','importar'].includes(view) && state.currentUser?.role!=='ADMIN')
        return;
    document.querySelectorAll<HTMLElement>('.admin-panel').forEach(x => x.classList.toggle('hidden', x.dataset.adminView !== view));
    document.querySelectorAll<HTMLElement>('[id^="admin-"]').forEach(x => {
        const selected = x.id === 'admin-' + view;
        x.classList.toggle('active', selected);
        x.setAttribute('aria-selected', String(selected));
    });
}

function fillUserOperations(value=val('u-operation')){
 el('u-operation').innerHTML='<option value="">Sin asignar · acceso bloqueado</option>'+state.operations.filter(o=>o.estado==='ACTIVA').map(o=>`<option value="${esc(o.code)}">${esc(o.buque_viaje||o.code)}</option>`).join('');field('u-operation').value=value;
}
function userAccessValues(){return {simplified:el<HTMLInputElement>('u-simplified').checked,operation_code:val('u-operation')||null,permissions:[...document.querySelectorAll<HTMLInputElement>('[data-user-task]:checked')].map(b=>b.dataset.userTask!)};}
