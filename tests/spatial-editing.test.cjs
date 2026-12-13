const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const ts=require('../frontend/node_modules/typescript'),modules=new Map();
function load(name){if(modules.has(name))return modules.get(name);const exports={};modules.set(name,exports);vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../frontend/src/js/spatial/'+name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>load(id.replace('./','')),crypto:webcrypto,structuredClone});return exports;}
const {fillCells,rectangleCells,cellLine,translateSelection,assignmentError}=load('geometry'),{readPlanFile}=load('files');
const plan=()=>({geometria:{ancho_m:12,largo_m:15,margen_m:.5,separacion_m:.1,celda_ancho_m:1.2,celda_largo_m:1.2},elementos:[]});
const pallet=(id='a',row=0,col=0)=>({id,tipo:'PALET',movimiento_id:'MOV-A',nombre:'Frijol',ancho_m:1.2,largo_m:1.2,alto_m:1,cantidad:1,fila:row,columna:col,x_m:0,y_m:0});
test('strokes cover fast pointer jumps; rectangle works in both directions and fractional fill conserves quantity',()=>{
 assert.equal(cellLine({row:0,col:0},{row:0,col:5}).length,6);
 const cells=rectangleCells({row:1,col:2},{row:0,col:0});assert.equal(cells.length,6);
 const original=plan(),filled=fillCells(original,pallet(),cells,2.5,2.5);assert.equal(original.elementos.length,0);assert.equal(filled.added.length,3);assert.equal(filled.added[2].cantidad,.5);assert.equal(filled.remaining,0);
});
test('rectangle fill never leaves partial additions after stock or obstacle failures and never overwrites occupied cells',()=>{
 const original=plan(),cells=rectangleCells({row:0,col:0},{row:1,col:1});assert.throws(()=>fillCells(original,pallet(),cells,4,3),/stock/);assert.equal(original.elementos.length,0);
 original.elementos=[{...pallet('obstacle'),tipo:'OBJETO',movimiento_id:null,x_m:.5,y_m:1.8}];assert.throws(()=>fillCells(original,pallet(),cells,4,4),/ocupada/);assert.equal(original.elementos.length,1);
 const occupied=plan();occupied.elementos=[pallet()];assert.equal(fillCells(occupied,pallet(),[{row:0,col:0}],1,0).added.length,0);
});
test('group moves validate the whole destination instead of colliding with the old group; rejected moves do not mutate',()=>{
 const original=plan();original.elementos=[pallet('a',0,0),pallet('b',0,1),pallet('block',2,1)];
 const moved=translateSelection(original,new Set(['a','b']),0,1);assert.equal(moved.elementos[0].columna,1);assert.equal(moved.elementos[1].columna,2);assert.equal(original.elementos[0].columna,0);
 assert.throws(()=>translateSelection(original,new Set(['a','b']),2,0),/ocupada/);
 assert.throws(()=>translateSelection(original,new Set(['a']),0,-1),/celda/);
 assert.equal(original.elementos[0].fila,0);
});
test('mixed pallet/special-object groups preserve relative offsets and source quantities',()=>{
 const original=plan();original.elementos=[pallet(),{...pallet('object'),tipo:'ESPECIAL',x_m:5,y_m:5,cantidad:.5}];
 const moved=translateSelection(original,new Set(['a','object']),1,1);assert.equal(moved.elementos[1].x_m,6.3);assert.equal(moved.elementos[1].y_m,6.3);assert.equal(moved.elementos[1].cantidad,.5);
});
test('assignment checks both receipt limit and shared product stock, including fractions and cancelled sources',()=>{
 const p=plan();p.elementos=[pallet(),{...pallet('b',0,1),movimiento_id:'MOV-B'}];
 const entries=[{id:'MOV-A',producto:'P',mixto:'',palets:1},{id:'MOV-B',producto:'P',mixto:'',palets:1}],stock=[{producto:'P',mixto:'',stock_palets:1}];
 assert.match(assignmentError(p,entries,stock),/stock/);assert.equal(assignmentError(p,entries,[{...stock[0],stock_palets:2}]),null);
 assert.match(assignmentError(p,[entries[0]],stock),/inexistente/);p.elementos[0].cantidad=.5;p.elementos[1].cantidad=.5;assert.equal(assignmentError(p,entries,stock),null);
});
test('JSON import accepts only versioned same-location plans with unique ids, finite geometry and validated positions',()=>{
 const p=plan();p.elementos=[pallet()];const file={formato:'alfaro-croquis',version:1,ubicacion:'BODEGA-QA',data:p};const text=JSON.stringify(file);
 assert.equal(readPlanFile(text,'BODEGA-QA').elementos[0].movimiento_id,'MOV-A');assert.throws(()=>readPlanFile(text,'OTRA'),/misma ubicación/);
 for(const change of [f=>f.version=2,f=>f.data.elementos.push(pallet()),f=>f.data.elementos[0].x_m='0',f=>f.data.elementos[0].fila=999,f=>f.data.geometria.margen_m=-1,f=>f.data.elementos[0].movimiento_id=null,f=>f.data.elementos[0].extra='x']){const copy=JSON.parse(text);change(copy);assert.throws(()=>readPlanFile(JSON.stringify(copy),'BODEGA-QA'));}
 assert.throws(()=>readPlanFile('bad json','BODEGA-QA'),/JSON válido/);assert.throws(()=>readPlanFile(' '.repeat(2_000_001),'BODEGA-QA'),/2 MB/);
});

test('import preserves optional pallet colors and accepts earlier plans, rejecting CSS or markup',()=>{
 const p=plan();p.elementos=[{...pallet(),color:'#C04759'}];
 const file=()=>JSON.stringify({formato:'alfaro-croquis',version:1,ubicacion:'ALM',data:p});
 assert.equal(readPlanFile(file(),'ALM').elementos[0].color,'#C04759');
 p.elementos[0].color='url(javascript:x)';assert.throws(()=>readPlanFile(file(),'ALM'),/inválidos/);
 delete p.elementos[0].color;assert.equal(readPlanFile(file(),'ALM').elementos.length,1);
});

test('product drawing spans historical receipts atomically and retains palette metadata',()=>{
 const {fillFromEntries}=load('geometry'),p=plan();p.colores={'["PRD",""]':'#123456'};
 const first={...pallet('first'),movimiento_id:'MOV-A'},second={...pallet('second'),movimiento_id:'MOV-B'};
 const result=fillFromEntries(p,[{item:first,available:2},{item:second,available:3}],rectangleCells({row:0,col:0},{row:0,col:4}),5);
 assert.equal(result.added.length,5);assert.equal(result.added.filter(i=>i.movimiento_id==='MOV-A').length,2);assert.equal(result.added.filter(i=>i.movimiento_id==='MOV-B').length,3);
 assert.equal(result.plan.colores['["PRD",""]'],'#123456');assert.equal(p.elementos.length,0);
 assert.throws(()=>fillFromEntries(p,[{item:first,available:2}],rectangleCells({row:0,col:0},{row:0,col:4}),5),/stock/);assert.equal(p.elementos.length,0);
 const moved=translateSelection(result.plan,new Set([result.added[0].id]),1,0);assert.equal(moved.colores['["PRD",""]'],'#123456');
 const file=JSON.stringify({formato:'alfaro-croquis',version:1,ubicacion:'ALM',data:moved});assert.equal(readPlanFile(file,'ALM').colores['["PRD",""]'],'#123456');
 const invalid=JSON.parse(file);invalid.data.colores={'x':'url(javascript:x)'};assert.throws(()=>readPlanFile(JSON.stringify(invalid),'ALM'),/paleta/);
});

test('partial pallets from separate receipts need separate cells and cannot silently lose assigned quantity',()=>{
 const {fillFromEntries}=load('geometry'),p=plan(),candidates=[{item:pallet('a'),available:.5},{item:{...pallet('b'),movimiento_id:'MOV-B'},available:.5}];
 assert.throws(()=>fillFromEntries(p,candidates,[{row:0,col:0}],1),/parciales/);assert.equal(p.elementos.length,0);
 const filled=fillFromEntries(p,candidates,[{row:0,col:0},{row:0,col:1}],1);assert.equal(filled.added.length,2);assert.equal(filled.added.reduce((sum,i)=>sum+i.cantidad,0),1);assert.equal(filled.remaining,0);
});
