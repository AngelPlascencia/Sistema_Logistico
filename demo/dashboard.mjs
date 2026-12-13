// Read-only adapter for the local demo; the live PWA obtains SQL aggregates from /dashboard.
export function demoDashboard(db, q) {
 const desde=q.get('desde'),hasta=q.get('hasta'),bodega=q.get('bodega'),operacion=q.get('operacion');
 const valid=db.movements.filter(m=>m.estado==='VALIDO'&&!m.id.startsWith('SYS-SHARED-'));
 const period=valid.filter(m=>m.fecha>=desde&&m.fecha<=hasta&&(!operacion||m.folio_operacion===operacion)&&(!bodega||m.bodega_origen_id===bodega||m.bodega_destino_id===bodega));
 const packing=new Map();
 const pesaje={neto_kg:0,remision_kg:0,comparados:0,alertas:0};
 const result={pesaje,packing:[],desde,hasta,recibido_mt:0,cargado_mt:0,recibido_palets:0,cargado_palets:0,unidades:0,bascula_pendiente:0,serie:[],ubicaciones:[],productos:[],recientes:[]},days=new Map(),products=new Map();
 for(const m of period){
  const key=m.tipo_movimiento==='RECEPCION BODEGA'?'recibido':m.tipo_movimiento==='CARGA A BUQUE'?'cargado':null;if(!key)continue;
  if(key==='cargado'){
   const {folio_operacion:operacion,bodega_destino_id:buque,folio_producto:producto}=m;
   const id=JSON.stringify([operacion,buque,producto]);
   if(!packing.has(id))packing.set(id,{operacion,buque,producto,palets:0,peso_mt:0});
   const row=packing.get(id);row.palets+=Number(m.palets||0);row.peso_mt+=Number(m.peso_mt||0);
  }
  result[key+'_mt']+=Number(m.peso_mt||0);result[key+'_palets']+=Number(m.palets||0);
  if(!days.has(m.fecha))days.set(m.fecha,{fecha:m.fecha,recibido:0,cargado:0});days.get(m.fecha)[key]+=Number(m.peso_mt||0);
 }
 result.serie=[...days.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha));
 for(const w of db.warehouses.filter(w=>!bodega||w.code===bodega)){
  const row={code:w.code,name:w.name,type:w.type,peso_mt:0,palets:0};
  for(const m of valid.filter(m=>m.fecha<=hasta)){
   const sign=Number(m.bodega_destino_id===w.code)-Number(m.bodega_origen_id===w.code);if(!sign)continue;
   const p=db.products.find(p=>p.code===m.folio_producto);if(!p)continue;
   if(!products.has(p.code))products.set(p.code,{code:p.code,name:p.name_es,peso_mt:0,palets:0});
   for(const target of [row,products.get(p.code)]){target.peso_mt+=sign*Number(m.peso_mt||0);target.palets+=sign*Number(m.palets||0);}
  }
  if(valid.some(m=>m.fecha<=hasta&&(m.bodega_destino_id===w.code||m.bodega_origen_id===w.code)))result.ubicaciones.push(row);
 }
 const order=(a,b)=>b.peso_mt-a.peso_mt||a.code.localeCompare(b.code);
 result.ubicaciones.sort(order);result.productos=[...products.values()].sort(order);
 const keys=['folio_bascula','fecha_entrada','hora_entrada','fecha_salida','hora_salida','placas','conductor','peso_bruto_kg','peso_tara_kg','peso_neto_kg'];
 for(const t of db.tickets.filter(t=>t.estado!=='ELIMINADA'&&t.data.fecha_entrada>=desde&&t.data.fecha_entrada<=hasta&&(!bodega||t.data.bodega===bodega)&&(!operacion||t.data.operacion===operacion))){
  const net=t.data.peso_neto_kg,rem=t.data.peso_remisiones_kg;
  if([net,rem].every(v=>v!=null&&v!==''&&Number.isFinite(Number(v)))){
   const a=Math.round(Number(net)*1000),b=Math.round(Number(rem)*1000);
   pesaje.neto_kg+=a/1000;pesaje.remision_kg+=b/1000;pesaje.comparados++;
   if(Math.abs(a-b)>500000)pesaje.alertas++;
  }
  result.unidades++;result.bascula_pendiente+=Number(keys.some(k=>t.data[k]==null||t.data[k]===''));}
 result.recientes=period.slice().sort((a,b)=>b.fecha.localeCompare(a.fecha)||String(b.hora).localeCompare(String(a.hora))||b.id.localeCompare(a.id)).slice(0,6).map(m=>({id:m.id,fecha:m.fecha,tipo:m.tipo_movimiento,producto:m.folio_producto,origen:m.bodega_origen_id,destino:m.bodega_destino_id,peso_mt:m.peso_mt,palets:m.palets}));
 result.packing=[...packing.values()];
 return result;
}
