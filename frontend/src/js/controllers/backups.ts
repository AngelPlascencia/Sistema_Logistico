import { req, downloadFile, API, apiEvents, HttpError } from '../api/client';
import { discardApiEdits, pendingApiEdits } from '../api/queue';
import { state } from '../state';
import { el, errorMessage } from '../ui/dom';
import { toast } from '../ui/toast';
import { logout } from './session';
interface Inspection {id:string;created_at:string;version:string;tables:{name:string;rows:number}[]}
let inspected:Inspection|null=null,busy=false,generation=0,backedUp=false;
const labels:Record<string,string>={users:'Usuarios',products:'Productos',warehouses:'Bodegas y buques',operations:'Operaciones',inventory_movements:'Movimientos',weigh_tickets:'Unidades',weigh_report_files:'Archivos guardados'};
function status(text:string,working=false){el('backup-dialog-status').textContent=text;el('backup-dialog-progress').hidden=!working;el('backup-status').textContent=text;el('backup-progress').hidden=!working;el('backup-status').setAttribute('aria-busy',String(working));}
function lock(value:boolean){busy=value;for(const input of document.querySelectorAll<HTMLInputElement|HTMLButtonElement>('#backupPanel input,#backupPanel button,#backupDialog input,#backupDialog button'))input.disabled=value;el('backup-restore').toggleAttribute('disabled',value||!inspected||!backedUp);el<HTMLButtonElement>('backup-cancel').disabled=value;el('backup-restore').setAttribute('aria-busy',String(value));}
export function accessBackups(){el('admin-respaldos').classList.toggle('hidden',state.currentUser?.role!=='ADMIN');}
export function clearBackups(){++generation;inspected=null;backedUp=false;el<HTMLInputElement>('backup-file').value='';el<HTMLInputElement>('backup-password').value='';el<HTMLInputElement>('backup-confirmation').value='';el('backup-summary').replaceChildren();el<HTMLDialogElement>('backupDialog').close();lock(false);status('');}
export async function exportBackup(){
 if(busy||state.currentUser?.role!=='ADMIN')return;
 const run=generation;lock(true);status('Preparando respaldo completo…',true);
 try{await downloadFile('/administracion/respaldos/exportar','ALFARO_'+new Date().toISOString().replace(/[:.]/g,'-')+'.alfaro',180000);if(run!==generation)return;backedUp=true;status('Respaldo descargado. Guárdalo en un lugar seguro.');}
 catch(error){if(run===generation)status(errorMessage(error));}
 finally{if(run===generation)lock(false);}
}
export async function inspectBackup(){
 if(busy||state.currentUser?.role!=='ADMIN')return;
 const file=el<HTMLInputElement>('backup-file').files?.[0];if(!file)return;
 if(file.size>256*1024*1024)throw new Error('El respaldo no puede superar 256 MB.');
 if((await pendingApiEdits(API,state.currentUser?.database_epoch??'0'))>0)throw new Error('Envía o descarta los cambios guardados sin conexión antes de importar una base de datos.');
 if(inspected)await req('/administracion/respaldos/validar/'+inspected.id,{method:'DELETE'}).catch(()=>{});
 const run=++generation;inspected=null;backedUp=false;lock(true);status('Subiendo y verificando respaldo…',true);
 try{
 const info=await req<Inspection>('/administracion/respaldos/validar',{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'},signal:AbortSignal.timeout(180000)});
 if(run!==generation)return;inspected=info;
 const summary=el('backup-summary');summary.replaceChildren();
 const heading=document.createElement('p');const date=new Date(info.created_at);heading.textContent=`${file.name} · versión ${info.version} · ${Number.isNaN(date.getTime())?'Fecha no disponible':date.toLocaleString()}`;summary.append(heading);
 const list=document.createElement('dl');for(const item of info.tables){if(!labels[item.name])continue;const group=document.createElement('div'),name=document.createElement('dt'),value=document.createElement('dd');name.textContent=labels[item.name];value.textContent=String(item.rows);group.append(name,value);list.append(group);}summary.append(list);
 el<HTMLInputElement>('backup-password').value='';el<HTMLInputElement>('backup-confirmation').value='';
 status('Respaldo compatible. Revisa los datos antes de reemplazar la base.');el<HTMLDialogElement>('backupDialog').showModal();
 }catch(error){if(run===generation)status(errorMessage(error));}
 finally{if(run===generation)lock(false);}
}
export async function cancelImport(){
 if(busy)return;const old=inspected;inspected=null;backedUp=false;++generation;
 el<HTMLDialogElement>('backupDialog').close();el<HTMLInputElement>('backup-password').value='';el<HTMLInputElement>('backup-confirmation').value='';el<HTMLInputElement>('backup-file').value='';status('Importación cancelada.');
 if(old)await req('/administracion/respaldos/validar/'+old.id,{method:'DELETE'}).catch(()=>{});
}
export async function restoreBackup(){
 if(busy||!inspected||!backedUp||state.currentUser?.role!=='ADMIN')return;
 const password=el<HTMLInputElement>('backup-password').value,confirmation=el<HTMLInputElement>('backup-confirmation').value;
 if(confirmation!=='RESTAURAR')throw new Error('Escribe RESTAURAR para confirmar.');
 const id=inspected.id,run=generation;lock(true);status('Restaurando la base de datos. Mantén esta ventana abierta…',true);
 el('backup-dialog-status').textContent='Restaurando…';
 try{
 await req('/administracion/respaldos/restaurar',{method:'POST',body:JSON.stringify({id,password,confirmation}),signal:AbortSignal.timeout(300000)});
 // Queue ownership also includes the database epoch; old edits on other devices
 // cannot replay after replacement. Remove this device's old entries as well.
 await discardApiEdits(API).catch(()=>{});apiEvents.dispatchEvent(new Event('queue-changed'));
 if(run!==generation)return;logout();toast('Base restaurada. Entra con un usuario y contraseña del respaldo.','success');
 }catch(error){
 if(run===generation){const certain=error instanceof HttpError&&error.status>=400&&error.status<500&&error.status!==408;const message=certain?errorMessage(error):'No se pudo confirmar el resultado. Vuelve a entrar y comprueba la base antes de intentar otra restauración.';status(message);if(!certain){backedUp=false;inspected=null;}}
 // A lost response is not proof of rollback: never replay a restore automatically.
 }finally{el<HTMLInputElement>('backup-password').value='';if(run===generation)lock(false);}
}
export function initBackups(){
 const dialog=el<HTMLDialogElement>('backupDialog');dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)void cancelImport();});
 dialog.addEventListener('close',()=>{el<HTMLInputElement>('backup-password').value='';el<HTMLInputElement>('backup-confirmation').value='';});
}
