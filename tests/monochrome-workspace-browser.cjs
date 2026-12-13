/* Real services only: shared menu, migrated documents and server palette across roles. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''));
(async()=>{
 let token='';async function call(path,method='GET',body){const r=await fetch(API+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});assert.ok(r.ok,path+' '+r.status+' '+(!r.ok?await r.text():''));return r.headers.get('content-type')?.includes('json')?r.json():r.arrayBuffer();}
 token=(await call('/auth/login','POST',{username:'QA_GUI',password:'BasculaGuiTest2026'})).access_token;
 await call('/configuracion/apariencia','PUT',{fondo:'#ffffff',tinta:'#111111'});
 const stamp=Date.now(),password='MonochromeBrowser2026',op='MONO-OP-'+stamp,warehouse='MONO-W-'+stamp,product='MONO-P-'+stamp;
 await call('/catalogos/operaciones','POST',{code:op,buque_viaje:'Viaje de prueba',responsable:'QA_GUI'});
 await call('/catalogos/bodegas','POST',{code:warehouse,name:'Bodega principal',type:'ALMACEN'});
 await call('/catalogos/bodegas','POST',{code:'MONO-S-'+stamp,name:'Buque',type:'BUQUE'});
 await call('/catalogos/productos','POST',{code:product,name_es:'Frijol',largo_m:1.2,ancho_m:1.1,alto_m:1.4});
 await call('/movimientos/recepcion','POST',{folio_operacion:op,folio_producto:product,bodega_destino_id:warehouse,palets:10,piezas:400,peso_mt:10,responsable:'QA_GUI'});
 const users=[];
 for(const [role,simple]of [['ADMIN',false],['SUPERVISOR',false],['OPERADOR',false],['CONSULTA',false],['OPERADOR',true]]){
 const username='MONO-'+role+(simple?'-S':'')+'-'+stamp;users.push({username,role,simple});
 await call('/usuarios','POST',{username,password,role,...(simple?{simplified:true,operation_code:op,permissions:['recepcion','bascula','carga']}:{})});}
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route(UI+'/**',async route=>{const r=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response:r,body:(await r.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{response:r});});
 await context.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
 async function navigate(tab){await page.click('[data-action="spNavigation"]');await page.click('#nav-'+tab);await page.waitForSelector('#'+tab+'.show');assert.equal(await page.locator('.sidebar').isVisible(),false);}
 async function login(user){await page.goto(UI);await page.fill('#loginUser',user.username);await page.fill('#loginPass',password);await page.click('#loginButton');await page.waitForSelector('#loginDialog',{state:'hidden'});await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--palette-background')!=='');}
 for(const user of users){
 await login(user);assert.equal(await page.locator('.sidebar').isVisible(),false);
 await page.click('[data-action="spNavigation"]');
 const items=await page.locator('.main-nav button:visible').allTextContents();assert.ok(!items.some(x=>x==='Reportes'));
 assert.equal(items.length,user.simple?2:user.role==='ADMIN'||user.role==='SUPERVISOR'?5:user.role==='CONSULTA'?3:4);
 await page.keyboard.press('Escape');assert.equal(await page.locator('.sidebar').isVisible(),false);assert.equal(await page.locator('[data-action="spNavigation"]').evaluate(e=>e===document.activeElement),true);
 await page.click('[data-action="spNavigation"]');await page.locator('.spatial-nav-backdrop').click({position:{x:300,y:150}});assert.equal(await page.locator('.sidebar').isVisible(),false);
 if(user.role==='ADMIN'){
 await navigate('admin');await page.click('#admin-apariencia');
 await page.locator('#appearance-background').fill('#f4f4f4');await page.locator('#appearance-ink').fill('#222222');
 assert.equal(await page.locator('.topbar').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(244, 244, 244)');
 await page.click('[data-action="cancelAppearance"]');assert.equal(await page.inputValue('#appearance-background'),'#ffffff');
 await page.locator('#appearance-background').fill('#f4f4f4');await page.locator('#appearance-ink').fill('#222222');
 const saved=page.waitForResponse(r=>r.url().endsWith('/configuracion/apariencia')&&r.request().method()==='PUT');await page.locator('#appearanceForm [type="submit"]').click();assert.equal((await saved).status(),200);
 await page.reload();await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--palette-ink')==='#222222');
 await navigate('inventario');await page.locator('#reportes>summary').click();await page.selectOption('#rep-op',op);
 for(const [action,endpoint]of [['[data-report="movimientos/pdf"]','/reportes/movimientos/pdf'],['#manifestButton','/reportes/carga-buque/pdf'],['[data-report="inventario/pdf"]','/reportes/inventario/pdf']]){
 const response=page.waitForResponse(r=>r.url().includes(endpoint)&&r.status()===200);await page.click(action);await response;await page.waitForSelector('#reportsDocumentViewer iframe');}
 const download=page.waitForEvent('download');await page.click('[data-report="movimientos/excel"]');assert.ok((await download).suggestedFilename().endsWith('.xlsx'));
 for(const tab of ['bascula','operacion','inventario','croquis','admin']){
 await navigate(tab);assert.equal(await page.locator('.topbar').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(244, 244, 244)');
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+tab+' '+width);}
 await page.screenshot({path:'/tmp/alfaro-mono-'+tab+'.png',fullPage:true});}
 await page.click('#admin-apariencia');await page.screenshot({path:'/tmp/alfaro-mono-appearance.png',fullPage:true});
 }else{
 assert.equal(await page.locator('#admin-apariencia').isVisible(),false);
 assert.equal(await page.locator('.topbar').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(244, 244, 244)');
 if(user.simple){await navigate('operacion');await navigate('bascula');assert.equal(await page.locator('#wb-new').isVisible(),true);}
 else{await navigate('inventario');await page.locator('#reportes>summary').click();assert.equal(await page.locator('#manifestButton').isVisible(),true);}
 }
 await page.click('[data-action="logout"]');
 }
 assert.deepEqual(errors,[]);console.log('Monochrome: all roles, global menu/ESC/outside click, migrated PDF/XLSX/manifest, shared palette persistence, preview/cancel and 320/768/1440 passed.');
 }finally{await browser.close();await call('/configuracion/apariencia','PUT',{fondo:'#ffffff',tinta:'#111111'});}
})().catch(e=>{console.error(e);process.exitCode=1;});
