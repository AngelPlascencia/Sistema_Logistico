import {element,localButton} from '../components/dom';
import {toast} from '../ui/toast';
import {dataPathLabel,displayData} from '../ui/data-labels';
import {canonical,clean,parsePortable,mergeRecords,differences,chooseFields,MAX_PORTABLE_BYTES,type PortableRecord,type PortableFile} from './portable';
export type TransferProvider={mode:PortableFile['mode'];scope:()=>string|null;read:()=>Promise<PortableRecord[]>;apply:(records:PortableRecord[],baseline:string)=>Promise<void>;after:()=>Promise<void>|void;successMessage?:string;title?:()=>string;backup?:()=>Promise<PortableRecord[]>;validate?:(records:PortableRecord[])=>Promise<void>|void};
export function initTransferUI(provider:TransferProvider){
 const section=element('section',{class:'portable-tools'});section.append(element('h3',{},provider.mode==='demo'?'Guardar y abrir trabajo':'Trasladar borradores'));
 section.append(element('p',{class:'field-hint'},provider.mode==='demo'?'Guarda el trabajo para continuarlo o combinarlo en otra PC.':'Revisa y confirma los borradores al volver a conectar con la PC.'));
 const picker=element('input',{type:'file',accept:'.alfaro-offline,application/json',hidden:''});
 const status=element('p',{role:'status','aria-live':'polite'}),actions=element('div',{class:'actions'});
 let busy=false,scope='',baseline='',incoming:PortableRecord[]=[],current:PortableRecord[]=[],version=0;
 const choices=new Map<string,unknown>(),rows=new Map<string,HTMLElement>();
 let previous=new Map<string,PortableRecord>();
 const headingId='portable-title-'+crypto.randomUUID();
 const dialog=element('dialog',{class:'portable-dialog','aria-labelledby':headingId}),title=element('h2',{id:headingId},'Revisar archivo de trabajo'),list=element('div',{class:'portable-list'});
 const search=element('input',{type:'search',placeholder:'Buscar registro','aria-label':'Buscar registro'}),group=element('select',{'aria-label':'Tipo de registro'}),filter=element('select',{'aria-label':'Qué mostrar'});
 for(const [value,label]of [['all','Todos'],['conflict','Conflictos'],['new','Nuevos'],['pending','Por elegir']])filter.add(new Option(label,value));
 const cancel=()=>{if(!busy){version++;dialog.close();incoming=[];choices.clear();picker.value='';}};
 const error=(e:unknown)=>{const message=e instanceof Error?e.message:'No se pudo abrir o guardar el archivo.';status.textContent=message;toast(message,'error');};
 const visible=(row:PortableRecord)=>{const old=previous.get(row.key),conflict=old&&canonical(old.value)!==canonical(row.value);return (!group.value||row.group===group.value)&&(!search.value||`${row.label} ${row.key}`.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()))&&(filter.value==='all'||filter.value==='new'&&!old||filter.value==='conflict'&&!!conflict||filter.value==='pending'&&!choices.has(row.key));};
 function update(){let count=0;for(const row of incoming){const node=rows.get(row.key);if(node){node.hidden=!visible(row);if(!node.hidden)count++;const select=node.querySelector<HTMLSelectElement>(':scope > select')!;select.value=!choices.has(row.key)?'':choices.get(row.key)===undefined?'current':canonical(choices.get(row.key))===canonical(row.value)?'incoming':'fields';}}
  reviewStatus.textContent=status.textContent=`${incoming.length} registros · ${incoming.filter(row=>!choices.has(row.key)).length} por elegir · ${count} coinciden con los filtros`;apply.disabled=busy||incoming.some(row=>!choices.has(row.key));
 }
 const bulk=(useNew:boolean)=>{policy.value='manual';for(const row of incoming)if(visible(row))choices.set(row.key,useNew?row.value:undefined);update();};
 const policy=element('select',{'aria-label':'Resolver conflictos'}),policyStatus=element('p',{role:'status',class:'field-hint'});
 for(const [value,label]of [['auto','Automático'],['current','Conservar actuales'],['incoming','Usar archivo'],['manual','Revisar uno por uno']])policy.add(new Option(label,value));
 async function choosePolicy(mode:string){
  const conflicts=incoming.filter(row=>previous.has(row.key)&&canonical(previous.get(row.key)!.value)!==canonical(row.value));
  const set=(method:string)=>{for(const row of conflicts){if(method==='manual')choices.delete(row.key);else choices.set(row.key,method==='incoming'?row.value:undefined);}};
  policyStatus.textContent='';if(!conflicts.length)return;
  if(mode!=='auto'){set(mode);policyStatus.textContent=mode==='manual'?'Elige qué hacer con cada conflicto.':mode==='current'?'Los conflictos conservarán los datos actuales.':'Los conflictos usarán los datos del archivo.';return;}
  let message='';const run=version;
  for(const method of ['current','incoming']){
   if(run!==version)return;
   set(method);
   try{await provider.validate?.(mergeRecords(current,incoming,choices));if(run!==version)return;policyStatus.textContent=method==='current'?'Automático: se conservarán los datos actuales en los conflictos.':'Automático: se usará el archivo para resolver los conflictos. Revisa la selección antes de importar.';return;}
   catch(error){message=error instanceof Error?error.message:'No se pudo validar la selección.';}
  }
  if(run!==version)return;set('manual');policy.value='manual';policyStatus.textContent='No se pudo resolver automáticamente: '+message;
 }
 policy.addEventListener('change',async()=>{if(busy)return;const run=version;busy=true;dialog.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select').forEach(node=>node.disabled=true);try{await choosePolicy(policy.value);}finally{if(run===version){busy=false;dialog.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select').forEach(node=>node.disabled=false);update();}}});
 const apply=localButton('Aplicar selección',async()=>{
  if(busy)return;const run=version,expectedScope=scope,expectedBaseline=baseline,base=current,source=incoming,selected=new Map(choices);busy=true;dialog.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select').forEach(control=>control.disabled=true);
  try{if(provider.scope()!==scope)throw Error('La sesión cambió. Abre el archivo de nuevo.');const fresh=await provider.read();if(run!==version||provider.scope()!==expectedScope)throw Error('La sesión cambió.');if(canonical(fresh)!==expectedBaseline)throw Error('El trabajo cambió durante la revisión. Vuelve a analizar el archivo.');const merged=mergeRecords(base,source,selected);clean(merged);await provider.apply(merged,expectedBaseline);dialog.close();status.textContent='Cambios guardados. Se descargó una copia del trabajo anterior.';await provider.after();toast(provider.successMessage??'Trabajo importado.','success');}
  catch(e){error(e);}finally{busy=false;dialog.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select').forEach(control=>control.disabled=false);if(dialog.open)update();}
 },'check');
 const controls=element('div',{class:'portable-filters'});controls.append(search,group,filter);for(const control of [search,group,filter])control.addEventListener('input',update);
 const tools=element('div',{class:'actions'});tools.append(localButton('Conservar actuales',()=>bulk(false),'check'),localButton('Usar archivo',()=>bulk(true),'upload'));
 const reviewStatus=element('p',{role:'status','aria-live':'polite'});
 const notes=element('details',{class:'import-hour-notes'}),policyLabel=element('label',{},'Resolver conflictos');policyLabel.append(policy);
 const footer=element('footer',{class:'actions'});footer.append(localButton('Cancelar',cancel,'close'),apply);dialog.append(title,reviewStatus,notes,policyLabel,policyStatus,controls,element('p',{class:'field-hint'},'Los dos botones siguientes se aplican a todos los registros que coinciden con los filtros, incluidos los que están más abajo en la lista. Pulsa Aplicar selección para confirmar.'),tools,list,footer);dialog.addEventListener('cancel',e=>{e.preventDefault();cancel();});document.body.append(dialog);
 async function download(records:PortableRecord[],suffix=''){
  const data:PortableFile={format:'alfaro-offline',version:1,mode:provider.mode,scope:provider.scope()!,created:new Date().toISOString(),records};clean(data);const text=JSON.stringify(data);if(new TextEncoder().encode(text).length>MAX_PORTABLE_BYTES)throw Error('El trabajo supera 40 MB.');
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=element('a',{href:url,download:`ALFARO_${provider.mode}_${new Date().toISOString().replace(/[:.]/g,'-')}${suffix}.alfaro-offline`});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 actions.append(localButton('Guardar archivo de trabajo',async()=>{try{if(!provider.scope())throw Error('Inicia sesión para guardar el trabajo.');await download(await provider.read());status.textContent='Archivo descargado; consérvalo para continuar en otra PC.';}catch(e){error(e);}},'save'),localButton('Abrir archivo de trabajo',()=>{if(provider.scope())picker.click();else error(Error('Inicia sesión primero.'));},'open'));
 picker.addEventListener('change',async()=>{const file=picker.files?.[0];if(!file)return;try{if(file.size>MAX_PORTABLE_BYTES)throw Error('El archivo supera 40 MB.');const parsed=parsePortable(await file.text(),provider.mode,provider.scope()??'');await review(parsed.records);}catch(e){error(e);}finally{picker.value='';}});
 async function review(records:PortableRecord[],messages:string[]=[]){const run=++version;
  try{
   title.textContent=provider.title?.()??'Revisar archivo de trabajo';scope=provider.scope()??'';if(!scope)throw Error('Inicia sesión primero.');const parsed=parsePortable(JSON.stringify({format:'alfaro-offline',version:1,mode:provider.mode,scope,created:new Date().toISOString(),records}),provider.mode,scope);current=await provider.read();if(run!==version||provider.scope()!==scope)return;baseline=canonical(current);incoming=parsed.records;choices.clear();rows.clear();list.replaceChildren();group.replaceChildren(new Option('Todos los tipos',''));search.value='';filter.value='all';
   previous=new Map(current.map(row=>[row.key,row]));policy.value='auto';policyStatus.textContent='';notes.replaceChildren();notes.hidden=!messages.length;notes.open=false;if(messages.length){notes.append(element('summary',{},`${messages.length} horarios ajustados · Ver cambios`));for(const message of messages)notes.append(element('p',{},message));}
   for(const name of new Set(incoming.map(row=>row.group)))group.add(new Option(name,name));
   for(const row of incoming){const old=previous.get(row.key),same=old&&canonical(old.value)===canonical(row.value);choices.set(row.key,old?undefined:row.value);
    const host=element('article',{class:'portable-row','data-transfer-key':row.key});host.append(element('strong',{},row.label),element('span',{},`${row.group} · ${!old?'Nuevo':same?'Sin cambios':'Conflicto'}`));
    const select=element('select',{'aria-label':'Qué hacer con '+row.label});for(const [value,label]of [['','Elige una opción'],['current',old?'Conservar actual':'No importar este registro'],['incoming','Usar archivo'],['fields','Selección por campo']])select.add(new Option(label,value));select.options[3].disabled=!old||!!same;select.addEventListener('change',()=>{policy.value='manual';policyStatus.textContent='Selección personalizada.';if(select.value==='fields'){details.open=true;choices.delete(row.key);}else if(!select.value)choices.delete(row.key);else choices.set(row.key,select.value==='incoming'?row.value:undefined);update();});host.append(select);
    const details=element('details');details.append(element('summary',{},'Comparar datos'));const fieldChoices:{path:string[];current:unknown;incoming:unknown;select:HTMLSelectElement}[]=[];
    const buildDetails=()=>{if(details.dataset.built)return;details.dataset.built='true';for(const field of differences(old?.value,row.value)){const item=element('div',{class:'portable-field'});item.append(element('strong',{},dataPathLabel(field.path)));for(const [name,value]of [['Actual',field.current],['Archivo',field.incoming]])item.append(element('pre',{},`${name}: ${displayData(value).slice(0,1800)}`));const choice=element('select',{'aria-label':'Elegir '+dataPathLabel(field.path)});choice.add(new Option('Actual','current'));choice.add(new Option('Archivo','incoming'));item.append(choice);details.append(item);fieldChoices.push({...field,select:choice});}
    if(old&&!same)details.append(localButton('Usar selección de campos',()=>{policy.value='manual';policyStatus.textContent='Selección personalizada.';choices.set(row.key,chooseFields(old.value,fieldChoices.map(f=>({path:f.path,value:f.select.value==='incoming'?f.incoming:f.current}))));update();},'check'));};details.addEventListener('toggle',()=>{if(details.open)buildDetails();});host.append(details);list.append(host);rows.set(row.key,host);
   }
   // Download first: no imported record replaces current work without a recoverable copy.
   await choosePolicy('auto');if(run!==version||provider.scope()!==scope)return;
   await download(provider.backup?await provider.backup():current,'_ANTES');update();dialog.showModal();
  }catch(e){error(e);}
 }
 section.append(actions,picker,status);document.getElementById('offlineDialog')!.append(section);
 document.addEventListener('alfaro:session-cleared',()=>{version++;busy=false;dialog.close();list.replaceChildren();incoming=[];choices.clear();});
 return Object.assign(section,{review});
}
