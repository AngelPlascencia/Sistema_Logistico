import {demoState} from './runtime.js';
await demoState.ready;
await import('../frontend/src/js/main.ts');
const health=document.getElementById('health');
health.dataset.local='true';
const demoStatus=()=>{if(health.textContent!=='Sin conexión')health.textContent='Sin conexión';};
demoStatus();
new MutationObserver(demoStatus).observe(health,{childList:true,subtree:true,characterData:true});
document.addEventListener('alfaro:route',()=>{document.getElementById('health').textContent='Sin conexión';});

const {initTransferUI}=await import('../frontend/src/js/offline/transfer-ui');
const {canonical,encodeFiles,decodeFiles}=await import('../frontend/src/js/offline/portable');
const {flushDrafts,renderDrafts}=await import('../frontend/src/js/offline/drafts');
const {offlineOwner,apiEvents}=await import('../frontend/src/js/api/client');
const {listLocal,mergeLocalDrafts,deleteLocal}=await import('../frontend/src/js/offline/store');
const {refresh}=await import('../frontend/src/js/controllers/catalogs');
const {navigate}=await import('../frontend/src/js/router');
let draftBaseline=[];

const {toast}=await import('../frontend/src/js/ui/toast');
async function draftRecords(){await flushDrafts();draftBaseline=await listLocal(offlineOwner(),'draft');return Promise.all(draftBaseline.map(async row=>({key:'draft:'+row.name,group:'Borradores',label:row.value.title,value:await encodeFiles(row.value)})));}
async function readWork(){const drafts=await draftRecords();return [...(await demoState.read()).filter(r=>!r.key.startsWith('draft:')),...drafts];}
async function hydrateDrafts(){const rows=(await demoState.read()).filter(r=>r.key.startsWith('draft:'));if(!rows.length)return;const expected=await listLocal(offlineOwner(),'draft');await mergeLocalDrafts(offlineOwner(),rows.map(row=>({name:row.key.slice(6),value:decodeFiles(row.value)})),expected);apiEvents.dispatchEvent(new Event('drafts-changed'));}
try{await hydrateDrafts();}catch{toast('Los datos están guardados, pero no se pudieron recuperar los borradores locales. Conserva el archivo de trabajo y vuelve a abrirlo.','error');}
let saving=false,again=false,resetting=false,savingJob=Promise.resolve();
demoState.beforeReset=async()=>{resetting=true;await flushDrafts();await savingJob;for(const row of await listLocal(offlineOwner(),'draft'))await deleteLocal(offlineOwner(),'draft',row.name);};
apiEvents.addEventListener('drafts-changed',()=>{if(resetting)return;if(saving){again=true;return;}saving=true;savingJob=(async()=>{do{again=false;await demoState.saveDrafts(await draftRecords());}while(again);})().catch(()=>toast('No se pudo guardar la sesión local. Descarga un archivo de trabajo.','error')).finally(()=>saving=false);});
const workProvider={mode:'demo',scope:()=>document.getElementById('appShell').inert?null:'demo-v1',read:readWork,validate:async records=>{const {recordsState}=await import('./state.js');recordsState(records);},
 apply:async(records,baseline)=>{
  if(demoState.role()==='CONSULTA')throw Error('Consulta solo permite leer los datos.')
  if(canonical(await readWork())!==baseline)throw Error('La demo cambió durante la revisión.');
  const {recordsState}=await import('./state.js');recordsState(records);
  await demoState.apply(records,canonical(await demoState.read()));
 },after:async()=>{try{await hydrateDrafts();}catch{toast('Trabajo guardado; no se pudieron cargar los borradores. Vuelve a abrir la demo.','error');}await refresh();await renderDrafts();navigate('/sistema/sistema?panel=offline');}};
initTransferUI(workProvider);
const {configureExcelOffline}=await import('../frontend/src/js/imports/offline-excel');
const {reconcileExcel,projectedRecords}=await import('../frontend/src/js/imports/reconcile');
configureExcelOffline({...workProvider,backup:readWork,read:async()=>projectedRecords(await readWork()),validate:async records=>{const {recordsState}=await import('./state.js');recordsState(await reconcileExcel(records,await readWork()));},successMessage:'Excel importado al estado local.',apply:async(records,baseline)=>{const original=await readWork();if(canonical(projectedRecords(original))!==baseline)throw Error('El estado cambió. Revisa el archivo de nuevo.');await workProvider.apply(await reconcileExcel(records,original),canonical(original));},after:async()=>{await refresh();await renderDrafts();}});
if(demoState.warning()){document.querySelector('.demo-bar > span').textContent='Sin guardado local · exporta tu trabajo';const note=document.createElement('p');note.role='status';note.textContent=demoState.warning();document.getElementById('offlineDialog').append(note);}
await import('./pajaritos.js');
