import { updateDraftCount, clearOfflineUI } from '../offline/ui';
import { flushDrafts } from '../offline/drafts';
import { closeCalendar } from '../ui/calendar';
import { scaleImportAccess, clearScaleImport } from './scale-import';
import { accessExcelImport, clearExcelImport } from './excel-import';
import { accessBackups, clearBackups } from './backups';
import { accessAppearance, loadAppearance, clearAppearance } from '../ui/appearance';
import { closeSpatialNavigation } from '../spatial/layout';
import { state, canAdmin, canOperate, isSimplified, hasTask } from '../state';
import { applyAccessUI } from '../ui/access';
import { clearMovements } from './movements';
import { clearReceiptUnits, setOperationMode, clearOperationDrafts } from './operations';
import { el, field, val, esc, errorMessage } from '../ui/dom';
import { msg } from '../ui/toast';
import { flushQueue, apiEvents } from '../api/client';
import { showTab, resumeRoute, resetRouter } from '../router';
import { refresh, showAdminView } from './catalogs';
import { clearDocuments } from '../documents/viewer';
import { clearWeighbridge } from './weighbridge';
import { clearInventory } from './reports';
import { authenticate, restoreIdentity, clearIdentity } from '../auth';
import { openLogin, closeLogin } from '../ui/dialog';
export function applyUser() {
    el('sessionGate').hidden = true;
    el('appShell').inert = false;
    el('whoami').innerHTML = state.currentUser ? `<strong>${esc((state.currentUser?.username ?? ''))}</strong><span>${esc(state.currentUser?.role)}</span>` : '';
    el('nav-operacion').classList.toggle('hidden', !canOperate());
    el('nav-admin').classList.toggle('hidden', !canAdmin());
    el('userActions').classList.toggle('hidden', state.currentUser?.role !== 'ADMIN');
    el('usersReadOnly').classList.toggle('hidden', state.currentUser?.role === 'ADMIN');
    document.querySelectorAll<HTMLInputElement>('#usersCard input,#usersCard select').forEach(x => x.disabled = state.currentUser?.role !== 'ADMIN');
    el('operationDimensionButton').classList.toggle('hidden', !canAdmin());
    el('reportDimensionButton').classList.toggle('hidden', !canAdmin());
    document.querySelector('.report-dimension-link')!.classList.toggle('hidden', !canAdmin());
    if(document.body.dataset.composed!=='true')showAdminView('productos');
    el('sp-nav-account').textContent=state.currentUser?.username??'';
    applyAccessUI();accessAppearance();accessBackups();accessExcelImport();scaleImportAccess();
    void loadAppearance().catch(error=>msg('appearance-status',errorMessage(error),false));
    setOperationMode('carga');
    const first = isSimplified()&&!hasTask('recepcion')&&!hasTask('bascula')?'operacion':canOperate()?'bascula':'inventario';
    if(document.body.dataset.composed==='true')resumeRoute();else showTab(first, el('nav-' + first));
}
export async function login() { try {
    state.currentUser = await authenticate(val('loginUser'), val('loginPass'));
    closeLogin();
    applyUser();
    field('loginPass').value = '';
    await refresh();
    apiEvents.dispatchEvent(new Event('queue-changed'));void updateDraftCount();
    await flushQueue();
}
catch (e) {
    msg('loginMsg', errorMessage(e), false);
} }
export async function restoreSession() { state.currentUser = await restoreIdentity(); if (!state.currentUser)
    return false; closeLogin(); applyUser(); return true; }
export function logout() {
    document.body.dataset.suspending='true';
    void flushDrafts();
    closeCalendar();clearOfflineUI();
    closeSpatialNavigation();clearAppearance();clearBackups();clearExcelImport();clearScaleImport();
    clearDocuments();clearReceiptUnits();clearOperationDrafts();clearMovements();
    clearWeighbridge();
    clearInventory('Inicia sesión para consultar el inventario.');
    clearIdentity();resetRouter();document.dispatchEvent(new Event('alfaro:session-cleared'));
    for(const key of ['products','warehouses','operations','adminProducts','adminWarehouses','inventoryWarehouses','users','mixed'] as const)state[key]=[];
    for(const id of ['p-list','w-list','o-list','u-list','m-list'])el(id).replaceChildren();field('u-pass').value='';
    el('queuePanel').classList.add('hidden');
    el('whoami').textContent = '';
    el('appShell').inert = true;
    field('loginPass').value = '';
    el('toastRegion').replaceChildren();
    el('sessionGate').hidden = false;
    openLogin();
    el('loginUser').focus();delete document.body.dataset.suspending;
}
export async function submitLogin(event: SubmitEvent) {
    event.preventDefault();
    const button = el<HTMLButtonElement>('loginButton');
    if (button.disabled)
        return;
    button.disabled = true;
    button.querySelector('span')!.textContent = 'Ingresando…';
    el('toastRegion').replaceChildren();
    try {
        await login();
        if (state.currentUser && (document.activeElement === document.body || el('loginDialog').contains(document.activeElement)))
            el('mainContent').focus({ preventScroll: true });
    }
    finally {
        button.disabled = false;
        button.querySelector('span')!.textContent = 'Ingresar';
    }
}
