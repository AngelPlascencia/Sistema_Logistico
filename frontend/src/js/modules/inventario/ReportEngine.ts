import {element,localButton} from '../../components/dom';
import {VisorUnificado} from '../../components/VisorUnificado';
import {field,el,val,esc} from '../../ui/dom';
import {showDocument} from '../../documents/viewer';
import {req} from '../../api/client';
import {state,canAdmin} from '../../state';
import {onRoute,runUI} from '../../app/events';
import {navigate,currentRoute} from '../../router';
type Snapshot={id:string;fecha:string;desde:string;hasta:string;tipo?:string;ubicacion:string;created_by:string};
export class ReportEngine{
 readonly root=element('section',{class:'report-engine'});private viewer=new VisorUnificado();private archive=element('details',{class:'card report-archive'});private list=element('div');private offset=0;private total=0;private run=0;
 private types=el<HTMLSelectElement>('inv-modo');private parameters:Record<string,unknown>|null=null;
 constructor(){
  const old=el('inventario'),filters=old.querySelector<HTMLElement>('.inventory-filter')!;
  this.types.replaceChildren(...[['existencias','Existencias al cierre'],['entradas','Recepciones del periodo'],['bascula','Báscula'],['movimientos','Movimientos por operación'],['manifiesto','Manifiesto de carga']].map(([v,t])=>new Option(t,v)));
  const settings=element('details',{class:'report-settings'});settings.append(element('summary',{},'Encabezado del documento'));
  for(const id of ['rep-fecha','rep-lugar'])settings.append(field(id).closest('label')!);
  for(const [id,title]of [['report-location','Ubicación / bodega'],['report-company','Empresa']]){const l=element('label',{},title);l.append(element('input',{id,maxlength:'180'}));settings.append(l);}
  filters.append(field('rep-op').closest('label')!);const generate=localButton('Ver reporte',()=>this.generate(),'report');generate.classList.add('primary');filters.append(generate);
  const save=localButton('Guardar versión',()=>this.save(),'archive');save.id='report-save-version';
  const movements=localButton('Movimientos de la operación',()=>navigate('/sistema/movimientos?operacion='+encodeURIComponent(val('rep-op'))),'movements');
  this.root.append(filters,settings,save,movements,this.viewer.root,this.archive);old.replaceWith(this.root);
  // Keep compatibility anchors without exposing a second report engine/viewer.
  old.className='legacy-storage';old.hidden=true;document.getElementById('mainContent')!.append(old);
  this.archive.append(element('summary',{},'Archivos guardados'));this.archive.append(field('wb-archive-date').closest('label')!,localButton('Consultar archivos',()=>this.history(true),'history'),this.list,localButton('Anterior',()=>this.page(-1),'back'),localButton('Siguiente',()=>this.page(1),'next'));
  const today=val('rep-fecha');field('inv-desde').value=today.slice(0,8)+'01';field('inv-hasta').value=today;
  el('wb-archive-date').removeAttribute('data-action');el('wb-archive-date').addEventListener('change',()=>runUI(()=>this.history(true)));
  document.addEventListener('alfaro:catalogs-ready',()=>{const location=el<HTMLSelectElement>('inv-bodega');const selected=location.value;if(![...location.options].some(o=>o.value===''))location.add(new Option('Todos los almacenes y buques',''),0);location.value=selected;if(currentRoute()==='/inventario')runUI(()=>this.generate());});
  document.addEventListener('alfaro:scale-imported',event=>{const data=(event as CustomEvent).detail;for(const [id,key]of [['inv-desde','desde'],['inv-hasta','hasta'],['rep-fecha','document_date'],['inv-bodega','warehouse'],['rep-op','operation']])if(data[key])field(id).value=data[key];this.types.value='bascula';document.dispatchEvent(new Event('alfaro:dates-refresh'));});
  this.types.addEventListener('change',()=>{for(const id of ['report-location','report-company'])field(id).disabled=this.types.value!=='bascula';});
  document.addEventListener('alfaro:document-open',event=>{const from=(event as CustomEvent).detail.original;if(from!=='report-viewer')this.parameters=null;navigate('/inventario',{reason:'document'});});
  document.addEventListener('alfaro:report-request',()=>runUI(()=>this.generate()));
  onRoute(route=>{if(route.path==='/inventario'){this.root.hidden=false;if(route.changed&&route.reason!=='document'&&state.inventoryWarehouses.length){return Promise.all([this.generate(),this.history(true)]);}}});
 }
 private params(){const kind=this.types.value;return {tipo:['bascula','movimientos','manifiesto'].includes(kind)?kind:'inventario',contenido:kind==='entradas'?'entradas':'existencias',desde:val('inv-desde'),hasta:val('inv-hasta'),fecha:val('rep-fecha'),bodega:val('inv-bodega')||null,operacion:val('rep-op')||null,lugar:val('rep-lugar'),ubicacion:val('report-location'),empresa:val('report-company')};}
 async generate(){const params=this.params();this.parameters=params;const query=new URLSearchParams();for(const [key,value]of Object.entries(params))if(value!==null)query.set(key,String(value));await showDocument(this.viewer.root.id,{title:this.types.selectedOptions[0].text,preview:'/documentos/vista?'+query,pdf:'/documentos/export/pdf?'+query,xlsx:'/documentos/export/xlsx?'+query,filename:String(params.tipo)+'_'+params.fecha});}
 async save(){if(!this.parameters)throw new Error('Genera el reporte antes de guardar una versión.');const id=crypto.randomUUID();await req('/documentos/archivos',{method:'POST',body:JSON.stringify({id,...this.parameters})});await this.history(true);this.archive.open=true;}
 private async page(step:number){this.offset=Math.max(0,Math.min(Math.max(0,this.total-1),this.offset+25*step));await this.history();}
 async history(reset=false){if(reset)this.offset=0;if(!state.currentUser||state.currentUser.simplified)return;const current=++this.run,q=new URLSearchParams({offset:String(this.offset)});if(val('wb-archive-date'))q.set('fecha',val('wb-archive-date'));const data=await req<{total:number;items:Snapshot[]}>('/bascula/archivos?'+q);if(current!==this.run||!state.currentUser)return;this.total=data.total;this.list.replaceChildren();
  for(const item of data.items){const row=element('div',{class:'archive-item'});row.append(element('span',{},`${item.fecha} · ${item.tipo??'bascula'} · ${item.desde} / ${item.hasta}`));
   for(const format of ['xlsx','pdf'] as const)row.append(localButton(format==='pdf'?'PDF':'Excel',()=>{this.parameters=null;return showDocument(this.viewer.root.id,{title:`${item.tipo??'Báscula'} · ${item.fecha}`,preview:'/bascula/archivos/'+item.id+'/vista',pdf:'/bascula/archivos/'+item.id+'/pdf',xlsx:'/bascula/archivos/'+item.id+'/xlsx',filename:'REPORTE_'+item.fecha},format);},format==='pdf'?'pdf':'excel'));
   if(canAdmin())row.append(localButton('Eliminar',async()=>{if(confirm('¿Eliminar esta versión guardada?')){await req('/bascula/archivos/'+item.id,{method:'DELETE'});await this.history();}},'trash'));this.list.append(row);
  }this.list.append(element('p',{},this.total?`${this.offset+1}–${Math.min(this.offset+25,this.total)} de ${this.total}`:'No hay archivos guardados.'));
 }
 clear(){this.archive.open=false;this.run++;this.parameters=null;this.list.replaceChildren();for(const id of ['report-location','report-company','rep-op'])field(id).value='';field('rep-lugar').value=(field('rep-lugar') as HTMLInputElement).defaultValue;}
}
