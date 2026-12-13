/* Run against disposable alfaro_test_* PostgreSQL/API only. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Set disposable API/UI/database URLs');
(async()=>{
 const auth=await fetch(API+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'QA_GUI',password:'BasculaGuiTest2026'})});assert.equal(auth.status,200);const token=(await auth.json()).access_token;
 async function api(path,method='GET',body){const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const data=await r.json();assert.ok(r.ok,JSON.stringify(data));return data;}
 const suffix=Date.now(),warehouse='QA-DRAW-'+suffix,operation='QA-DRAW-OP-'+suffix,beans='QA-BEANS-'+suffix,corn='QA-CORN-'+suffix;
 await api('/catalogos/operaciones','POST',{code:operation,buque_viaje:'Prueba de herramientas',responsable:'QA_GUI'});
 await api('/catalogos/bodegas','POST',{code:warehouse,name:'Bodega de herramientas',type:'ALMACEN'});
 for(const [code,name_es]of [[beans,'Frijol dinámico'],[corn,'Maíz dinámico']])await api('/catalogos/productos','POST',{code,name_es,largo_m:1.2,ancho_m:1.2,alto_m:1});
 const entries=[];for(const [product,palets]of [[beans,36],[corn,4]])entries.push(await api('/movimientos/recepcion','POST',{folio_operacion:operation,folio_producto:product,bodega_destino_id:warehouse,palets,piezas:palets*40,peso_mt:palets,responsable:'QA_GUI'}));
 const reader='QA-DRAW-READ-'+suffix;await api('/usuarios','POST',{username:reader,password:'SpatialReader2026',role:'CONSULTA'});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 async function context(options={}){
  const c=await browser.newContext({viewport:{width:1440,height:1200},locale:'es-MX',serviceWorkers:'block',...options});
  await c.route(UI+'/**',async route=>{const response=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response,body:(await response.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{response});});
  await c.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));return c;
 }
 const errors=[];
 try{
  const c=await context(),page=await c.newPage();page.on('pageerror',e=>errors.push(e.message));
  async function navigate(p,id){if(!await p.locator('.sidebar').isVisible())await p.click('[data-action="spNavigation"]');await p.click('#nav-'+id);}
  async function login(p,user='QA_GUI',password='BasculaGuiTest2026'){await p.goto(UI);await p.fill('#loginUser',user);await p.fill('#loginPass',password);await p.click('#loginButton');await p.waitForSelector('#loginDialog',{state:'hidden'});await p.waitForFunction(()=>document.querySelector('#r-prod').options.length>0);await navigate(p,'croquis');await p.selectOption('#sp-location',warehouse);await p.waitForSelector('#sp-content:not([hidden])');}
  await login(page);
  for(const id of ['sp-ancho_m','sp-largo_m'])await page.fill('#'+id,'12');await page.locator('#sp-geometry button').click();
  async function tool(name,p=page){if(['pallets','objects'].includes(name))await p.locator('.spatial-advanced').evaluate(e=>e.open=true);await p.click(`[data-action="spTool"][data-tool="${name}"]`);}
  async function count(n,p=page){await p.waitForFunction(expected=>document.querySelectorAll('#sp-canvas [data-sp-item]').length===expected,n,{timeout:5000});assert.equal(await p.locator('#sp-canvas [data-sp-item]').count(),n);}
  async function cells(p,a,b){
   // Keep the first grid row below sticky headers when the inspector grows.
   await p.evaluate(()=>scrollTo(0,0));await p.locator('#sp-canvas').scrollIntoViewIfNeeded();
   return p.locator('#sp-canvas').evaluate((canvas,{a,b})=>{const m=canvas.getScreenCTM();function point([r,c]){const p=canvas.createSVGPoint();p.x=.5+c*1.3+.6;p.y=.5+r*1.3+.6;const s=p.matrixTransform(m);return{x:s.x,y:s.y};}return{start:point(a),end:point(b)};},{a,b});
  }
  async function stroke(a,b,p=page){const q=await cells(p,a,b);await p.mouse.move(q.start.x,q.start.y);await p.mouse.down();await p.mouse.move(q.end.x,q.end.y,{steps:8});await p.mouse.up();}
  async function undo(){await page.locator('#sp-title').click();await page.keyboard.press('Control+z');}
  await page.click(`[data-action="spProduct"][data-product="${beans}"]`);assert.equal(await page.inputValue('#sp-source'),entries[0].id);
  await tool('brush');await stroke([0,0],[0,3]);await count(4);assert.equal(await page.inputValue('#sp-quantity'),'32');
  await stroke([0,3],[0,5]);await count(6);await undo();await count(4);
  // A cancelled stroke and Escape restore both plan and quantity.
  const quantityBeforeCancel=await page.inputValue('#sp-quantity');const cancel=await cells(page,[1,0],[1,1]);await page.mouse.move(cancel.start.x,cancel.start.y);await page.mouse.down();await page.mouse.move(cancel.end.x,cancel.end.y);await page.locator('#sp-canvas').dispatchEvent('pointercancel',{pointerId:1});await page.mouse.up();await count(4);assert.equal(await page.inputValue('#sp-quantity'),quantityBeforeCancel);
  await tool('rectangle');await stroke([1,0],[2,2]);assert.equal(await page.locator('#sp-range-actions').isVisible(),true);await page.click('[data-action="spFillZone"]');await count(10);assert.equal(await page.locator('#sp-canvas .sp-selected').count(),6);
  await tool('move');await stroke([1,0],[3,0]);await count(10);assert.equal(await page.locator('[aria-label*="fila 4, columna 1"]').count(),1);
  const positions=await page.locator('#sp-canvas [data-sp-item]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('transform')));await stroke([3,0],[0,0]);assert.deepEqual(await page.locator('#sp-canvas [data-sp-item]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('transform'))),positions);
  // Resize the six selected pallets, then nudge the group and undo just that move.
  for(const [id,v]of [['width','1'],['length','.9'],['height','1.1']])await page.fill('#sp-selected-'+id,v);await page.click('[data-action="spMove"]');
  await page.locator('#sp-title').click();await page.keyboard.press('ArrowDown');assert.equal(await page.locator('[aria-label*="fila 6, columna 1"]').count(),1);await undo();assert.equal(await page.locator('[aria-label*="fila 4, columna 1"]').count(),1);
  await tool('eraser');await stroke([0,0],[0,1]);await count(8);await undo();await count(10);
  await tool('pallets');await page.locator('#sp-canvas [data-sp-item]').first().dblclick();await count(9);await undo();await count(10);
  await tool('rectangle');await stroke([0,0],[0,3]);await page.click('[data-action="spEraseZone"]');await count(6);await undo();await count(10);
  await tool('move');await stroke([2,0],[4,2]);assert.equal(await page.locator('#sp-canvas .sp-selected').count(),6);await page.locator('#sp-title').click();await page.keyboard.press('Delete');await count(4);await undo();await count(10);
  // Explicit row/column editing keeps the pallet snapped to the grid.
  await tool('pallets');await page.locator('#sp-canvas [data-sp-item]').first().click();await page.locator('#sp-selected-editor .spatial-secondary').evaluate(e=>e.open=true);await page.fill('#sp-selected-row','7');await page.fill('#sp-selected-col','8');await page.click('[data-action="spMove"]');assert.equal(await page.locator('[aria-label*="fila 7, columna 8"]').count(),1);await undo();
  await page.click(`[data-action="spProduct"][data-product="${corn}"]`);await tool('brush');await stroke([6,0],[6,3]);await count(14);
  await tool('rectangle');await stroke([7,0],[7,1]);await page.click('[data-action="spFillZone"]');await count(14);assert.match(await page.locator('#toastRegion').innerText(),/stock|disponibles/);await page.click('[data-action="spCancelZone"]');
  await page.click('[data-action="spClearPlan"]');await page.click('[data-action="spConfirmClear"]');await count(0);await undo();await count(14);
  const downloading=page.waitForEvent('download');await page.click('[data-action="spExportPlan"]');const download=await downloading;const exported=JSON.parse(await fs.readFile(await download.path(),'utf8'));assert.equal(exported.ubicacion,warehouse);assert.equal(exported.data.elementos.length,14);
  const input=page.locator('#sp-import-file');await input.setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...exported,ubicacion:'OTRA'}))});await page.waitForFunction(()=>document.querySelector('#toastRegion').textContent.includes('misma ubicación'));await count(14);
  await input.setInputFiles({name:'empty.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...exported,data:{...exported.data,elementos:[]}}))});await page.waitForFunction(()=>document.querySelector('#sp-canvas').querySelectorAll('[data-sp-item]').length===0);await undo();await count(14);
  // Shortcuts do not steal text editing inside a field.
  await tool('objects');await page.fill('#sp-object-name','Equipo');await page.locator('#sp-object-name').press('b');assert.equal(await page.locator('[data-tool="objects"]').getAttribute('aria-pressed'),'true');
  const save=page.waitForResponse(r=>r.url()===API+'/croquis/'+warehouse&&r.request().method()==='PUT');await page.click('#sp-save');assert.equal((await save).status(),200);await page.waitForFunction(()=>document.querySelector('#sp-status').textContent==='Guardado');
  const saved=await api('/croquis/'+warehouse);assert.equal(saved.data.elementos.length,14);assert.equal(saved.data.elementos.filter(i=>i.ancho_m===1&&i.largo_m===.9).length,6);
  assert.equal(Number((await api('/movimientos/stock/disponible?producto='+beans+'&bodega='+warehouse)).stock_palets),36);
  await page.reload();await page.waitForSelector('#loginDialog',{state:'hidden'});if(await page.locator('[data-action="spNavigation"]').isVisible())await page.click('[data-action="spNavigation"]');await navigate(page,'croquis');await page.selectOption('#sp-location',warehouse);await page.waitForSelector('#sp-canvas [data-sp-item]');await count(14);
  await tool('brush');
  const panels=await page.locator('.spatial-settings,.spatial-plan,.spatial-sidebar').evaluateAll(nodes=>nodes.map(n=>({x:n.getBoundingClientRect().x,width:n.getBoundingClientRect().width})));
  assert.equal(panels[0].width,240);assert.equal(panels[2].width,260);assert.ok(panels[0].x<panels[1].x&&panels[1].x<panels[2].x);
  assert.equal(await page.locator('.sidebar').isVisible(),false);
  await page.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0);});await page.screenshot({path:'/tmp/alfaro-spatial-tools-desktop.png',fullPage:true});
  await page.selectOption('#sp-receive-product',beans);await page.fill('#sp-receive-quantity','5');
  let writes=0;const watch=r=>{if(r.method()==='POST'&&new RegExp('/bascula(?:$|/[a-f0-9-]+/recepcion$)').test(new URL(r.url()).pathname))writes++;};page.on('request',watch);
  await page.click('[data-action="spReceiveUnit"]');await page.waitForSelector('#wb-form:not([hidden])');
  assert.equal(await page.inputValue('#wb-bodega'),warehouse);assert.equal(await page.inputValue('[data-line="producto_code"]'),beans);assert.equal(await page.inputValue('[data-line="palets"]'),'5');assert.equal(writes,0);page.off('request',watch);
  assert.equal(Number((await api('/movimientos/stock/disponible?producto='+beans+'&bodega='+warehouse)).stock_palets),36);
  await navigate(page,'croquis');await page.waitForSelector('#sp-canvas [data-sp-item]');
  await page.click('[data-action="spNewProduct"]');await page.waitForSelector('#productsPanel:not(.hidden)');assert.equal(await page.locator('#p-code').isVisible(),true);await navigate(page,'croquis');await page.waitForSelector('#sp-canvas [data-sp-item]');
  const touchContext=await context({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),touch=await touchContext.newPage();touch.on('pageerror',e=>errors.push(e.message));await login(touch);await touch.click(`[data-action="spProduct"][data-product="${beans}"]`);await tool('brush',touch);
  const q=await cells(touch,[0,5],[0,6]),cdp=await touchContext.newCDPSession(touch);
  assert.ok(await touch.evaluate(({start})=>!!document.elementFromPoint(start.x,start.y)?.closest('#sp-canvas'),q),'Touch starts on the visible plan');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:q.start.x,y:q.start.y}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:q.end.x,y:q.end.y}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await count(16,touch);
  await touch.click('[data-action="spUndo"]');await count(14,touch);assert.ok(await touch.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await touch.evaluate(()=>{document.activeElement?.blur();scrollTo(0,0);});await touch.screenshot({path:'/tmp/alfaro-spatial-tools-mobile.png',fullPage:true});await touch.click('[data-action="spNavigation"]');assert.equal(await touch.locator('.main-nav').isVisible(),true);await touch.keyboard.press('Escape');assert.equal(await touch.locator('.sidebar').isVisible(),false);await touchContext.close();
  await page.click('[data-action="spNavigation"]');await page.locator('.spatial-account [data-action="spLogout"]').click();await login(page,reader,'SpatialReader2026');assert.equal(await page.locator('.spatial-toolbar .spatial-tools').isVisible(),false);assert.equal(await page.locator('[data-action="spImportOpen"]').isVisible(),false);assert.equal(await page.locator('#sp-save').isDisabled(),true);
  await page.locator('#sp-title').click();await page.keyboard.press('b');await page.keyboard.press('Delete');await count(14);assert.equal(await page.locator('#sp-canvas [data-sp-preview]').count(),0);assert.deepEqual(errors,[]);
  console.log('Spatial dynamic tools: brush/cancel, rectangles fill/erase, atomic group drag/collision, nudge, bulk dimensions, row/column editing, eraser, double click, clear/undo, product selection, stock limits, JSON validation, persistence, real touch and read-only passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
