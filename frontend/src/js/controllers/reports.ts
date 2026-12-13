import { state } from '../state';
import { el, field, val, errorMessage } from '../ui/dom';
import { msg } from '../ui/toast';
import { showDocument, clearDocument } from '../documents/viewer';
import { downloadFile, serverAvailable } from '../api/client';
function ensureInventoryUI(){
    const root=el('inventario'),filters=root.querySelector('.inventory-filter')??root;
    for(const [id,label]of [['inv-desde','Desde'],['inv-hasta','Hasta']])if(!document.getElementById(id)){const l=document.createElement('label');l.textContent=label;const input=document.createElement('input');input.id=id;input.type='date';l.append(input);filters.append(l);}
    if(!document.getElementById('inv-modo')){const l=document.createElement('label');l.innerHTML='Contenido<select id="inv-modo"><option value="existencias">Existencias al cierre</option><option value="entradas">Recepciones del periodo</option></select>';filters.append(l);}
    el('inventoryTables').hidden=true;
    for(const [id,parent]of [['inventoryDocumentViewer',root],['reportsDocumentViewer',el('reportes').querySelector<HTMLElement>('.document-options-body')!]] as const)if(!document.getElementById(id)){const host=document.createElement('div');host.id=id;parent.append(host);}
}
ensureInventoryUI();
let inventoryRequest = 0;

export function clearInventory(message: string) {
    ++inventoryRequest;clearDocument('inventoryDocumentViewer');
    el('inventoryTables').replaceChildren();
    el('inventoryTables').setAttribute('aria-busy', 'false');
    el('inventoryStatus').textContent = message;
    field('inventoryRefresh').disabled = false;
}
export function inventoryExportQuery() {
    const query = new URLSearchParams();
    if (val('rep-op'))
        query.set('operacion', val('rep-op'));
    if (val('rep-bodega'))
        query.set('bodega', val('rep-bodega'));
    query.set('fecha', val('rep-fecha'));
    query.set('lugar', val('rep-lugar'));
    return query;
}
export async function loadInventory() {
    if(document.body.dataset.composed==='true'){document.dispatchEvent(new Event('alfaro:report-request'));return;}
    clearInventory('Consultando inventario…');
    if (!state.currentUser)
        return;
    const location = val('inv-bodega');
    if (!location) {
        clearInventory('No hay almacenes o buques disponibles para consultar.');
        return;
    }
    const version = inventoryRequest;
    const region = el('inventoryTables');
    region.setAttribute('aria-busy', 'true');
    try {
        const params=new URLSearchParams({bodega:location});for(const name of ['desde','hasta','modo']){const value=val('inv-'+name);if(value)params.set(name,value);}
        const preview=el('inventoryDocumentViewer');preview.hidden=false;
        await showDocument('inventoryDocumentViewer',{title:'Inventario bodega',preview:'/reportes/inventario/vista?'+params,pdf:'/reportes/inventario/pdf?'+params,xlsx:'/reportes/inventario/excel?'+params,filename:'INVENTARIO_BODEGA_'+location});
        if(version!==inventoryRequest||!state.currentUser)return;
        el('inventoryStatus').textContent = preview.dataset.localCopy==='true'?'Copia guardada en este dispositivo':'Documento actualizado';
    }
    catch (e) {
        if (version === inventoryRequest)
            clearInventory('No se pudo consultar el inventario. ' + errorMessage(e));
    }
    finally {
        if (version === inventoryRequest)
            region.setAttribute('aria-busy', 'false');
    }
}
export function openReport(kind: string) {
    const op = val('rep-op');
    const query = new URLSearchParams();
    if (kind.startsWith('inventario')) {
        const dateInput = field('rep-fecha');
        if (!dateInput.reportValidity())
            return;
        inventoryExportQuery().forEach((value, key) => query.set(key, value));
    }
    else if (op)
        query.set('folio_operacion', op);
    const q = '?' + query.toString();
    if(kind.startsWith('inventario')){void showDocument('reportsDocumentViewer',{title:'Inventario bodega',preview:'/reportes/inventario/vista'+q,pdf:'/reportes/inventario/pdf'+q,xlsx:'/reportes/inventario/excel'+q,filename:'INVENTARIO_BODEGA_'+val('rep-fecha')},kind.endsWith('/pdf')?'pdf':'xlsx').catch(error=>msg('reportMsg',errorMessage(error),false));return;}
    el('reportMsg').textContent = '';
    if(kind.endsWith('/pdf'))void showDocument('reportsDocumentViewer',{title:'Movimientos',preview:'',pdf:'/reportes/'+kind+q,xlsx:'',filename:'MOVIMIENTOS'},'pdf').catch(error=>msg('reportMsg',errorMessage(error),false));
    else void downloadFile('/reportes/'+kind+q,'MOVIMIENTOS.xlsx').catch(error=>msg('reportMsg',errorMessage(error),false));
}
export function openManifest() {
    if (!val('rep-op')) {
        msg('reportMsg', 'Selecciona una operación para generar el manifiesto.', false);
        return;
    }
    el('reportMsg').textContent = '';
    void showDocument('reportsDocumentViewer',{title:'Manifiesto',preview:'',pdf:'/reportes/carga-buque/pdf?folio_operacion='+encodeURIComponent(val('rep-op')),xlsx:'',filename:'MANIFIESTO'},'pdf').catch(error=>msg('reportMsg',errorMessage(error),false));
}
export function updateManifestButton() {
    field('manifestButton').disabled = !val('rep-op');
    el('manifestHint').classList.toggle('hidden', Boolean(val('rep-op')));
}
