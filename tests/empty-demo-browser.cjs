const {chromium}=require('playwright'),assert=require('node:assert/strict');
const legacy=require('./fixtures/legacy-demo-session.json');
const url=process.env.ALFARO_DEMO_URL;assert.ok(url,'Set ALFARO_DEMO_URL');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  async function open(saved){
   const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:1000}}),page=await context.newPage();
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   if(saved){
    const blank=route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Setup</title>'});
    await page.route(url,blank);await page.goto(url+'#/operacion/unidades');
    await page.evaluate(data=>new Promise((resolve,reject)=>{const r=indexedDB.open('alfaro-demo-session',1);r.onupgradeneeded=()=>r.result.createObjectStore('session');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('session','readwrite');tx.objectStore('session').put({data,revision:7},'current');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};}),saved);
    await page.unroute(url,blank);
   }
   await page.goto(url+'#/operacion/unidades');if(saved)await page.reload();await page.waitForSelector('#wb-list[aria-busy="false"]');
   await page.waitForFunction(()=>!document.querySelector('#appShell').inert||document.querySelector('#initialSetupDialog')?.open);
   return {page,context,errors};
  }
  async function state(page){return page.evaluate(async()=>{const response=await fetch('https://demo.alfaro.invalid/administracion/respaldos/exportar');return (await response.json()).data;});}
  function empty(data){for(const key of ['products','warehouses','operations','tickets','movements','archives'])assert.equal(data[key].length,0,key);assert.equal(data.users.length,1);assert.equal(data.users[0].username,'ADMIN');assert.equal(Object.keys(data.plans).length,0);}
  const fresh=await open();await fresh.context.setOffline(true);empty(await state(fresh.page));
  await fresh.page.waitForSelector('#initialSetupDialog[open]');assert.equal(await fresh.page.locator('#appShell').evaluate(e=>e.inert),true);
  await fresh.page.keyboard.press('Escape');assert.equal(await fresh.page.locator('#initialSetupDialog').evaluate(e=>e.open),true);
  for(const width of [320,1440]){await fresh.page.setViewportSize({width,height:1000});assert.ok(await fresh.page.locator('#initialSetupDialog').evaluate(e=>e.scrollWidth<=e.clientWidth));await fresh.page.screenshot({path:'/tmp/alfaro-initial-setup-'+width+'.png',fullPage:true});}
  await fresh.page.locator('#initial-warehouse').focus();await fresh.page.keyboard.press('Shift+Tab');assert.equal(await fresh.page.evaluate(()=>document.activeElement.textContent.trim()),'Cambiar usuario');await fresh.page.keyboard.press('Tab');assert.equal(await fresh.page.evaluate(()=>document.activeElement.id),'initial-warehouse');
  assert.equal(await fresh.page.locator('#wb-list [data-action=wbPick]').count(),0);
  await fresh.context.setOffline(false);await fresh.page.reload();await fresh.page.waitForSelector('#wb-list[aria-busy="false"]');empty(await state(fresh.page));
  await fresh.page.waitForSelector('#initialSetupDialog[open]');await fresh.page.fill('#initial-warehouse','Mi almacén');await fresh.page.fill('#initial-operation','Mi operación');await fresh.page.getByRole('button',{name:'Guardar y comenzar',exact:true}).click();await fresh.page.waitForSelector('#initialSetupDialog',{state:'hidden'});
  let configured=await state(fresh.page);assert.equal(configured.warehouses.length,1);assert.equal(configured.warehouses[0].name,'Mi almacén');assert.equal(configured.operations.length,1);assert.equal(configured.operations[0].buque_viaje,'Mi operación');assert.equal(configured.products.length,0);assert.equal(configured.movements.length,0);
  await fresh.page.reload();await fresh.page.waitForSelector('#wb-list[aria-busy="false"]');assert.equal(await fresh.page.locator('#initialSetupDialog').evaluate(e=>e.open),false);assert.equal((await state(fresh.page)).operations.length,1);
  await fresh.page.evaluate(()=>document.querySelector('[data-route="/sistema/catalogos?tipo=productos"]').click());
  await fresh.page.fill('#p-code','PRD-NUEVO');await fresh.page.fill('#p-name','Mi producto');await fresh.page.locator('[data-action=newProduct]').click();await fresh.page.waitForFunction(()=>document.querySelector('#p-list').textContent.includes('Mi producto'));
  assert.equal((await state(fresh.page)).products.length,1);
  await fresh.page.reload();await fresh.page.waitForFunction(()=>document.querySelector('#p-list').textContent.includes('Mi producto'));assert.equal((await state(fresh.page)).products[0].name_es,'Mi producto');
  fresh.page.once('dialog',d=>d.dismiss());await fresh.page.click('[data-demo=reset]');assert.equal((await state(fresh.page)).products.length,1,'Cancel preserves work');
  fresh.page.once('dialog',d=>d.accept());await fresh.page.click('[data-demo=reset]');await fresh.page.waitForSelector('#initialSetupDialog[open]');empty(await state(fresh.page));
  await fresh.context.setOffline(true);await fresh.page.getByRole('button',{name:'Usar valores predeterminados',exact:true}).click();await fresh.page.waitForSelector('#initialSetupDialog',{state:'hidden'});configured=await state(fresh.page);assert.equal(configured.warehouses[0].name,'Almacén principal');assert.equal(configured.operations[0].buque_viaje,'Operación inicial');assert.equal(configured.products.length,0);assert.equal(configured.tickets.length,0);assert.equal(configured.movements.length,0);
  const old=await open(legacy);empty(await state(old.page));await old.page.reload();await old.page.waitForSelector('#wb-list[aria-busy="false"]');empty(await state(old.page));
  const edited=structuredClone(legacy);edited.products[0].name_es='Producto capturado';const kept=await open(edited),saved=await state(kept.page);assert.equal(saved.products[0].name_es,'Producto capturado');assert.equal(saved.movements.length,4);assert.equal(saved.tickets.length,1);
  assert.equal(await kept.page.locator('#initialSetupDialog').evaluate(e=>e.open),false);
  const partial=await state(old.page);partial.operations=structuredClone(legacy.operations);const missingWarehouse=await open(partial);await missingWarehouse.page.getByRole('button',{name:'Usar valores predeterminados',exact:true}).click();await missingWarehouse.page.waitForSelector('#initialSetupDialog',{state:'hidden'});const completed=await state(missingWarehouse.page);assert.deepEqual(completed.operations,partial.operations);assert.equal(completed.warehouses.length,1);assert.equal(completed.products.length,0);
  const otherPartial=await state(old.page);otherPartial.warehouses=[{code:'ALM-09',name:'Almacén existente',type:'ALMACEN',active:true}];const missingOperation=await open(otherPartial);await missingOperation.page.getByRole('button',{name:'Usar valores predeterminados',exact:true}).click();await missingOperation.page.waitForSelector('#initialSetupDialog',{state:'hidden'});const otherCompleted=await state(missingOperation.page);assert.deepEqual(otherCompleted.warehouses,otherPartial.warehouses);assert.equal(otherCompleted.operations.length,1);assert.equal(otherCompleted.movements.length,0);
  assert.deepEqual([...fresh.errors,...old.errors,...kept.errors,...missingWarehouse.errors,...missingOperation.errors],[]);
  console.log('Initial demo: mandatory first setup, keyboard/focus, custom/default values, no sample stock, reload, reset, partial setup and existing sessions preserved at 320/1440px passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
