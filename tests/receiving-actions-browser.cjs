/* Disposable database only: inline product, incremental confirmation and password deletion. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Disposable API/UI/database required');
(async()=>{
 const rootPassword='BasculaGuiTest2026',operatorPassword='ReceivingActions2026';let root='';
 async function api(path,method='GET',body,token=root){
  const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const data=await r.json();assert.ok(r.ok,path+' '+JSON.stringify(data));return data;
 }
 root=(await api('/auth/login','POST',{username:'QA_GUI',password:rootPassword})).access_token;
 const stamp=Date.now(),operation='ACTION-OP-'+stamp,product='ACTION-L-'+stamp;
 await api('/catalogos/operaciones','POST',{code:operation,buque_viaje:'Recepción QA',responsable:'QA_GUI'});
 await api('/catalogos/productos','POST',{code:product,name_es:'Lenteja acciones QA',peso_mt_por_palet:1,piezas_por_palet:40,largo_m:1.1,ancho_m:1.2,alto_m:1.3});
 const exists=(await api('/usuarios')).some(u=>u.username==='BODEGA2');
 await api('/usuarios'+(exists?'/BODEGA2':''),exists?'PUT':'POST',{username:'BODEGA2',password:operatorPassword,role:'OPERADOR',active:true,simplified:true,operation_code:operation,permissions:['recepcion','bascula','carga']});
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  for(const [username,password]of [['QA_GUI',rootPassword],['BODEGA2',operatorPassword]]){
   const identity=(await api('/auth/login','POST',{username,password})).access_token,warehouse='ACTION-W-'+username+'-'+stamp;
   await api('/catalogos/bodegas','POST',{code:warehouse,name:'Bodega '+username,type:'ALMACEN'});
   const id=crypto.randomUUID(),day=new Date().toISOString().slice(0,10);
   let ticket=await api('/bascula','POST',{id,revision:0,data:{folio_bascula:'ACTION-'+username+'-'+stamp,fecha_entrada:day,hora_entrada:'08:00',fecha_salida:day,hora_salida:'09:00',conductor:'QA',placas:'QA',peso_bruto_kg:'43090',peso_tara_kg:'16530',operacion:operation,bodega:warehouse,metodo:'PROPORCIONAL',lineas:[{producto:'Lenteja acciones QA',producto_code:product,palets:25,referencia_kg_palet:'1000',piezas_por_palet:40,largo_m:'1.1',ancho_m:'1.2',alto_m:'1.3'}]}},identity);
   ticket=await api('/bascula/'+id+'/recepcion','POST',{revision:ticket.revision},identity);const original=ticket.data.recepciones_ids[0];
   const c=await browser.newContext({viewport:{width:1440,height:1100},serviceWorkers:'block'}),p=await c.newPage(),errors=[];p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
   await c.route(UI+'/**',async route=>{const r=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response:r,body:(await r.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{response:r});});
   await c.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
   await p.goto(UI);await p.fill('#loginUser',username);await p.fill('#loginPass',password);await p.click('#loginButton');await p.waitForSelector('#loginDialog',{state:'hidden'});
   const row=()=>p.locator('#wb-list tr').filter({has:p.locator(`[data-action=wbPick][data-id="${id}"]`)});
   await row().locator('[data-action=wbPick]').click();await p.waitForSelector('#entry-wizard:not([hidden])');await p.locator('.wizard-steps button').nth(1).click();await p.click('[data-action=wbAddLine]');
   const added=p.locator('.wb-load-line').last(),select=added.locator('[data-line=producto_code]');
   await select.selectOption('__new_product__');await p.waitForSelector('.inline-product:not([hidden])');await p.fill('#reception-product-name','Cancelado');await p.keyboard.press('Escape');
   assert.equal(await select.inputValue(),'');assert.equal(await p.locator('.wb-load-line').first().locator('[data-line=palets]').inputValue(),'25');
   await select.selectOption('__new_product__');await p.fill('#reception-product-name','Harina de maíz '+username+' '+stamp);
   for(const [field,value]of [['weight','1000'],['pieces','40'],['length','1.1'],['width','1.2'],['height','1.3']])await p.fill('#reception-product-'+field,value);
   for(const width of [320,768,1440]){await p.setViewportSize({width,height:1100});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(username==='QA_GUI')await p.screenshot({path:`/tmp/alfaro-receiving-product-${width}.png`,animations:'disabled'});}
   const creation=p.waitForResponse(r=>r.url()===API+'/bascula/productos'&&r.request().method()==='POST');await p.locator('.inline-product [type=submit]').click();const created=await creation;assert.equal(created.status(),201,await created.text());const corn=await created.json();await p.waitForSelector('.inline-product',{state:'hidden'});
   assert.equal(await select.inputValue(),corn.code);assert.equal(await added.locator('[data-line=referencia_kg_palet]').inputValue(),'1000.000');assert.equal(await added.locator('[data-line=largo_m]').inputValue(),'1.1');
   const confirming=p.waitForResponse(r=>r.url()===API+'/bascula/'+id+'/recepcion'&&r.request().method()==='POST');await p.click('#wb-confirm-receipt');const received=await confirming;assert.equal(received.status(),200,await received.text());ticket=await received.json();
   assert.equal(ticket.data.recepciones_ids.length,2);assert.equal(ticket.data.recepciones_ids[0],original);assert.equal(ticket.resumen.palets_descargados,'26');assert.equal(ticket.resumen.promedio_bascula_kg,'1021.538');
   const cornMovement=ticket.data.recepciones_ids[1];await p.waitForSelector('#wb-query-panel:not([hidden])');await p.click('[data-action=showMovements][data-kind=recepcion]');
   await p.locator(`[data-void="${cornMovement}"]`).click();await p.waitForSelector('#movementDeleteDialog[open]');
   await p.fill('#movement-delete-reason','Corregir harina');if(username==='QA_GUI')await p.screenshot({path:'/tmp/alfaro-receiving-delete.png',animations:'disabled'});await p.fill('#movement-delete-password','Incorrecta');
   let deleting=p.waitForResponse(r=>r.url()===API+'/movimientos/'+cornMovement&&r.request().method()==='DELETE');await p.click('#movement-delete-confirm');assert.equal((await deleting).status(),403);await p.waitForFunction(()=>!document.querySelector('#movement-delete-confirm').disabled);
   assert.equal(await p.inputValue('#movement-delete-password'),'');assert.equal(await p.locator('#movementDeleteDialog').evaluate(e=>e.open),true);
   assert.equal(Number((await api('/movimientos/stock/disponible?producto='+corn.code+'&bodega='+warehouse)).stock_palets),1);
   await p.keyboard.press('Escape');await p.waitForSelector('#movementDeleteDialog',{state:'hidden'});assert.equal(await p.inputValue('#movement-delete-reason'),'');
   await p.locator(`[data-void="${cornMovement}"]`).click();await p.fill('#movement-delete-reason','Corregir harina');await p.fill('#movement-delete-password',password);
   deleting=p.waitForResponse(r=>r.url()===API+'/movimientos/'+cornMovement&&r.request().method()==='DELETE');await p.click('#movement-delete-confirm');assert.equal((await deleting).status(),200);await p.waitForSelector('#movementDeleteDialog',{state:'hidden'});await p.waitForSelector(`[data-void="${cornMovement}"]`,{state:'detached'});
   await p.evaluate(()=>document.querySelector('[data-route=\"/operacion/unidades\"]').click());await p.waitForURL(UI+'/operacion/unidades');await row().locator('[data-action=wbPick]').click();await p.waitForSelector('#entry-wizard:not([hidden])');await p.locator('.wizard-steps button').nth(1).click();
   await p.locator('.wb-load-line').last().locator('[data-line=referencia_kg_palet]').fill('900');
   const correction=p.waitForResponse(r=>r.url()===API+'/bascula/'+id+'/recepcion'&&r.request().method()==='POST');await p.click('#wb-confirm-receipt');const corrected=await correction;assert.equal(corrected.status(),200,await corrected.text());ticket=await corrected.json();
   assert.equal(ticket.data.recepciones_ids[0],original);assert.notEqual(ticket.data.recepciones_ids[1],cornMovement);assert.equal(ticket.resumen.palets_descargados,'26');
   assert.equal(Number((await api('/movimientos/stock/disponible?producto='+product+'&bodega='+warehouse)).stock_palets),25);
   assert.equal(Number((await api('/movimientos/stock/disponible?producto='+corn.code+'&bodega='+warehouse)).stock_peso_mt),.9);
   await p.waitForURL(UI+'/operacion/unidades');await p.reload();await row().locator('[data-action=wbPick]').waitFor();assert.equal(await row().locator('[data-unit-pallets]').innerText(),'26');
   await p.click('[data-action=logout]');assert.equal(await p.inputValue('#movement-delete-password'),'');assert.equal(await p.inputValue('#reception-product-name'),'');assert.deepEqual(errors,[]);await c.close();
  }
  console.log('ADMIN/BODEGA2: inline catalog creation/cancel, automatic selection and defaults, add to confirmed 25-pallet receipt without cancelling, wrong/correct password and Escape, correct only deleted corn movement, retained lentils, stock, reload and mobile widths passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
