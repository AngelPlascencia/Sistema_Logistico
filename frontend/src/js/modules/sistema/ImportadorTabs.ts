import {initOfflineExcel} from '../../imports/offline-excel';
import {apiEvents} from '../../api/client';
import {element,localButton} from '../../components/dom';
import {onRoute} from '../../app/events';
import {state,canOperate,hasTask} from '../../state';
import * as scale from '../../controllers/scale-import';
import * as inventory from '../../controllers/excel-import';
import {navigate} from '../../router';
export class ImportadorTabs{
 readonly root=element('section',{'data-system-view':'importaciones'});private active='bascula';private scale=element('section');private inventory=element('section');
 constructor(){
  const nav=element('nav',{class:'module-tabs','aria-label':'Tipo de importación'});
  for(const [kind,title]of [['bascula','Báscula'],['inventario','Inventario']]){const button=localButton(title,()=>navigate('/sistema/importaciones?tipo='+kind),kind==='bascula'?'scale':'product');button.dataset.importKind=kind;nav.append(button);}
  const local=initOfflineExcel(this.root);
  const select=localButton('Seleccionar Excel',()=>local.local()?local.choose():this.active==='bascula'?scale.chooseScaleImport():inventory.chooseExcelFile(),'excel');select.classList.add('primary');
  const hint=element('p',{id:'import-help',class:'field-hint'});
  const status=element('p',{id:'import-workflow',role:'status','aria-live':'polite'});
  const update=()=>{status.textContent=document.getElementById(this.active==='bascula'?'scale-import-status':'excel-status')?.textContent??'';};
  const observer=new MutationObserver(update);for(const id of ['scale-import-status','excel-status'])observer.observe(document.getElementById(id)!,{childList:true,subtree:true,characterData:true});
  this.scale.append(document.getElementById('scale-import-file')!,document.getElementById('scaleImportDialog')!);
  this.inventory.append(document.getElementById('excelImportDialog')!);
  this.root.append(nav,hint,status,select,this.scale,this.inventory,local.root);
  for(const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog'))dialog.classList.add('inline-import');
  const refreshLocal=()=>{local.setKind(this.active==='inventario'?'inventario':'bascula');select.hidden=local.local();this.scale.hidden=local.local()||this.active!=='bascula';this.inventory.hidden=local.local()||this.active!=='inventario';};apiEvents.addEventListener('connectivity',refreshLocal);document.addEventListener('alfaro:excel-provider',refreshLocal);
  onRoute(route=>{if(route.path!=='/sistema/importaciones'){for(const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog[open]')){dialog.dataset.resumeOpen='true';dialog.close();}return;}this.active=route.query.get('tipo')==='inventario'&&state.currentUser?.role==='ADMIN'?'inventario':'bascula';this.scale.hidden=this.active!=='bascula';this.inventory.hidden=this.active!=='inventario';
   const scaleButton=nav.querySelector<HTMLButtonElement>('[data-import-kind=bascula]')!;scaleButton.hidden=!canOperate()||!hasTask('bascula');nav.querySelector<HTMLButtonElement>('[data-import-kind=inventario]')!.hidden=state.currentUser?.role!=='ADMIN';
   if(scaleButton.hidden&&state.currentUser?.role==='ADMIN')this.active='inventario';
   for(const dialog of this.root.querySelectorAll<HTMLDialogElement>('dialog')){if(!dialog.closest('section[hidden]')&&dialog.dataset.resumeOpen==='true'&&!dialog.open)dialog.show();if(dialog.closest('section[hidden]')&&dialog.open){dialog.dataset.resumeOpen='true';dialog.close();}}
   for(const button of nav.querySelectorAll<HTMLButtonElement>('[data-import-kind]')){const selected=button.dataset.importKind===this.active;button.classList.toggle('active',selected);if(selected)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
   refreshLocal();
   update();hint.textContent=this.active==='bascula'?'.xlsx · 12 MB · hasta 500 unidades · importa tickets de báscula; no agrega mercancía al inventario.':'.xlsx / .xlsm · 40 MB · compara productos y revisa ajustes antes de confirmar.';
  });
 }
}
