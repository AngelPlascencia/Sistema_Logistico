/* Regression: adding corn after 25 lentil pallets updates the unit, not stock. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Disposable API/UI/database required');
(async()=>{
 const password='BasculaGuiTest2026';let token='';
 async function api(path,method='GET',body,identity=token){
  const response=await fetch(API+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+identity},body:body?JSON.stringify(body):undefined});
  const data=await response.json();assert.ok(response.ok,path+' '+JSON.stringify(data));return data;
 }
 token=(await api('/auth/login','POST',{username:'QA_GUI',password})).access_token;
 const stamp=Date.now(),operation='MIX-OP-'+stamp,warehouse='MIX-W-'+stamp,lentils='MIX-L-'+stamp,corn='MIX-C-'+stamp;
 await api('/catalogos/operaciones','POST',{code:operation,buque_viaje:'Viaje mixto QA',responsable:'QA_GUI'});
 await api('/catalogos/bodegas','POST',{code:warehouse,name:'Bodega mixta QA',type:'ALMACEN'});
 for(const [code,name_es]of [[lentils,'Lenteja mixta QA'],[corn,'Harina de maíz mixta QA']])await api('/catalogos/productos','POST',{code,name_es,peso_mt_por_palet:1,largo_m:1.1,ancho_m:1.2,alto_m:1.3});
 const operator='MIX-OPERATOR-'+stamp;
 await api('/usuarios','POST',{username:operator,password,role:'OPERADOR',simplified:true,operation_code:operation,permissions:['recepcion','bascula','carga']});
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  for(const username of ['QA_GUI',operator]){
   const identity=(await api('/auth/login','POST',{username,password})).access_token;
   const receipts=[];
   for(const [product,palets]of [[lentils,25],[corn,1]])receipts.push((await api('/movimientos/recepcion','POST',{folio_operacion:operation,folio_producto:product,bodega_destino_id:warehouse,palets,piezas:palets*40,peso_mt:palets,responsable:username},identity)).id);
   const day=new Date().toISOString().slice(0,10),id=crypto.randomUUID();
   await api('/bascula','POST',{id,revision:0,data:{folio_bascula:'MIX-'+username,fecha_entrada:day,hora_entrada:'08:00',fecha_salida:day,hora_salida:'09:00',conductor:'QA',placas:'QA',peso_bruto_kg:'43090',peso_tara_kg:'16530',bodega:warehouse,operacion:operation,metodo:'PROPORCIONAL',recepciones_ids:[receipts[0]],lineas:[{producto:'Lenteja mixta QA',producto_code:lentils,palets:25,referencia_kg_palet:'1000'}]}},identity);
   const context=await browser.newContext({viewport:{width:1440,height:1100},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
   await context.route(UI+'/**',async route=>{const response=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response,body:(await response.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{response});});
   await context.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
   await page.goto(UI);await page.fill('#loginUser',username);await page.fill('#loginPass',password);await page.click('#loginButton');await page.waitForSelector('#loginDialog',{state:'hidden'});
   const row=()=>page.locator('#wb-list tr').filter({has:page.locator(`[data-action=wbPick][data-id="${id}"]`)});
   await row().locator('[data-action=wbPick]').click();await page.waitForSelector('#wbScanReview[open]');
   await page.click('[data-action=wbAddLine]');const line=page.locator('.wb-load-line').last();
   await line.locator('[data-line=producto_code]').selectOption(corn);
   await line.locator('[data-line=palets]').fill('1');assert.equal(await line.locator('[data-line=referencia_kg_palet]').inputValue(),'1000.000');
   let saving=page.waitForResponse(r=>r.url()===API+'/bascula/'+id&&r.request().method()==='PUT');await page.click('#wb-save');assert.equal((await saving).status(),200);
   await page.waitForFunction(id=>document.querySelector(`[data-id="${id}"]`)?.closest('tr')?.querySelector('[data-unit-pallets]')?.textContent==='2625 descargados',id);
   assert.equal(await row().locator('td').nth(10).innerText(),'1,021.538');
   await page.reload();await page.waitForSelector('#loginDialog',{state:'hidden'});await row().locator('[data-action=wbPick]').click();await page.waitForSelector('#wbScanReview[open]');
   assert.equal(await page.locator('.wb-load-line').count(),2);
   const optional=page.locator('.wb-optional').filter({has:page.locator('#wb-receipts')});await optional.locator('summary').click();
   await page.locator(`[data-receipt-id="${receipts[1]}"]`).check();
   saving=page.waitForResponse(r=>r.url()===API+'/bascula/'+id&&r.request().method()==='PUT');await page.click('#wb-save');assert.equal((await saving).status(),200);
   await page.waitForFunction(id=>document.querySelector(`[data-id="${id}"]`)?.closest('tr')?.querySelector('[data-unit-pallets]')?.textContent==='26',id);
   assert.equal(await row().locator('td').nth(10).innerText(),'1,021.538');
   for(const width of [320,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
   const saved=await api('/bascula/'+id,'GET',null,identity);assert.equal(saved.resumen.palets_descargados,'26');assert.equal(saved.resumen.palets_declarados,26);
   assert.equal(saved.resumen.promedio_bascula_kg,'1021.538');assert.equal(saved.descarga.recepciones.length,2);assert.deepEqual(errors,[]);
   await context.close();
  }
  for(const [product,palets]of [[lentils,50],[corn,2]])assert.equal(Number((await api('/movimientos/stock/disponible?producto='+product+'&bodega='+warehouse)).stock_palets),palets);
  console.log('ADMIN and simplified operator: edit 25+1 products, 26 pallets and 1021.538 kg average, reload persistence, explicit existing-receipt linking, no duplicate stock, responsive passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
