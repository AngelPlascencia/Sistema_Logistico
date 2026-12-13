const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('../frontend/node_modules/typescript');
function setup(){
 const exports={},storage=new Map();let owner='API-A/ADMIN/epoch-1/role-A';
 class Select extends EventTarget{constructor(){super();this.options=[];this.value='';}replaceChildren(...options){this.options=options;this.value=options[0]?.value??'';}}
 const context={exports,require:()=>({offlineOwner:()=>owner}),Option:function(text,value){return {text,value};},localStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname,'../frontend/src/js/imports/context.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);
 return {api:exports,storage,context,Select,owner:value=>{owner=value;}};
}
const warehouses=[{code:'SHIP',type:'BUQUE',active:true},{code:'OFF',type:'ALMACEN',active:false},{code:'A',type:'ALMACEN',active:true},{code:'B',type:'ALMACEN',active:true}],operations=[{code:'CLOSED',estado:'CERRADA'},{code:'ACTIVE',estado:'ACTIVA'}];
test('import targets default to a warehouse and active operation instead of empty choices',()=>{
 const {api}=setup();assert.equal(api.importContextValue(warehouses,'warehouse',undefined),'A');assert.equal(api.importContextValue(operations,'operation',undefined),'ACTIVE');assert.equal(api.importContextValue([],'warehouse',undefined),'');assert.equal(api.importContextValue([{code:'C',estado:'CERRADA'}],'operation',undefined),'');
});
test('manual choices and assigned operation override defaults; stale choices recover safely',()=>{
 const {api}=setup();assert.equal(api.importContextValue(warehouses,'warehouse','B','A'),'B');assert.equal(api.importContextValue(warehouses,'warehouse','deleted'),'A');assert.equal(api.importContextValue(warehouses,'warehouse',''),'');assert.equal(api.importContextValue(operations,'operation','CLOSED','','ACTIVE'),'ACTIVE');assert.equal(api.importContextValue(operations,'operation','ACTIVE','','MISSING'),'');
});
test('only preferences persist, isolated by API, user, permissions and database generation',()=>{
 const c=setup(),select=new c.Select();c.api.fillImportContext(select,'warehouse',warehouses,item=>item.code);assert.equal(select.value,'A');
 select.value='B';select.dispatchEvent(new Event('change'));const fresh=new c.Select();c.api.fillImportContext(fresh,'warehouse',warehouses,item=>item.code);assert.equal(fresh.value,'B');
 for(const owner of ['API-B/ADMIN/epoch-1/role-A','API-A/OTHER/epoch-1/role-A','API-A/ADMIN/epoch-2/role-A','API-A/ADMIN/epoch-1/role-B']){c.owner(owner);c.api.fillImportContext(fresh,'warehouse',warehouses,item=>item.code);assert.equal(fresh.value,'A');}
 assert.ok([...c.storage.values()].every(raw=>Object.keys(JSON.parse(raw)).every(key=>['warehouse','operation','hours'].includes(key))));
});
test('explicit empty remains a choice and unavailable browser storage never blocks import',()=>{
 const c=setup(),select=new c.Select();c.api.fillImportContext(select,'warehouse',warehouses,item=>item.code);select.value='';select.dispatchEvent(new Event('change'));c.api.fillImportContext(select,'warehouse',warehouses,item=>item.code);assert.equal(select.value,'');
 c.context.localStorage.getItem=()=>{throw Error('Denied');};c.context.localStorage.setItem=()=>{throw Error('Denied');};c.api.fillImportContext(select,'warehouse',warehouses,item=>item.code);assert.equal(select.value,'A');
});
test('hour preferences restore only modes supported by the active import form',()=>{
 const c=setup(),select=new c.Select();select.options=[{value:'auto'},{value:'keep'},{value:'daytime12'}];c.api.restoreImportHours(select);assert.equal(select.value,'auto');select.value='daytime12';select.dispatchEvent(new Event('change'));c.api.restoreImportHours(select);assert.equal(select.value,'daytime12');select.options=[{value:'keep'}];c.api.restoreImportHours(select);assert.equal(select.value,'keep');
});
