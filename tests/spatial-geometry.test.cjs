const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const ts=require('../frontend/node_modules/typescript'),exportsObject={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname,'../frontend/src/js/spatial/geometry.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObject,crypto:webcrypto,structuredClone});
const {grid,pack,placementError,geometryError}=exportsObject;
const geometry=()=>({ancho_m:12,largo_m:15,margen_m:.5,separacion_m:.1,celda_ancho_m:1.2,celda_largo_m:1.2});
const pallet=()=>({id:'p',tipo:'PALET',movimiento_id:'MOV-QA',nombre:'Frijol',ancho_m:1.2,largo_m:1.2,alto_m:1,cantidad:1,fila:0,columna:0,x_m:0,y_m:0});
test('26 pallets use five columns and six rows without changing the original plan',()=>{
 const plan={geometria:geometry(),elementos:[]},result=pack(plan,pallet(),26,5,0,0);
 assert.equal(result.length,26);assert.equal(result.at(-1).fila,5);assert.equal(result.at(-1).columna,0);assert.equal(plan.elementos.length,0);assert.equal(new Set(result.map(i=>i.id)).size,26);
 assert.deepEqual(Array.from(grid(geometry())),[10,8]);
});
test('packing skips irregular obstacles and occupied cells and respects margins and gaps',()=>{
 const obstacle={...pallet(),id:'ob',tipo:'OBJETO',movimiento_id:null,ancho_m:2.5,largo_m:1.2,x_m:.5,y_m:.5};
 const plan={geometria:geometry(),elementos:[obstacle]},result=pack(plan,pallet(),3,5,0,0);
 assert.equal(result[0].columna,2);for(const i of result)assert.equal(placementError(i,{...plan,elementos:[obstacle,...result]}),null);
 assert.ok(placementError({...obstacle,x_m:0},plan));assert.ok(placementError({...obstacle,x_m:3.05}, {...plan,elementos:[{...pallet(),columna:2}]}));
});
test('custom cells, fractional pallets and a manual irregular arrangement remain valid',()=>{
 const plan={geometria:geometry(),elementos:[]},result=pack(plan,pallet(),2.5,3,2,1);
 assert.equal(result.length,3);assert.equal(result[2].cantidad,.5);assert.equal(result[0].fila,2);assert.equal(result[0].columna,1);
 assert.ok(placementError({...pallet(),ancho_m:1.3},plan));assert.ok(placementError({...pallet(),columna:100},plan));
 assert.ok(placementError({...pallet(),id:'other'}, {...plan,elementos:[pallet()]}));
});
test('capacity errors are atomic and unsafe or unbounded geometry is rejected',()=>{
 const plan={geometria:geometry(),elementos:[]};assert.throws(()=>pack(plan,pallet(),26,1,0,0),/espacio/);assert.equal(plan.elementos.length,0);
 for(const g of [{...geometry(),ancho_m:NaN},{...geometry(),ancho_m:1},{...geometry(),celda_largo_m:.001,celda_ancho_m:.001,separacion_m:0}])assert.ok(geometryError(g));
 assert.throws(()=>pack(plan,pallet(),1,9,0,0),/Revisa/);
});
