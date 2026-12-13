import { navigate } from '../router';
import { state, canVoid, isSimplified, canAdmin } from '../state';
import { el, val, esc, errorMessage } from '../ui/dom';
import { msg, toast } from '../ui/toast';
import { emptyRow } from '../ui/table';
import { req, copyTime, serverAvailable } from '../api/client';
import { actionIcons } from '../ui/action-icons';
import type { Movement } from '../types';
let movementType='',copiedAt:number|undefined;
export async function showMovements(kind:string){if(document.body.dataset.composed==='true'){navigate('/sistema/movimientos?tipo='+encodeURIComponent(kind==='carga'?'CARGA A BUQUE':'RECEPCION BODEGA'));return;}movementType=kind==='carga'?'CARGA A BUQUE':'RECEPCION BODEGA';el<HTMLDialogElement>('movementDialog').showModal();await loadMovs();}
export function closeMovements(){el<HTMLDialogElement>('movementDialog').close();}
let movementRows: Movement[] = [], movementRequest = 0;
export async function loadMovs() {
    if(document.body.dataset.composed==='true'?!document.getElementById('movement-central')||document.getElementById('movement-central')!.hidden:!el<HTMLDialogElement>('movementDialog').open)return;
    try {
        const version = ++movementRequest, filter = val('m-state'),user=state.currentUser;
        const q=new URLSearchParams();if(filter)q.set('estado',filter);if(document.body.dataset.composed==='true'){movementType=val('m-kind');if(val('m-operation'))q.set('folio_operacion',val('m-operation'));}if(movementType)q.set('tipo',movementType);const rows = await req<Movement[]>('/movimientos?'+q);
        if (version !== movementRequest||user!==state.currentUser)
            return;
        movementRows = rows;copiedAt=copyTime(rows);
        renderMovs();
    }
    catch (e) {
        msg('m-msg', errorMessage(e), false);
    }
}
export function renderMovs() {
    const query = val('m-search').trim().toLocaleLowerCase('es');
    const rows=movementRows.filter(x=>{
        if(ticketScope&&!ticketScope.has(x.id))return false;
        if(document.getElementById('m-product')&&((val('m-product')&&x.folio_producto!==val('m-product'))||(val('m-origin')&&x.bodega_origen_id!==val('m-origin'))||(val('m-destination')&&x.bodega_destino_id!==val('m-destination'))))return false;
        const search=document.body.dataset.composed==='true'?[x.id]:[x.id,x.folio_operacion,x.tipo_movimiento,x.folio_producto,x.bodega_origen_id,x.bodega_destino_id,state.products.find(p=>p.code===x.folio_producto)?.name_es,state.warehouses.find(w=>w.code===x.bodega_origen_id)?.name,state.warehouses.find(w=>w.code===x.bodega_destino_id)?.name];
        return search.some(value=>String(value||'').toLocaleLowerCase('es').includes(query));
    });
    if(isSimplified()){
        el('m-list').closest('table')!.querySelector('thead tr')!.innerHTML=['Fecha','Producto','Origen → destino','Peso MT','Estado','Acción'].map(label=>'<th>'+label+'</th>').join('');
        el('m-list').innerHTML=rows.map(x=>`<tr><td>${esc(x.fecha)}</td><td>${esc(state.products.find(p=>p.code===x.folio_producto)?.name_es??'Producto')}</td><td>${esc(state.warehouses.find(w=>w.code===x.bodega_origen_id)?.name??'Entrada')} → ${esc(state.warehouses.find(w=>w.code===x.bodega_destino_id)?.name??'Salida')}</td><td>${esc(x.peso_mt)}</td><td>${x.estado==='VALIDO'?'Válido':'Anulado'}</td><td>${x.estado==='VALIDO'&&canVoid()?`<button type="button" class="danger table-action" data-void="${esc(x.id)}">Eliminar</button>`:'—'}</td></tr>`).join('')||emptyRow(6,'Sin movimientos.');
        el('movementCount').textContent=String(rows.length)+' movimientos';actionIcons(el('m-list'));return;
    }
    el('m-list').closest('table')!.querySelector('thead tr')!.innerHTML=['Movimiento','Fecha','Operación','Tipo','Producto','Origen → destino','Peso MT','Estado','Acción'].map(label=>'<th>'+label+'</th>').join('');
    el('m-list').innerHTML = rows.map(x => `<tr><td class="mono">${esc(x.id)}</td><td>${esc(x.fecha)}</td><td>${esc(x.folio_operacion)}</td><td>${esc(x.tipo_movimiento)}</td><td>${esc(x.folio_producto)}</td><td class="route-cell"><strong>${esc(x.bodega_origen_id || 'Entrada')}</strong> → <strong>${esc(x.bodega_destino_id || 'Salida')}</strong></td><td>${esc(x.peso_mt || 0)}</td><td><span class="record-state ${x.estado === 'ANULADO' ? 'is-void' : ''}">${x.estado === 'VALIDO' ? 'Válido' : 'Anulado'}</span></td><td>${x.estado === 'VALIDO' && canVoid() ? `<button class="danger table-action" data-void="${esc(x.id)}">Eliminar</button>` : x.estado==='ANULADO'&&canAdmin()?`<button type="button" class="secondary table-action" data-action="restoreMovement" data-id="${esc(x.id)}">Reactivar</button>`:'—'}</td></tr>`).join('') || emptyRow(9, query ? 'No encontramos movimientos con esa búsqueda.' : 'No hay movimientos con este estado.');
    el('movementCount').textContent = `${rows.length} ${rows.length === 1 ? 'movimiento' : 'movimientos'}${query ? ' encontrados' : ''}${copiedAt?' · copia local de '+new Date(copiedAt).toLocaleString('es-MX'):''}`;
    actionIcons(el('m-list'));
}
let deleteCandidate:string|null=null,deleteBusy=false,deleteVersion=0;
const deleteDialog=()=>el<HTMLDialogElement>('movementDeleteDialog');
function clearDeleteFields(){
 deleteDialog().querySelector<HTMLFormElement>('form')!.reset();
 el('movement-delete-description').textContent='';deleteCandidate=null;
}
export function voidMov(id:string){
 if(!canVoid()||deleteBusy)return;
 if(!serverAvailable())throw new Error('Conecta con la PC para eliminar movimientos.');
 const movement=movementRows.find(row=>row.id===id&&row.estado==='VALIDO');if(!movement)return;
 clearDeleteFields();deleteVersion++;deleteCandidate=id;
 const product=state.products.find(p=>p.code===movement.folio_producto)?.name_es??'Producto';
 el('movement-delete-description').textContent=product+' · '+movement.fecha+' · '+movement.peso_mt+' MT';
 deleteDialog().showModal();el('movement-delete-reason').focus();
}
export function cancelMovementDelete(){
 if(deleteBusy)return;
 deleteVersion++;deleteDialog().close();clearDeleteFields();
}
export async function confirmMovementDelete(event:Event){
 event.preventDefault();if(deleteBusy||!deleteCandidate||!canVoid())return;
 if(!deleteDialog().querySelector<HTMLFormElement>('form')!.reportValidity())return;
 if(!serverAvailable())throw new Error('Conecta con la PC para eliminar movimientos.');
 const id=deleteCandidate,user=state.currentUser,version=deleteVersion;
 const body=JSON.stringify({motivo:val('movement-delete-reason').trim(),password:el<HTMLInputElement>('movement-delete-password').value});
 el<HTMLInputElement>('movement-delete-password').value='';deleteBusy=true;
 deleteDialog().querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLTextAreaElement>('button,input,textarea').forEach(input=>input.disabled=true);
 try{
  await req('/movimientos/'+encodeURIComponent(id),{method:'DELETE',body});
  if(version!==deleteVersion||state.currentUser!==user)return;
  deleteDialog().close();clearDeleteFields();toast('Movimiento eliminado del inventario.','success');
  document.dispatchEvent(new Event('alfaro:movements-changed'));
  await loadMovs();
 }catch(error){if(version===deleteVersion&&state.currentUser===user)toast(errorMessage(error),'error');}
 finally{
  deleteBusy=false;deleteDialog().querySelectorAll<HTMLButtonElement|HTMLInputElement|HTMLTextAreaElement>('button,input,textarea').forEach(input=>input.disabled=false);
  if(deleteDialog().open&&version===deleteVersion)el('movement-delete-password').focus();
 }
}
deleteDialog().addEventListener('cancel',event=>{if(deleteBusy)event.preventDefault();else cancelMovementDelete();});
deleteDialog().addEventListener('close',clearDeleteFields);

export async function restoreMovement(id:string){
 const motivo=prompt('Motivo de reactivación:');if(!motivo?.trim())return;
 try{await req('/movimientos/'+encodeURIComponent(id)+'/reactivar',{method:'POST',body:JSON.stringify({motivo})});msg('m-msg','Movimiento reactivado');document.dispatchEvent(new Event('alfaro:movements-changed'));await loadMovs();}
 catch(error){msg('m-msg',errorMessage(error),false);}
}

export function clearMovements(){ticketScope=null;movementType='';copiedAt=undefined;for(const id of ['m-product','m-operation','m-origin','m-destination','m-kind','m-search']){const input=document.getElementById(id) as HTMLInputElement|null;if(input)input.value='';}deleteVersion++;deleteDialog().close();clearDeleteFields();closeMovements();movementRequest++;movementRows=[];el('m-list').replaceChildren();}

let ticketScope:Set<string>|null=null;
export async function setTicketMovementScope(id:string|null){ticketScope=null;if(id){const ticket=await req<{data:{recepciones_ids:string[]}}>('/bascula/'+encodeURIComponent(id));ticketScope=new Set(ticket.data.recepciones_ids);}}
