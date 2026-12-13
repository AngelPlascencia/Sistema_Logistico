import {canonical,type PortableRecord} from '../offline/portable';
import {excelId} from './records';
type Row=Record<string,unknown>;
export function projectedRecords(records:PortableRecord[]):PortableRecord[]{const versions=new Map(records.filter(r=>r.group==='Auditoría Excel').map(r=>[(r.value as {id:string}).id,(r.value as {data:Row}).data]));return records.map(r=>r.group==='Movimientos'&&versions.has((r.value as {id:string}).id)?{...r,value:versions.get((r.value as {id:string}).id)}:r);}
/** Keep the original ledger and reconcile changed movement contributions with adjustments. */
export async function reconcileExcel(selected:PortableRecord[],original:PortableRecord[]):Promise<PortableRecord[]>{
 const result=new Map(selected.map(row=>[row.key,structuredClone(row)])),old=new Map(original.map(row=>[row.key,row])),projected=new Map(projectedRecords(original).map(row=>[row.key,row]));
 for(const row of selected.filter(r=>r.group==='Unidades')){const previous=old.get(row.key)?.value as Row|undefined,value=row.value as Row;if(previous&&canonical(previous.data)!==canonical(value.data))result.set(row.key,{...row,value:{...value,revision:Number(previous.revision??0)+1,updated_by:'ADMIN'}});}
 for(const row of selected.filter(r=>r.group==='Movimientos')){
  const before=old.get(row.key),previous=projected.get(row.key);if(!before||!previous)continue;if(canonical(previous.value)===canonical(row.value)){result.set(row.key,before);continue;}
  const incoming=row.value as Row,former=previous.value as Row,delta=new Map<string,{location:string;product:string;values:number[]}>();
  for(const [data,sign]of [[incoming,1],[former,-1]] as const)if(data.estado==='VALIDO')for(const [field,direction]of [['bodega_destino_id',1],['bodega_origen_id',-1]] as const){const location=String(data[field]??'');if(!location)continue;const key=JSON.stringify([location,data.folio_producto]),value=delta.get(key)??{location,product:String(data.folio_producto),values:[0,0,0]};['palets','piezas','peso_mt'].forEach((k,i)=>value.values[i]+=sign*direction*Number(data[k]||0));delta.set(key,value);}
  result.set(row.key,before);
  const version={id:String(incoming.id),data:incoming},versionKey='reconciliations:'+incoming.id;result.set(versionKey,{key:versionKey,group:'Auditoría Excel',label:'Revisión '+incoming.id,value:version});
  for(const value of delta.values())for(const sign of [1,-1]){const quantities=value.values.map(n=>Math.max(0,sign*n));if(quantities.every(n=>n<.000001))continue;const id=await excelId('adjustment:'+canonical([former,incoming,value.location,value.product,sign])),data={id,fecha:new Date().toLocaleDateString('sv-SE',{timeZone:'America/Mexico_City'}),hora:'00:00:00',folio_operacion:incoming.folio_operacion,folio_producto:value.product,bodega_origen_id:sign<0?value.location:null,bodega_destino_id:sign>0?value.location:null,tipo_movimiento:sign>0?'AJUSTE ENTRADA':'AJUSTE SALIDA',palets:quantities[0],piezas:quantities[1],peso_mt:quantities[2],estado:'VALIDO',responsable:'ADMIN · importación Excel',observaciones:'Conciliación del folio '+incoming.id+'. Se conserva el movimiento original.'};result.set('movements:'+id,{key:'movements:'+id,group:'Movimientos',label:'Ajuste de '+incoming.id,value:data});}
 }
 return [...result.values()];
}
