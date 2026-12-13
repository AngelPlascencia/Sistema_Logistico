/* Runs only against a disposable PostgreSQL database; requires runner Playwright. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Set disposable API/UI/database URLs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-MX',timezoneId:'America/Mexico_City',serviceWorkers:'block'}),page=await context.newPage();
  const errors=[],requests=[];page.on('pageerror',e=>{errors.push(e.message);console.error('Browser error:',e.message)});page.on('request',r=>requests.push(r.url()));
  await context.route(UI+'/**',async route=>{
   const response=await route.fetch();
   if(route.request().resourceType()==='document')return route.fulfill({response,body:(await response.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)});
   await route.fulfill({response});
  });
  await context.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
  await page.goto(UI);await page.fill('#loginUser','QA_GUI');await page.fill('#loginPass','BasculaGuiTest2026');await page.click('#loginButton');
  await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-bascula');await page.waitForSelector('#wb-list[aria-busy="false"]');
  await page.click('.wb-subnav [data-view="query"]');await page.click('#wb-new');await page.fill('#wb-cliente_proveedor','ASIPONA FIJO');await page.check('[data-fixed-field="cliente_proveedor"]');
  const fixed=page.waitForResponse(r=>r.url().endsWith('/bascula/preferencias/captura')&&r.request().method()==='PUT');await page.click('[data-action="wbSaveDefaults"]');assert.equal((await fixed).status(),200);
  const folio=String(10000+Date.now()%90000);
  const png=await page.evaluate(folio=>{const c=document.createElement('canvas');c.width=1600;c.height=1250;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,c.width,c.height);x.fillStyle='black';x.font='42px Arial';
   ['FOLIO BASCULA: '+folio,'UNIDAD: 7','PLACAS: QA12345','FECHA DE ENTRADA: 07/10/2026 09:41:13 a. m.','FECHA DE SALIDA: 07/10/2026 12:14:59 p. m.','NOMBRE: MARIO ORTEGA','ClienteProveedor: NO REEMPLAZAR DATO FIJO','PRODUCTO: FRIJOL NEGRO','PESO BRUTO: 43068 KG','PESO TARA: 16530 KG','PESO NETO: 26538 KG'].forEach((line,i)=>x.fillText(line,60,90+i*95));const rotated=document.createElement('canvas');rotated.width=2000;rotated.height=2000;const r=rotated.getContext('2d');r.fillStyle='#a9a9a9';r.fillRect(0,0,2000,2000);r.translate(1000,1000);r.rotate(Math.PI/2);r.drawImage(c,-800,-625);return rotated.toDataURL('image/png').split(',')[1];},folio);
  await page.setInputFiles('#wb-photo',{name:'ticket-qa.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.waitForSelector('#wb-photo-editor:not([hidden])');await page.click('[data-action="wbRotate"][data-direction="-90"]');
  for(const [key,value]of [['x','10'],['y','18.8'],['w','80'],['h','62.4']]){await page.fill('#wb-crop-'+key,value);await page.locator('#wb-crop-'+key).dispatchEvent('change');}
  assert.match(await page.locator('#wb-photo-size').innerText(),/1600/);
  await page.click('#wb-read-photo');
  await page.waitForFunction(()=>document.querySelector('#wb-ocr-status').textContent.includes('Lectura terminada'),{},{timeout:150000});
  await page.click('[data-action="wbApplyOcr"]');
  assert.equal(await page.inputValue('#wb-folio_bascula'),folio);assert.equal(await page.inputValue('#wb-peso_neto_kg'),'26538');assert.equal(await page.inputValue('#wb-peso_bruto_kg'),'43068');assert.equal(await page.inputValue('#wb-peso_tara_kg'),'16530');assert.equal(await page.inputValue('#wb-placas'),'QA12345');assert.equal(await page.inputValue('#wb-numero_unidad'),'Automático');assert.equal(await page.inputValue('#wb-cliente_proveedor'),'ASIPONA FIJO');assert.match(await page.inputValue('#wb-conductor'),/MARIO/);
  assert.equal(await page.inputValue('#wb-fecha_entrada'),'2026-10-07');assert.equal(await page.inputValue('#wb-hora_entrada'),'09:41:13');assert.equal(await page.inputValue('#wb-hora_salida'),'12:14:59');
  for(const id of ['wb-hora_entrada','wb-hora_salida'])assert.equal(await page.locator('#'+id).evaluate(x=>x.validity.valid),true,'Time input accepts OCR seconds');
  await page.selectOption('#wb-metodo','IGUAL');await page.click('[data-action="wbAddLine"]');
  await page.locator('[data-line="producto"]').fill('Frijol negro');await page.locator('[data-line="palets"]').fill('26');
  await page.click('[data-action="wbCalculate"]');await page.waitForSelector('#wb-allocation details');
  assert.match(await page.locator('#wb-allocation').innerText(),/1,020\.692/);
  await page.click('#wb-save');assert.equal(await page.locator('#wb-ocr-reviewed').evaluate(x=>x.validity.valueMissing),true);
  await page.check('#wb-ocr-reviewed');const saved=page.waitForResponse(r=>r.url()===API+'/bascula'&&r.request().method()==='POST');await page.click('#wb-save');assert.equal((await saved).status(),200);
  await page.waitForFunction(()=>document.querySelector('#wb-revision').textContent==='Revisión 1');
  const download=page.waitForEvent('download');await page.click('#wb-export-one');await page.waitForSelector('#wb-document-viewer .document-spreadsheet');await page.click('#wb-document-viewer [data-doc-action="download"]');const file=await download;assert.ok(file.suggestedFilename().endsWith('.xlsx'));await file.saveAs('/tmp/alfaro-bascula-browser-export.xlsx');
  await page.reload();await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-bascula');await page.waitForSelector('#wb-list[aria-busy="false"]');
  await page.selectOption('#wb-period-mode','range');await page.fill('#wb-from','2026-10-07');await page.fill('#wb-to','2026-10-07');await page.click('[data-action="wbLoad"]');await page.waitForSelector('#wb-list [data-action="wbPick"]');
  const row=page.locator('#wb-list tr').filter({hasText:folio});await row.locator('[data-action="wbPick"]').click();await page.waitForFunction(()=>document.querySelector('#wb-revision').textContent==='Revisión 1');
  assert.equal(await page.inputValue('#wb-hora_entrada'),'09:41:13');assert.equal(await page.inputValue('#wb-hora_salida'),'12:14:59');
  assert.equal(await page.inputValue('#wb-peso_neto_kg'),'26538');assert.equal(await page.locator('[data-line="palets"]').inputValue(),'26');
  assert.equal(await page.locator('[data-weight-mode="PROPORCIONAL"]').isVisible(),false);
  await page.click('.wb-subnav [data-view="query"]');await page.click('#wb-new');assert.equal(await page.inputValue('#wb-cliente_proveedor'),'ASIPONA FIJO');await page.fill('#wb-folio_bascula','MIX-'+Date.now());await page.fill('#wb-placas','QA-MIX');await page.fill('#wb-peso_neto_kg','26538');
  await page.selectOption('#wb-metodo','PROPORCIONAL');await page.click('[data-action="wbAddLine"]');await page.click('[data-action="wbAddLine"]');
  for(const [i,name,count,reference]of [[0,'Frijol',10,1000],[1,'Arroz',20,500]]){const line=page.locator('.wb-load-line').nth(i);await line.locator('[data-line="producto"]').fill(name);await line.locator('[data-line="palets"]').fill(String(count));await line.locator('[data-line="referencia_kg_palet"]').fill(String(reference));}
  await page.click('[data-action="wbCalculate"]');await page.waitForSelector('#wb-allocation details');assert.match(await page.locator('#wb-allocation').innerText(),/13,269/);
  await page.selectOption('#wb-metodo','MANUAL');assert.equal(await page.locator('[data-weight-mode="PROPORCIONAL"]').first().isVisible(),false);
  await page.locator('[data-line="asignado_kg"]').nth(0).fill('10000');await page.locator('[data-line="asignado_kg"]').nth(1).fill('16538');
  const mixedSaved=page.waitForResponse(r=>r.url()===API+'/bascula'&&r.request().method()==='POST');await page.click('#wb-save');assert.equal((await mixedSaved).status(),200);
  await page.waitForSelector('#wb-allocation details');
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal page overflow '+width);}
  await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'/tmp/alfaro-bascula-desktop.png',fullPage:true});
  assert.deepEqual(errors,[]);assert.ok(requests.filter(url=>/^https?:/.test(url)).every(url=>url.startsWith(UI)||url.startsWith(API)),'OCR uses no external service/CDN');
  await page.click('[data-action="logout"]');assert.equal(await page.inputValue('#wb-ocr-text'),'');assert.equal(await page.locator('#wb-list').innerText(),'');
  console.log('Browser: rotated/cropped Spanish OCR, private fixed context, field review, 26-pallet allocation, save/reload, mixed proportional/manual allocation, authenticated XLSX, responsive layout and logout cleanup passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
