const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path'),{buildSync}=require('../frontend/node_modules/esbuild');
const moduleState={exports:{}};
vm.runInNewContext(buildSync({entryPoints:[path.join(__dirname,'../demo/initial-state.js')],bundle:true,write:false,format:'cjs'}).outputFiles[0].text,{module:moduleState,exports:moduleState.exports,crypto:require('node:crypto').webcrypto,TextEncoder,structuredClone,Blob,File,atob,btoa});
const {emptyDemoState,isUntouchedLegacyDemo}=moduleState.exports,legacy=require('./fixtures/legacy-demo-session.json');
test('Fresh demo has no business data and retains only the working ADMIN identity',async()=>{
 const data=emptyDemoState();
 for(const name of ['products','warehouses','operations','tickets','movements','archives','draftRecords','mixed','mixed_details','reconciliations'])assert.equal(data[name].length,0,name);
 assert.equal(Object.keys(data.plans).length,0);assert.equal(Object.keys(data.fixed).length,0);
 assert.equal(data.users.length,1);assert.equal(data.users[0].username,'ADMIN');assert.equal(await isUntouchedLegacyDemo(data),false);
 data.products.push({code:'P'});assert.equal(emptyDemoState().products.length,0,'Reset creates independent empty arrays');
});
test('Untouched legacy examples are identified regardless of their initial date',async()=>{
 assert.equal(await isUntouchedLegacyDemo(legacy),true);
 const copy=structuredClone(legacy);copy.operations[0].fecha_inicio='2026-01-02';
 for(const m of copy.movements)m.fecha='2026-01-02';
 for(const t of copy.tickets){t.data.fecha_entrada='2026-01-02';t.data.fecha_salida='2026-01-02';}
 assert.equal(await isUntouchedLegacyDemo(copy),true);assert.deepEqual(legacy,require('./fixtures/legacy-demo-session.json'));
});
test('Edits, imports, preferences, plans and drafts prevent automatic deletion',async()=>{
 const changes=[s=>s.products[0].name_es='Mi producto',s=>s.tickets[0].data.placas='MI-UNIDAD',s=>s.warehouses[0].name='Mi bodega',s=>s.movements[3].estado='ANULADO',s=>s.users[1].active=false,s=>s.palette.fondo='#eeeeee',s=>s.fixed.empresa='Mi empresa',s=>s.products.push({code:'NEW',name_es:'Nuevo',product_type:'REGULAR',active:true}),s=>s.movements[2].fecha='2025-01-01',s=>s.plans['ALM-01']={revision:1,data:{geometria:{ancho_m:18,largo_m:24,margen_m:.5,separacion_m:.1,celda_ancho_m:1.2,celda_largo_m:1.2},elementos:[]}},s=>s.archives.push({id:'archivo',name:'Guardado'}),s=>s.draftRecords=[{key:'draft:ticket:test',group:'Borradores',value:{kind:'ticket',title:'Pendiente'}}]];
 for(const change of changes){const data=structuredClone(legacy);change(data);assert.equal(await isUntouchedLegacyDemo(data),false);}
});
