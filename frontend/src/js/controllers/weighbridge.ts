import { chooseReceptionProduct, clearReceptionProduct } from './reception-product';
import { registerDraft, scheduleDraft, saveDraft, finishDraft, revealDraftPage } from '../offline/drafts';
import { initScanDialogs, openScanPicker, clearScanner, closeScanReview, isScanReviewOpen, resumeScanReview } from '../weighbridge/scanner';
import { actionIcons } from '../ui/action-icons';
import { ocrProgress, OcrRunProgress } from '../weighbridge/progress';
import { req, serverAvailable } from '../api/client';
import { state, canAdmin, canOperate, isSimplified, hasTask } from '../state';
import { el, field, val, esc, errorMessage } from '../ui/dom';
import { toast } from '../ui/toast';
import { skeleton, emptyRow, tableReady } from '../ui/table';
import { showDocument, clearDocument } from '../documents/viewer';
import { organizeWeighbridge } from '../weighbridge/layout';
import { ensureWeighbridgeControls } from '../weighbridge/compat';
import { readTicket } from '../weighbridge/ticket';
import { readWeighTable } from '../weighbridge/table';
import { parseTicketText } from '../weighbridge/parser';
import type { Worker } from 'tesseract.js';
import { clearPhoto, loadPhoto, photoVersion, photoAspect, preparedPhoto, photoTransform, restorePhotoTransform } from '../weighbridge/photo';

type Line = { remision_kg_detalle?:(string|null)[];id_palet_mixto?:string|null; piezas_por_palet?:number|null; piezas_detalle?:(number|null)[];largo_m?:string|null;ancho_m?:string|null;alto_m?:string|null; producto: string; producto_code: string|null; palets: number; referencia_kg_palet: string|null; asignado_kg: string|null };
type Capture = Record<string, unknown> & { lineas: Line[]; metodo: string };
type Allocation = {mercancia?:{palet:number;producto:string;teorico_kg:string|null;largo_m:string|null;ancho_m:string|null;alto_m:string|null}[]; estado: string; productos: {producto:string;palets:number;asignado_kg:string;promedio_kg_palet:string}[];palets:{palet:number;producto:string;asignado_kg:string}[] };
type Receipt={id:string;fecha:string;estado:string;producto:string;bodega:string;palets:number|string;piezas:number|string;peso_mt:number|string;ticket_id:string|null};
type Ticket = {bascula_pendiente?:string[];recepcion_confirmada?:boolean; id:string;revision:number;created_by:string;data:Capture;desglose:Allocation;estado?:string;eliminacion?:{motivo:string;usuario:string};resumen?:Record<string,unknown> };
const names = ['numero_unidad','folio_bascula','fecha_entrada','hora_entrada','fecha_salida','hora_salida','placas','origen_destino','transportista','conductor','cliente_proveedor','producto','peso_bruto_kg','peso_tara_kg','peso_neto_kg','peso_remisiones_kg','observaciones','lugar','ubicacion','empresa','operacion','bodega','metodo'];
let key='', revision=0, dirty=false, source='MANUAL', generation=0, listGeneration=0, worker:Worker|null=null;
let list:Ticket[]=[];let receiptIds=new Set<string>(),receipts:Receipt[]=[],receiptGeneration=0;
let entryRun=0;
let photoBusy=false, editVersion=0, reportBusy=false, archiveOffset=0, archiveGeneration=0;
let removeCandidate:Ticket|null=null,reportRun=0;
const archiveFiles=new Map<string,ReportFile>();
const touched=new Set<string>();
const fixedLabels:Record<string,string>={origen_destino:'Origen / destino',transportista:'Transportista',cliente_proveedor:'Cliente / proveedor',producto:'Producto',lugar:'Lugar',ubicacion:'Ubicación del documento',empresa:'Empresa',operacion:'Operación',bodega:'Almacén o buque'};
let fixedValues:Record<string,string>={};
let lastOcrSuggestions:Record<string,string>={};
function renderFixedOptions(){el('wb-fixed-options').innerHTML=Object.entries(fixedLabels).map(([key,label])=>`<label><input type="checkbox" data-fixed-field="${key}" ${key in fixedValues?'checked':''}>${label}</label>`).join('');}
function applyDefaults(){
    for(const [key,value]of Object.entries(fixedValues)){
        const f=document.getElementById('wb-'+key) as HTMLInputElement|HTMLSelectElement;
        if(f instanceof HTMLSelectElement&&value&&![...f.options].some(o=>o.value===value))f.add(new Option(value,value));
        f.value=value;
    }
}
export async function saveDefaults(clear=false){
    const values:Record<string,string>={};
    if(!clear)document.querySelectorAll<HTMLInputElement>('[data-fixed-field]:checked').forEach(input=>{const key=input.dataset.fixedField!;values[key]=val('wb-'+key);});
    const g=generation,result=await req<{valores:Record<string,string>}>('/bascula/preferencias/captura',{method:'PUT',body:JSON.stringify({valores:values})});
    if(g!==generation||!state.currentUser)return;
    fixedValues=result.valores;renderFixedOptions();toast(clear?'Datos fijos eliminados.':'Datos fijos guardados para las siguientes unidades.','success');
}
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const quantity=(x:unknown)=>Number(x).toLocaleString('es-MX',{maximumFractionDigits:3});
function unitPalletCount(ticket:Ticket):number|null {
 const declared=ticket.data.lineas.reduce((total,line)=>total+Number(line.palets),0);
 return declared|| (ticket.resumen?.palets_descargados==null?null:Number(ticket.resumen.palets_descargados));
}
function palletCountCell(ticket:Ticket):string {
 const total=unitPalletCount(ticket),downloaded=ticket.resumen?.palets_descargados;
 const detail=downloaded!=null&&Number(downloaded)!==total?`<br><small>${quantity(downloaded)} descargados</small>`:'';
 return `<td data-unit-pallets>${total==null?'—':quantity(total)}${detail}</td>`;
}
function options(items:{code:string;name?:string;buque_viaje?:string}[],selected='') {
    return '<option value="">Sin especificar</option>'+items.map(x=>`<option value="${esc(x.code)}" ${x.code===selected?'selected':''}>${isSimplified()?esc(x.name??x.buque_viaje??''):esc(x.code)+' · '+esc(x.name??x.buque_viaje??'')}</option>`).join('');
}
function selectOptions() {
    for(const id of ['wb-filter-warehouse','wb-bodega']){const previous=val(id);el(id).innerHTML=options(state.inventoryWarehouses,previous);}
    for(const id of ['wb-filter-operation','wb-operacion']){const previous=val(id);el(id).innerHTML=options(state.operations,previous);}
}
ensureWeighbridgeControls();organizeWeighbridge();
document.addEventListener('alfaro:catalogs-ready',()=>{selectOptions();if(isSimplified()&&state.currentUser?.operation_code)field('wb-operacion').value=state.currentUser.operation_code;});
function writable() {return canOperate();}
function renderVariance(){
 const output=document.getElementById('weight-check');
 if(!output)return;
 const net=val('wb-peso_neto_kg'),rem=val('wb-peso_remisiones_kg');
 const delta=Math.round(Number(net)*1000)-Math.round(Number(rem)*1000);
 const alert=!!net&&!!rem&&Math.abs(delta)>500000;
 output.dataset.alert=String(alert);
 output.textContent=net&&rem?'Báscula − remisiones   '+(delta>0?'+':'')+(delta/1000).toLocaleString('es-MX')+' kg · '+(alert?'Revisa los pesos, diferencia superior a 500 kg':'Dentro de tolerancia'):'Captura el neto y las remisiones para comparar los pesos.';
}
export function changed(event?:Event) {
    renderVariance();
    if(event?.target instanceof HTMLInputElement)touched.add(event.target.id);
    editVersion++;dirty=true;scheduleDraft('ticket');el('wb-allocation').replaceChildren();el<HTMLButtonElement>('wb-export-one').disabled=true;el<HTMLButtonElement>('wb-print-one').disabled=true;
}
export function clearWeighbridge() {
    clearReceptionProduct();
    clearScanner();
    clearPhoto();
    generation++;listGeneration++;archiveGeneration++;archiveOffset=0;reportBusy=false;reportRun++;archiveFiles.clear();removeCandidate=null;el<HTMLDialogElement>('wb-delete-dialog').close();el('wb-archives').replaceChildren();field('wb-archive-date').value='';const deletedFilter=document.querySelector<HTMLInputElement>('#wb-show-deleted');if(deletedFilter)deletedFilter.checked=false;void worker?.terminate();worker=null;photoBusy=false;ocrProgress(null,false);
    el<HTMLFormElement>('wb-form').reset();renderVariance();el('wb-lines').replaceChildren();el('wb-list').replaceChildren();
    el('wb-allocation').replaceChildren();el('wb-ocr-panel').hidden=true;el('wb-ocr-status').textContent='';
    receiptGeneration++;receiptIds.clear();receipts=[];el('wb-receipts').replaceChildren();el('wb-summary').replaceChildren();clearDocument('wb-document-viewer');clearDocument('wb-warehouse-viewer');
    for(const id of ['wb-from','wb-to','wb-day','wb-month'])field(id).value='';field('wb-period-mode').value='month';showView('query',false);
    key='';revision=0;dirty=false;source='MANUAL';list=[];fixedValues={};lastOcrSuggestions={};renderFixedOptions();touched.clear();el<HTMLInputElement>('wb-ocr-reviewed').required=false;
}
export function newTicket(confirmChange=true) {
    if(confirmChange&&dirty&&!confirm('¿Descartar los cambios sin guardar de esta unidad?'))return false;
    generation++;void worker?.terminate();worker=null;photoBusy=false;ocrProgress(null,false);
    clearPhoto();
    el<HTMLFormElement>('wb-form').reset();renderVariance();key=crypto.randomUUID();revision=0;source='MANUAL';dirty=false;receiptIds.clear();receipts=[];el('wb-receipts').replaceChildren();el('wb-receipt-totals').textContent='';lastOcrSuggestions={};touched.clear();el<HTMLInputElement>('wb-ocr-reviewed').required=false;
    field('wb-fecha_entrada').value=val('wb-from')&&val('wb-from')===val('wb-to')?val('wb-from'):today();if(!val('wb-document-date'))field('wb-document-date').value=today();
    field('wb-numero_unidad').value='Automático';
    el('wb-heading').textContent='Nueva entrada';el('wb-revision').textContent='';
    el('wb-lines').replaceChildren();el('wb-allocation').replaceChildren();el('wb-ocr-panel').hidden=true;
    el('wb-ocr-status').textContent='';el<HTMLButtonElement>('wb-export-one').disabled=true;el<HTMLButtonElement>('wb-print-one').disabled=true;el<HTMLButtonElement>('wb-read-photo').disabled=false;
    el<HTMLFieldSetElement>('wb-fields').disabled=!writable();
    el<HTMLButtonElement>('wb-confirm-receipt').hidden=!canOperate()||!hasTask('recepcion');el('wb-scale-pending').textContent='';
    el<HTMLButtonElement>('wb-new').hidden=!canOperate();el<HTMLButtonElement>('wb-scan-unit').hidden=!canOperate();el<HTMLButtonElement>('wb-save').hidden=!canOperate();
    selectOptions();renderFixedOptions();applyDefaults();if(isSimplified()){el('wb-operacion').innerHTML=`<option value="${esc(state.currentUser?.operation_code??'')}">${esc(state.currentUser?.operation_name??'Operación asignada')}</option>`;}
    if(confirmChange){showView('editor');void loadReceipts().catch(e=>toast(errorMessage(e),'error'));el('wb-form').scrollIntoView({block:'start'});field('wb-folio_bascula').focus({preventScroll:true});}
    return true;
}
let savingTicket=false;
export function initTicketDrafts(){
 registerDraft('ticket',{snapshot:()=>dirty&&key?{id:key,title:'Unidad · '+(val('wb-folio_bascula')||val('wb-placas')||'Sin folio'),value:{key,revision,source,data:capture(),photo:el<HTMLInputElement>('wb-photo').files?.[0]??null,transform:photoTransform(),review:el<HTMLInputElement>('wb-ocr-reviewed').checked,touched:[...touched],suggestions:{...lastOcrSuggestions}}}:null,restore:async raw=>{
  const d=raw as {key:string;revision:number;source:string;data:Capture;photo:File|null;transform:ReturnType<typeof photoTransform>;review:boolean;touched?:string[];suggestions?:Record<string,string>};
  newTicket(false);key=d.key;revision=d.revision;source=d.source;lastOcrSuggestions={...d.suggestions};for(const id of d.touched??[])touched.add(id);
  for(const name of names){const f=field('wb-'+name),value=String(d.data[name]??'');if(f instanceof HTMLSelectElement&&value&&![...f.options].some(o=>o.value===value))f.add(new Option(value,value));f.value=value;}
  receiptIds=new Set((d.data.recepciones_ids as string[])??[]);el('wb-lines').replaceChildren();for(const line of d.data.lineas)addLine(line);
  field('wb-ocr-text').value=String(d.data.texto_ocr??'');el('wb-ocr-panel').hidden=!d.photo&&source!=='FOTO';el<HTMLInputElement>('wb-ocr-reviewed').required=!!d.photo||source==='FOTO';el<HTMLInputElement>('wb-ocr-reviewed').checked=d.review;
  if(d.photo){const transfer=new DataTransfer();transfer.items.add(d.photo);el<HTMLInputElement>('wb-photo').files=transfer.files;await loadPhoto(d.photo);restorePhotoTransform(d.transform);}
  renderVariance();dirty=true;scheduleDraft('ticket');revealDraftPage('bascula','Recepción de unidades');showView('editor',false);document.dispatchEvent(new Event('alfaro:dates-refresh'));
 }});
 document.addEventListener('alfaro:photo-change',()=>{if(dirty)scheduleDraft('ticket');});
}
export function initScannerUI(){
    initScanDialogs({allowed:()=>writable()&&!savingTicket,begin:()=>newTicket(false),dirty:()=>dirty,saving:()=>savingTicket,discard:()=>{if(dirty&&key)void finishDraft('ticket',key);newTicket(false);showView('query',false);},apply:async file=>{
        const transfer=new DataTransfer();transfer.items.add(file);el<HTMLInputElement>('wb-photo').files=transfer.files;await selectPhoto();changed();
    }});
}
export function scanNewUnit(){openScanPicker('new');}
export function chooseScanPhoto(){openScanPicker('replace');}
export async function enterWeighbridge() {
    const entry=++entryRun,g=generation,user=state.currentUser;showView('query',false);
    const preferences=await req<{valores:Record<string,string>}>('/bascula/preferencias/captura');
    if(entry!==entryRun||g!==generation||state.currentUser!==user)return;
    fixedValues=preferences.valores;renderFixedOptions();
    if(!val('wb-from')){field('wb-day').value=today();field('wb-month').value=today().slice(0,7);setPeriod();}
    if(!key)newTicket(false);
    const openedGeneration=generation;
    selectOptions();await loadTickets();
    if(entry!==entryRun||openedGeneration!==generation||state.currentUser!==user)return;
    if(!isSimplified()&&document.body.dataset.composed!=='true')await loadArchives();
    // Never replace a view the user opened while the list/history were loading.
}
function filters() {
    if(!val('wb-from')||!val('wb-to')||val('wb-from')>val('wb-to'))throw new Error('Revisa las fechas del periodo.');
    const q=new URLSearchParams({desde:val('wb-from'),hasta:val('wb-to')});
    if(val('wb-filter-warehouse'))q.set('bodega',val('wb-filter-warehouse'));
    if(val('wb-filter-operation'))q.set('operacion',val('wb-filter-operation'));
    return q;
}
export async function loadTickets() {
    const q=filters(), current=++listGeneration, user=state.currentUser;
    skeleton('wb-list',13);
    try {
        if(document.querySelector<HTMLInputElement>('#wb-show-deleted')?.checked)q.set('incluir_eliminadas','true');
        const result=await req<Ticket[]>('/bascula?'+q);
        if(current!==listGeneration||state.currentUser!==user)return;
        list=result;renderSummary();if(val('wb-from')===val('wb-to'))field('wb-document-date').value=val('wb-from');
        el('wb-list').innerHTML=result.map(t=>`<tr><td>${esc(t.data.numero_unidad)}</td><td>${esc(t.data.folio_bascula)}</td><td>${esc(t.data.fecha_entrada)} ${esc(t.data.hora_entrada||'')}</td><td>${esc(t.data.placas)}</td><td>${esc(t.data.producto||t.data.lineas.map(x=>x.producto).join(', '))}</td><td>${t.data.peso_neto_kg==null?'—':quantity(Number(t.data.peso_neto_kg)/1000)}</td><td>${t.resumen?.remisiones_mt==null?'—':quantity(t.resumen.remisiones_mt)}</td>${palletCountCell(t)}${['piezas_descargadas','descargado_mt','promedio_bascula_kg'].map(key=>`<td>${t.resumen?.[key]==null?'—':quantity(Number(t.resumen[key]))}</td>`).join('')}<td>${t.estado==='ELIMINADA'?'Eliminada':t.bascula_pendiente?.length?'Báscula pendiente':t.data.metodo==='PENDIENTE'?'Sin desglose':'Completa'}</td><td><button type="button" class="text-button" data-action="wbPick" data-id="${esc(t.id)}">Abrir</button>${!isSimplified()&&canOperate()&&t.estado!=='ELIMINADA'&&(state.currentUser?.role!=='OPERADOR'||t.created_by===state.currentUser.username)?`<button type="button" class="text-button" data-action="wbDelete" data-id="${esc(t.id)}">Eliminar entrada</button>`:''}</td></tr>`).join('')||emptyRow(13,'No hay unidades de báscula en este periodo.');
    } catch(error) {
        if(current===listGeneration)el('wb-list').innerHTML=emptyRow(13,'No se pudo consultar. Pulsa Consultar para reintentar.');
        throw error;
    } finally{if(current===listGeneration){tableReady('wb-list');actionIcons(el('wb-list'));}}
}
export function addLine(line?:Line) {
    if(el('wb-lines').children.length>=100)throw new Error('Máximo 100 productos por unidad.');
    const item=document.createElement('div');item.className='wb-load-line';
    const legacyOption=line?.producto_code&&!state.products.some(p=>p.code===line.producto_code)?`<option value="${esc(line.producto_code)}" selected>${esc(line.producto_code)} · ${esc(line.producto)}</option>`:'';
    item.innerHTML=`<label>Catálogo<select data-line="producto_code" data-action="wbProduct" data-event="change" ${isSimplified()?'required':''}><option value="">${isSimplified()?'Seleccionar producto':'Descripción manual'}</option>${canOperate()&&hasTask('recepcion')?'<option value="__new_product__">＋ Agregar producto…</option>':''}${legacyOption}${state.products.map(p=>`<option value="${esc(p.code)}" ${p.code===line?.producto_code?'selected':''}>${esc(p.name_es)}</option>`).join('')}</select>${canOperate()&&hasTask('recepcion')?'<button type="button" class="secondary catalog-shortcut" data-action="wbCreateProduct" title="Crear y seleccionar un producto sin salir de la recepción">Nuevo producto</button>':''}</label>
<label>Producto<input data-line="producto" maxlength="180" required value="${esc(line?.producto??'')}"></label>
<label>Palets<input data-line="palets" data-action="wbPalletCount" data-event="change" type="number" min="1" max="1000" step="1" required value="${line?.palets??1}"></label>
<label data-weight-mode="PROPORCIONAL">Teórico remisión · kg/palet<input data-line="referencia_kg_palet" type="number" min="0.001" max="10000000" step="0.001" value="${esc(line?.referencia_kg_palet??'')}"></label>
<label data-weight-mode="MANUAL">Asignado kg al producto<input data-line="asignado_kg" type="number" min="0" max="10000000" step="0.001" value="${esc(line?.asignado_kg??'')}"></label>
<label>Piezas por palet<input data-line="piezas_por_palet" type="number" min="0" max="10000000" step="1" value="${esc(line?.piezas_por_palet??'')}"></label>
<label>Largo · m<input data-line="largo_m" type="number" min="0.001" step="0.001" value="${esc(line?.largo_m??'')}"></label><label>Ancho · m<input data-line="ancho_m" type="number" min="0.001" step="0.001" value="${esc(line?.ancho_m??'')}"></label><label>Alto · m<input data-line="alto_m" type="number" min="0.001" step="0.001" value="${esc(line?.alto_m??'')}"></label>
<label>Palet mixto · opcional<input data-line="id_palet_mixto" maxlength="180" value="${esc(line?.id_palet_mixto??'')}"></label><details><summary>Detalle de piezas y pesos por palet</summary><button type="button" class="text-button" data-action="wbPalletPieces">Editar cada palet</button><div data-pallet-detail class="wb-pallet-pieces"></div></details>
<button type="button" class="text-button" data-action="wbRemoveLine">Quitar producto</button>`;
    item.querySelector<HTMLSelectElement>('[data-line=producto_code]')!.dataset.catalogValue=line?.producto_code??'';
    el('wb-lines').append(item);if(line?.piezas_detalle?.length||line?.remision_kg_detalle?.length){palletPieces(item.querySelector('[data-action="wbPalletPieces"]')!);item.querySelectorAll<HTMLInputElement>('[data-pallet-pieces]').forEach((input,i)=>input.value=line?.piezas_detalle?.[i]==null?'':String(line.piezas_detalle[i]));}if(line?.remision_kg_detalle?.length)item.querySelectorAll<HTMLInputElement>('[data-pallet-weight]').forEach((input,i)=>input.value=line.remision_kg_detalle![i]??'');updateLineMode();if(!line)changed();
}
export function updateLineMode() {
    document.querySelectorAll<HTMLElement>('[data-weight-mode]').forEach(label=>label.classList.toggle('hidden',label.dataset.weightMode==='MANUAL'&&val('wb-metodo')!=='MANUAL'));
}
export function createLineProduct(element:HTMLElement){
 const select=element.closest('.wb-load-line')!.querySelector<HTMLSelectElement>('[data-line=producto_code]')!;
 if(!select.matches(':disabled'))chooseReceptionProduct(select,productChanged);
}
export function productChanged(element:HTMLElement) {
    const line=element.closest('.wb-load-line')!;
    const select=element as HTMLSelectElement;
    if(select.value==='__new_product__'){chooseReceptionProduct(select,productChanged);return;}
    select.dataset.catalogValue=select.value;
    const product=state.products.find(p=>p.code===select.value);
    if(product){line.querySelector<HTMLInputElement>('[data-line="producto"]')!.value=product.name_es;
        line.querySelector<HTMLInputElement>('[data-line="referencia_kg_palet"]')!.value=product.peso_mt_por_palet==null?'':(Number(product.peso_mt_por_palet)*1000).toFixed(3);}
    if(product)for(const key of ['piezas_por_palet','largo_m','ancho_m','alto_m'] as const)line.querySelector<HTMLInputElement>('[data-line="'+key+'"]')!.value=product[key]==null?'':String(product[key]);
    changed();
}
function capture():Capture {
    const data:Record<string,unknown>={};
    for(const name of names){const value=val('wb-'+name);data[name]=name.startsWith('peso_')?(value||null):['fecha_salida','hora_entrada','hora_salida','bodega','operacion'].includes(name)?value||null:name==='numero_unidad'?1:value;}
    data.numero_unidad=1;data.recepciones_ids=[...receiptIds];
    data.lineas=[...el('wb-lines').children].map(row=>{const get=(name:string)=>(row.querySelector('[data-line="'+name+'"]') as HTMLInputElement).value.trim();return{producto:get('producto'),producto_code:get('producto_code')||null,palets:Number(get('palets')),referencia_kg_palet:get('referencia_kg_palet')||null,asignado_kg:get('asignado_kg')||null,id_palet_mixto:get('id_palet_mixto')||null,remision_kg_detalle:[...row.querySelectorAll<HTMLInputElement>('[data-pallet-weight]')].map(input=>input.value||null),piezas_por_palet:get('piezas_por_palet')===''?null:Number(get('piezas_por_palet')),largo_m:get('largo_m')||null,ancho_m:get('ancho_m')||null,alto_m:get('alto_m')||null,piezas_detalle:[...row.querySelectorAll<HTMLInputElement>('[data-pallet-pieces]')].map(input=>input.value===''?null:Number(input.value))};});
    if(data.metodo==='PENDIENTE'&&(data.lineas as Line[]).length&&(data.lineas as Line[]).every(line=>line.referencia_kg_palet||line.remision_kg_detalle?.length===line.palets&&line.remision_kg_detalle.every(Boolean)))data.metodo='PROPORCIONAL';
    data.fuente=source;data.texto_ocr=val('wb-ocr-text');data.ocr_revisado=el<HTMLInputElement>('wb-ocr-reviewed').checked;
    return data as Capture;
}
export function weightsChanged() {
    const b=val('wb-peso_bruto_kg'),t=val('wb-peso_tara_kg');
    if(b!==''&&t!=='')field('wb-peso_neto_kg').value=((Math.round(Number(b)*1000)-Math.round(Number(t)*1000))/1000).toFixed(3);
    changed();
}
function renderAllocation(result:Allocation) {
    if(result.estado==='PENDIENTE'){const rows=result.mercancia??[];el('wb-allocation').innerHTML='<p class="field-hint">Peso aproximado pendiente de báscula o referencias. La mercancía puede recibirse independientemente.</p>'+(!rows.length?'':`<div class="scroll"><table><thead><tr><th>Palet</th><th>Producto</th><th>Teórico remisión kg</th><th>Largo × ancho × alto · m</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${x.palet}</td><td>${esc(x.producto)}</td><td>${esc(x.teorico_kg??'—')}</td><td>${esc(x.largo_m??'—')} × ${esc(x.ancho_m??'—')} × ${esc(x.alto_m??'—')}</td></tr>`).join('')}</tbody></table></div>`);return;}
    el('wb-allocation').innerHTML=`<div class="scroll"><table><thead><tr><th>Producto</th><th>Palets</th><th>Aproximado báscula kg</th><th>Promedio kg/palet</th></tr></thead><tbody>${result.productos.map(x=>`<tr><td>${esc(x.producto)}</td><td>${x.palets}</td><td>${quantity(x.asignado_kg)}</td><td>${quantity(x.promedio_kg_palet)}</td></tr>`).join('')}</tbody></table></div><details><summary>Ver ${result.palets.length} palets</summary><div class="scroll"><table><thead><tr><th>Palet</th><th>Producto</th><th>Aproximado báscula kg</th><th>Teórico remisión kg</th><th>MT</th><th>Piezas</th><th>Largo × ancho × alto · m</th></tr></thead><tbody>${result.palets.map(x=>`<tr><td>${x.palet}</td><td>${esc(x.producto)}</td><td>${quantity(x.asignado_kg)}</td><td>${esc((x as unknown as Record<string,unknown>).teorico_kg??'—')}</td><td>${quantity(Number(x.asignado_kg)/1000)}</td><td>${esc((x as unknown as Record<string,unknown>).piezas??'—')}</td><td>${esc((x as unknown as Record<string,unknown>).largo_m??'—')} × ${esc((x as unknown as Record<string,unknown>).ancho_m??'—')} × ${esc((x as unknown as Record<string,unknown>).alto_m??'—')}</td></tr>`).join('')}</tbody></table></div></details>`;
}
export async function calculate() {
    const review=el<HTMLInputElement>('wb-ocr-reviewed'), required=review.required;
    review.required=false;const valid=el<HTMLFormElement>('wb-form').reportValidity();review.required=required;
    if(!valid)return;
    const g=generation, edits=editVersion,result=await req<Allocation>('/bascula/calcular',{method:'POST',body:JSON.stringify(capture())});
    if(g===generation&&edits===editVersion&&state.currentUser)renderAllocation(result);
}
export async function saveTicket(event:Event,stayEditor=false) {
    event.preventDefault();if(savingTicket)return;if(!writable()||photoBusy)throw new Error('Espera a que termine la lectura y verifica la conexión.');
    if(!serverAvailable()){dirty=true;await saveDraft('ticket');dirty=false;showView('query',false);return;}
    if(!el<HTMLFormElement>('wb-form').reportValidity())return;
    const net=val('wb-peso_neto_kg'),rem=val('wb-peso_remisiones_kg');
    const delta=Math.abs(Math.round(Number(net)*1000)-Math.round(Number(rem)*1000));
    if(net&&rem&&delta>500000&&!window.confirm('Báscula y remisiones difieren en '+(delta/1000).toLocaleString('es-MX')+' kg. Se superan los 500 kg. ¿Guardar de todos modos?'))return false;
    const g=generation,button=el<HTMLButtonElement>('wb-save');button.disabled=true;savingTicket=true;
    const fields=el<HTMLFieldSetElement>('wb-fields');fields.disabled=true;
    try {
        const result=await req<Ticket>('/bascula'+(revision?'/'+key:''),{method:revision?'PUT':'POST',body:JSON.stringify({id:key,revision,data:capture()})});
        if(g!==generation||!state.currentUser)return;
        showScalePending(result);field('wb-numero_unidad').value=String(result.data.numero_unidad);revision=result.revision;dirty=false;void finishDraft('ticket',key);renderAllocation(result.desglose);
        el('wb-heading').textContent='Unidad '+String(result.data.numero_unidad);el('wb-revision').textContent='Revisión '+revision;
        el<HTMLButtonElement>('wb-export-one').disabled=false;el<HTMLButtonElement>('wb-print-one').disabled=false;
        if(!val('wb-from')||val('wb-from')>String(result.data.fecha_entrada))field('wb-from').value=String(result.data.fecha_entrada);
        if(val('wb-to')<String(result.data.fecha_entrada))field('wb-to').value=String(result.data.fecha_entrada);
        toast('Unidad guardada.','success');if(!stayEditor&&(isSimplified()||isScanReviewOpen()))showView('query',false);
        try{await loadTickets();}
        catch{if(g===generation&&state.currentUser)toast('La unidad quedó guardada, pero no se pudo actualizar el listado. Pulsa Consultar para volver a cargarlo.','error');}
        return true;
    }catch(error){if(g===generation&&dirty)await saveDraft('ticket');throw error;}finally{savingTicket=false;if(g===generation){button.disabled=!writable();fields.disabled=!writable();}}
}
function showScalePending(ticket:Ticket){
 const missing=ticket.bascula_pendiente??[];
 el('wb-scale-pending').textContent=missing.length?'Báscula pendiente: '+missing.join(', ')+'. No se podrá generar el inventario de báscula del periodo hasta completarlos. El inventario general no requiere esos datos.':'Datos principales de báscula completos.';
}
export async function confirmReceipt(){
 if(!hasTask('recepcion'))throw new Error('No tienes habilitada recepción.');
 if(!await saveTicket(new Event('submit'),true))return;
 if(dirty||!revision)return;
 const g=generation,result=await req<Ticket>('/bascula/'+key+'/recepcion',{method:'POST',body:JSON.stringify({revision})});
 if(g!==generation||!state.currentUser)return;
 for(const line of result.data.lineas){const product=state.products.find(p=>p.code===line.producto_code);if(product)for(const dimension of ['largo_m','ancho_m','alto_m'] as const)product[dimension]=line[dimension]??null;}
 revision=result.revision;receiptIds=new Set((result.data.recepciones_ids as string[])??[]);showScalePending(result);dirty=false;
 toast('Mercancía recibida con peso teórico de remisiones. Inventario actualizado.','success');
 await loadTickets();if(document.body.dataset.composed!=='true'||document.body.dataset.entryActive==='true')showView('query',false);
}

export async function pickTicket(id:string) {
    if(dirty&&!confirm('¿Descartar los cambios sin guardar de esta unidad?'))return;
    const requestPath=location.pathname+location.search;
    const g=++generation, result=await req<Ticket>('/bascula/'+encodeURIComponent(id));
    if(document.body.dataset.composed==='true'&&location.pathname+location.search!==requestPath)return;
    if(g!==generation||!state.currentUser)return;
    void worker?.terminate();worker=null;photoBusy=false;ocrProgress(null,false);clearPhoto();
    receiptIds=new Set((result.data.recepciones_ids as string[]|undefined)??[]);
    key=result.id;revision=result.revision;source=String(result.data.fuente);lastOcrSuggestions={};touched.clear();selectOptions();
    for(const name of names){const f=field('wb-'+name);const value=String(result.data[name]??'');
        if(f instanceof HTMLSelectElement&&value&&![...f.options].some(o=>o.value===value)){const o=new Option(value,value);f.add(o);}
        f.value=value;}
    field('wb-ocr-text').value=String(result.data.texto_ocr??'');el('wb-ocr-panel').hidden=source!=='FOTO';
    el<HTMLInputElement>('wb-ocr-reviewed').checked=!!result.data.ocr_revisado;el<HTMLInputElement>('wb-ocr-reviewed').required=source==='FOTO';
    el<HTMLInputElement>('wb-photo').value='';el('wb-ocr-status').textContent='';
    el('wb-lines').replaceChildren();for(const line of result.data.lineas)addLine(line);
    el('wb-heading').textContent='Unidad '+String(result.data.numero_unidad);el('wb-revision').textContent='Revisión '+revision;
    renderVariance();showScalePending(result);renderAllocation(result.desglose);dirty=false;el<HTMLButtonElement>('wb-export-one').disabled=false;el<HTMLButtonElement>('wb-print-one').disabled=false;
    const allowed=result.estado!=='ELIMINADA'&&writable()&&(state.currentUser.role!=='OPERADOR'||result.created_by===state.currentUser.username);
    el<HTMLButtonElement>('wb-confirm-receipt').hidden=!allowed||!hasTask('recepcion');
    el<HTMLFieldSetElement>('wb-fields').disabled=!allowed;el<HTMLButtonElement>('wb-save').hidden=!allowed;
    field('wb-document-date').value=String(result.data.fecha_entrada);
    if(result.estado==='ELIMINADA'){el('wb-revision').textContent+=' · Eliminada: '+result.eliminacion?.motivo;el<HTMLButtonElement>('wb-export-one').disabled=true;el<HTMLButtonElement>('wb-print-one').disabled=true;}
    showView('editor');await loadReceipts();el('wb-form').scrollIntoView({block:'start'});
}
type ReportFile={id:string;fecha:string;desde:string;hasta:string;unidades:number;created_by:string;created_at:string;ubicacion:string};
export async function exportTickets(one=false,extension:'xlsx'|'pdf'='xlsx') {
    if(reportBusy)throw new Error('Se está generando un archivo. Espera a que termine.');
    if(one&&(!revision||dirty))throw new Error('Guarda los cambios de la entrada antes de descargar.');
    const q=filters(),date=val('wb-document-date');if(!date)throw new Error('Selecciona la fecha del archivo.');
    const body={id:crypto.randomUUID(),desde:q.get('desde'),hasta:q.get('hasta'),fecha:date,
        bodega:q.get('bodega'),operacion:q.get('operacion'),ticket_id:one?key:null,
        lugar:val('wb-lugar'),ubicacion:val('wb-ubicacion'),empresa:val('wb-empresa')};
    const g=generation,user=state.currentUser,run=++reportRun;reportBusy=true;
    try{
        const report=await req<ReportFile>('/bascula/archivos',{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
        if(g!==generation||state.currentUser!==user)return;
        archiveFiles.set(report.id,report);await downloadArchive(report.id,extension);await loadArchives();
    }finally{if(run===reportRun)reportBusy=false;}
}
export async function loadArchives(reset=false){
    if(reset)archiveOffset=0;
    const current=++archiveGeneration,user=state.currentUser,q=new URLSearchParams({offset:String(archiveOffset)});
    if(val('wb-archive-date'))q.set('fecha',val('wb-archive-date'));
    skeleton('wb-archives',7);
    try{
        const result=await req<{total:number;items:ReportFile[]}>('/bascula/archivos?'+q);
        if(current!==archiveGeneration||state.currentUser!==user)return;
        for(const item of result.items)archiveFiles.set(item.id,item);
        el('wb-archives').innerHTML=result.items.map(r=>`<tr><td>${esc(r.fecha)}</td><td>${esc(r.desde)} / ${esc(r.hasta)}</td><td>${r.unidades}</td><td>${esc(r.ubicacion)}</td><td>${esc(r.created_by)}</td><td>${esc(new Date(r.created_at).toLocaleString('es-MX'))}</td><td><button type="button" class="text-button" data-action="wbArchiveDownload" data-id="${esc(r.id)}" data-format="xlsx">Excel</button><button type="button" class="text-button" data-action="wbArchiveDownload" data-id="${esc(r.id)}" data-format="pdf">PDF para imprimir</button>${canAdmin()?`<button type="button" class="text-button danger" data-action="wbArchiveDelete" data-id="${esc(r.id)}">Eliminar archivo guardado</button>`:''}</td></tr>`).join('')||emptyRow(7,'No hay archivos guardados para esta fecha.');
        el('wb-archive-page').textContent=result.total?`${archiveOffset+1}–${Math.min(archiveOffset+25,result.total)} de ${result.total}`:'Sin archivos guardados';
        el<HTMLButtonElement>('wb-archive-prev').disabled=archiveOffset===0;el<HTMLButtonElement>('wb-archive-next').disabled=archiveOffset+25>=result.total;
    }catch(error){if(current===archiveGeneration)el('wb-archives').innerHTML=emptyRow(7,'No se pudo consultar el historial. Pulsa Consultar archivos.');throw error;}
    finally{if(current===archiveGeneration){tableReady('wb-archives');actionIcons(el('wb-archives'));}}
}
export async function deleteArchive(id:string){
    if(!canAdmin()||!archiveFiles.has(id))return;
    if(!confirm('¿Eliminar este archivo guardado? Las unidades y el inventario se conservan.'))return;
    const g=generation,user=state.currentUser;
    await req('/bascula/archivos/'+encodeURIComponent(id),{method:'DELETE'});
    if(g!==generation||state.currentUser!==user)return;
    archiveFiles.delete(id);clearDocument('wb-document-viewer');await loadArchives(true);toast('Archivo eliminado.','success');
}
export async function archivePage(step:number){archiveOffset=Math.max(0,archiveOffset+step*25);await loadArchives();}
export async function downloadArchive(id:string,extension:string){
    if(!['xlsx','pdf'].includes(extension))return;
    const date=archiveFiles.get(id)?.fecha??today(),[year,month,day]=date.split('-');
    showView('format',false);
    await showDocument('wb-document-viewer',{title:'Inventario báscula · '+date,preview:'/bascula/archivos/'+id+'/vista',pdf:'/bascula/archivos/'+id+'/pdf',xlsx:'/bascula/archivos/'+id+'/xlsx',filename:`INVENTARIO_BASCULA_${day}${month}${year}_${id.slice(0,8)}`},extension as 'xlsx'|'pdf');
}
export function askDelete(id:string){
    const ticket=list.find(t=>t.id===id);if(!ticket||!canOperate())return;
    removeCandidate=ticket;field('wb-delete-reason').value='';el('wb-delete-description').textContent=`Unidad ${ticket.data.numero_unidad} · Folio ${ticket.data.folio_bascula}. Se quitará de los reportes de unidades; los movimientos y el stock se conservan. Para revertir una recepción, anula sus movimientos.`;
    el<HTMLDialogElement>('wb-delete-dialog').showModal();
}
export function cancelDelete(){removeCandidate=null;el<HTMLDialogElement>('wb-delete-dialog').close();}
export async function confirmDelete(){
    if(!removeCandidate)return;const ticket=removeCandidate,g=generation,user=state.currentUser,button=el<HTMLButtonElement>('wb-delete-confirm');button.disabled=true;
    try{
        await req('/bascula/'+ticket.id,{method:'DELETE',body:JSON.stringify({revision:ticket.revision,motivo:val('wb-delete-reason')})});
        if(g!==generation||state.currentUser!==user)return;
        cancelDelete();if(key===ticket.id)newTicket(false);await loadTickets();toast('Entrada eliminada del inventario de báscula.','success');
    }finally{button.disabled=false;}
}

export function ocrChanged(){el<HTMLInputElement>('wb-ocr-reviewed').checked=false;el<HTMLInputElement>('wb-ocr-reviewed').required=true;changed();}
export function applyOcr() {
    const suggestions=parseTicketText(val('wb-ocr-text'));let count=0;
    for(const [name,value]of Object.entries(suggestions)){if(name==='numero_unidad'||name in fixedValues)continue;const f=field('wb-'+name);if(!f.value||(!touched.has(f.id)&&(f.value===lastOcrSuggestions[name]||(!revision&&['numero_unidad','fecha_entrada'].includes(name))))){f.value=value;lastOcrSuggestions[name]=value;count++;}}
    source='FOTO';el('wb-ocr-panel').hidden=false;
    if(!val('wb-peso_neto_kg')&&val('wb-peso_bruto_kg')&&val('wb-peso_tara_kg'))weightsChanged();
    ocrChanged();
    toast(count?`${count} campos completados. Revisa la lectura antes de guardar.`:'No se encontraron campos vacíos con etiquetas reconocibles. Completa la captura con el texto leído.');
}
export async function selectPhoto() {
    const file=el<HTMLInputElement>('wb-photo').files?.[0];if(!file)return;
    if(photoBusy)throw new Error('Espera a que termine la lectura actual.');
    const g=generation;ocrProgress(null,false);
    if(await loadPhoto(file)&&g===generation){field('wb-ocr-layout').value=photoAspect()>5?'table':'document';field('wb-ocr-text').value='';ocrChanged();el('wb-ocr-panel').hidden=false;el('wb-ocr-status').textContent=photoAspect()>5?'Imagen ancha detectada. Se leerá por columnas; incluye el encabezado y una sola unidad.':'Foto lista. Revisa la orientación y marca el área que quieres leer.';}
}
export async function readPhoto() {
    if(photoBusy)throw new Error('Hay una lectura en curso.');
    const canvas=preparedPhoto(), selectedVersion=photoVersion(), layout=val('wb-ocr-layout');
    const g=generation;photoBusy=true;el<HTMLButtonElement>('wb-read-photo').disabled=true;
    el('wb-ocr-status').textContent='Preparando lectura…';
    const total=new OcrRunProgress(value=>{if(g===generation)ocrProgress(value);});let completed=false;
    let stage='Preparando lector';
    let current:Worker|null=null;let timer:ReturnType<typeof setTimeout>|undefined;
    try {
        const [{PSM},{createTicketWorker}]=await Promise.all([import('tesseract.js'),import('../ocr/engine')]);
        current=await createTicketWorker(m=>{if(g===generation){el('wb-ocr-status').textContent=stage;total.update(m.progress);}});
        if(g!==generation||!state.currentUser)return;
        worker=current;
        timer=setTimeout(()=>{void current?.terminate();if(g===generation)el('wb-ocr-status').textContent='La lectura agotó su tiempo. Puedes volver a intentar o capturar los campos.';},180000);
        await current.setParameters({tessedit_pageseg_mode:layout==='block'?PSM.SINGLE_BLOCK:PSM.AUTO,preserve_interword_spaces:'1',user_defined_dpi:'300'});
        const result=layout==='table'?{data:await readWeighTable(canvas,current,(label,start,end)=>{total.stage(start,end);stage=label;if(g!==generation||selectedVersion!==photoVersion())throw new Error('La selección cambió. Inicia de nuevo la lectura.');el('wb-ocr-status').textContent=label;})}:{data:await readTicket(canvas,current,(label,start,end)=>{total.stage(start,end);if(g!==generation||selectedVersion!==photoVersion())throw new Error('La foto o selección cambió. Inicia de nuevo la lectura.');stage=label;el('wb-ocr-status').textContent=label;},layout==='block')};
        if(g!==generation||!state.currentUser)return;
        if(selectedVersion!==photoVersion()){el('wb-ocr-status').textContent='La selección cambió durante la lectura. Vuelve a pulsar Leer selección.';return;}
        if('uncertainFields' in result.data&&Array.isArray(result.data.uncertainFields))for(const name of result.data.uncertainFields){
            if(typeof name!=='string'||!names.includes(name)||name in fixedValues)continue;
            const f=field('wb-'+name);if(!touched.has(f.id)&&lastOcrSuggestions[name]&&f.value===lastOcrSuggestions[name]){f.value='';delete lastOcrSuggestions[name];}
        }
        field('wb-ocr-text').value=result.data.text.slice(0,30000);source='FOTO';el('wb-ocr-panel').hidden=false;
        el('wb-ocr-status').textContent=result.data.confidence<60?'Lectura con texto dudoso. Revisa el recorte, prueba contraste y compara con la foto antes de completar campos.':'Lectura terminada. Revisa los campos completados contra la foto.';
        const fields=parseTicketText(result.data.text);
        if(Object.keys(fields).length<3)el('wb-ocr-status').textContent='No se identificaron suficientes campos. Revisa la orientación y recorta el bloque de datos antes de volver a leer.';
        const unbalanced=['peso_bruto_kg','peso_tara_kg','peso_neto_kg'].every(key=>key in fields)&&Math.abs(Number(fields.peso_bruto_kg)-Number(fields.peso_tara_kg)-Number(fields.peso_neto_kg))>.0005;
        if(unbalanced)el('wb-ocr-status').textContent='Los pesos leídos no coinciden: bruto menos tara debe dar el neto. Revisa esos tres campos contra la foto.';
        total.stage(.95,.99);applyOcr();
        if('warnings' in result.data&&Array.isArray(result.data.warnings)&&result.data.warnings.length)el('wb-ocr-status').textContent=(unbalanced?el('wb-ocr-status').textContent+' ':'')+'Revisa estos campos en la imagen: '+result.data.warnings.join(', ')+'. La lectura dudosa se dejó pendiente; los valores capturados manualmente se conservan.';
        total.finish();completed=true;
    }catch(error){if(g===generation){el('wb-ocr-status').textContent=errorMessage(error);throw new Error(errorMessage(error));}}
    finally{clearTimeout(timer);await current?.terminate();if(worker===current)worker=null;if(g===generation){photoBusy=false;if(!completed)ocrProgress(null,false);el<HTMLButtonElement>('wb-read-photo').disabled=false;}}
}


export function setPeriod(){
 const mode=val('wb-period-mode');el('wb-day-label').hidden=mode!=='day';el('wb-month-label').hidden=mode!=='month';
 for(const id of ['wb-from','wb-to'])field(id).closest('label')!.hidden=mode!=='range';
 if(mode==='day'&&val('wb-day')){field('wb-from').value=val('wb-day');field('wb-to').value=val('wb-day');}
 if(mode==='month'&&val('wb-month')){const [year,month]=val('wb-month').split('-').map(Number);field('wb-from').value=val('wb-month')+'-01';field('wb-to').value=val('wb-month')+'-'+new Date(year,month,0).getDate();}
 if(val('wb-to'))field('wb-document-date').value=val('wb-to');
 document.dispatchEvent(new Event('alfaro:dates-refresh'));
}
export function showView(view:string,generate=true){
 if(document.body.dataset.composed==='true'){if(view==='query'||view==='editor'){document.dispatchEvent(new CustomEvent('alfaro:unit-view',{detail:view}));return;}document.dispatchEvent(new CustomEvent('alfaro:legacy-report',{detail:view}));return;}
 if(view!=='editor')closeScanReview();
 const visibleView=view==='editor'?'query':view;
 for(const [key,id]of [['query','wb-query-panel'],['editor','wb-form'],['format','wb-format-panel'],['warehouse','wb-warehouse-panel'],['archives','wb-archive-card']])el(id).hidden=key!==visibleView;
 document.querySelectorAll<HTMLElement>('[data-action="wbView"]').forEach(button=>button.classList.toggle('active',button.dataset.view===visibleView));
 el('wb-summary').hidden=visibleView!=='query';el('wb-controls-card').hidden=!['query','format','warehouse'].includes(visibleView);
 document.querySelectorAll<HTMLElement>('[data-query-only],.wb-deleted-filter').forEach(node=>node.hidden=visibleView!=='query');
 el('wb-query-panel').closest('.card')!.querySelector<HTMLElement>('.card-head h2')!.textContent=visibleView==='query'?'Unidades recibidas':visibleView==='format'?'Reporte de báscula':'Reporte de bodega';
 if(view==='editor')resumeScanReview();else el('bascula').scrollIntoView({block:'start'});

 if(view==='warehouse'){
  const select=el<HTMLSelectElement>('wb-report-warehouse'),previous=select.value;select.innerHTML=options(state.inventoryWarehouses,previous||val('wb-filter-warehouse'));
 }
 if(view==='archives')void loadArchives().catch(e=>toast(errorMessage(e),'error'));
}
function renderSummary(){
 const active=list.filter(t=>t.estado!=='ELIMINADA');const sum=(key:string)=>{const values=active.map(t=>t.resumen?.[key]);return values.length&&values.every(v=>v!==null&&v!==undefined)?quantity(values.reduce<number>((a,v)=>a+Number(v),0)):'—';};
 el('wb-summary').innerHTML=[['Unidades en el periodo',active.length],['Neto báscula · MT',sum('neto_mt')],['Palets en unidades',active.length&&active.every(t=>unitPalletCount(t)!==null)?quantity(active.reduce((total,t)=>total+unitPalletCount(t)!,0)):'—'],['Piezas descargadas',sum('piezas_descargadas')]].map(([label,value])=>`<div><small>${label}</small><strong>${value}</strong></div>`).join('');
}
export async function warehouseReport(){
 const location=val('wb-report-warehouse');if(!location)throw new Error('Selecciona almacén o buque.');
 const q=new URLSearchParams({bodega:location,desde:val('wb-from'),hasta:val('wb-to'),modo:val('wb-warehouse-mode'),fecha:val('wb-document-date')||val('wb-to'),lugar:val('wb-lugar')});
 if(val('wb-filter-operation'))q.set('operacion',val('wb-filter-operation'));
 await showDocument('wb-warehouse-viewer',{title:'Inventario bodega · '+val('wb-from')+' / '+val('wb-to'),preview:'/reportes/inventario/vista?'+q,pdf:'/reportes/inventario/pdf?'+q,xlsx:'/reportes/inventario/excel?'+q,filename:'INVENTARIO_BODEGA_'+val('wb-from')+'_'+val('wb-to')});
}
export async function loadReceipts(){
 const version=++receiptGeneration,g=generation,q=new URLSearchParams();if(val('wb-bodega'))q.set('bodega',val('wb-bodega'));if(val('wb-operacion'))q.set('operacion',val('wb-operacion'));
 if(revision)q.set('ticket_id',key);
 const result=await req<Receipt[]>('/bascula/recepciones?'+q);if(version!==receiptGeneration||g!==generation||!state.currentUser)return;receipts=result;renderReceipts();
}
function renderReceipts(){
 el('wb-receipts').innerHTML=receipts.map(r=>`<tr><td><input type="checkbox" data-action="wbReceiptChange" data-event="change" data-receipt-id="${esc(r.id)}" ${receiptIds.has(r.id)?'checked':''} ${r.ticket_id&&r.ticket_id!==key||r.estado!=='VALIDO'&&!receiptIds.has(r.id)?'disabled':''} aria-label="Vincular recepción ${esc(r.id)}"></td><td>${esc(r.fecha)}${r.estado!=='VALIDO'?' · Anulada':''}<br><small>${isSimplified()?'':esc(r.id)}</small></td><td>${esc(state.products.find(p=>p.code===r.producto)?.name_es??r.producto)}</td><td>${esc(state.warehouses.find(w=>w.code===r.bodega)?.name??r.bodega)}</td><td>${quantity(r.palets)}</td><td>${quantity(r.piezas)}</td><td>${quantity(r.peso_mt)}</td></tr>`).join('')||emptyRow(7,'No hay recepciones para esta ubicación y operación.');
 const rows=receipts.filter(r=>receiptIds.has(r.id));el('wb-receipt-totals').textContent=rows.length?`${rows.length} recepciones · ${quantity(rows.reduce((a,r)=>a+Number(r.palets),0))} palets · ${quantity(rows.reduce((a,r)=>a+Number(r.piezas),0))} piezas · ${quantity(rows.reduce((a,r)=>a+Number(r.peso_mt),0))} MT`:receiptIds.size?`${receiptIds.size} recepciones vinculadas fuera de esta consulta`:'Sin recepciones vinculadas';
 const declared=capture().lineas.reduce((total,line)=>total+line.palets,0);
 const downloaded=rows.filter(r=>r.estado==='VALIDO').reduce((total,r)=>total+Number(r.palets),0);
 if(declared&&downloaded!==declared)el('wb-receipt-totals').textContent+=` · ${declared} palets en la unidad; ${quantity(downloaded)} en recepciones válidas seleccionadas. Revisa los vínculos antes de guardar.`;
}

export function receiptChanged(input:HTMLElement){const id=input.dataset.receiptId!;if((input as HTMLInputElement).checked)receiptIds.add(id);else receiptIds.delete(id);changed();renderReceipts();}
export function useReceipts(){
 const rows=receipts.filter(r=>receiptIds.has(r.id));if(!rows.length)throw new Error('Selecciona las recepciones descargadas de la unidad.');
 const grouped=new Map<string,number>();for(const row of rows)grouped.set(row.producto,(grouped.get(row.producto)??0)+Number(row.palets));
 if([...grouped.values()].some(n=>!Number.isInteger(n)||n<1||n>1000))throw new Error('El desglose requiere palets físicos enteros. Captura sus cantidades manualmente y conserva las recepciones vinculadas.');
 el('wb-lines').replaceChildren();for(const [code,palets]of grouped){const product=state.products.find(p=>p.code===code);addLine({producto:product?.name_es??code,producto_code:code,palets,referencia_kg_palet:product?.peso_mt_por_palet?String(Number(product.peso_mt_por_palet)*1000):null,asignado_kg:null,piezas_por_palet:product?.piezas_por_palet==null?null:Number(product.piezas_por_palet),largo_m:product?.largo_m?String(product.largo_m):null,ancho_m:product?.ancho_m?String(product.ancho_m):null,alto_m:product?.alto_m?String(product.alto_m):null});}
 field('wb-metodo').value=grouped.size===1?'IGUAL':'PROPORCIONAL';updateLineMode();changed();
}
export function palletPieces(element:HTMLElement){const row=element.closest('.wb-load-line')!;const count=Number(row.querySelector<HTMLInputElement>('[data-line="palets"]')!.value);if(!Number.isInteger(count)||count<1||count>1000)throw new Error('Revisa la cantidad de palets.');const host=row.querySelector<HTMLElement>('[data-pallet-detail]')!;const previous=[...host.querySelectorAll<HTMLInputElement>('[data-pallet-pieces]')].map(i=>i.value),weights=[...host.querySelectorAll<HTMLInputElement>('[data-pallet-weight]')].map(i=>i.value);host.innerHTML=Array.from({length:count},(_,i)=>`<label>Palet ${i+1} · piezas<input type="number" min="0" max="10000000" step="1" data-pallet-pieces="${i}" value="${esc(previous[i]??'')}" placeholder="Piezas por palet"></label><label>Palet ${i+1} · teórico kg<input type="number" min="0.001" max="10000000" step="0.001" data-pallet-weight="${i}" value="${esc(weights[i]??'')}" placeholder="Teórico por palet"></label>`).join('');}

export function palletCountChanged(element:HTMLElement){const row=element.closest('.wb-load-line')!;if(row.querySelector('[data-pallet-pieces]'))palletPieces(row.querySelector('[data-action="wbPalletPieces"]')!);}


document.addEventListener('alfaro:movements-changed',()=>{if(state.currentUser)void loadTickets().catch(error=>toast(errorMessage(error),'error'));});

export function entryContext(){return {id:key,revision,dirty,receipts:[...receiptIds]};}

export async function preserveEntryDraft(){if(dirty)await saveDraft('ticket');dirty=false;}
