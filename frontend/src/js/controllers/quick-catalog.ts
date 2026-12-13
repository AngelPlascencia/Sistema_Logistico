import {req,serverAvailable,apiEvents} from '../api/client';
import {state,canAdmin,isSimplified} from '../state';
import {element,localButton} from '../components/dom';
import {refresh} from './catalogs';
import {toast} from '../ui/toast';
import {errorMessage} from '../ui/dom';

type Kind='product'|'warehouse'|'operation';
const definitions={product:{panel:'productsPanel',prefix:'p',title:'Nuevo producto',endpoint:'productos',required:['code','name']},warehouse:{panel:'warehousesPanel',prefix:'w',title:'Nueva ubicación',endpoint:'bodegas',required:['code','name']},operation:{panel:'operationsPanel',prefix:'o',title:'Nueva operación',endpoint:'operaciones',required:['code','ship']}};
let modal:HTMLDialogElement,form:HTMLFormElement,body:HTMLElement,title:HTMLElement,target:HTMLSelectElement|null=null,kind:Kind='product',busy=false,generation=0;
const allowed=()=>canAdmin()&&!isSimplified();
function close(){if(busy)return;generation++;modal.close();target?.focus();target=null;body.replaceChildren();}
function value(key:string){return (form.querySelector<HTMLInputElement|HTMLSelectElement>('#quick-'+definitions[kind].prefix+'-'+key)!).value.trim();}
function payload(){
 const base={code:value('code').toUpperCase()};
 if(kind==='warehouse')return {...base,name:value('name'),type:value('type'),active:true};
 if(kind==='operation')return {...base,buque_viaje:value('ship'),terminal_muelle:value('pier')||null,fecha_inicio:null,responsable:state.currentUser!.username};
 const dimensions:Record<string,string|null>={};for(const key of ['largo','ancho','alto'])dimensions[key+'_m']=value(key)||null;
 return {...base,name_es:value('name'),name_en:null,product_type:value('type'),unidad:value('unit'),piezas_por_palet:null,peso_mt_por_palet:null,...dimensions};
}
function open(select:HTMLSelectElement,next:Kind){
 if(!allowed()||select.matches(':disabled'))return;
 if(!serverAvailable())throw new Error('Conecta con la PC para crear registros.');
 if(modal.open)return;
 generation++;form.querySelectorAll<HTMLButtonElement>('button').forEach(button=>button.disabled=false);target=select;kind=next;body.replaceChildren();title.textContent=definitions[kind].title;
 const editor=document.querySelector('#'+definitions[kind].panel+' .editor')!;
 // Reuse the existing catalog fields/options, without moving or editing their controls.
 for(const source of editor.querySelectorAll(':scope > .row,:scope > .dimension-editor')){
  const copy=source.cloneNode(true) as HTMLElement;
  for(const node of [copy,...copy.querySelectorAll<HTMLElement>('*')]){
   if(node.id)node.id='quick-'+node.id;
   if(node.hasAttribute('for'))node.setAttribute('for','quick-'+node.getAttribute('for'));
   node.removeAttribute('data-action');node.removeAttribute('data-event');
  }
  for(const input of copy.querySelectorAll<HTMLInputElement|HTMLSelectElement>('input,select')){
   if(input instanceof HTMLInputElement)input.value=input.id==='quick-p-unit'?'PIEZAS':'';
   else input.selectedIndex=0;
  }
  body.append(copy);
 }
 for(const key of definitions[kind].required)form.querySelector<HTMLInputElement>('#quick-'+definitions[kind].prefix+'-'+key)!.required=true;
 for(const key of ['largo','ancho','alto']){const input=form.querySelector<HTMLInputElement>('#quick-p-'+key);if(input)input.min='0.000001';}
 if(kind==='warehouse'){
  const type=select.id==='c-dest'?'BUQUE':select.id==='c-orig'?'ALMACEN':null;
  if(type){const field=form.querySelector<HTMLSelectElement>('#quick-w-type')!;field.value=type;field.disabled=true;}
 }
 modal.showModal();form.querySelector<HTMLInputElement>('input')!.focus();
}
export async function saveQuickCatalog(event:Event){
 event.preventDefault();if(busy||!target||!allowed()||!form.reportValidity())return;
 if(!serverAvailable())throw new Error('Conecta con la PC para crear registros.');
 const select=target,record=payload(),user=state.currentUser,run=generation;busy=true;
 form.querySelectorAll<HTMLButtonElement>('button').forEach(button=>button.disabled=true);
 try{
  await req('/catalogos/'+definitions[kind].endpoint,{method:'POST',body:JSON.stringify(record)});
  if(run!==generation||user!==state.currentUser)return;
  try{await refresh();}catch{toast('Registro creado. No se pudo actualizar toda la lista; vuelve a abrirla.','error');}
  if(run!==generation||user!==state.currentUser)return;
  if(![...select.options].some(o=>o.value===record.code))select.add(new Option('name' in record?record.name:'buque_viaje' in record?record.buque_viaje:record.name_es,record.code));
  select.value=record.code;select.dispatchEvent(new Event('change',{bubbles:true}));
  busy=false;close();toast('Registro creado y seleccionado.','success');
 }catch(error){if(run===generation&&user===state.currentUser)toast(errorMessage(error),'error');}
 finally{if(run===generation||!target){busy=false;form.querySelectorAll<HTMLButtonElement>('button').forEach(button=>button.disabled=false);}}
}
export function initQuickCatalog(){
 modal=element('dialog',{id:'quickCatalogDialog',class:'quick-catalog-dialog','aria-labelledby':'quick-catalog-title'});
 title=element('h2',{id:'quick-catalog-title'});const header=element('header',{class:'scan-heading'});header.append(title,localButton('Cerrar',close,'close'));
 form=element('form',{'data-action':'saveQuickCatalog','data-event':'submit'});body=element('div',{class:'quick-catalog-fields'});
 const footer=element('footer',{class:'actions'}),save=element('button',{type:'submit',class:'primary'},'Crear y seleccionar');footer.append(localButton('Cancelar',close,'close'),save);form.append(body,footer);modal.append(header,form);document.body.append(modal);
 modal.addEventListener('cancel',event=>{event.preventDefault();close();});
 form.addEventListener('input',()=>{const output=form.querySelector('#quick-p-volume');if(output){const values=['largo','ancho','alto'].map(key=>Number(value(key)));output.textContent=values.every(n=>n>0)?values.reduce((a,b)=>a*b,1).toLocaleString('es-MX',{maximumFractionDigits:6})+' m³':'Pendiente';}});
 const buttons:{button:HTMLButtonElement;select:HTMLSelectElement}[]=[];
 for(const [id,next]of [['wb-operacion','operation'],['wb-bodega','warehouse'],['c-op','operation'],['c-prod','product'],['c-orig','warehouse'],['c-dest','warehouse']] as [string,Kind][]){
  const select=document.getElementById(id) as HTMLSelectElement;
  const button=localButton(definitions[next].title,()=>open(select,next),next==='product'?'productAdd':next==='operation'?'ship':'warehouse');
  button.classList.add('catalog-shortcut');button.dataset.quickCatalog=next;button.title=definitions[next].title+' sin salir de esta captura';select.insertAdjacentElement('afterend',button);buttons.push({button,select});
 }
 const sync=()=>{for(const {button,select}of buttons){button.hidden=!allowed();button.disabled=!serverAvailable()||select.matches(':disabled');}};
 for(const event of ['alfaro:catalogs-ready','alfaro:route'])document.addEventListener(event,sync);
 apiEvents.addEventListener('connectivity',sync);
 document.addEventListener('alfaro:session-cleared',()=>{generation++;busy=false;modal.close();target=null;body.replaceChildren();sync();});
 sync();
}
