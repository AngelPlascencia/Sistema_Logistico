import { initDraftTransfer } from './offline/draft-transfer';
import {saveOfflineScaleCorrection} from './imports/offline-excel';
import {initInitialSetup,saveInitialSetup} from './controllers/initial-setup';
import '../styles/initial-setup.css';
import '../styles/portable.css';
import { initKeyboardNavigation } from './ui/keyboard';
import { initQuickCatalog, saveQuickCatalog } from './controllers/quick-catalog';
import '../styles/quick-catalog.css';
import {componentAction} from './components/dom';
import { composeApplication, wizard } from './app/compose';
import { navigate } from './router';
import { saveReceptionProduct, cancelReceptionProduct } from './controllers/reception-product';
import { restoreIdentity, authorizationScope } from './auth';
import * as localDrafts from './offline/drafts';
import * as offlineUI from './offline/ui';
import '../styles/offline.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '../styles/tokens.css';
import '../styles/layout.css';
import '../styles/documents.css';
import { organizeNavigation, closeSpatialNavigation, toggleSpatialNavigation } from './spatial/layout';
import { actionIcons } from './ui/action-icons';
import '../styles/refinements.css';
import '../styles/spatial.css';
import '../styles/workspace.css';
import * as scanner from './weighbridge/scanner';
import '../styles/scanner.css';
import * as appearance from './ui/appearance';
import * as backups from './controllers/backups';
import * as excelImport from './controllers/excel-import';
import * as scaleImport from './controllers/scale-import';
import '../styles/motion.css';
import '../styles/calendar.css';
import '../styles/composition.css';
import '../styles/sidebar.css';
import '../styles/console.css';
import * as calendar from './ui/calendar';
import { el, field, esc, errorMessage } from './ui/dom';
import { toast } from './ui/toast';
import { initDialogs, openLogin } from './ui/dialog';
import { state, canAdmin, canVoid } from './state';
import { apiEvents, flushQueue, listEdits, removeEdit, queueOwner, serverAvailable } from './api/client';
import { showTab } from './router';
import * as catalogs from './controllers/catalogs';
import * as operations from './controllers/operations';
import * as movements from './controllers/movements';
import * as reports from './controllers/reports';
import * as weighbridge from './controllers/weighbridge';
import { initPhotoEditor, rotatePhoto, resetCrop, setCrop } from './weighbridge/photo';
import { logout, restoreSession, submitLogin } from './controllers/session';
import { updateConnection, renderConnection, checkConnection } from './controllers/connection';
import { initDocuments } from './documents/viewer';
import { initPwa, installApp } from './pwa';
const actions: Record<string, (element: HTMLElement, event: Event) => unknown> = {
    saveOfflineScaleCorrection:(element,event)=>saveOfflineScaleCorrection(element,event),
    saveInitialSetup:(_element,event)=>saveInitialSetup(event),
    componentAction: element=>componentAction(element),
    saveQuickCatalog:(_element,event)=>saveQuickCatalog(event),
    wbCreateProduct:element=>weighbridge.createLineProduct(element),
    openOfflineTools:()=>navigate('/sistema/sistema?panel=offline'),closeOfflineTools:()=>el<HTMLDialogElement>('offlineDialog').close(),
    prepareOffline:()=>offlineUI.prepareOffline(), reconnectServer:()=>checkConnection(),
    restoreLocalDraft:e=>localDrafts.restoreDraft(e.dataset.draft!),deleteLocalDraft:e=>localDrafts.deleteDraft(e.dataset.draft!),confirmDeleteLocalDraft:()=>localDrafts.confirmDeleteDraft(),cancelDeleteLocalDraft:()=>el<HTMLDialogElement>('deleteDraftDialog').close(),
    scanCloseCamera:()=>scanner.closeScanCamera(),scanCameraGallery:()=>scanner.cameraGallery(),scanSwitchCamera:()=>scanner.switchScanCamera(),scanCaptureCamera:()=>scanner.captureScanCamera(),
    scanAddDevice: () => scanner.scanDevice(), scanCamera: () => scanner.openScanCamera(),
    scanFiles: element => scanner.addScanFiles((element as HTMLInputElement).files),
    scanChoose: element => scanner.chooseScanPicture(element.dataset.picture!), scanSearch: () => scanner.filterScanPictures(),
    scanUse: () => scanner.useScanPicture(), scanRemove: () => scanner.removeScanPicture(),
    scanClosePicker: () => scanner.closeScanPicker(), scanCloseReview: () => scanner.requestCloseReview(),
    scanKeepEditing: () => scanner.keepScanEditing(), scanDiscard: () => scanner.discardScanReview(),
    calendarOpen: e => calendar.openCalendar(e.dataset.calendar!),
    calendarMode: e => calendar.calendarMode(e.dataset.mode as 'day'|'range'|'month'),
    calendarPick: e => calendar.calendarPick(e.dataset.date!),
    calendarNavigate: e => calendar.calendarNavigate(Number(e.dataset.step)),
    calendarJump: () => calendar.calendarJump(), calendarToday: () => calendar.calendarToday(),
    calendarClose: () => calendar.closeCalendar(), calendarApply: () => calendar.applyCalendar(), calendarClear: () => calendar.applyCalendar(true),
    excelProductNavigate:e=>excelImport.excelProductNavigate(Number(e.dataset.step)),excelProductJump:e=>excelImport.excelProductJump((e as HTMLSelectElement).value),excelProductTarget:e=>excelImport.excelProductChange(e as HTMLSelectElement,'target'),excelProductField:e=>excelImport.excelProductChange(e as HTMLSelectElement,'fields'),excelProductQuantity:e=>excelImport.excelProductChange(e as HTMLSelectElement,'quantities'),resolveExcelProduct:()=>excelImport.resolveExcelProduct(),
    scaleImportHours:()=>scaleImport.changeScaleImportHours(),chooseScaleImport:()=>document.dispatchEvent(new CustomEvent('alfaro:import-open',{detail:'bascula'})),selectScaleImport:()=>scaleImport.selectScaleImport(),analyzeScaleImport:()=>scaleImport.analyzeScaleImport(),invalidateScaleImport:()=>scaleImport.invalidateScaleImport(),cancelScaleImport:()=>scaleImport.cancelScaleImport(),scaleImportConfirmation:()=>scaleImport.updateScaleImportConfirmation(),scaleImportToggle:e=>scaleImport.toggleScaleImport(e as HTMLInputElement),scaleImportEdit:e=>scaleImport.editScaleImport(Number(e.dataset.row)),closeScaleImportEdit:()=>scaleImport.closeScaleImportEdit(),applyScaleImportEdit:(_e,event)=>{event.preventDefault();return scaleImport.applyScaleImportEdit();},confirmScaleImport:(_e,event)=>{event.preventDefault();return scaleImport.confirmScaleImport();},
    chooseExcel:()=>document.dispatchEvent(new CustomEvent('alfaro:import-open',{detail:'inventario'})),analyzeExcel:()=>excelImport.analyzeExcel(),cancelExcelImport:()=>excelImport.cancelExcelImport(),excelConfirmation:()=>excelImport.updateExcelConfirmation(),confirmExcelImport:(_element,event)=>{event.preventDefault();return excelImport.confirmExcelImport();},
    chooseBackup: () => {const input=el<HTMLInputElement>('backup-file');input.value='';input.click();},
    exportBackup: () => backups.exportBackup(), inspectBackup: () => backups.inspectBackup(), cancelImport: () => backups.cancelImport(), restoreBackup: (_element,event) => {event.preventDefault();return backups.restoreBackup();},
    saveAppearance: (_element,event) => {event.preventDefault();return appearance.saveAppearance();},
    chooseTheme: element => appearance.chooseTheme(element.dataset.theme!),
    previewAppearance: () => appearance.previewAppearance(), resetAppearance: () => appearance.resetAppearance(), cancelAppearance: () => appearance.cancelAppearance(),
    spLogout: () => {closeSpatialNavigation();logout();},
    spNavigation: () => toggleSpatialNavigation(), spCloseNavigation: () => closeSpatialNavigation(),
    restoreMovement: element => movements.restoreMovement(element.dataset.id!),
    confirmMovementDelete: (_element,event) => movements.confirmMovementDelete(event),
    cancelMovementDelete: () => movements.cancelMovementDelete(),
    receiptTicket: () => operations.chooseReceiptTicket(), refreshReceiptTickets: () => operations.loadReceiptTickets(),
    wbView: element => element.dataset.view==='editor'?weighbridge.newTicket():weighbridge.showView(element.dataset.view!), wbPeriod: () => weighbridge.setPeriod(),
    wbWarehouseReport: () => weighbridge.warehouseReport(), wbReceipts: () => weighbridge.loadReceipts(), wbUseReceipts: () => weighbridge.useReceipts(),
    wbPalletCount: element => weighbridge.palletCountChanged(element), wbReceiptChange: element => weighbridge.receiptChanged(element), wbPalletPieces: element => weighbridge.palletPieces(element),
    wbPrint: () => weighbridge.exportTickets(false,'pdf'), wbPrintOne: () => weighbridge.exportTickets(true,'pdf'),
    wbShowArchives: () => weighbridge.showView('archives'),
    wbArchiveFilter: () => weighbridge.loadArchives(true), wbArchivePage: element => weighbridge.archivePage(Number(element.dataset.step)),
    wbArchiveDelete: element => weighbridge.deleteArchive(element.dataset.id!),
    wbArchiveDownload: element => weighbridge.downloadArchive(element.dataset.id!,element.dataset.format!),
    wbDelete: element => weighbridge.askDelete(element.dataset.id!), wbCancelDelete: () => weighbridge.cancelDelete(), wbConfirmDelete: () => weighbridge.confirmDelete(),
    wbScanUnit: () => weighbridge.scanNewUnit(), wbChoosePhoto: () => weighbridge.chooseScanPhoto(),
    wbNew: () => weighbridge.newTicket(), wbLoad: () => weighbridge.loadTickets(),
    wbExport: () => weighbridge.exportTickets(), wbExportOne: () => weighbridge.exportTickets(true),
    wbConfirmReceipt: () => {if(wizard.prepareSubmit())return weighbridge.confirmReceipt();},
    showMovements: element => movements.showMovements(element.dataset.kind!), closeMovements: () => movements.closeMovements(),
    wbSave: (_, event) => {event.preventDefault();if(wizard.prepareSubmit())return weighbridge.saveTicket(event);}, wbAddLine: () => weighbridge.addLine(),
    wbRemoveLine: element => { element.closest('.wb-load-line')?.remove(); weighbridge.changed(); },
    saveReceptionProduct: (_element,event) => saveReceptionProduct(event), cancelReceptionProduct: () => cancelReceptionProduct(),
    wbProduct: element => weighbridge.productChanged(element), wbWeights: () => weighbridge.weightsChanged(),
    wbMethod: () => weighbridge.updateLineMode(),
    wbCalculate: () => weighbridge.calculate(), wbPick: element => weighbridge.pickTicket(element.dataset.id!),
    wbSaveDefaults: () => weighbridge.saveDefaults(), wbClearDefaults: () => weighbridge.saveDefaults(true),
    wbSelectPhoto: () => weighbridge.selectPhoto(), wbRotate: element => rotatePhoto(Number(element.dataset.direction)), wbResetCrop: () => resetCrop(), wbCrop: () => setCrop(),
    wbPhoto: () => weighbridge.readPhoto(), wbApplyOcr: () => weighbridge.applyOcr(), wbOcrChanged: () => weighbridge.ocrChanged(),
    'open-login': () => openLogin(), logout: () => {closeSpatialNavigation();logout();}, installApp: () => installApp(),
    submitLogin: (_, event) => submitLogin(event as SubmitEvent),
    submitOperation: (element, event) => operations.submitOperation(event as SubmitEvent, element.dataset.mode!),
    setOperationMode: element => operations.setOperationMode(element.dataset.mode!),
    showAdminView: element => catalogs.showAdminView(element.dataset.view!),
    updateProductDetails: element => { operations.updateProductDetails(element.dataset.prefix!);if(element.dataset.prefix==='r')operations.chooseReceiptTicket(false); if (element.dataset.prefix === 'c')
        void operations.loadStockPreview(); },
    loadStockPreview: () => operations.loadStockPreview(), scheduleStockPreview: () => operations.scheduleStockPreview(),
    updateDimensionPreview: () => catalogs.updateDimensionPreview(),
    loadInventory: () => reports.loadInventory(), renderMovs: () => movements.renderMovs(), loadMovs: () => movements.loadMovs(),
    updateManifestButton: () => reports.updateManifestButton(),
    openReport: element => reports.openReport(element.dataset.report!), openManifest: () => reports.openManifest(),
    editPalletDimensions: element => catalogs.editPalletDimensions(element.dataset.product),
    newProduct: () => catalogs.newProduct(), editProduct: () => catalogs.editProduct(), setProductActive: element => catalogs.setProductActive(element.dataset.active === 'true'),
    newWarehouse: () => catalogs.newWarehouse(), editWarehouse: () => catalogs.editWarehouse(), setWarehouseActive: element => catalogs.setWarehouseActive(element.dataset.active === 'true'),
    newOperation: () => catalogs.newOperation(), editOperation: () => catalogs.editOperation(), deleteOperation: () => catalogs.deleteOperation(),
    createUser: () => catalogs.createUser(), updateUser: () => catalogs.updateUser(), setUserActive: element => catalogs.setUserActive(element.dataset.active === 'true'),
    'dismiss-toast': element => element.closest('.toast')?.remove(),
    'retry-queue': () => flushQueue(true),
    'discard-edit': async (element) => { const owner = queueOwner(); if (!owner)
        return; const items = await listEdits(owner); if (items.some(item => item.id === element.dataset.id))
        await removeEdit(element.dataset.id!); await renderQueue(); },
};
async function delegate(event: Event): Promise<void> {
    if (!(event.target instanceof Element))
        return;
    const target = event.target.closest<HTMLElement>('[data-action]');
    if (target && (target.dataset.event ?? 'click') === event.type) {
        if (event.type === 'submit')
            event.preventDefault();
        if (target instanceof HTMLButtonElement && target.disabled)
            return;
        const action = actions[target.dataset.action!];
        if (!action)
            return;
        const writeButton = target instanceof HTMLButtonElement && target.hasAttribute('data-write') ? target : null;
        if (writeButton) {
            writeButton.disabled = true;
            writeButton.dataset.busy = 'true';writeButton.setAttribute('aria-busy','true');
        }
        try {
            await action(target, event);
        }
        catch (error) {
            toast(errorMessage(error), 'error');
        }
        finally {
            actionIcons();
            calendar.refreshCalendars();
            if (writeButton) {
                delete writeButton.dataset.busy;writeButton.removeAttribute('aria-busy');
                writeButton.disabled = !serverAvailable() && !writeButton.hasAttribute('data-queueable') && !writeButton.hasAttribute('data-offline-capture');
            }
        }
    }
    if (event.type !== 'click')
        return;
    const tab = event.target.closest<HTMLButtonElement>('[data-tab]');
    if (tab) {
        showTab(tab.dataset.tab!, tab);
        if (tab.dataset.tab === 'admin')
            await catalogs.loadAdmin();
        if (tab.dataset.tab === 'movs')
            await movements.loadMovs();
        return;
    }
    const row = event.target.closest<HTMLElement>('[data-record]');
    if (row && canAdmin()) {
        const handlers: Record<string, (key: string) => void> = { product: catalogs.pickProduct, warehouse: catalogs.pickWarehouse, operation: catalogs.pickOperation, user: catalogs.pickUser };
        handlers[row.dataset.record!]?.(row.dataset.key!);
        row.closest('tbody')?.querySelectorAll('tr').forEach(item => item.classList.toggle('selected', item === row));
        if (matchMedia('(max-width:700px)').matches)
            row.closest('.admin-panel')?.querySelector('.editor')?.scrollIntoView({ block: 'start' });
    }
    const button = event.target.closest<HTMLElement>('[data-void]');
    if (button && canVoid())
        await movements.voidMov(button.dataset.void!);
}
for (const event of ['input', 'change']) document.getElementById('wb-form')!.addEventListener(event, e => weighbridge.changed(e));
for (const event of ['click', 'submit', 'input', 'change'])
    document.addEventListener(event, event => { void delegate(event).catch(error => toast(errorMessage(error), 'error')); });
document.addEventListener('input', event => { if (event.target instanceof Element && event.target.matches('#r-pal,#c-pal'))
    operations.updatePalletPreview(); });
document.addEventListener('keydown', event => {
    if(event.key==='Tab'&&document.body.classList.contains('spatial-navigation-open')){const items=[...document.querySelectorAll<HTMLElement>('.sidebar button:not(.hidden)')].filter(e=>e.getClientRects().length&&!e.hasAttribute('disabled'));const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
    if(event.key==='Escape'&&document.body.classList.contains('spatial-navigation-open')){closeSpatialNavigation();document.querySelector<HTMLElement>('[data-action="spNavigation"]')?.focus();event.preventDefault();return;}
    if (!(event.target instanceof HTMLElement))
        return;
    if (event.target.matches('[data-record]') && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        event.target.click();
    }

});
async function renderQueue(): Promise<void> {
    const owner = queueOwner(), items = owner ? await listEdits(owner) : [];
    el('queuePanel').classList.toggle('hidden', !items.length);
    el('queueSummary').textContent = `${items.length} cambios pendientes`;
    el('queueList').innerHTML = items.map(item => `<div class="queue-item"><span>${esc(item.path.split('/').slice(-2).join(' / '))} · ${esc(item.blocked ? item.error : 'Pendiente')}</span><button class="text-button" type="button" data-action="discard-edit" data-id="${esc(item.id)}">Descartar</button></div>`).join('');
}
apiEvents.addEventListener('unauthorized', () => { logout(); toast('La sesión terminó. Inicia sesión para continuar.', 'error'); });
apiEvents.addEventListener('queue-changed', () => { void renderQueue().catch(error => toast(errorMessage(error), 'error')); });
apiEvents.addEventListener('queue-synced', () => { toast('Cambio sincronizado.', 'success'); void catalogs.refresh().catch(() => { }); });
window.addEventListener('offline', updateConnection);
window.addEventListener('online',updateConnection);
let reconnecting=false;
async function revalidateConnection(){if(reconnecting||!state.currentUser)return;reconnecting=true;const user=state.currentUser;try{const identity=await restoreIdentity();if(!identity||state.currentUser!==user||!serverAvailable())return;if(authorizationScope(identity)!==authorizationScope(user)||identity.database_epoch!==user.database_epoch){logout();toast('Tu acceso cambió. Inicia sesión para continuar.','error');return;}Object.assign(user,identity);await catalogs.refresh();void flushQueue();}catch{}finally{reconnecting=false;}}
apiEvents.addEventListener('connectivity',()=>{renderConnection();if(serverAvailable()&&state.currentUser)void revalidateConnection();});
apiEvents.addEventListener('drafts-changed',()=>{void offlineUI.updateDraftCount();if(el<HTMLDialogElement>('offlineDialog').open)void localDrafts.renderDrafts();});
let warnedStorage=false;apiEvents.addEventListener('storage-warning',()=>{if(!warnedStorage){warnedStorage=true;toast('No se pudo conservar una copia local. Revisa el espacio disponible.','error');}});
window.addEventListener('pagehide',()=>{void localDrafts.flushDrafts();});document.addEventListener('visibilitychange',()=>{if(document.hidden)void localDrafts.flushDrafts();});
setInterval(updateConnection,15000);
setInterval(() => { if (state.currentUser)
    void flushQueue().catch(error => toast(errorMessage(error), 'error')); }, 15000);
offlineUI.initOfflineUI();
operations.initOperationDrafts();
weighbridge.initTicketDrafts();
organizeNavigation();
initPhotoEditor();
initDialogs();
initKeyboardNavigation();
backups.initBackups();excelImport.initExcelImport();scaleImport.initScaleImport();
initDocuments();
initPwa();
if('serviceWorker' in navigator&&isSecureContext)void navigator.serviceWorker.ready.then(()=>offlineUI.prepareOffline(true));
const today = new Date();
field('rep-fecha').value = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
updateConnection();
weighbridge.initScannerUI();
appearance.initThemes();
calendar.initCalendars();
composeApplication();
initQuickCatalog();
initInitialSetup(logout);
initDraftTransfer();
const restored = await restoreSession();
if (restored) {
    await catalogs.refresh().catch(error => toast(errorMessage(error), 'error'));
    await renderQueue();void offlineUI.updateDraftCount();
    void flushQueue();
}
else
    openLogin();
actionIcons();

import '../styles/pajaritos.css';

import '../styles/universal.css';
import { initTasks } from './ui/tasks';
initTasks();
