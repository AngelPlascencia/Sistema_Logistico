/* Real API + disposable PostgreSQL only. Does not modify an operator's database. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Set disposable API/UI/database URLs');
(async()=>{
 const login=await fetch(API+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'QA_GUI',password:'BasculaGuiTest2026'})});assert.equal(login.status,200);
 const token=(await login.json()).access_token;
 async function api(path,method='GET',body){const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const data=await r.json();assert.ok(r.ok,JSON.stringify(data));return data;}
 const suffix=Date.now(),warehouse='QA-SP-'+suffix,vessel='QA-VES-'+suffix,product='QA-P-'+suffix,operation='QA-OP-'+suffix;
 await api('/catalogos/operaciones','POST',{code:operation,buque_viaje:'QA Vessel',responsable:'QA_GUI'});
 for(const [code,type]of [[warehouse,'ALMACEN'],[vessel,'BUQUE']])await api('/catalogos/bodegas','POST',{code,name:type==='ALMACEN'?'Bodega de prueba':'Bodega del buque',type});
 await api('/catalogos/productos','POST',{code:product,name_es:'Frijol de prueba',largo_m:1.2,ancho_m:1.2,alto_m:1});
 const movement=await api('/movimientos/recepcion','POST',{folio_operacion:operation,folio_producto:product,bodega_destino_id:warehouse,palets:26,piezas:1040,peso_mt:26,responsable:'QA_GUI'});
 const reader='QA-READ-'+suffix,password='ReadOnlySpatial2026';await api('/usuarios','POST',{username:reader,password,role:'CONSULTA'});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1100},locale:'es-MX',serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route(UI+'/**',async route=>{const response=await route.fetch();if(route.request().resourceType()==='document')return route.fulfill({response,body:(await response.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)});await route.fulfill({response});});
  await context.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
  await page.goto(UI);await page.fill('#loginUser','QA_GUI');await page.fill('#loginPass','BasculaGuiTest2026');await page.click('#loginButton');await page.waitForSelector('#loginDialog',{state:'hidden'});await page.waitForFunction(()=>document.querySelector('#r-prod').options.length>0);
  await page.click('#nav-croquis');await page.selectOption('#sp-location',warehouse);await page.waitForSelector('#sp-content:not([hidden])');
  await page.fill('#sp-ancho_m','12');await page.fill('#sp-largo_m','15');await page.locator('#sp-geometry button').click();await page.waitForSelector('#sp-canvas:not([hidden])');
  await page.selectOption('#sp-source',movement.id);await page.fill('#sp-quantity','26');await page.locator('#sp-batch button').click();assert.equal(await page.locator('#sp-canvas [data-sp-item]').count(),26);assert.equal(await page.locator('#sp-canvas [aria-label*="fila 6, columna 1"]').count(),1);
  const fixedPositions=await page.locator('#sp-canvas [data-sp-item]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('transform')));
  assert.match(await page.locator('#sp-products').innerText(),/26 ubicados de 26 palets/);
  await page.click('[data-action="spTool"][data-tool="objects"]');
  assert.equal(await page.locator('#sp-batch').isVisible(),false);
  assert.equal(await page.locator('[data-tool="objects"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#sp-canvas .sp-selected').count(),26);
  for(const [id,value]of [['name','Equipo de prueba'],['width','2'],['length','1'],['x','8'],['y','10']])await page.fill('#sp-object-'+id,value);
  await page.locator('#sp-object button').click();assert.equal(await page.locator('#sp-canvas [data-sp-object]').count(),1);
  await page.locator('#sp-canvas [data-sp-object]').scrollIntoViewIfNeeded();
  const coordinates=await page.locator('#sp-canvas').evaluate(canvas=>{const m=canvas.getScreenCTM();const point=(x,y)=>{const p=canvas.createSVGPoint();p.x=x;p.y=y;const s=p.matrixTransform(m);return{x:s.x,y:s.y};};return {start:point(9,10.5),end:point(9.5,11.5)};});
  await page.mouse.move(coordinates.start.x,coordinates.start.y);await page.mouse.down();await page.mouse.move(coordinates.end.x,coordinates.end.y,{steps:8});await page.mouse.up();
  assert.equal(await page.inputValue('#sp-selected-x'),'8.5');assert.equal(await page.inputValue('#sp-selected-y'),'11');
  assert.deepEqual(await page.locator('#sp-canvas [data-sp-item]:not([data-sp-object])').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('transform'))),fixedPositions);
  await page.click('[data-action="spRotate"]');await page.fill('#sp-selected-width','1.1');await page.click('[data-action="spMove"]');
  assert.equal(await page.inputValue('#sp-selected-width'),'1.1');
  const saved=page.waitForResponse(r=>r.url()===API+'/croquis/'+warehouse&&r.request().method()==='PUT');await page.click('#sp-save');assert.equal((await saved).status(),200);await page.waitForFunction(()=>document.querySelector('#sp-status').textContent.startsWith('Revisión 1'));
  await page.reload();await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-croquis');await page.selectOption('#sp-location',warehouse);await page.waitForSelector('#sp-canvas [data-sp-object]');
  assert.equal(await page.locator('#sp-canvas [data-sp-item]').count(),27);
  assert.equal((await api('/croquis/'+warehouse)).data.elementos.find(i=>i.tipo==='OBJETO').x_m,8.5);assert.equal((await api('/croquis/'+warehouse)).data.elementos.find(i=>i.tipo==='OBJETO').ancho_m,1.1);
  assert.equal(Number((await api('/movimientos/stock/disponible?producto='+product+'&bodega='+warehouse)).stock_palets),26);
  await api('/movimientos/carga-buque','POST',{folio_operacion:operation,folio_producto:product,bodega_origen_id:warehouse,bodega_destino_id:vessel,palets:6,piezas:240,peso_mt:6,responsable:'QA_GUI'});
  await page.click('[data-action="spReload"]');await page.waitForSelector('#sp-alert:not([hidden])');assert.match(await page.locator('#sp-alert').innerText(),/6 palets por retirar/);assert.equal(await page.locator('#sp-canvas [data-sp-item]').count(),27);
  for(let i=0;i<6;i++)await page.locator('#sp-canvas [data-sp-item]:not([data-sp-object])').nth(i).click();
  await page.click('[data-action="spRemove"]');assert.equal(await page.locator('#sp-canvas [data-sp-item]:not([data-sp-object])').count(),20);
  assert.match(await page.locator('#sp-products').innerText(),/20 ubicados de 20 palets/);
  await page.click('[data-action="spTool"][data-tool="pallets"]');
  await page.locator('#sp-canvas [data-sp-item]:not([data-sp-object])').first().click();await page.click('[data-action="spRemove"]');
  await page.selectOption('#sp-source',movement.id);await page.fill('#sp-quantity','1');await page.selectOption('#sp-mode','cell');await page.locator('#sp-canvas [data-row="8"][data-col="0"]').click();assert.equal(await page.locator('#sp-canvas [aria-label*="fila 9, columna 1"]').count(),1);
  await page.locator('#sp-canvas [data-sp-item]:not([data-sp-object])').first().click();await page.click('[data-action="spRemove"]');
  await page.click('[data-action="spTool"][data-tool="objects"]');
  await page.selectOption('#sp-object-source',movement.id);
  for(const [id,value]of [['quantity','1'],['width','2'],['length','2'],['x','8'],['y','3']])await page.fill('#sp-object-'+id,value);
  await page.locator('#sp-object button').click();assert.equal(await page.locator('#sp-canvas [data-sp-object]').count(),2);
  const reconciled=page.waitForResponse(r=>r.url()===API+'/croquis/'+warehouse&&r.request().method()==='PUT');await page.click('#sp-save');assert.equal((await reconciled).status(),200);
  assert.equal((await api('/croquis/'+warehouse)).stock[0].stock_palets,20);
  for(const width of [320,390,768,1024,1200,1440]){await page.setViewportSize({width,height:1100});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No page overflow '+width);}
  await page.screenshot({path:'/tmp/alfaro-spatial-desktop.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'/tmp/alfaro-spatial-mobile.png',fullPage:true});await page.setViewportSize({width:1440,height:1100});
  await page.click('[data-action="spTool"][data-tool="pallets"]');
  await page.selectOption('#sp-mode','auto');await page.locator('#sp-canvas [data-sp-item]:not([data-sp-object])').first().click();await page.click('[data-action="spRemove"]');await page.selectOption('#sp-location',vessel);await page.waitForSelector('#sp-discard-dialog[open]');await page.click('[data-action="spCancelDiscard"]');assert.equal(await page.inputValue('#sp-location'),warehouse);assert.equal(await page.locator('#sp-canvas [data-sp-item]:not([data-sp-object])').count(),18);
  await page.selectOption('#sp-location',vessel);await page.click('[data-action="spDiscard"]');await page.waitForFunction(()=>document.querySelector('#sp-status').textContent==='Sin croquis guardado');assert.equal(await page.locator('#sp-canvas [data-sp-item]').count(),0);assert.match(await page.locator('#sp-metrics').innerText(),/6 palets/);
  await page.click('[data-action="logout"]');assert.equal(await page.locator('#sp-canvas [data-sp-item]').count(),0);assert.equal(await page.locator('#sp-stock').innerText(),'');
  await page.fill('#loginUser',reader);await page.fill('#loginPass',password);await page.click('#loginButton');await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-croquis');await page.selectOption('#sp-location',warehouse);await page.waitForSelector('#sp-canvas [data-sp-item]');assert.equal(await page.locator('#sp-geometry').isVisible(),false);assert.equal(await page.locator('#sp-save').isDisabled(),true);
  assert.deepEqual(errors,[]);console.log('Spatial browser: 26 pallets / five columns, custom-object drag and rotation, stable automatic positions, save/reload, explicit removal after exit, manual cells, dashboard, ship stock, unsaved edits, read-only role, responsive layout and logout passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
