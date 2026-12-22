import {profile,mountRoles} from './roles.js';
import {demoDashboard} from './dashboard.mjs';
import {readSession,writeSession,clearSession,validateState,stateRecords,recordsState} from './state.js';
import {canonical} from '../frontend/src/js/offline/portable';
import {xlsx,pdf,preview} from './documents.js';
import {emptyDemoState,isUntouchedLegacyDemo} from './initial-state.js';
// This adapter is bundled ONLY into ALFARO_ADMIN_DEMO.html; production never imports it.
const clone=value=>structuredClone(value), uid=()=>crypto.randomUUID(), day=new Date().toISOString().slice(0,10), now=()=>new Date().toISOString();
let db=emptyDemoState();
let actor=db.users[0];
const fail=(message,status=422)=>{throw Object.assign(new Error(message),{status});};
const product=code=>db.products.find(p=>p.code===code);
const byId=(rows,id)=>rows.find(r=>(r.id??r.code??r.username)===id)??fail('Registro no encontrado.',404);
function stock(code,location){return db.movements.filter(m=>m.estado==='VALIDO'&&m.folio_producto===code).reduce((s,m)=>{const sign=(m.bodega_destino_id===location?1:0)-(m.bodega_origen_id===location?1:0);for(const [k,v]of [['stock_palets','palets'],['stock_piezas','piezas'],['stock_peso_mt','peso_mt']])s[k]+=sign*Number(m[v]||0);return s;},{stock_palets:0,stock_piezas:0,stock_peso_mt:0});}
function move(data,type){
 const p=product(data.folio_producto);if(!p)fail('Selecciona un producto.');
 if(!db.operations.some(o=>o.code===data.folio_operacion&&o.estado==='ACTIVA'))fail('Selecciona una operación activa.');
 if(Number(data.palets)<=0||Number(data.peso_mt)<=0)fail('La cantidad y el peso deben ser positivos.');
 if(type==='CARGA A BUQUE'){const available=stock(p.code,data.bodega_origen_id);if(Number(data.palets)>available.stock_palets||Number(data.piezas)>available.stock_piezas||Number(data.peso_mt)>available.stock_peso_mt)fail('La carga supera el stock disponible.');}
 const row={...data,id:uid(),fecha:data.fecha||day,hora:'09:00',estado:'VALIDO',tipo_movimiento:type,responsable:actor.username,bodega_origen_id:type==='RECEPCION BODEGA'?null:data.bodega_origen_id};db.movements.push(row);return row;
}
function normalize(data){return {...data,fecha_entrada:data.fecha_entrada||day,numero_unidad:1,fuente:data.fuente||'MANUAL',metodo:data.metodo||'PENDIENTE',lineas:data.lineas||[],recepciones_ids:data.recepciones_ids||[],peso_neto_kg:data.peso_bruto_kg!=null&&data.peso_tara_kg!=null?String(Number(data.peso_bruto_kg)-Number(data.peso_tara_kg)):data.peso_neto_kg??null};}
function missing(d){return ['folio_bascula','fecha_entrada','hora_entrada','fecha_salida','hora_salida','placas','conductor','peso_bruto_kg','peso_tara_kg','peso_neto_kg'].filter(k=>d[k]==null||d[k]==='');}
function allocation(d){
 const lines=d.lineas||[],count=lines.reduce((n,l)=>n+Number(l.palets),0),net=Number(d.peso_neto_kg),total=lines.reduce((n,l)=>n+Number(l.palets)*Number(l.referencia_kg_palet||0),0),products=[],pallets=[];
 if(!net||!count||d.metodo==='PENDIENTE')return {estado:'PENDIENTE',mercancia:lines.flatMap(l=>Array.from({length:Number(l.palets)},()=>({...l,palet:1,teorico_kg:l.referencia_kg_palet}))),productos:[],palets:[]};
 if(d.metodo==='MANUAL'&&Math.abs(lines.reduce((n,l)=>n+Number(l.asignado_kg||0),0)-net)>.001)fail('El reparto manual debe sumar el peso neto.');
 let cents=Math.round(net*1000),used=0;
 lines.forEach((l,i)=>{const assigned=i===lines.length-1?(cents-used)/1000:d.metodo==='MANUAL'?Number(l.asignado_kg):d.metodo==='IGUAL'?net*Number(l.palets)/count:net*Number(l.palets)*Number(l.referencia_kg_palet||0)/(total||count);const rounded=Math.round(assigned*1000);used+=rounded;products.push({producto:l.producto,palets:Number(l.palets),asignado_kg:(rounded/1000).toFixed(3),promedio_kg_palet:(rounded/1000/Number(l.palets)).toFixed(3)});let left=rounded;for(let j=0;j<Number(l.palets);j++){const value=j===Number(l.palets)-1?left:Math.floor(rounded/Number(l.palets));left-=value;pallets.push({...l,palet:pallets.length+1,asignado_kg:(value/1000).toFixed(3),teorico_kg:l.referencia_kg_palet,piezas:l.piezas_detalle?.[j]??l.piezas_por_palet});}});
 return {estado:'CALCULADO',productos:products,palets:pallets};
}
function serialize(ticket){
 const d=normalize(ticket.data),month=d.fecha_entrada.slice(0,7),ordered=db.tickets.filter(t=>t.estado!=='ELIMINADA'&&t.data.fecha_entrada.slice(0,7)===month).sort((a,b)=>String(a.data.folio_bascula).localeCompare(String(b.data.folio_bascula),'es',{numeric:true}));d.numero_unidad=ordered.findIndex(t=>t.id===ticket.id)+1;
 const receipts=db.movements.filter(m=>d.recepciones_ids.includes(m.id)&&m.estado==='VALIDO'),declared=d.lineas.reduce((n,l)=>n+Number(l.palets),0),sum=key=>receipts.reduce((n,m)=>n+Number(m[key]||0),0),count=declared||sum('palets');
 return {...ticket,data:d,desglose:allocation(d),bascula_pendiente:missing(d),recepcion_confirmada:receipts.length>0,descarga:{palets:String(sum('palets')),piezas:String(sum('piezas')),peso_mt:String(sum('peso_mt')),recepciones:receipts},resumen:{palets_declarados:declared,palets_descargados:String(sum('palets')),piezas_descargadas:String(sum('piezas')),descargado_mt:String(sum('peso_mt')),remisiones_mt:String(d.lineas.reduce((n,l)=>n+Number(l.palets)*Number(l.referencia_kg_palet||0)/1000,0)),promedio_bascula_kg:count&&d.peso_neto_kg!=null?(Number(d.peso_neto_kg)/count).toFixed(3):null}};
}
function confirmReceipt(ticket){
 const d=ticket.data,original=clone(db.movements),ids=new Set(d.recepciones_ids),live=db.movements.filter(m=>ids.has(m.id)&&m.estado==='VALIDO'),retained=new Set();
 try{for(const l of d.lineas){const existing=live.find(m=>!retained.has(m.id)&&m.folio_producto===l.producto_code&&Number(m.palets)===Number(l.palets)&&Number(m.peso_mt)===Number(l.referencia_kg_palet)*Number(l.palets)/1000);if(existing){retained.add(existing.id);continue;}if(live.some(m=>m.folio_producto===l.producto_code&&!retained.has(m.id)))fail('Elimina primero el movimiento de la línea que quieres corregir.');const m=move({folio_operacion:d.operacion,folio_producto:l.producto_code,bodega_destino_id:d.bodega,palets:Number(l.palets),piezas:Number(l.palets)*Number(l.piezas_por_palet||0),peso_mt:Number(l.palets)*Number(l.referencia_kg_palet)/1000,fecha:d.fecha_entrada},'RECEPCION BODEGA');ids.add(m.id);}
 }catch(e){db.movements=original;throw e;}d.recepciones_ids=[...ids];ticket.revision++;return serialize(ticket);
}
let localRevision=0,storageAvailable=true,storageWarning='';
const stateReady=(async()=>{
 try{
  const saved=await readSession();
  if(saved){
   db=validateState(saved.data);localRevision=saved.revision;
   if(await isUntouchedLegacyDemo(db)){
    const empty=emptyDemoState();
    localRevision=await writeSession(empty,localRevision);db=empty;
   }
  }else localRevision=await writeSession(db,0);
 }catch(error){storageAvailable=false;storageWarning='No se pudo abrir el guardado local. Guarda tu trabajo en un archivo antes de cerrar. '+error.message;}
})();
stateReady.then(()=>{actor=profile(db,actor);mountRoles(actor,()=>db)});
let serial=Promise.resolve();
function locked(task){const run=serial.then(task);serial=run.catch(()=>{});return run;}
async function persist(){if(storageAvailable)localRevision=await writeSession(db,localRevision);}
export const demoState={
 ready:stateReady,role:()=>actor.role,warning:()=>storageWarning,
 saveDrafts:records=>locked(async()=>{await stateReady;const previous=db.draftRecords;db.draftRecords=records;try{await persist();}catch(error){db.draftRecords=previous;throw error;}}),
 read:async()=>{await stateReady;await serial;return structuredClone(stateRecords(db));},
 apply:(records,baseline)=>locked(async()=>{await stateReady;if(canonical(stateRecords(db))!==baseline)throw Error('El trabajo cambió. Revisa el archivo de nuevo.');const previous=db;db=recordsState(records);try{await persist();}catch(error){db=previous;throw error;}}),
 reset:async()=>{await demoState.beforeReset?.();await stateReady;await serial;if(storageAvailable)await clearSession();location.reload();}
};
let backupStage=null;
function snapshot(location){
 const saved=db.plans[location],data=saved?.data??{geometria:{ancho_m:18,largo_m:24,margen_m:.5,separacion_m:.1,celda_ancho_m:1.2,celda_largo_m:1.2},elementos:[]};
 const entries=db.movements.filter(m=>m.estado==='VALIDO'&&m.bodega_destino_id===location).map(m=>{const p=product(m.folio_producto),placed=data.elementos.filter(i=>i.movimiento_id===m.id).reduce((n,i)=>n+i.cantidad,0);return {id:m.id,fecha:m.fecha,operacion:m.folio_operacion,producto:p.code,nombre:p.name_es,mixto:m.id_palet_mixto||'',palets:Number(m.palets),ubicados:placed,disponibles:Math.max(0,Number(m.palets)-placed),ancho_m:p.ancho_m,largo_m:p.largo_m,alto_m:p.alto_m};});
 const stocks=db.products.map(p=>{const s=stock(p.code,location),placed=data.elementos.filter(i=>entries.find(e=>e.id===i.movimiento_id)?.producto===p.code).reduce((n,i)=>n+i.cantidad,0);return {producto:p.code,nombre:p.name_es,mixto:'',stock_palets:s.stock_palets,ubicados:placed,pendientes:Math.max(0,s.stock_palets-placed),retirar:Math.max(0,placed-s.stock_palets),peso_mt:s.stock_peso_mt};}).filter(s=>s.stock_palets||s.ubicados);
 return {ubicacion:byId(db.warehouses,location),revision:saved?.revision||0,data,updated_by:actor.username,updated_at:now(),entradas:entries,stock:stocks,elementos_sin_entrada_valida:[],estadisticas:{stock_palets:stocks.reduce((n,s)=>n+s.stock_palets,0),peso_mt:stocks.reduce((n,s)=>n+s.peso_mt,0),entradas_30d:entries.reduce((n,e)=>n+e.palets,0),salidas_30d:db.movements.filter(m=>m.estado==='VALIDO'&&m.bodega_origen_id===location).reduce((n,m)=>n+Number(m.palets),0)}};
}
function report(params){
 const kind=params.tipo||'inventario',location=params.bodega,op=params.operacion,from=params.desde||'0001',to=params.hasta||'9999';
 const tickets=db.tickets.filter(t=>t.estado!=='ELIMINADA'&&t.data.fecha_entrada>=from&&t.data.fecha_entrada<=to&&(!location||t.data.bodega===location)&&(!op||t.data.operacion===op)&&(!params.ticket_id||t.id===params.ticket_id));
 if(kind==='bascula'){const bad=tickets.find(t=>missing(t.data).length);if(bad)fail('Báscula pendiente en folio '+bad.data.folio_bascula+': '+missing(bad.data).join(', '));return [['N°','Folio','Entrada','Hora','Salida','Hora','Placas','Origen / destino','Transportista','Conductor','Cliente','Producto','Bruto kg','Unidad','Tara kg','Unidad','Neto kg','Unidad','Remisiones kg','Unidad','Observaciones'],...tickets.map(t=>{const d=serialize(t).data;return [d.numero_unidad,d.folio_bascula,d.fecha_entrada,d.hora_entrada,d.fecha_salida,d.hora_salida,d.placas,d.origen_destino,d.transportista,d.conductor,d.cliente_proveedor,d.producto,Number(d.peso_bruto_kg),'KG',Number(d.peso_tara_kg),'KG',Number(d.peso_neto_kg),'KG',Number(d.peso_remisiones_kg||0),'KG',d.observaciones];})];}
 const movements=db.movements.filter(m=>(!op||m.folio_operacion===op)&&m.fecha>=from&&m.fecha<=to&&(!location||[m.bodega_origen_id,m.bodega_destino_id].includes(location))&&(!params.estado||m.estado===params.estado)&&(!params.producto||m.folio_producto===params.producto)&&(!params.origen||m.bodega_origen_id===params.origen)&&(!params.destino||m.bodega_destino_id===params.destino)&&(!params.identificador||m.id.includes(params.identificador))&&(!params.movimiento_tipo||m.tipo_movimiento===params.movimiento_tipo)&&(!params.ticket_id||byId(db.tickets,params.ticket_id).data.recepciones_ids.includes(m.id)));
 if(kind==='movimientos')return [['Movimiento','Fecha','Operación','Tipo','Producto','Origen','Destino','Palets','Piezas','MT','Estado'],...movements.map(m=>[m.id,m.fecha,m.folio_operacion,m.tipo_movimiento,product(m.folio_producto)?.name_es,m.bodega_origen_id||'',m.bodega_destino_id,m.palets,m.piezas,m.peso_mt,m.estado])];
 if(kind==='manifiesto'){if(!op)fail('Selecciona una operación para el manifiesto.');return [['Producto','Buque','Palets','Piezas','MT'],...movements.filter(m=>m.estado==='VALIDO'&&m.tipo_movimiento==='CARGA A BUQUE').map(m=>[product(m.folio_producto)?.name_es,m.bodega_destino_id,m.palets,m.piezas,m.peso_mt])];}
 const rows=[['Ubicación','Producto','Palets','Piezas','MT','Largo m','Ancho m','Alto m','Volumen m³']];
 for(const w of db.warehouses.filter(w=>!location||w.code===location))for(const p of db.products){const relevant=db.movements.filter(m=>m.estado==='VALIDO'&&m.folio_producto===p.code&&(!op||m.folio_operacion===op)&&m.fecha<=to&&(params.contenido!=='entradas'||m.fecha>=from&&m.tipo_movimiento==='RECEPCION BODEGA'));const s=relevant.reduce((a,m)=>{const sign=(m.bodega_destino_id===w.code?1:0)-(params.contenido==='entradas'?0:m.bodega_origen_id===w.code?1:0);a[0]+=sign*Number(m.palets);a[1]+=sign*Number(m.piezas);a[2]+=sign*Number(m.peso_mt);return a;},[0,0,0]);if(s.some(v=>v))rows.push([w.name,p.name_es,...s,p.largo_m,p.ancho_m,p.alto_m,s[0]*Number(p.largo_m)*Number(p.ancho_m)*Number(p.alto_m)]);}
 return rows;
}
function response(data,status=200){return data instanceof Blob?new Response(data,{status,headers:{'Content-Type':data.type}}):new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});}
function requirePassword(body){if(body.password!=='DEMO')fail('En esta demo la contraseña de confirmación es DEMO.',403);}
async function handle(path,method,body,q){
 const manager=['ADMIN','SUPERVISOR'].includes(actor.role);
 const scoped=actor.simplified, op=actor.operation_code;
 const allowed=task=>!scoped||actor.permissions.includes(task);
 const deny=()=>fail('Este perfil no tiene permiso para esta acción.',403);
 const own=t=>!scoped||(t.data.operacion===op&&t.created_by===actor.username);
 if(path==='/auth/operator-context'&&scoped)return clone({operation:byId(db.operations,op),warehouses:db.warehouses.filter(w=>w.active),products:db.products.filter(p=>p.active),mixed:(db.mixed||[]).filter(m=>m.operation_code===op)});
 if(path.startsWith('/usuarios')&&(!manager||method!=='GET'&&actor.role!=='ADMIN'))deny();
 if(actor.role!=='ADMIN'&&(path.startsWith('/administracion/respaldos')||path==='/configuracion/apariencia'&&method==='PUT'))deny();
 if(method!=='GET'&&!path.startsWith('/auth/')&&path!=='/bascula/calcular'){
  if(actor.role==='CONSULTA'||!manager&&(path.startsWith('/catalogos/')||method==='DELETE'||path.endsWith('/reactivar')))deny();
  if(scoped){
   if(path.startsWith('/movimientos/')&&body.folio_operacion!==op)deny();
   if(path==='/movimientos/carga-buque'&&!allowed('carga'))deny();
   if((path==='/movimientos/recepcion'||path.endsWith('/recepcion')||path==='/bascula/productos')&&!allowed('recepcion'))deny();
   if(path.startsWith('/bascula')&&(!allowed('bascula')&&!allowed('recepcion')||body.data&&body.data.operacion!==op))deny();
  }
 }
 if(path==='/dashboard')return demoDashboard(db,q);
 if(path==='/health')return {status:'ok'};
 if(path==='/auth/me')return actor;
 if(path==='/auth/login')return {...actor,access_token:'demo-local-token'};
 if(path==='/auth/reception-units')return db.tickets.filter(own).map(t=>({...serialize(t),folio:t.data.folio_bascula}));
 if(path==='/configuracion/apariencia'){if(method==='PUT')db.palette={...body};return db.palette;}
 if(path==='/catalogos/mixtos')return clone(db.mixed||[]);
 if(/^\/catalogos\/mixtos\/[^/]+\/componentes$/.test(path))return clone((db.mixed_details||[]).filter(d=>d.id_palet_mixto===decodeURIComponent(path.split('/')[3])&&d.active!==false));
 const catalogs=path.match(/^\/catalogos\/(productos|bodegas|operaciones)(?:\/(.+))?$/);
 if(catalogs){const key={productos:'products',bodegas:'warehouses',operaciones:'operations'}[catalogs[1]],rows=db[key],code=catalogs[2]?.replace(/\/cerrar$/,'');if(method==='GET')return clone(rows.filter(r=>q.get('include_inactive')==='true'||r.active!==false));if(code){const row=byId(rows,decodeURIComponent(code));Object.assign(row,body);if(path.endsWith('/cerrar')||method==='DELETE')row.estado='CERRADA';return row;}if(rows.some(r=>r.code===body.code))fail('El código ya existe.',409);const row={active:true,...body};if(key==='operations')row.estado='ACTIVA';rows.push(row);return row;}
 if(path.startsWith('/usuarios')){const name=decodeURIComponent(path.split('/')[2]||'');if(method==='GET')return clone(db.users);if(name){const row=byId(db.users,name);if(row.username==='ADMIN'&&(body.active===false||body.role&&body.role!=='ADMIN'))fail('Se conserva el último ADMIN.');Object.assign(row,body);delete row.password;return row;}if(db.users.some(u=>u.username===body.username))fail('El usuario ya existe.',409);const row={active:true,...body};delete row.password;db.users.push(row);return row;}
 if(path==='/bascula/productos'){const row={...body,code:'PRD-'+String(db.products.length+1).padStart(3,'0'),product_type:'REGULAR',unidad:'PIEZAS',active:true,peso_mt_por_palet:Number(body.referencia_kg_palet)/1000};db.products.push(row);return response(row,201);}
 if(path==='/movimientos/stock/disponible')return stock(q.get('producto'),q.get('bodega'));
 if(['/movimientos/recepcion','/movimientos/carga-buque'].includes(path))return move(body,path.endsWith('recepcion')?'RECEPCION BODEGA':'CARGA A BUQUE');
 if(path==='/movimientos')return clone(db.movements.filter(m=>!scoped||m.folio_operacion===op).filter(m=>(!q.get('estado')||m.estado===q.get('estado'))&&(!q.get('tipo')||m.tipo_movimiento===q.get('tipo'))&&(!q.get('folio_operacion')||m.folio_operacion===q.get('folio_operacion'))));
 if(path.startsWith('/movimientos/')){const row=byId(db.movements,path.split('/')[2]),old=row.estado;if(db.operations.find(o=>o.code===row.folio_operacion)?.estado!=='ACTIVA')fail('La operación está cerrada.');if(method==='DELETE'){requirePassword(body);row.estado='ANULADO';}else row.estado='VALIDO';for(const w of db.warehouses){const s=stock(row.folio_producto,w.code);if(Object.values(s).some(n=>n<-.0001)){row.estado=old;fail('El cambio dejaría inventario negativo.');}}return row;}
 if(path==='/bascula/preferencias/captura'){if(method==='PUT')db.fixed=body.valores||{};return {valores:db.fixed};}
 if(path==='/bascula/calcular')return allocation(normalize(body));
 if(path==='/bascula/recepciones')return db.movements.filter(m=>m.tipo_movimiento==='RECEPCION BODEGA'&&(!q.get('bodega')||m.bodega_destino_id===q.get('bodega'))&&(!q.get('operacion')||m.folio_operacion===q.get('operacion'))).map(m=>({...m,producto:m.folio_producto,bodega:m.bodega_destino_id,ticket_id:db.tickets.find(t=>t.data.recepciones_ids.includes(m.id))?.id??null}));
 if(path==='/bascula'&&method==='GET')return db.tickets.filter(own).filter(t=>(q.get('incluir_eliminadas')==='true'||t.estado!=='ELIMINADA')&&(!q.get('desde')||t.data.fecha_entrada>=q.get('desde'))&&(!q.get('hasta')||t.data.fecha_entrada<=q.get('hasta'))&&(!q.get('bodega')||t.data.bodega===q.get('bodega'))&&(!q.get('operacion')||t.data.operacion===q.get('operacion'))).map(serialize);
 if(path==='/bascula'&&method==='POST'){if(db.tickets.some(t=>t.id===body.id))return serialize(byId(db.tickets,body.id));const t={id:body.id,revision:1,estado:'ACTIVA',created_by:actor.username,updated_by:actor.username,data:normalize(body.data)};db.tickets.push(t);return serialize(t);}
 if(path==='/documentos/archivos'&&method==='POST'){const rows=report(body),item={id:body.id,fecha:body.fecha,desde:body.desde,hasta:body.hasta,tipo:body.tipo,ubicacion:body.ubicacion||'',created_at:now(),created_by:actor.username,unidades:db.tickets.length,rows:clone(rows)};db.archives.push(item);return item;}
 if(path==='/bascula/archivos'){const items=db.archives.filter(a=>!q.get('fecha')||a.fecha===q.get('fecha')).slice().reverse();return {total:items.length,items:items.slice(Number(q.get('offset')||0),Number(q.get('offset')||0)+25)};}
 const archived=path.match(/^\/bascula\/archivos\/([^/]+)(?:\/(vista|xlsx|pdf))?$/);
 if(archived){const item=byId(db.archives,archived[1]);if(method==='DELETE'){db.archives=db.archives.filter(a=>a!==item);return {ok:true};}return archived[2]==='vista'?preview(item.rows,Number(q.get('offset')||0)):archived[2]==='pdf'?pdf(item.rows):xlsx(item.rows);}
 if(path.startsWith('/documentos/')){const rows=report(Object.fromEntries(q));return path.endsWith('/vista')?preview(rows,Number(q.get('offset')||0)):path.endsWith('/pdf')?pdf(rows):xlsx(rows);}
 const unit=path.match(/^\/bascula\/([0-9a-f-]{36})(?:\/(recepcion))?$/);
 if(unit){const t=byId(db.tickets,unit[1]);if(!own(t))deny();if(unit[2])return confirmReceipt(t);if(method==='DELETE'){t.estado='ELIMINADA';return {ok:true};}if(method==='PUT'){if(body.revision!==t.revision)fail('La unidad cambió. Ábrela de nuevo.',409);const next=normalize(body.data),live=db.movements.filter(m=>t.data.recepciones_ids.includes(m.id)&&m.estado==='VALIDO');if(live.length&&(next.operacion!==t.data.operacion||next.bodega!==t.data.bodega||next.fecha_entrada!==t.data.fecha_entrada))fail('Conserva operación, fecha y destino mientras existan líneas recibidas.');t.data=next;t.revision++;}return serialize(t);}
 if(path.startsWith('/croquis/')){const code=decodeURIComponent(path.split('/')[2]);if(method==='PUT'){if((db.plans[code]?.revision||0)!==body.revision)fail('El plano cambió. Recarga antes de guardar.',409);db.plans[code]={data:clone(body.data),revision:body.revision+1};}return snapshot(code);}
 if(path.startsWith('/administracion/respaldos')){
  if(path.endsWith('/exportar'))return new Blob([JSON.stringify({formato:'alfaro-admin-demo',version:1,data:db})],{type:'application/json'});
  if(path.endsWith('/validar')&&method==='POST'){let parsed;try{parsed=JSON.parse(await body.text());}catch{fail('Selecciona un respaldo JSON de esta demo.');}if(parsed.formato!=='alfaro-admin-demo'||!parsed.data||!Array.isArray(parsed.data.tickets)||!Array.isArray(parsed.data.movements))fail('La demo solo admite sus propios respaldos.');backupStage=validateState(parsed.data);return {id:uid(),created_at:now(),version:'DEMO',tables:Object.entries(backupStage).filter(([,v])=>Array.isArray(v)).map(([name,rows])=>({name,rows:rows.length}))};}
  if(path.endsWith('/restaurar')){requirePassword(body);if(body.confirmation!=='RESTAURAR'||!backupStage)fail('Valida el respaldo y confirma RESTAURAR.');db=clone(backupStage);return {ok:true};}return {ok:true};
 }
 if(path.startsWith('/bascula/importaciones/excel/'))fail('Usa Seleccionar Excel sin conexión en Importaciones.');
 if(path.startsWith('/administracion/importaciones/excel/'))fail('Usa Seleccionar Excel sin conexión en Importaciones.');
 fail('Esta acción no escribe datos reales. Consulta Ayuda para conocer el alcance de la demo.',400);
}
// No call can escape to a real API, even if the file is hosted next to production.
globalThis.fetch=(input,options={})=>locked(async()=>{
 await stateReady;let previous;
 try{const url=new URL(typeof input==='string'?input:input.url);if(url.origin!=='https://demo.alfaro.invalid')return response({detail:'La demo no utiliza conexiones externas.'},400);const method=(options.method||'GET').toUpperCase();let body=options.body;if(typeof body==='string')body=JSON.parse(body);if(method!=='GET')previous=structuredClone(db);const result=await handle(url.pathname,method,body||{},url.searchParams);if(method!=='GET')await persist();return result instanceof Response?result:response(result);}catch(error){if(previous)db=previous;return response({detail:error.message||'No se pudo completar la acción de demo.'},error.status||422);}
});
sessionStorage.setItem('alfaro_demo_token','demo-local-token');
const help='Demo local · Usa el botón Rol para cambiar de perfil. Las acciones dependen de tus permisos.\n\nPuedes recibir unidades, repartir neto, confirmar mercancía, cargar a buque, anular/reactivar movimientos (contraseña: DEMO), editar catálogos/usuarios, generar/descargar Excel y PDF, guardar versiones y cambiar temas.\n\nLa demo empieza vacía. Crea o importa tus datos; se guardan en este navegador. Usa Sin conexión para trasladar el trabajo en un archivo. Los respaldos descargados solo sirven para esta demo.\n\nEl OCR reconoce tu imagen localmente sin Internet. Las importaciones Excel leen tus archivos sin Internet y permiten resolver folios repetidos. Los formatos descargados son ilustrativos: la aplicación con API conserva las plantillas oficiales. No hay autenticación real ni envío de fotos o datos.';
document.addEventListener('click',async event=>{
 const button=event.target.closest?.('[data-demo],[data-action="prepareOffline"],[data-action="reconnectServer"]');if(!button)return;
 if(button.dataset.demo==='reset'){if(actor.role!=='ADMIN')return;if(confirm('¿Eliminar todo el trabajo guardado de esta demo y dejarla vacía? Esta acción no se puede deshacer.'))await demoState.reset();return;}
 if(button.dataset.demo==='help'){alert(help);return;}
 event.preventDefault();event.stopImmediatePropagation();
 if(button.dataset.action==='prepareOffline'){document.getElementById('offline-ready-status').textContent='Esta demo ya está lista para usarse sin conexión. El HTML contiene la interfaz completa; el OCR real y el idioma español están incluidos.';return;}
 if(button.dataset.action==='reconnectServer'){document.getElementById('offline-connection-status').textContent='Demo local disponible. No utiliza API ni requiere conexión con una PC o con Internet.';return;}
},true);
