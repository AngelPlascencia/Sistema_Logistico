const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('./fixtures/legacy-demo-session.json');
test('demo overview counts receipts, transfers and units without changing the state',async()=>{
 const {demoDashboard}=await import('../demo/dashboard.mjs'),db=structuredClone(fixture),before=JSON.stringify(db),q=new URLSearchParams({desde:'2000-01-01',hasta:'2099-12-31'});
 const d=demoDashboard(db,q);assert.equal(d.recibido_mt,44);assert.equal(d.recibido_palets,46);assert.equal(d.cargado_mt,3);assert.equal(d.packing.reduce((n,row)=>n+row.peso_mt,0),3);assert.equal(d.unidades,1);assert.equal(d.bascula_pendiente,0);
 assert.equal(d.ubicaciones.filter(w=>w.type==='ALMACEN').reduce((n,w)=>n+w.peso_mt,0),41);assert.equal(d.productos.reduce((n,p)=>n+p.peso_mt,0),44);
 q.set('operacion','OTHER');assert.equal(demoDashboard(db,q).recibido_mt,0);assert.equal(demoDashboard(db,q).productos.reduce((n,p)=>n+p.peso_mt,0),44);
 q.set('bodega','BUQ-01');const v=demoDashboard(db,q);assert.equal(v.ubicaciones[0].peso_mt,3);assert.equal(JSON.stringify(db),before);
});
test('demo overview excludes cancelled movements, deleted units and future stock',async()=>{
 const {demoDashboard}=await import('../demo/dashboard.mjs'),db=structuredClone(fixture),date=db.movements[0].fecha;
 db.movements[0].estado='ANULADO';db.tickets[0].estado='ELIMINADA';
 const d=demoDashboard(db,new URLSearchParams({desde:date,hasta:date}));assert.equal(d.unidades,0);assert.equal(d.recibido_mt,19);assert.equal(d.recientes.some(m=>m.id===db.movements[0].id),false);
 const empty=demoDashboard(db,new URLSearchParams({desde:'2000-01-01',hasta:'2000-01-01'}));assert.equal(empty.recibido_mt,0);assert.ok(empty.productos.every(p=>p.peso_mt===0));
});
test('paired weights exclude incomplete and cancelled tickets and count absolute deviations',async()=>{
 const {demoDashboard}=await import('../demo/dashboard.mjs'),db=structuredClone(fixture);
 const ticket=(net,rem,estado='ACTIVA')=>({estado,data:{fecha_entrada:'2026-11-01',peso_neto_kg:net,peso_remisiones_kg:rem}});
 db.tickets=[ticket(1500,1000),ticket(499.999,1000),ticket(200,null),ticket(2000,1,'ELIMINADA')];
 const result=demoDashboard(db,new URLSearchParams({desde:'2026-11-01',hasta:'2026-11-02'}));
 assert.deepEqual(result.pesaje,{neto_kg:1999.999,remision_kg:2000,comparados:2,alertas:1});
});
