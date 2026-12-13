import {initTransferUI} from './transfer-ui';
import {canonical,encodeFiles,decodeFiles,type PortableRecord} from './portable';
import {listLocal,mergeLocalDrafts,type LocalRecord} from './store';
import {offlineOwner,apiEvents} from '../api/client';
import {state,canOperate,hasTask,isSimplified} from '../state';
import {flushDrafts,renderDrafts} from './drafts';
const allowed=(kind:string)=>canOperate()&&(kind==='ticket'?(hasTask('recepcion')||hasTask('bascula')):kind==='carga'?hasTask('carga'):kind==='recepcion'?hasTask('recepcion'):kind==='excel'?(state.currentUser?.role==='ADMIN'||hasTask('bascula')):false);
export function initDraftTransfer(){
 let baseline:LocalRecord[]=[];
 const read=async()=>{await flushDrafts();const owner=offlineOwner();if(!owner)throw Error('Inicia sesión primero.');baseline=await listLocal(owner,'draft');return Promise.all(baseline.map(async row=>({key:row.name,group:'Borradores',label:String((row.value as {title:string}).title),value:await encodeFiles(row.value)})));};
 const section=initTransferUI({mode:'drafts',scope:()=>canOperate()?offlineOwner():null,read,
  apply:async(records:PortableRecord[],stamp:string)=>{const scope=offlineOwner();if(canonical(await read())!==stamp||offlineOwner()!==scope)throw Error('Los borradores cambiaron.');const owner=offlineOwner()!;const changes=records.map(row=>{const value=decodeFiles(row.value) as {kind:string;title:string;data:unknown};if(value?.kind==='excel'&&(!value.data||!['bascula','inventario'].includes(String((value.data as {kind?:string}).kind))||((value.data as {kind?:string}).kind==='inventario'?state.currentUser?.role!=='ADMIN':!hasTask('bascula'))))throw Error('No tienes permiso para este tipo de Excel.');if(row.group!=='Borradores'||!value||!allowed(value.kind)||!row.key.startsWith(value.kind+':')||typeof value.title!=='string'||!value.data)throw Error('Borrador no permitido para este perfil.');return {name:row.key,value};});await mergeLocalDrafts(owner,changes,baseline);apiEvents.dispatchEvent(new Event('drafts-changed'));},after:renderDrafts});
 const sync=()=>section.hidden=!state.currentUser||!canOperate();document.addEventListener('alfaro:route',sync);document.addEventListener('alfaro:session-cleared',sync);sync();
}
