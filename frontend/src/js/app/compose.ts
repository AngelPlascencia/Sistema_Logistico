import {Dashboard} from '../modules/dashboard/Dashboard';
import {initConsoleAppearance} from '../ui/console-appearance';
import {navigationIcon} from '../ui/navigation-icons';
import {element,page,tabs,localButton} from '../components/dom';
import {WizardEntrada} from '../modules/operacion/WizardEntrada';
import {ReportEngine} from '../modules/inventario/ReportEngine';
import {MovimientosCentral} from '../modules/sistema/MovimientosCentral';
import {CatalogoCRUD} from '../modules/sistema/CatalogoCRUD';
import {ImportadorTabs} from '../modules/sistema/ImportadorTabs';
import {onRoute,runUI} from './events';
import {navigate,startRouter,allowedRoute} from '../router';
import {el} from '../ui/dom';
import {state,canOperate} from '../state';
import * as units from '../controllers/weighbridge';
import {setOperationMode} from '../controllers/operations';
import {openOfflineTools} from '../offline/ui';
export let wizard:WizardEntrada;
export function composeApplication(){
 document.body.dataset.composed='true';
 for(const id of ['wbScanPicker','wbScanReview','wbScanDiscard','wbScanCamera'])document.body.append(el(id));
 const dashboard=page('dashboard','Resumen');dashboard.append(new Dashboard().root);
 initConsoleAppearance();
 const summary=element('button',{id:'nav-dashboard','data-route':'/inicio',type:'button','aria-label':'Resumen',title:'Resumen'});summary.append(navigationIcon('dashboard'),element('span',{class:'nav-label'},'Resumen'),element('span',{class:'nav-short-label','aria-hidden':'true'},'Resumen'));document.querySelector('.main-nav')!.prepend(summary);
 const shortcuts=element('nav',{class:'port-links','aria-label':'Accesos rápidos'});
 shortcuts.append(element('strong',{},'Accesos rápidos'));
 for(const [route,text,icon] of [
  ['/operacion/nueva','Recibir unidad','truck'],['/operacion/unidades','Báscula','scale'],
  ['/operacion/carga','Cargar a buque','next'],['/sistema/movimientos','Historial','movements']
 ] as const){
  const button=localButton(text,()=>navigate(route),icon);
  button.hidden=true;
  onRoute(current=>{
   button.hidden=!allowedRoute(route,state.currentUser)||(route==='/operacion/nueva'&&!canOperate());
   button.classList.toggle('active',current.path===route);
  });
  shortcuts.append(button);
 }
 document.querySelector('.main-nav')!.after(shortcuts);
 const operation=page('operacion','Operación'),reports=page('inventario','Inventario y reportes'),system=page('sistema','Sistema');
 const operationNav=tabs([['/operacion/nueva','Nueva entrada'],['/operacion/carga','Carga a buque'],['/operacion/unidades','Unidades']],'Operación');operationNav.querySelector('button')!.dataset.routeWrite='';
 wizard=new WizardEntrada();const unitsRoot=el('bascula'),loadRoot=el('operacion');
 unitsRoot.querySelector('.wb-subnav')?.classList.add('legacy-storage');
 for(const id of ['wb-format-panel','wb-warehouse-panel','wb-archive-card'])el(id).classList.add('legacy-storage');
 operation.append(operationNav,wizard.root,unitsRoot,loadRoot);
 const reportEngine=new ReportEngine();reports.append(reportEngine.root);
 const central=new MovimientosCentral(),catalogs=new CatalogoCRUD(),imports=new ImportadorTabs();
 const users=el('usersCard');users.dataset.systemView='usuarios';users.classList.remove('hidden');
 const config=element('section',{'data-system-view':'sistema'});
 for(const [id,title]of [['backupPanel','Respaldos'],['appearancePanel','Apariencia']]){const panel=el(id);panel.classList.remove('hidden');config.append(panel);}
 const offline=el<HTMLDialogElement>('offlineDialog');offline.classList.add('inline-import');config.append(offline);
 const systemNav=tabs([['/sistema/movimientos','Movimientos'],['/sistema/catalogos','Catálogos'],['/sistema/usuarios','Usuarios'],['/sistema/importaciones','Importaciones'],['/sistema/sistema?panel=appearance','Apariencia'],['/sistema/sistema?panel=backup','Respaldos']],'Sistema');
 systemNav.classList.add('system-navigation');
 for(const link of systemNav.querySelectorAll<HTMLElement>('[data-route*="/sistema/sistema"]')){link.dataset.adminSettings='';link.dataset.icon=link.dataset.route?.endsWith('panel=backup')?'archive':'palette';}
 system.append(systemNav,central.root,catalogs.root,users,imports.root,config);
 const oldAdmin=el('admin');oldAdmin.classList.add('legacy-storage');oldAdmin.hidden=true;
 for(const [id,title,route,icon,short]of [['nav-bascula','Operación','/operacion/unidades','operacion','Operación'],['nav-inventario','Inventario y reportes','/inventario','inventario','Reportes'],['nav-admin','Sistema','/sistema/movimientos','sistema','Sistema']] as const){const button=el(id);button.removeAttribute('data-tab');button.dataset.route=route;button.querySelector('span')?.replaceChildren(document.createTextNode(title));button.setAttribute('aria-label',title);button.title=title;button.querySelector('svg')?.replaceWith(navigationIcon(icon));button.querySelector('span')!.classList.add('nav-label');button.append(element('span',{class:'nav-short-label','aria-hidden':'true'},short));}
 el('nav-admin').querySelector('.nav-mobile-label')?.remove();el('nav-operacion').classList.add('legacy-storage');el('nav-movs').classList.add('legacy-storage');
 onRoute(route=>{
  const entry=route.path==='/operacion/nueva',unitList=route.path==='/operacion/unidades',loading=route.path==='/operacion/carga';document.body.dataset.entryActive=String(entry);
  wizard.root.hidden=!entry;unitsRoot.hidden=!unitList;loadRoot.hidden=!loading;
  for(const node of [unitsRoot,loadRoot])node.classList.toggle('show',!node.hidden);
  if(unitList&&route.changed)runUI(()=>units.enterWeighbridge());if(loading)setOperationMode('carga');
  for(const panel of system.querySelectorAll<HTMLElement>('[data-system-view]'))panel.hidden=route.path!=='/sistema/'+panel.dataset.systemView;
  const settings=route.path==='/sistema/sistema';
  const offlineView=settings&&route.query.get('panel')==='offline';
  if(settings&&!offlineView&&state.currentUser?.role!=='ADMIN'){navigate('/sistema/sistema?panel=offline',{replace:true});return;}
  const settingsPanel=route.query.get('panel')==='backup'?'backup':'appearance';
  for(const link of systemNav.querySelectorAll<HTMLElement>('[data-admin-settings]')){
   link.hidden=state.currentUser?.role!=='ADMIN';const selected=settings&&!offlineView&&link.dataset.route?.endsWith('panel='+settingsPanel);link.classList.toggle('active',!!selected);if(selected)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  }
  if(settings&&!offlineView){const title=settingsPanel==='backup'?'Respaldos':'Apariencia';el('pageTitle').textContent=title;document.title=title+' · Alfaro Marine';}
  document.body.dataset.offlineView=String(offlineView);
  const offlineButton=document.querySelector<HTMLButtonElement>('.offline-tools')!;offlineButton.classList.toggle('active',offlineView);
  if(offlineView){offlineButton.setAttribute('aria-current','page');el('nav-admin').classList.remove('active');el('nav-admin').removeAttribute('aria-current');el('pageTitle').textContent='Sin conexión y borradores';document.title='Sin conexión y borradores · Alfaro Marine';}else offlineButton.removeAttribute('aria-current');
  system.querySelector<HTMLElement>(':scope > .module-tabs')!.hidden=offlineView;
  for(const [id,panel] of [['backupPanel','backup'],['appearancePanel','appearance']])el(id).hidden=offlineView||state.currentUser?.role!=='ADMIN'||settingsPanel!==panel;
  offline.querySelector<HTMLButtonElement>('[data-action=closeOfflineTools]')!.hidden=true;
  if(offlineView)runUI(async()=>{await openOfflineTools();if(document.body.dataset.offlineView==='true'&&!config.hidden&&state.currentUser){offline.scrollIntoView({block:'start'});const title=el('offline-title');title.tabIndex=-1;title.focus({preventScroll:true});}});else offline.close();
  for(const drawer of document.querySelectorAll<HTMLDialogElement>('.composition-drawer'))drawer.close();
 });
 document.addEventListener('alfaro:catalog-view',event=>{const view=(event as CustomEvent).detail;const path=['productos','bodegas','operaciones'].includes(view)?'/sistema/catalogos?tipo='+view:view==='usuarios'?'/sistema/usuarios':view==='importar'?'/sistema/importaciones?tipo=inventario':view==='respaldos'?'/sistema/sistema?panel=backup':'/sistema/sistema?panel=appearance';navigate(path);});
 document.addEventListener('alfaro:legacy-report',()=>navigate('/inventario',{reason:'document'}));
 document.addEventListener('alfaro:import-open',event=>navigate('/sistema/importaciones?tipo='+(event as CustomEvent).detail));
 document.addEventListener('alfaro:scale-imported',()=>navigate('/operacion/unidades',{reason:'saved'}));
 document.addEventListener('alfaro:session-cleared',()=>{delete document.body.dataset.offlineView;const button=document.querySelector('.offline-tools');button?.classList.remove('active');button?.removeAttribute('aria-current');reportEngine.clear();for(const dialog of document.querySelectorAll<HTMLDialogElement>('.composition-drawer'))dialog.close();});
 startRouter();
}
