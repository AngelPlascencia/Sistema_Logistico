import {element,localButton} from '../components/dom';
import {state,canOperate,hasTask,isSimplified} from '../state';
import {offlineOwner,apiEvents,serverAvailable} from '../api/client';
import {listLocal,putLocal} from '../offline/store';
import {canonical,type PortableRecord} from '../offline/portable';
import {initTransferUI,type TransferProvider} from '../offline/transfer-ui';
import {registerDraft,renderDrafts,finishDraft} from '../offline/drafts';
import {excelRecords,excelId,ScaleRowError,type ExcelKind,type ScaleCorrections} from './records';
import {dataLabel} from '../ui/data-labels';
import type {HourMode} from './scale-hours';
import {toast} from '../ui/toast';
import {navigate} from '../router';
import {fillImportContext,restoreImportHours,setImportSelection} from './context';
let adapter:TransferProvider|null=null;
const correctionHandlers=new WeakMap<HTMLElement,()=>void>();
export function saveOfflineScaleCorrection(form:HTMLElement,event:Event){event.preventDefault();correctionHandlers.get(form)?.();}
export function configureExcelOffline(provider:TransferProvider){adapter=provider;document.dispatchEvent(new Event('alfaro:excel-provider'));}
const allowed=(kind:ExcelKind)=>kind==='inventario'?state.currentUser?.role==='ADMIN':canOperate()&&hasTask('bascula');
async function cachedRecords():Promise<PortableRecord[]>{
 const records=new Map<string,PortableRecord>();
 for(const [items,key,group]of [[state.products,'products','Productos'],[state.inventoryWarehouses,'warehouses','Ubicaciones'],[state.operations,'operations','Operaciones']] as const)for(const item of items)records.set(key+':'+item.code,{key:key+':'+item.code,group,label:'name_es'in item?item.name_es:'name'in item?item.name:item.buque_viaje,value:structuredClone(item)});
 const owner=offlineOwner();if(owner)for(const row of (await listLocal(owner,'copy')).reverse())if(Array.isArray(row.value)){
  const kind=/^\/bascula(?:\?|$)/.test(row.name)?['tickets','Unidades']:/^\/movimientos(?:\?|$)/.test(row.name)?['movements','Movimientos']:null;if(!kind)continue;
  for(const item of row.value as {id:string;data?:{folio_bascula:string}}[])if(item.id)records.set(kind[0]+':'+item.id,{key:kind[0]+':'+item.id,group:kind[1],label:item.data?.folio_bascula??item.id,value:structuredClone(item)});
 }return [...records.values()];
}
export function initOfflineExcel(host:HTMLElement){
 let activePending:{id:string;kind:ExcelKind;owner:string;file:File}|null=null;let remembered:PortableRecord[]|null=null;let activeProvider:TransferProvider;let kind:ExcelKind='bascula',file:File|null=null,review:ReturnType<typeof initTransferUI>|null=null,generation=0;
 let corrections:ScaleCorrections={},fingerprint='',editing:ScaleRowError|null=null,editingGeneration=0;
 const root=element('section',{class:'offline-excel card'}),heading=element('h3',{},'Importación sin conexión'),notice=element('p',{class:'field-hint'},'El Excel se lee en este dispositivo. Revisa los folios repetidos antes de confirmar.'),controls=element('div',{class:'row'});
 function select(label:string){const l=element('label',{},label),input=element('select');l.append(input);controls.append(l);return input;}
 const warehouse=select('Almacén o buque para unidades nuevas'),operation=select('Operación para unidades nuevas'),hours=select('Horas sin AM/PM');hours.add(new Option('Automático: probar ajustes de hora','auto'));hours.add(new Option('Conservar horas del archivo','keep'));hours.add(new Option('12 h sin AM/PM: ajustar salidas anteriores','repair12'));hours.add(new Option('Jornada: 12–7 PM / 8–11 AM','daytime12'));
 const picker=element('input',{type:'file',accept:'.xlsx,.xlsm',hidden:'','aria-label':'Excel local'}),status=element('p',{role:'status'}),actions=element('div',{class:'actions'});
 const correctionDialog=element('dialog',{id:'offlineScaleCorrection',class:'quick-catalog-dialog','aria-labelledby':'offline-scale-correction-title'}),correctionTitle=element('h2',{id:'offline-scale-correction-title'}),correctionMessage=element('p',{role:'status'}),correctionFields=element('div',{class:'row'});
 const correctionForm=element('form',{'data-action':'saveOfflineScaleCorrection','data-event':'submit'}),correctionActions=element('footer',{class:'actions'});
 const reanalyze=()=>{if(!file||pick.disabled||!allowed(kind))return;const transfer=new DataTransfer();transfer.items.add(file);picker.files=transfer.files;picker.dispatchEvent(new Event('change'));};
 const closeCorrection=()=>{correctionDialog.close();editing=null;};
 correctionHandlers.set(correctionForm,()=>{if(!editing||editingGeneration!==generation||!allowed(kind)||!correctionForm.reportValidity())return;const changes={...corrections[editing.row]};for(const input of correctionFields.querySelectorAll<HTMLInputElement>('input[data-field]')){const key=input.dataset.field!,normalize=(v:string)=>key.startsWith('hora_')&&v.length===5?v+':00':v;if(normalize(input.value)!==normalize(String(editing.data[key]??'')))changes[key]=input.value||null;}corrections[editing.row]=changes;closeCorrection();reanalyze();});
 correctionActions.append(localButton('Cancelar',closeCorrection,'close'),element('button',{type:'submit',class:'primary','data-icon':'refresh'},'Volver a analizar'));
 correctionForm.append(correctionTitle,correctionMessage,correctionFields,correctionActions);correctionDialog.append(correctionForm);document.body.append(correctionDialog);correctionDialog.addEventListener('cancel',()=>{editing=null;});
 function correctRow(error:ScaleRowError){
  editing=error;editingGeneration=generation;correctionTitle.textContent=`Revisar fila ${error.row}${error.data.folio_bascula?' · Folio '+error.data.folio_bascula:''}`;correctionMessage.textContent=error.message;correctionFields.replaceChildren();
  for(const key of ['fecha_entrada','hora_entrada','fecha_salida','hora_salida']){const label=element('label',{},dataLabel(key)),input=element('input',{type:key.startsWith('fecha_')?'date':'time','data-field':key});input.id='offline-correction-'+key;if(key.startsWith('hora_'))input.step='1';input.value=String(error.data[key]??'');input.required=key==='fecha_entrada';label.append(input);correctionFields.append(label);}
  correctionDialog.showModal();document.dispatchEvent(new Event('alfaro:dates-refresh'));
 }
 const scope=()=>allowed(kind)?adapter?.scope()??offlineOwner():null;
 function provider():TransferProvider{
  if(adapter)return {...adapter,scope,title:()=>kind==='bascula'?'Revisar Excel de báscula':'Revisar Excel de inventario'};
  return {mode:'excel',scope,title:()=>kind==='bascula'?'Revisar Excel de báscula':'Revisar Excel de inventario',read:cachedRecords,successMessage:'Importación guardada como pendiente. Revísala y confírmala al volver a conectar con la PC.',apply:async(records,baseline)=>{
   const owner=scope();if(!owner||!file||!allowed(kind)||canonical(await cachedRecords())!==baseline)throw Error('La cuenta o los datos guardados cambiaron. Revisa el archivo de nuevo.');
   const previous=new Map((await cachedRecords()).map(r=>[r.key,canonical(r.value)])),selected=records.filter(r=>previous.get(r.key)!==canonical(r.value));
   const id=await excelId(kind+':'+[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].join(','));
   await putLocal(owner,'draft','excel:'+id,{kind:'excel',title:`Importación ${kind==='bascula'?'báscula':'inventario'} · ${file.name}`,data:{id,kind,file,selected,warehouse:warehouse.value,operation:operation.value,daytime:hours.value==='daytime12',hourMode:hours.value,corrections}});apiEvents.dispatchEvent(new Event('drafts-changed'));
  },after:async()=>{await renderDrafts();status.textContent='Importación pendiente guardada. Ábrela desde Sin conexión y borradores para confirmarla al volver a conectar con la PC.';}};
 }
 const pick=localButton('Seleccionar Excel sin conexión',()=>{if(allowed(kind))picker.click();},'excel');actions.append(pick);
 picker.addEventListener('change',async()=>{
  const chosen=picker.files?.[0];if(!chosen||!allowed(kind))return;const run=++generation,user=state.currentUser;file=chosen;pick.disabled=true;
  try{if(chosen.size>(kind==='bascula'?12:40)*1024*1024)throw Error(kind==='bascula'?'El Excel de báscula admite hasta 12 MB.':'El Excel de inventario admite hasta 40 MB.');status.textContent='Leyendo el archivo local…';if(kind==='bascula'){const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await chosen.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('');if(run!==generation||user!==state.currentUser)return;if(hash!==fingerprint){corrections={};fingerprint=hash;}}const changes:string[]=[];const p=provider(),snapshot=await p.read(),parsed=await excelRecords(chosen,kind,snapshot,{warehouse:warehouse.value,operation:operation.value,daytime:hours.value==='daytime12',hourMode:hours.value as HourMode,corrections,onHourChange:(row,change)=>changes.push(`Fila ${row}: ${change.field==='hora_entrada'?'entrada':'salida'} ${change.before} → ${change.after}`)}),records=parsed.map(row=>remembered?.find(r=>r.key===row.key)??row);remembered=null;if(run!==generation||user!==state.currentUser)return;
   activeProvider=p;if(!review){review=initTransferUI({...p,scope:()=>activeProvider.scope(),read:()=>activeProvider.read(),apply:(records,baseline)=>activeProvider.apply(records,baseline),after:()=>activeProvider.after(),validate:records=>activeProvider.validate?.(records)});review.hidden=true;}await review.review(records,changes);status.textContent=`${records.length} registros leídos. Elige conservar lo anterior o usar los datos del archivo.`;
  }catch(error){if(run!==generation||user!==state.currentUser)return;const message=error instanceof Error?error.message:'No se pudo leer el Excel.';status.textContent=message;if(error instanceof ScaleRowError&&error.data.folio_bascula&&/fecha|hora|anterior/i.test(message))correctRow(error);else toast(message,'error');}finally{pick.disabled=false;picker.value='';}
 });
 hours.addEventListener('change',reanalyze);
 root.append(heading,notice,controls,actions,picker,status);host.append(root);
 const options=()=>{
  fillImportContext(warehouse,'warehouse',state.inventoryWarehouses,item=>item.name);
  fillImportContext(operation,'operation',state.operations,item=>item.buque_viaje,{forced:isSimplified()?state.currentUser?.operation_code??'':undefined});
  restoreImportHours(hours);operation.disabled=isSimplified();
 };
 document.addEventListener('alfaro:catalogs-ready',options);
 document.addEventListener('alfaro:session-cleared',()=>{generation++;file=null;activePending=null;remembered=null;corrections={};fingerprint='';closeCorrection();picker.value='';warehouse.replaceChildren();operation.replaceChildren();hours.value='auto';status.textContent='';});
 registerDraft('excel',{snapshot:()=>null,restore:async raw=>{
  const pending=raw as {id:string;kind:ExcelKind;file:File;selected:PortableRecord[];warehouse:string;operation:string;daytime:boolean;hourMode?:HourMode;corrections?:ScaleCorrections};if(!allowed(pending.kind))throw Error('No tienes permiso para esta importación.');
  activePending={id:pending.id,kind:pending.kind,owner:offlineOwner()??'',file:pending.file};navigate('/sistema/importaciones?tipo='+pending.kind);
  if(!serverAvailable()||adapter){remembered=pending.selected;corrections=pending.corrections??{};fingerprint=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await pending.file.arrayBuffer()))].map(b=>b.toString(16).padStart(2,'0')).join('');setImportSelection(warehouse,pending.warehouse);setImportSelection(operation,pending.operation);setImportSelection(hours,pending.hourMode??(pending.daytime?'daytime12':'keep'));const transfer=new DataTransfer();transfer.items.add(pending.file);picker.files=transfer.files;picker.dispatchEvent(new Event('change'));return;}
  const input=document.getElementById(pending.kind==='bascula'?'scale-import-file':'excel-file') as HTMLInputElement,transfer=new DataTransfer();transfer.items.add(pending.file);input.files=transfer.files;
  if(pending.kind==='bascula'){const module=await import('../controllers/scale-import');module.selectScaleImport();setImportSelection(document.getElementById('scale-import-warehouse') as HTMLSelectElement,pending.warehouse);setImportSelection(document.getElementById('scale-import-operation') as HTMLSelectElement,pending.operation);setImportSelection(document.getElementById('scale-import-hours') as HTMLSelectElement,pending.hourMode??(pending.daytime?'daytime12':'keep'));(document.getElementById('scale-import-policy') as HTMLSelectElement).value=['ADMIN','SUPERVISOR'].includes(state.currentUser?.role??'')?'replace':'fill_empty';module.resumeScaleSelection(pending.selected,pending.corrections);}else{const module=await import('../controllers/excel-import');await module.analyzeExcel();}
  toast('Archivo recuperado. Compara los datos del archivo con los que ya están guardados antes de importar.');
 }});
 async function completed(event:Event){const pending=activePending,detail=(event as CustomEvent).detail,source=detail?.sourceFile as File|undefined;if(!pending||pending.owner!==offlineOwner()||!source||source.name!==pending.file.name||source.size!==pending.file.size)return;const [a,b]=await Promise.all([source.arrayBuffer(),pending.file.arrayBuffer()]);const left=new Uint8Array(a),right=new Uint8Array(b);if(left.some((n,i)=>n!==right[i])||pending.owner!==offlineOwner())return;await finishDraft('excel',pending.id);activePending=null;}
 for(const name of ['alfaro:scale-imported','alfaro:inventory-imported'])document.addEventListener(name,event=>{void completed(event).catch(()=>toast('El Excel se confirmó; elimina la copia pendiente cuando puedas.','error'));});
 return {root,local:()=>!!adapter||!serverAvailable(),choose:()=>picker.click(),setKind:(next:ExcelKind)=>{if(kind!==next){generation++;file=null;}kind=next;root.hidden=!allowed(kind)||!(adapter||!serverAvailable());controls.hidden=kind!=='bascula';options();notice.textContent=adapter?'Importa los datos reales del Excel a esta demo. Los conflictos se resuelven automáticamente; puedes cambiar la selección antes de importar.':'La importación quedará pendiente; no cambia el inventario de la PC hasta que la revises y confirmes al reconectar.';}};
}
