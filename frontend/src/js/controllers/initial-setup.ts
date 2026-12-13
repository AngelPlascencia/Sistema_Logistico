import {req,serverAvailable,copyTime,apiEvents} from '../api/client';
import {state,canAdmin,isSimplified} from '../state';
import {element,localButton} from '../components/dom';
import {refresh} from './catalogs';
import {health} from './connection';
import {todayISO} from '../ui/calendar-dates';
import {errorMessage} from '../ui/dom';
import {toast} from '../ui/toast';
import type {Warehouse,Operation} from '../types';

let dialog:HTMLDialogElement,form:HTMLFormElement,warehouse:HTMLInputElement,operation:HTMLInputElement;
let warehouseSection:HTMLElement,operationSection:HTMLElement,existing:HTMLElement,status:HTMLElement,intro:HTMLElement;
let save:HTMLButtonElement,defaults:HTMLButtonElement,exit:HTMLButtonElement;
let busy=false,generation=0;
const offlineMessage='Conecta con la PC para guardar la configuración inicial.';
const canConfigure=()=>canAdmin()&&!isSimplified();
const missing=(locations:Warehouse[],operations:Operation[])=>({warehouse:!locations.some(w=>w.type==='ALMACEN'),operation:operations.length===0});
function nextCode(prefix:string,width:number,rows:{code:string}[]){
 const codes=new Set(rows.map(row=>row.code.toUpperCase()));
 for(let n=1;n<100000;n++){const code=prefix+String(n).padStart(width,'0');if(!codes.has(code))return code;}
 throw Error('No se pudo asignar un código. Revisa los catálogos.');
}
function close(){dialog.close();if(state.currentUser)document.getElementById('appShell')!.inert=false;}
function render(){
 if(!state.currentUser)return;
 defaults.disabled=save.disabled=busy||!serverAvailable();exit.disabled=busy;
 if(!busy){if(!serverAvailable())status.textContent=offlineMessage;else if(status.textContent===offlineMessage)status.textContent='';}
 const needed=missing(state.inventoryWarehouses,state.operations),allowed=canConfigure();
 if(!needed.warehouse&&!needed.operation){if(dialog.open&&!busy&&serverAvailable()&&!copyTime(state.inventoryWarehouses)&&!copyTime(state.operations))close();return;}
 intro.textContent=allowed?'Registra el primer almacén y la primera operación para comenzar.':'Un administrador debe registrar el primer almacén y la primera operación para comenzar.';
 form.hidden=!allowed;warehouseSection.hidden=!needed.warehouse;operationSection.hidden=!needed.operation;
 warehouse.required=needed.warehouse;operation.required=needed.operation;
 existing.textContent=[!needed.warehouse?'El almacén ya está registrado.':'',!needed.operation?'La operación ya está registrada.':''].filter(Boolean).join(' ');
 document.getElementById('appShell')!.inert=true;
 if(!dialog.open){dialog.showModal();(allowed?(needed.warehouse?warehouse:operation):exit).focus();}
}
export async function saveInitialSetup(event?:Event,useDefaults=false){
 event?.preventDefault();if(busy||!dialog.open||!canConfigure())return;
 if(!serverAvailable()){status.textContent='Conecta con la PC para guardar la configuración inicial.';return;}
 if(!useDefaults){warehouse.value=warehouse.value.trim();operation.value=operation.value.trim();if(!form.reportValidity())return;}
 const user=state.currentUser!,run=generation;
 const names={warehouse:useDefaults?'Almacén principal':warehouse.value,operation:useDefaults?'Operación inicial':operation.value};
 busy=true;form.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button').forEach(control=>control.disabled=true);exit.disabled=true;
 dialog.setAttribute('aria-busy','true');status.textContent='Guardando configuración…';
 try{
  // Read again before creating: a previous attempt or another session may have
  // registered one of the records. Never overwrite it or enqueue these POSTs.
  const [locations,operations]=await Promise.all([req<Warehouse[]>('/catalogos/bodegas?include_inactive=true'),req<Operation[]>('/catalogos/operaciones')]);
  if(run!==generation||user!==state.currentUser)return;
  if(!serverAvailable()||copyTime(locations)||copyTime(operations))throw Error('No se pudo comprobar la configuración con la PC. Vuelve a conectar e inténtalo otra vez.');
  const needed=missing(locations,operations);
  if(needed.warehouse&&!names.warehouse||needed.operation&&!names.operation)throw Error('Escribe el nombre del almacén y de la operación que faltan.');
  if(needed.warehouse){
   await req('/catalogos/bodegas',{method:'POST',body:JSON.stringify({code:nextCode('ALM-',2,locations),name:names.warehouse,type:'ALMACEN',active:true})});
   if(run!==generation||user!==state.currentUser)return;
  }
  if(needed.operation){
   const date=todayISO();
   await req('/catalogos/operaciones',{method:'POST',body:JSON.stringify({code:nextCode('OP-'+date.slice(0,4)+'-',3,operations),buque_viaje:names.operation,fecha_inicio:date,responsable:user.username,terminal_muelle:null})});
   if(run!==generation||user!==state.currentUser)return;
  }
  await refresh();
  if(run!==generation||user!==state.currentUser)return;
  const remaining=missing(state.inventoryWarehouses,state.operations);
  if(remaining.warehouse||remaining.operation||!serverAvailable()||copyTime(state.inventoryWarehouses)||copyTime(state.operations))throw Error('No se pudo comprobar el guardado. Pulsa Guardar y comenzar para intentarlo otra vez.');
  close();document.getElementById('mainContent')!.focus({preventScroll:true});toast('Configuración inicial guardada.','success');
 }catch(error){
  if(run!==generation||user!==state.currentUser)return;
  // A failed/lost second response must not duplicate the first successful record.
  await health();
  if(run!==generation||user!==state.currentUser)return;
  await refresh().catch(()=>{});
  if(run!==generation||user!==state.currentUser)return;
  const remaining=missing(state.inventoryWarehouses,state.operations);
  if(!remaining.warehouse&&!remaining.operation&&serverAvailable()&&!copyTime(state.inventoryWarehouses)&&!copyTime(state.operations)){close();toast('La configuración ya está guardada.','success');}
  else{render();status.textContent=errorMessage(error)+' Los datos que ya se guardaron se conservarán al reintentar.';}
 }finally{
  if(run===generation){busy=false;dialog.removeAttribute('aria-busy');form.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button').forEach(control=>control.disabled=false);defaults.disabled=save.disabled=!serverAvailable();exit.disabled=false;}
 }
}
export function initInitialSetup(signOut:()=>void){
 dialog=element('dialog',{id:'initialSetupDialog',class:'initial-setup-dialog','aria-labelledby':'initial-setup-title','aria-describedby':'initial-setup-intro'});
 const header=element('header');header.append(element('p',{class:'field-hint'},'Primer inicio'),element('h2',{id:'initial-setup-title'},'Configura tu espacio de trabajo'));
 intro=element('p',{id:'initial-setup-intro'});existing=element('p',{class:'field-hint'});status=element('p',{id:'initial-setup-status',role:'status','aria-live':'polite'});
 form=element('form',{'data-action':'saveInitialSetup','data-event':'submit'});
 warehouseSection=element('label',{'for':'initial-warehouse'},'Nombre del almacén');warehouse=element('input',{id:'initial-warehouse',type:'text',maxlength:'120',placeholder:'Por ejemplo: Bodega 2',autocomplete:'off'});warehouseSection.append(warehouse);
 operationSection=element('label',{'for':'initial-operation'},'Nombre de la operación');operation=element('input',{id:'initial-operation',type:'text',maxlength:'160',placeholder:'Por ejemplo: MV Carmita · Viaje 02',autocomplete:'off'});operationSection.append(operation);
 save=element('button',{type:'submit',class:'primary','data-icon':'check'},'Guardar y comenzar');
 defaults=localButton('Usar valores predeterminados',()=>saveInitialSetup(undefined,true),'settings');
 const defaultHint=element('p',{class:'field-hint'},'Valores predeterminados: Almacén principal y Operación inicial. Puedes cambiar sus nombres después.');
 const footer=element('footer',{class:'actions'});footer.append(save,defaults);form.append(warehouseSection,operationSection,existing,footer,defaultHint);
 exit=localButton('Cambiar usuario',()=>{if(!busy){close();signOut();}},'users');
 dialog.append(header,intro,form,status,exit);document.body.append(dialog);
 dialog.addEventListener('cancel',event=>event.preventDefault());
 dialog.addEventListener('keydown',event=>{if(event.key!=='Tab')return;const items=[...dialog.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled)')].filter(node=>node.getClientRects().length),first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}});
 document.addEventListener('alfaro:catalogs-ready',()=>{if(!busy&&serverAvailable()&&!copyTime(state.inventoryWarehouses)&&!copyTime(state.operations))render();});
 apiEvents.addEventListener('connectivity',()=>{if(dialog.open&&!busy)render();});
 document.addEventListener('alfaro:session-cleared',()=>{generation++;busy=false;dialog.close();dialog.removeAttribute('aria-busy');form.reset();status.textContent='';form.querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button').forEach(control=>control.disabled=false);exit.disabled=false;});
}
