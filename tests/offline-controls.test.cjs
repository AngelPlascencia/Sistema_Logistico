const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('../frontend/node_modules/typescript');
function setup(file,{secure=true,workerReady,request}={}){
 const elements=new Map(),timers=new Map(),toasts=[];let nextTimer=0,available=true,calls=0;
 const el=id=>{if(!elements.has(id))elements.set(id,{textContent:'',disabled:false,attrs:new Map(),classList:{toggle(){}},setAttribute(k,v){this.attrs.set(k,v)},removeAttribute(k){this.attrs.delete(k)}});return elements.get(id)};
 class Channel {constructor(){this.port1={onmessage:null,close(){}};this.port2={receiver:this.port1};}}
 const worker={postMessage(_,ports){queueMicrotask(()=>{ports[0].receiver.onmessage({data:{done:1,total:2}});ports[0].receiver.onmessage({data:{ready:true}});});}};
 const exports={},context={exports,console,Error,Promise,MessageChannel:Channel,isSecureContext:secure,navigator:{serviceWorker:{ready:workerReady??Promise.resolve({active:worker})},storage:{}},document:{querySelectorAll:()=>[]},setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,ms});return id},clearTimeout:id=>timers.delete(id),require:name=>name.includes('ui/dom')?{el}:name.includes('ui/toast')?{toast:(...args)=>toasts.push(args)}:name.includes('api/client')?{req:async()=>{calls++;return request?request():{status:'ok'}},serverAvailable:()=>available,setServerAvailable:v=>available=v}:name.includes('reports')?{updateManifestButton(){}}:{} };
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../frontend/src/js/',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);
 return {api:exports,el,toasts,timers,calls:()=>calls,available:()=>available};
}
test('offline preparation responds immediately and repeated clicks still explain readiness',async()=>{
 const c=setup('offline/ui.ts');const pending=c.api.prepareOffline();
 assert.match(c.el('offline-ready-status').textContent,/activando/);assert.equal(c.el('offline-prepare').disabled,true);
 await pending;assert.match(c.el('offline-ready-status').textContent,/preparados/);assert.equal(c.el('offline-prepare').disabled,false);assert.equal(c.timers.size,0);
 c.el('offline-ready-status').textContent='';await c.api.prepareOffline();assert.match(c.el('offline-ready-status').textContent,/ya tiene/);
});
test('insecure PC address explains localhost or HTTPS in the panel',async()=>{
 const c=setup('offline/ui.ts',{secure:false});await c.api.prepareOffline();assert.match(c.el('offline-ready-status').textContent,/localhost.*HTTPS/);assert.equal(c.toasts.length,1);
});
test('missing service-worker activation finishes visibly and re-enables retry',async()=>{
 const c=setup('offline/ui.ts',{workerReady:new Promise(()=>{})});const pending=c.api.prepareOffline();
 const [id,timer]=[...c.timers].find(([,t])=>t.ms===12000);c.timers.delete(id);timer.fn();await pending;
 assert.match(c.el('offline-ready-status').textContent,/Recarga la PWA/);assert.equal(c.el('offline-prepare').disabled,false);
});
test('manual connection check shows progress, shares a background check, and shows success',async()=>{
 let finish;const c=setup('controllers/connection.ts',{request:()=>new Promise(r=>finish=r)});
 const background=c.api.health(),manual=c.api.checkConnection();assert.match(c.el('offline-connection-status').textContent,/Comprobando/);assert.equal(c.el('offline-check').disabled,true);assert.equal(c.calls(),1);
 finish({status:'ok'});await Promise.all([background,manual]);assert.match(c.el('offline-connection-status').textContent,/API responde/);assert.equal(c.el('offline-check').disabled,false);
});
test('failed or invalid health response explains the failure and keeps retry available',async()=>{
 for(const request of [()=>Promise.reject(new Error('network')),()=>({status:'unexpected'})]){
  const c=setup('controllers/connection.ts',{request});await c.api.checkConnection();assert.match(c.el('offline-connection-status').textContent,/No se pudo conectar/);assert.equal(c.available(),false);assert.equal(c.el('offline-check').disabled,false);
 }
});
