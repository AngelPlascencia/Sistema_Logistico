/* Run only against a disposable alfaro_test_* API, never the operational DB.
   Requires the test runner's Playwright installation, not a runtime dependency. */
const {chromium,request}=require('playwright'),assert=require('node:assert/strict');
const QA=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL||'http://localhost:8080';
assert.ok(QA&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Set a disposable API URL and alfaro_test_* database name');
(async()=>{
 const api=await request.newContext({baseURL:QA});let token='',checks=0;
 const ok=(test,label)=>{assert.ok(test,label);checks++};
 async function call(path,data,method='post'){const response=await api[method](path,{data,headers:token?{Authorization:'Bearer '+token}:{}});assert.ok(response.ok(),path+' '+response.status());return response.json()}
 token=(await call('/auth/login',{username:'QA_ADMIN',password:'AlfaroGuiTest2026'})).access_token;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-MX',timezoneId:'America/Mexico_City',reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route(UI+'/**',async route=>{const response=await route.fetch();await route.fulfill({response,...(route.request().resourceType()==='document'?{body:(await response.text()).replace('name="alfaro-api-base" content=""','name="alfaro-api-base" content="'+QA+'"')}: {})})});
 await context.route(QA+'/**',async route=>{if(route.request().method()==='OPTIONS')return route.fulfill({status:204});await route.fulfill({response:await route.fetch()})});
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(UI);await page.waitForFunction(()=>document.querySelector('#loginDialog').open);
 ok(await page.locator('#loginUser').inputValue()==='','empty login');ok(await page.locator('#loginUser').getAttribute('autocapitalize')===null,'no autocapitalize');
 await page.locator('#loginButton').focus();await page.keyboard.press('Tab');ok(await page.locator('#loginUser').evaluate(e=>e===document.activeElement),'focus trap forward');
 await page.keyboard.press('Shift+Tab');ok(await page.locator('#loginButton').evaluate(e=>e===document.activeElement),'focus trap backward');
 await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#loginDialog').open&&!document.querySelector('#loginButton').disabled);
 ok(await page.locator('#appShell').evaluate(e=>e.inert),'app remains locked after Escape');ok(await page.locator('#openLoginButton').evaluate(e=>e===document.activeElement),'Escape focus returns to trigger');await page.click('#openLoginButton');
 await page.fill('#loginUser','QA_ADMIN');await page.fill('#loginPass','wrong');await page.click('#loginButton');await page.waitForSelector('#loginDialog .toast-error');
 ok(await page.locator('#loginDialog').evaluate(e=>e.open),'bad login stays modal');await page.locator('[data-action="dismiss-toast"]').click();ok(await page.locator('.toast').count()===0,'toast dismiss');
 await page.fill('#loginPass','AlfaroGuiTest2026');await page.click('#loginButton');await page.waitForFunction(()=>!document.querySelector('#loginDialog').open&&!document.querySelector('#loginButton').disabled);
 let delayed=true;
 await context.route(QA+'/catalogos/productos?include_inactive=true',async route=>{if(delayed)await new Promise(resolve=>setTimeout(resolve,400));await route.fulfill({response:await route.fetch()})});
 await context.route(QA+'/usuarios',async route=>{if(route.request().method()==='GET'&&delayed)return route.fulfill({contentType:'application/json',body:'[]'});await route.fulfill({response:await route.fetch()})});
 await page.click('#nav-admin');await page.waitForSelector('#p-list .skeleton');ok(await page.locator('#w-list .skeleton').count()>0,'warehouse skeleton');ok(await page.locator('#o-list .skeleton').count()>0,'operation skeleton');ok(await page.locator('#u-list .skeleton').count()>0,'user skeleton');
 for(const id of ['p-list','w-list','o-list','u-list']){await page.click('[data-action="showAdminView"][data-view="'+({'p-list':'productos','w-list':'bodegas','o-list':'operaciones','u-list':'usuarios'}[id])+'"]');await page.waitForSelector('#'+id+' .empty-row');ok(await page.locator('#'+id).getAttribute('aria-busy')==='false',id+' empty state');}
 delayed=false;await context.unroute(QA+'/catalogos/productos?include_inactive=true');await context.unroute(QA+'/usuarios');
 await call('/catalogos/operaciones',{code:'QA-OP',buque_viaje:'QA',responsable:'QA_ADMIN'});
 for(const [code,type]of [['ALM-02','ALMACEN'],['BUQ-01','BUQUE']])await call('/catalogos/bodegas',{code,name:code,type});
 await call('/catalogos/productos',{code:'LENT',name_es:'LENTEJA',largo_m:1.1,ancho_m:1.2,alto_m:1.1});
 await page.reload();await page.waitForFunction(()=>!document.querySelector('#loginDialog').open&&!document.querySelector('#loginButton').disabled&&document.querySelector('#r-prod').options[0]?.value==='LENT');
 ok(await page.evaluate(()=>['login','logout','req','recepcion','carga','showTab','products','currentUser'].every(name=>!(name in window))),'no application globals');
 ok(await page.evaluate(()=>[...document.querySelectorAll('*')].every(e=>[...e.attributes].every(a=>!/^on/i.test(a.name)))),'no inline events');
 ok(await page.evaluate(()=>getComputedStyle(document.body).fontFamily.includes('Inter')),'Inter font');
 await page.fill('#r-pal','10');await page.fill('#r-pz','400');await page.fill('#r-mt','10');ok(await page.locator('#palletTotalVolume').innerText()==='14.52 m³','volume calculation');
 const [receipt]=await Promise.all([page.waitForResponse(r=>r.url()===QA+'/movimientos/recepcion'&&r.request().method()==='POST'),page.locator('#recepcion-panel button[type="submit"]').click()]);ok(receipt.ok(),'receipt');await page.waitForSelector('.toast-success');
 await page.click('#mode-carga');await page.fill('#c-pal','3');await page.fill('#c-pz','120');await page.fill('#c-mt','3');
 const [loadResponse]=await Promise.all([page.waitForResponse(r=>r.url()===QA+'/movimientos/carga-buque'&&r.request().method()==='POST'),page.locator('#carga-panel button[type="submit"]').click()]);ok(loadResponse.ok(),'load');const load=await loadResponse.json();
 ok(Number((await call('/movimientos/stock/disponible?producto=LENT&bodega=ALM-02',undefined,'get')).stock_palets)===7,'origin stock');
 await page.click('[data-action=showMovements][data-kind=carga]');await page.waitForSelector('[data-void="'+load.id+'"]');
 await page.locator('[data-void="'+load.id+'"]').click();await page.fill('#movement-delete-reason','QA módulos');await page.fill('#movement-delete-password','AlfaroGuiTest2026');const [voidResponse]=await Promise.all([page.waitForResponse(r=>r.url()===QA+'/movimientos/'+load.id&&r.request().method()==='DELETE'),page.click('#movement-delete-confirm')]);ok(voidResponse.ok(),'void');await page.click('[data-action=closeMovements]');
 ok(Number((await call('/movimientos/stock/disponible?producto=LENT&bodega=ALM-02',undefined,'get')).stock_palets)===10,'stock restored');
 await page.click('#nav-operacion');await page.click('#operationDimensionButton');await page.waitForFunction(()=>document.querySelector('#p-code').value==='LENT');
 await context.setOffline(true);await page.waitForSelector('#offlineBanner:not(.hidden)');ok(await page.locator('#recepcion-panel button[type="submit"]').isDisabled(),'movements blocked offline');ok(await page.locator('[data-action="editProduct"]').isEnabled(),'safe edits enabled offline');
 await page.fill('#p-largo','1.5');await page.click('[data-action="editProduct"]');await page.waitForSelector('#queuePanel:not(.hidden)');
 async function queue(){return page.evaluate(()=>new Promise((resolve,reject)=>{const r=indexedDB.open('alfaro-offline-edits',1);r.onsuccess=()=>{const q=r.result.transaction('requests').objectStore('requests').getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)};r.onerror=()=>reject(r.error)}))}
 const edits=await queue();ok(edits.length===1,'edit persisted in IndexedDB');ok(!JSON.stringify(edits).includes(token)&&!JSON.stringify(edits).includes('AlfaroGuiTest2026'),'no JWT or passwords in queue');
 await context.route(QA+'/catalogos/productos/LENT',async route=>{if(route.request().method()==='PUT')return route.fulfill({status:503,contentType:'application/json',body:'{"detail":"QA temporal"}'});await route.fulfill({response:await route.fetch()})});
 await context.setOffline(false);for(let retry=0;retry<100&&(await queue())[0]?.attempts<1;retry++)await page.waitForTimeout(100);
 ok((await queue())[0].attempts>=1,'503 retained with retry');await page.reload();await page.waitForSelector('#queuePanel:not(.hidden)');ok((await queue()).length===1,'queue survives reload');
 await context.unroute(QA+'/catalogos/productos/LENT');if(!await page.locator('#queuePanel').evaluate(e=>e.open))await page.locator('#queuePanel summary').click();await page.click('[data-action="retry-queue"]');await page.waitForSelector('#queuePanel.hidden',{state:'attached'});
 ok(Number((await call('/catalogos/productos',undefined,'get'))[0].largo_m)===1.5,'reconnected edit applied');ok((await queue()).length===0,'acknowledged edit removed');
 await page.click('#nav-operacion');await page.screenshot({path:'/tmp/alfaro-vite-operacion.png',fullPage:true});
 for(const width of [320,390,768,1024,1440]){
  await page.setViewportSize({width,height:900});for(const tab of ['operacion','movs','inventario','reportes','admin']){await page.click('#nav-'+tab);ok(await page.locator('#'+tab).isVisible(),tab+' '+width);ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout '+tab+' '+width)}
 }
 await page.click('#nav-admin');await page.waitForSelector('[data-record="product"]');await page.locator('[data-record="product"]').click();
 await context.setOffline(true);await page.fill('#p-largo','1.6');await page.click('[data-action="editProduct"]');await page.waitForSelector('#queuePanel:not(.hidden)');
 await context.route(QA+'/catalogos/productos/LENT',async route=>{if(route.request().method()==='PUT')return route.fulfill({status:403,contentType:'application/json',body:'{"detail":"QA sin permisos"}'});await route.fulfill({response:await route.fetch()})});
 await context.setOffline(false);await page.waitForFunction(()=>document.querySelector('#queueList').textContent.includes('QA sin permisos'));ok((await queue())[0].blocked===true,'4xx blocked without repeated writes');
 for(const role of ['SUPERVISOR','OPERADOR','CONSULTA'])await call('/usuarios',{username:'QA_'+role,password:'AlfaroGuiTest2026',role});
 await page.click('[data-action="logout"]');await page.fill('#loginUser','QA_CONSULTA');await page.fill('#loginPass','AlfaroGuiTest2026');await page.click('#loginButton');await page.waitForFunction(()=>!document.querySelector('#loginDialog').open&&!document.querySelector('#loginButton').disabled);
 ok(await page.locator('#queuePanel').evaluate(e=>e.classList.contains('hidden')),'queue isolated by owner');ok((await queue()).length===1,'other user did not delete pending edit');
 for(const role of ['SUPERVISOR','OPERADOR','CONSULTA']){
  await page.click('[data-action="logout"]');await page.fill('#loginUser','QA_'+role);await page.fill('#loginPass','AlfaroGuiTest2026');await page.click('#loginButton');await page.waitForFunction(()=>!document.querySelector('#loginDialog').open&&!document.querySelector('#loginButton').disabled);
  ok(await page.locator('#nav-admin').isVisible()===(role==='SUPERVISOR'),role+' permissions');await page.click('#nav-inventario');await page.waitForSelector('.inventory-table');ok(await page.locator('.inventory-table thead th').count()===9,role+' inventory');
 }
 await page.click('[data-action="logout"]');await page.fill('#loginUser','QA_ADMIN');await page.fill('#loginPass','AlfaroGuiTest2026');await page.click('#loginButton');await page.waitForSelector('#queuePanel:not(.hidden)');if(!await page.locator('#queuePanel').evaluate(e=>e.open))await page.locator('#queuePanel summary').click();await page.click('[data-action="discard-edit"]');await page.waitForSelector('#queuePanel.hidden',{state:'attached'});ok((await queue()).length===0,'blocked edit discarded');
 ok(errors.length===0,'no JS errors: '+errors.join(','));console.log('Browser: '+checks+' checks passed (dialog, delegation, skeletons, stock, roles, IndexedDB, retries, reload, owner isolation).');
 await browser.close();await api.dispose();
})().catch(error=>{console.error(error);process.exit(1)});
