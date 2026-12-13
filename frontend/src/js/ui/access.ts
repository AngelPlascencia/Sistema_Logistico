import { state, isSimplified, hasTask, canOperate } from '../state';
import { el, field } from './dom';

export function applyAccessUI(){
 const simple=isSimplified();
 document.querySelectorAll<HTMLElement>('[data-action="showMovements"]').forEach(button=>button.classList.toggle('hidden',simple&&!hasTask(button.dataset.kind==='carga'?'carga':'recepcion')));document.body.dataset.profile=simple?'simple':'full';
 for(const id of ['nav-movs','nav-inventario','nav-reportes','nav-admin'])el(id).classList.toggle('hidden',id==='nav-reportes'||id==='nav-movs'||simple||id==='nav-admin'&&!['ADMIN','SUPERVISOR'].includes(state.currentUser?.role??''));
 el('nav-operacion').classList.toggle('hidden',!canOperate()||simple&&!hasTask('carga'));
 el('nav-bascula').classList.toggle('hidden',simple&&!hasTask('bascula')&&!hasTask('recepcion'));
 el('mode-recepcion').classList.toggle('hidden',simple&&!hasTask('recepcion'));el('mode-carga').classList.toggle('hidden',simple&&!hasTask('carga'));
 for(const id of ['r-op','c-op','wb-operacion','wb-filter-operation','wb-filter-warehouse'])field(id).closest('label')!.classList.toggle('simple-hidden',simple);
 for(const id of ['r-mix','c-mix']){
  let input=el<HTMLInputElement|HTMLSelectElement>(id);const label=input.closest('label')!;
  if(simple&&input instanceof HTMLInputElement){const select=document.createElement('select');select.id=id;input.replaceWith(select);input=select;}
  if(!simple&&input instanceof HTMLSelectElement){const text=document.createElement('input');text.id=id;input.replaceWith(text);input=text;}
  label.firstChild!.textContent=simple?'Palet mixto':'ID palet mixto';label.classList.toggle('simple-hidden',simple);
  const hint=label.querySelector<HTMLElement>('.field-hint');if(hint)hint.hidden=simple;
 }
 for(const id of ['r-details','c-details'])el(id).querySelector('summary')!.textContent=simple?'Observaciones':'Palet mixto y observaciones';
 document.querySelector('.pallet-card')!.classList.toggle('simple-hidden',simple);
 let banner=document.getElementById('assignedOperation');if(!banner){banner=document.createElement('p');banner.id='assignedOperation';banner.className='assigned-operation';el('operacion').prepend(banner);}
 banner.hidden=!simple;banner.textContent=state.currentUser?.operation_name||'Operación asignada';
 for(const id of ['wb-lugar','wb-ubicacion','wb-empresa','wb-fixed-options'])el(id).closest('fieldset')!.classList.toggle('simple-hidden',simple);
 el('wb-filter-operation').closest('.wb-filters')?.classList.toggle('simple-filter',simple);
 if(document.body.dataset.composed==='true'){el('nav-bascula').classList.remove('hidden');el('nav-admin').classList.remove('hidden');for(const id of ['nav-inventario'])el(id).classList.toggle('hidden',simple);}
 for(const id of ['wb-numero_unidad'])field(id).closest('label')!.classList.toggle('simple-hidden',simple);
 document.querySelectorAll<HTMLElement>('.wb-subnav [data-view]').forEach(button=>button.classList.toggle('simple-hidden',simple&&button.dataset.view!=='query'));
 for(const id of ['wb-export-one','wb-print-one','wb-show-deleted'])el(id).closest(id==='wb-show-deleted'?'label':'button')!.classList.toggle('simple-hidden',simple);
}
