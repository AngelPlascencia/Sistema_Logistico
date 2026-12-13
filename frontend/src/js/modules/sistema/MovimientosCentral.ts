import {element,localButton} from '../../components/dom';
import {onRoute} from '../../app/events';
import {field,val,el} from '../../ui/dom';
import {state,isSimplified} from '../../state';
import * as movements from '../../controllers/movements';
import {showDocument} from '../../documents/viewer';
export class MovimientosCentral{
 readonly root=element('section',{id:'movement-central','data-system-view':'movimientos'});
 constructor(){
  document.getElementById('mainContent')!.append(this.root);
  const dialog=el('movementDialog'),card=dialog.querySelector<HTMLElement>('.card')!;this.root.append(card);el('m-search').setAttribute('placeholder','Identificador del movimiento');el('m-search').closest('label')!.firstChild!.textContent='Identificador';
  const filters=card.querySelector<HTMLElement>('.list-toolbar')!;
  for(const [id,title]of [['m-product','Producto'],['m-operation','Operación'],['m-origin','Origen'],['m-destination','Destino'],['m-kind','Tipo']]){const label=element('label',{},title);label.append(element('select',{id,'data-action':'loadMovs','data-event':'change'}));filters.append(label);}
  el<HTMLSelectElement>('m-kind').replaceChildren(new Option('Todos',''),new Option('Recepción','RECEPCION BODEGA'),new Option('Carga a buque','CARGA A BUQUE'));
  for(const format of ['xlsx','pdf']){const button=localButton(format==='pdf'?'PDF':'Excel',()=>this.export(format as 'xlsx'|'pdf'),format==='pdf'?'pdf':'excel');button.dataset.movementExport='';card.querySelector('.card-head')!.append(button);}
  document.addEventListener('alfaro:catalogs-ready',()=>this.options());
  onRoute(async route=>{if(route.path!=='/sistema/movimientos')return;this.options();if(route.query.has('ticket'))for(const id of ['m-product','m-operation','m-origin','m-destination','m-search','m-kind'])field(id).value='';if(route.query.has('tipo'))field('m-kind').value=route.query.get('tipo')!;if(route.query.has('operacion'))field('m-operation').value=route.query.get('operacion')!;await movements.setTicketMovementScope(route.query.get('ticket'));await movements.loadMovs();});
 }
 options(){
  const groups=[['m-product',state.products.map(p=>({code:p.code,label:p.name_es}))],['m-operation',state.operations.map(p=>({code:p.code,label:p.buque_viaje||p.code}))],['m-origin',state.inventoryWarehouses.map(p=>({code:p.code,label:p.name}))],['m-destination',state.inventoryWarehouses.map(p=>({code:p.code,label:p.name}))]] as const;
  for(const [id,items]of groups){const select=el<HTMLSelectElement>(id),old=select.value;select.replaceChildren(new Option('Todos',''),...items.map(item=>new Option(item.label??item.code,item.code)));select.value=old;}

  el('m-search').closest('label')!.classList.toggle('simple-hidden',isSimplified());
  el('m-operation').closest('label')!.classList.toggle('simple-hidden',isSimplified());
  for(const b of this.root.querySelectorAll<HTMLElement>('[data-movement-export]'))b.hidden=isSimplified();
 }
 async export(format:'xlsx'|'pdf'){
  const q=new URLSearchParams({tipo:'movimientos',desde:'0001-01-01',hasta:'9999-12-31',fecha:new Date().toISOString().slice(0,10)});
  const ticket=new URLSearchParams(location.search).get('ticket');if(ticket)q.set('ticket_id',ticket);
  for(const [id,key]of [['m-product','producto'],['m-operation','operacion'],['m-origin','origen'],['m-destination','destino'],['m-state','estado'],['m-kind','movimiento_tipo'],['m-search','identificador']])if(val(id))q.set(key,val(id));
  await showDocument('report-viewer',{title:'Movimientos',preview:'/documentos/vista?'+q,pdf:'/documentos/export/pdf?'+q,xlsx:'/documentos/export/xlsx?'+q,filename:'MOVIMIENTOS'},format);
 }
}
