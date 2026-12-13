import {canonical} from '../frontend/src/js/offline/portable';
import {validateState} from './state.js';

// ADMIN is the local demo identity; no business records are created automatically.
export function emptyDemoState(){
 return {products:[],warehouses:[],operations:[],users:[{username:'ADMIN',role:'ADMIN',active:true,simplified:false,permissions:['recepcion','bascula','carga'],database_epoch:'demo-local'}],movements:[],tickets:[],plans:{},archives:[],fixed:{},palette:{fondo:'#ffffff',tinta:'#111111'},mixed:[],mixed_details:[],reconciliations:[],draftRecords:[]};
}

// Only discard the exact, untouched legacy seed. Any edit, import, draft, layout,
// extra record or preference changes the fingerprint and preserves the full session.
export async function isUntouchedLegacyDemo(data){
 if(!globalThis.crypto?.subtle)return false;
 const copy=validateState(structuredClone(data)),date=copy.operations[0]?.fecha_inicio;
 if(!date)return false;
 for(const op of copy.operations)if(op.fecha_inicio===date)op.fecha_inicio='SEED-DATE';
 for(const m of copy.movements)if(m.fecha===date)m.fecha='SEED-DATE';
 for(const t of copy.tickets)for(const key of ['fecha_entrada','fecha_salida'])if(t.data[key]===date)t.data[key]='SEED-DATE';
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(copy)));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')==='311179241f880654e62a0fba6238b341ff23884d06d9e3714073acec0547eaa7';
}
