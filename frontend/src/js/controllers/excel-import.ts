import { req, HttpError, serverAvailable, apiEvents } from '../api/client';
import { state } from '../state';
import { el, errorMessage } from '../ui/dom';
import { refresh } from './catalogs';
import {dataLabel} from '../ui/data-labels';
import '../../styles/excel-import.css';
interface Counts {new:number;existing:number;conflict:number;updated:number}
type Policy='add'|'keep'|'replace';
interface Decision {target:string;fields:Record<string,string>;quantities:Record<string,Policy>;reviewed:boolean}
interface ProductReview {source:string;name:string;incoming:Record<string,unknown>;candidates:Record<string,unknown>[];target:string;create:boolean;renumbered:boolean;occupied_name:string|null;needs_review:boolean;reviewed:boolean;fields:Record<string,string>;quantities:Record<string,Policy>}

interface Preview {id:string;revision:number;products:ProductReview[];pending_decisions:number;counts:Record<string,Counts>;errors:string[];error_count:number;warnings:string[];skipped_system:number;row_count:number;rows:{sheet:string;row:number;id:string;table:string;action:string;data:Record<string,unknown>}[];stock_count:number;stock:{product:string;warehouse:string;mixed:string;before:string[];incoming:string[]|null;after:string[]}[]}
const labels:Record<string,string>={products:'Productos',warehouses:'Almacenes y buques',operations:'Operaciones',mixed_pallets:'Palets mixtos',mixed_pallet_details:'Componentes mixtos',inventory_movements:'Movimientos'};
const fieldLabels:Record<string,string>={code:'Código',id:'Identificador',name_es:'Producto',name_en:'Nombre en inglés',name:'Nombre',product_type:'Tipo de producto',active:'Activo',unidad:'Unidad',piezas_por_palet:'Piezas por palet',peso_mt_por_palet:'MT por palet',id_palet_mixto_default:'Palet mixto predeterminado',type:'Tipo',buque_viaje:'Buque / viaje',fecha_inicio:'Fecha de inicio',fecha_cierre:'Fecha de cierre',responsable:'Responsable',estado:'Estado',terminal_muelle:'Terminal / muelle',observaciones:'Observaciones',fecha:'Fecha',hora:'Hora',folio_operacion:'Operación',tipo_movimiento:'Movimiento',bodega_origen_id:'Origen',bodega_destino_id:'Destino',folio_producto:'Producto',id_palet_mixto:'Palet mixto',palets:'Palets',piezas:'Piezas',peso_mt:'Peso · MT',created_at:'Fecha de registro original',parent_product_code:'Producto padre',operation_code:'Operación',componente_code:'Producto componente',descripcion_componente:'Descripción'};
let preview:Preview|null=null,busy=false,generation=0;
let decisions:Record<string,Decision>={},productIndex=0,decisionsDirty=false;
function status(message:string){el('excel-status').textContent=message;el('excel-dialog-status').textContent=message;}
function lock(value:boolean){busy=value;for(const node of document.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('#excelImportPanel input,#excelImportPanel button,#excelImportDialog input,#excelImportDialog button,#excelImportDialog select')){node.disabled=value;node.dataset.busy=String(value);}el('excel-progress').hidden=!value;el('excel-dialog-progress').hidden=!value;el('excel-confirm').setAttribute('aria-busy',String(value));updateExcelConfirmation();renderProductReview();}
export function updateExcelConfirmation(){el<HTMLButtonElement>('excel-confirm').disabled=busy||!serverAvailable()||!preview?.id||preview.error_count>0||decisionsDirty||!Object.values(preview.counts).some(x=>x.new>0||x.updated>0)||el<HTMLInputElement>('excel-confirmation').value!=='IMPORTAR';}
export function accessExcelImport(){el('admin-importar').classList.toggle('hidden',state.currentUser?.role!=='ADMIN');}
export function clearExcelImport(){generation++;preview=null;busy=false;decisions={};productIndex=0;decisionsDirty=false;el('excel-products').replaceChildren();el<HTMLInputElement>('excel-file').value='';el<HTMLInputElement>('excel-confirmation').value='';el('excel-summary').replaceChildren();el('excel-rows').replaceChildren();el('excel-stock').replaceChildren();el('excel-notices').replaceChildren();el<HTMLDialogElement>('excelImportDialog').close();status('');lock(false);}
export function chooseExcelFile(){if(busy||state.currentUser?.role!=='ADMIN')return;const input=el<HTMLInputElement>('excel-file');input.value='';input.click();}
function td(row:HTMLTableRowElement,value:unknown){const cell=document.createElement('td');cell.textContent=String(value??'—');row.append(cell);return cell;}
function render(value:Preview){
 const summary=el('excel-summary');summary.replaceChildren();
 for(const [name,count]of Object.entries(value.counts)){const row=document.createElement('tr');td(row,labels[name]??name);td(row,count.new);td(row,count.existing);td(row,count.conflict);td(row,count.updated??0);summary.append(row);}
 const notices=el('excel-notices');notices.replaceChildren();
 for(const message of [...value.errors,...value.warnings]){const p=document.createElement('p');p.textContent=message;p.className=value.errors.includes(message)?'excel-error':'field-hint';notices.append(p);}
 if(value.error_count>value.errors.length){const p=document.createElement('p');p.textContent=`Se muestran ${value.errors.length} de ${value.error_count} errores.`;notices.append(p);}
 const rows=el('excel-rows');rows.replaceChildren();
 const actionLabels:Record<string,string>={new:'Agregar',existing:'Ya existe',conflict:'Conflictos',updated:'Actualizar datos'};
 for(const item of value.rows){const row=document.createElement('tr');td(row,actionLabels[item.action]);td(row,`${item.sheet} · fila ${item.row}`);td(row,item.id);const cell=td(row,'');const details=document.createElement('details'),title=document.createElement('summary'),data=document.createElement('dl');title.textContent='Ver datos';for(const [key,value]of Object.entries(item.data)){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=fieldLabels[key]??dataLabel(key);dd.textContent=typeof value==='boolean'?(value?'Sí':'No'):String(value??'—');data.append(dt,dd);}details.append(title,data);cell.append(details);rows.append(row);}
 el('excel-row-count').textContent=`${value.row_count} registros · mostrando ${value.rows.length}`;
 const stock=el('excel-stock');stock.replaceChildren();
 for(const item of value.stock){const row=document.createElement('tr');td(row,`${item.warehouse} · ${item.product}${item.mixed?' · '+item.mixed:''}`);for(let i=0;i<3;i++)td(row,`${item.before[i]} → ${item.after[i]}${item.incoming?' · Excel: '+item.incoming[i]:''}`);stock.append(row);}
 el('excel-stock-count').textContent=`${value.stock_count} existencias que cambiarán · mostrando ${value.stock.length}`;renderProductReview();
}
export async function analyzeExcel(){
 if(busy||state.currentUser?.role!=='ADMIN')return;const file=el<HTMLInputElement>('excel-file').files?.[0];if(!file)return;
 if(file.size>40*1024*1024){status('El Excel no puede superar 40 MB.');return;}
 const run=++generation;preview=null;lock(true);status('Leyendo Excel y comprobando registros…');
 try{const value=await req<Preview>('/administracion/importaciones/excel/analizar?nombre='+encodeURIComponent(file.name),{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'},signal:AbortSignal.timeout(180000)});if(run!==generation)return;preview=value;decisions={};for(const item of value.products)decisions[item.source]={target:initialTarget(item),fields:{...item.fields},quantities:{...item.quantities},reviewed:item.reviewed};productIndex=Math.max(0,value.products.findIndex(p=>p.needs_review&&!p.reviewed));decisionsDirty=false;render(value);el<HTMLInputElement>('excel-confirmation').value='';previewStatus();document.body.dataset.composed==='true'?el<HTMLDialogElement>('excelImportDialog').show():el<HTMLDialogElement>('excelImportDialog').showModal();}
 catch(error){if(run===generation)status(errorMessage(error));}
 finally{if(run===generation)lock(false);}
}
export async function cancelExcelImport(){if(busy)return;const id=preview?.id;preview=null;el<HTMLDialogElement>('excelImportDialog').close();el<HTMLInputElement>('excel-confirmation').value='';if(id)await req('/administracion/importaciones/excel/'+id,{method:'DELETE'}).catch(()=>{});}
export async function confirmExcelImport(){
 updateExcelConfirmation();if(el<HTMLButtonElement>('excel-confirm').disabled||!preview)return;
 const run=generation,id=preview.id,sourceFile=el<HTMLInputElement>('excel-file').files?.[0];lock(true);status('Importando registros… Mantén esta ventana abierta.');
 try{const result=await req<{counts:Record<string,Counts>}>('/administracion/importaciones/excel/confirmar',{method:'POST',body:JSON.stringify({id,revision:preview.revision,confirmation:'IMPORTAR'}),signal:AbortSignal.timeout(180000)});if(run!==generation)return;preview=null;el<HTMLDialogElement>('excelImportDialog').close();const count=Object.values(result.counts).reduce((sum,x)=>sum+x.new,0);const updated=Object.values(result.counts).reduce((sum,x)=>sum+(x.updated??0),0);status(`Importación completada: ${count} registros agregados y ${updated} productos actualizados según tus decisiones.`);el<HTMLInputElement>('excel-file').value='';document.dispatchEvent(new CustomEvent('alfaro:inventory-imported',{detail:{sourceFile}}));await refresh();}
 catch(error){if(run===generation){preview=null;const certain=error instanceof HttpError&&[400,403,404,409,422].includes(error.status);status(errorMessage(error)+(certain?' Vuelve a analizar el Excel antes de confirmar.':' No se pudo confirmar el resultado. Consulta Movimientos y vuelve a analizar el archivo; los identificadores permiten detectar lo que ya se importó.'));}}
 finally{if(run===generation)lock(false);}
}
export function initExcelImport(){apiEvents.addEventListener('connectivity',updateExcelConfirmation);el<HTMLDialogElement>('excelImportDialog').addEventListener('cancel',event=>{event.preventDefault();if(!busy)void cancelExcelImport();});}

const specFields:Record<string,string>={piezas_por_palet:'Piezas por palet',peso_mt_por_palet:'Peso por palet · MT',largo_m:'Largo · m',ancho_m:'Ancho · m',alto_m:'Alto · m'};
function node<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string){const value=document.createElement(tag);if(text)value.textContent=text;return value;}
function initialTarget(item:ProductReview){return item.create&&!item.reviewed&&item.candidates.length>1&&!item.candidates.some(p=>p.code===item.source)?'':item.create?'__new__':item.target;}
function previewStatus(){if(!preview)return;status(decisionsDirty?'Confirma lo que elegiste para calcular las nuevas existencias.':preview.pending_decisions?`${preview.pending_decisions} productos por revisar. Compara sus datos y elige qué datos conservar de cada uno.`:preview.error_count?`Hay ${preview.error_count} errores pendientes. Revisa los avisos.`:Object.values(preview.counts).some(x=>x.new>0||x.updated>0)?'Revisa cómo quedará el inventario y escribe IMPORTAR para confirmar.':'No hay registros nuevos ni cambios pendientes.');}
function renderProductReview(){
 const host=el('excel-products');host.replaceChildren();if(!preview?.products.length)return;
 const item=preview.products[productIndex],draft=decisions[item.source];if(!draft)return;
 const heading=node('div');heading.className='excel-product-heading';const title=node('h3',`Comparar productos · ${productIndex+1} de ${preview.products.length}`);heading.append(title,node('span',item.needs_review&&!item.reviewed?'Por revisar':item.reviewed?'Revisado':'Sin conflicto'));host.append(heading);
 const navigation=node('div');navigation.className='excel-product-navigation';
 for(const [step,label] of [[-1,'Anterior'],[1,'Siguiente']] as const){const b=node('button',label);b.type='button';b.className='secondary';b.dataset.action='excelProductNavigate';b.dataset.step=String(step);b.disabled=busy||productIndex+step<0||productIndex+step>=preview.products.length;navigation.append(b);}
 const jump=node('select');jump.setAttribute('aria-label','Producto a comparar');jump.dataset.action='excelProductJump';jump.dataset.event='change';preview.products.forEach((p,i)=>jump.add(new Option(`${p.name} · ${p.source}${p.needs_review&&!p.reviewed?' · pendiente':''}`,String(i))));jump.value=String(productIndex);jump.disabled=busy;navigation.insertBefore(jump,navigation.lastChild);host.append(navigation);
 host.append(node('h4',item.name),node('p',`Folio en Excel: ${item.source}`));
 const targetLabel=node('label','Producto que se usará');const target=node('select');if(!draft.target)target.add(new Option('Elegir un producto guardado o crear uno nuevo',''));target.dataset.action='excelProductTarget';target.dataset.event='change';for(const candidate of item.candidates)target.add(new Option(`Usar ${candidate.code} · ${candidate.name_es}`,String(candidate.code)));target.add(new Option('Crear otro producto','__new__'));target.value=draft.target;target.disabled=busy;targetLabel.append(target);host.append(targetLabel);
 if(item.renumbered&&draft.target==='__new__'){const p=node('p',`El folio ${item.source} ya corresponde a ${item.occupied_name??'un producto existente'}. Se asignará ${item.target} y sus movimientos usarán ese nuevo folio.`);p.className='field-hint';host.append(p);}
 const current=item.candidates.find(c=>c.code===draft.target);
 const container=node('div');container.className='scroll excel-spec-scroll';const table=node('table');table.className='excel-spec-comparison';const thead=node('thead'),head=node('tr');for(const text of ['Dato','En la aplicación','En el Excel','Usar']){const th=node('th',text);head.append(th);}thead.append(head);table.append(thead);const body=node('tbody');
 for(const [field,label]of Object.entries(specFields)){const row=node('tr');td(row,label);td(row,current?.[field]);td(row,item.incoming[field]??'No incluido');const cell=td(row,'');const select=node('select');select.dataset.action='excelProductField';select.dataset.event='change';select.dataset.field=field;select.setAttribute('aria-label',label);select.add(new Option('Conservar actual','keep'));if(item.incoming[field]!=null)select.add(new Option('Usar Excel','incoming'));select.value=draft.fields[field]??'keep';select.disabled=busy||!current||item.incoming[field]==null;cell.append(select);body.append(row);}table.append(body);container.append(table);host.append(container);
 if(current&&current.product_type!==item.incoming.product_type)host.append(node('p',`Tipo actual: ${current.product_type}; Excel: ${item.incoming.product_type}. Para conservar ambos tipos, crea otro producto.`));
 const quantities=node('div');quantities.className='excel-quantity-decisions';for(const [key,label]of [['palets','Palets'],['piezas','Piezas'],['peso_mt','Peso · MT']]){const l=node('label',label),select=node('select');select.dataset.action='excelProductQuantity';select.dataset.event='change';select.dataset.field=key;for(const [value,text]of [['add','Sumar movimientos nuevos'],['keep','Conservar saldo actual'],['replace','Igualar al saldo del Excel']])select.add(new Option(text,value));select.value=draft.quantities[key];select.disabled=busy;l.append(select);quantities.append(l);}host.append(node('h4','Cantidades por almacén'),quantities);
 const hint=node('p','Para dejar las cantidades del Excel se registran movimientos de ajuste, sin borrar el historial. Al sumar, los movimientos ya importados no se vuelven a agregar.');hint.className='field-hint';host.append(hint);
 const apply=node('button','Aplicar decisión y continuar');apply.type='button';apply.className='primary';apply.dataset.action='resolveExcelProduct';apply.disabled=busy||!serverAvailable()||!draft.target;host.append(apply);
}
export function excelProductNavigate(step:number){if(busy||!preview)return;productIndex=Math.max(0,Math.min(preview.products.length-1,productIndex+step));renderProductReview();}
export function excelProductJump(value:string){if(busy||!preview)return;const n=Number(value);if(Number.isInteger(n)&&n>=0&&n<preview.products.length){productIndex=n;renderProductReview();}}
export function excelProductChange(element:HTMLSelectElement,kind:'target'|'fields'|'quantities'){
 if(busy||!preview)return;const draft=decisions[preview.products[productIndex].source];if(kind==='target')draft.target=element.value;else if(kind==='fields')draft.fields[element.dataset.field!]=element.value;else draft.quantities[element.dataset.field!]=element.value as Policy;
 draft.reviewed=false;decisionsDirty=true;el<HTMLInputElement>('excel-confirmation').value='';previewStatus();updateExcelConfirmation();if(kind==='target')renderProductReview();
}
export async function resolveExcelProduct(){
 if(busy||!preview)return;const source=preview.products[productIndex].source;if(!decisions[source].target){status('Elige un producto guardado o crea otro antes de continuar.');return;}decisions[source].reviewed=true;decisionsDirty=true;const run=generation,id=preview.id,sourceFile=el<HTMLInputElement>('excel-file').files?.[0];lock(true);status('Calculando cómo quedará el inventario…');
 try{const value=await req<Preview>('/administracion/importaciones/excel/resolver',{method:'POST',body:JSON.stringify({id,revision:preview.revision,decisions:Object.fromEntries(Object.entries(decisions).filter(([,d])=>d.target))}),signal:AbortSignal.timeout(180000)});if(run!==generation)return;preview=value;for(const item of value.products){decisions[item.source]={target:initialTarget(item),fields:{...item.fields},quantities:{...item.quantities},reviewed:item.reviewed};}decisionsDirty=false;const next=value.products.findIndex((p,i)=>i>productIndex&&p.needs_review&&!p.reviewed);if(next>=0)productIndex=next;render(value);previewStatus();}
 catch(error){if(run===generation){decisions[source].reviewed=false;status(errorMessage(error));}}
 finally{if(run===generation)lock(false);}
}
