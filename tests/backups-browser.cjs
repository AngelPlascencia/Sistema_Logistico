/* Real disposable API: download, inspect, password confirmation, replace and re-login. */
const{chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''));
(async()=>{
 let token='';async function api(path,method='GET',body){const r=await fetch(API+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});assert.ok(r.ok,path+' '+r.status);return r.json();}
 token=(await api('/auth/login','POST',{username:'QA_GUI',password:'BasculaGuiTest2026'})).access_token;
 const stamp=Date.now(),product='BACKUP-UI-'+stamp,sentinel='AFTER-BACKUP-'+stamp;
 await api('/catalogos/productos','POST',{code:product,name_es:'Producto respaldado'});
 const reader='BACKUP-READER-'+stamp;await api('/usuarios','POST',{username:reader,password:'ReadOnlyBackup2026',role:'SUPERVISOR'});
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
 const c=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await c.route(UI+'/**',async route=>{const r=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response:r,body:(await r.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{response:r});});await c.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
 async function login(user='QA_GUI',password='BasculaGuiTest2026'){await p.goto(UI);await p.fill('#loginUser',user);await p.fill('#loginPass',password);await p.click('#loginButton');await p.waitForSelector('#loginDialog',{state:'hidden'});}
 async function admin(){await p.click('[data-action="spNavigation"]');await p.click('#nav-admin');}
 await login(reader,'ReadOnlyBackup2026');await admin();assert.equal(await p.locator('#admin-respaldos').isVisible(),false);await p.click('[data-action="logout"]');
 await login();await admin();await p.click('#admin-respaldos');
 const download=p.waitForEvent('download');await p.locator('#backupPanel [data-action="exportBackup"]').click();const exported=await download;assert.ok(exported.suggestedFilename().endsWith('.alfaro'));const path='/tmp/alfaro-browser-'+stamp+'.alfaro';await exported.saveAs(path);
 await p.waitForFunction(()=>!document.querySelector('#backupPanel input').disabled);
 await api('/catalogos/productos','POST',{code:sentinel,name_es:'Must disappear only after successful restore'});
 await p.setInputFiles('#backup-file',{name:'invalid.alfaro',mimeType:'application/octet-stream',buffer:Buffer.from('not a backup')});await p.waitForFunction(()=>/inválido|incompatible/.test(document.querySelector('#backup-status').textContent));assert.equal(await p.locator('#backupDialog').isVisible(),false);
 await p.setInputFiles('#backup-file',path);await p.waitForSelector('#backupDialog[open]');assert.match(await p.locator('#backup-summary').innerText(),/Usuarios|Productos/);assert.equal(await p.locator('#backup-restore').isDisabled(),true);
 const rescue=p.waitForEvent('download');await p.locator('#backupDialog [data-action="exportBackup"]').click();await rescue;await p.waitForFunction(()=>!document.querySelector('#backup-restore').disabled);
 await p.fill('#backup-password','wrong-password');await p.fill('#backup-confirmation','RESTAURAR');const refused=p.waitForResponse(r=>r.url().endsWith('/respaldos/restaurar'));await p.click('#backup-restore');assert.equal((await refused).status(),403);await p.waitForFunction(()=>!document.querySelector('#backup-cancel').disabled);assert.ok((await api('/catalogos/productos')).some(x=>x.code===sentinel));
 await p.route(API+'/administracion/respaldos/restaurar',route=>route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({detail:'Gateway failure'})}));
 await p.fill('#backup-password','BasculaGuiTest2026');await p.fill('#backup-confirmation','RESTAURAR');const unknown=p.waitForResponse(r=>r.url().endsWith('/respaldos/restaurar'));await p.click('#backup-restore');assert.equal((await unknown).status(),502);await p.waitForFunction(()=>document.querySelector('#backup-restore').disabled&&!document.querySelector('#backup-cancel').disabled);assert.match(await p.locator('#backup-dialog-status').innerText(),/confirmar el resultado/);await p.unroute(API+'/administracion/respaldos/restaurar');await p.click('#backup-cancel');
 await p.evaluate(()=>dispatchEvent(new Event('online')));await p.waitForFunction(()=>document.querySelector('#health').textContent==='Conectado a la PC');
 await p.setInputFiles('#backup-file',path);await p.waitForSelector('#backupDialog[open]');const rescueAgain=p.waitForEvent('download');await p.locator('#backupDialog [data-action="exportBackup"]').click();await rescueAgain;await p.waitForFunction(()=>!document.querySelector('#backup-restore').disabled);
 await p.fill('#backup-password','BasculaGuiTest2026');await p.fill('#backup-confirmation','RESTAURAR');
 for(const width of [320,768,1440]){await p.setViewportSize({width,height:1000});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+width);}
 await p.screenshot({path:'/tmp/alfaro-backup-dialog.png',fullPage:true});
 const success=p.waitForResponse(r=>r.url().endsWith('/respaldos/restaurar'));await p.click('#backup-restore');assert.equal((await success).status(),200);await p.waitForSelector('#loginDialog[open]');assert.equal(await p.inputValue('#backup-password'),'');
 const old=await fetch(API+'/auth/me',{headers:{Authorization:'Bearer '+token}});assert.equal(old.status,401);
 token=(await api('/auth/login','POST',{username:'QA_GUI',password:'BasculaGuiTest2026'})).access_token;
 const products=await api('/catalogos/productos');assert.ok(products.some(x=>x.code===product));assert.ok(!products.some(x=>x.code===sentinel));
 await login();const identity=await api('/auth/me');assert.notEqual(identity.database_epoch,'0');
 // Simulate an old offline edit from another device. Re-login after replacement
 // must never replay it into the new database, even for the same username.
 let replays=0;p.on('request',r=>{if(r.method()==='PUT'&&r.url().includes('NEVER-REPLAY'))replays++;});
 await p.evaluate(({API,epoch})=>new Promise((resolve,reject)=>{const open=indexedDB.open('alfaro-offline-edits',1);open.onupgradeneeded=()=>open.result.createObjectStore('requests',{keyPath:'id'});open.onsuccess=()=>{const db=open.result,tx=db.transaction('requests','readwrite');tx.objectStore('requests').put({id:'stale',owner:API+'|QA_GUI',path:'/catalogos/productos/NEVER-REPLAY',body:'{}',created:Date.now(),attempts:0,nextAttempt:0});tx.objectStore('requests').put({id:'collision',databaseEpoch:'0',owner:API+'|QA_GUI|'+epoch,path:'/catalogos/productos/NEVER-REPLAY',body:'{}',created:Date.now(),attempts:0,nextAttempt:0});tx.oncomplete=()=>{db.close();resolve()};tx.onerror=reject;};}),{API,epoch:identity.database_epoch});
 const healthCheck=p.waitForResponse(r=>r.url().endsWith('/health'));await p.evaluate(()=>dispatchEvent(new Event('online')));await healthCheck;assert.equal(replays,0);
 await admin();await p.click('#admin-respaldos');await p.emulateMedia({reducedMotion:'reduce'});assert.equal(await p.locator('.tab.show').evaluate(e=>getComputedStyle(e).animationName),'none');await p.setViewportSize({width:390,height:844});await p.screenshot({path:'/tmp/alfaro-backup-mobile.png',fullPage:true});
 await p.emulateMedia({reducedMotion:'no-preference'});assert.equal(await p.locator('.tab.show').evaluate(e=>getComputedStyle(e).animationName),'content-enter');
 assert.deepEqual(errors,[]);fs.unlinkSync(path);console.log('Backups UI: ADMIN-only, export, invalid file, inspect, rescue download, wrong password, real restore, epoch logout, stale queue isolation, reduced motion and responsive passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
