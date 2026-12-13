/* Missing optional HTML + failed list refresh must never turn a committed save into a failed save. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Set disposable API/UI/database URLs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1100},locale:'es-MX',serviceWorkers:'block'}),page=await context.newPage(),errors=[];
  let failList=false,failSave=false,posts=0;page.on('pageerror',e=>errors.push(e.message));
  await context.route(UI+'/**',async route=>{const response=await route.fetch();if(route.request().resourceType()==='document'){
   const html=(await response.text()).replace(/<label class="wb-checkbox wb-deleted-filter">[\s\S]*?<\/label>/,'').replace(/<button[^>]*id="wb-print-one"[^>]*>[\s\S]*?<\/button>/,'').replace(/<div id="wb-archive-card"[\s\S]*?(?=<\/section>)/,'').replace(/<dialog id="wb-delete-dialog"[\s\S]*?<\/dialog>/,'').replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`);
   assert.ok(!html.includes('id="wb-show-deleted"'));assert.ok(!html.includes('id="wb-print-one"'));assert.ok(!html.includes('id="wb-archives"'));return route.fulfill({response,body:html});
  }await route.fulfill({response});});
  await context.route(API+'/**',async route=>{
   const request=route.request();
   if(request.url().startsWith(API+'/bascula?')&&failList)return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({detail:'Listado no disponible QA'})});
   if(request.url()===API+'/bascula'&&request.method()==='POST'){
    posts++;if(failSave)return route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({detail:'Fallo de guardado de prueba'})});
    const response=await route.fetch();if(response.status()===200)failList=true;return route.fulfill({response});
   }
   await route.fulfill({response:await route.fetch()});
  });
  await page.goto(UI);await page.fill('#loginUser','QA_GUI');await page.fill('#loginPass','BasculaGuiTest2026');await page.click('#loginButton');await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-bascula');await page.waitForSelector('#wb-list[aria-busy="false"]');
  assert.equal(await page.locator('#wb-show-deleted').count(),1);assert.equal(await page.locator('#wb-print-one').count(),1);assert.equal(await page.locator('#wb-archives').count(),1);assert.equal(await page.locator('#toastRegion').innerText(),'');
  await page.click('.wb-subnav [data-view="query"]');await page.click('#wb-new');const folio='QA-COMPAT-'+Date.now();
  for(const [key,value]of [['folio_bascula',folio],['fecha_entrada','2026-10-07'],['placas','QA-COMPAT'],['peso_bruto_kg','43090'],['peso_tara_kg','16530'],['peso_neto_kg','26560'],['producto','Frijol QA']])await page.fill('#wb-'+key,value);
  await page.selectOption('#wb-metodo','IGUAL');await page.click('[data-action="wbAddLine"]');await page.locator('[data-line="producto"]').fill('Frijol QA');await page.locator('[data-line="palets"]').fill('26');
  const saved=page.waitForResponse(r=>r.url()===API+'/bascula'&&r.request().method()==='POST');await page.click('#wb-save');assert.equal((await saved).status(),200);await page.waitForFunction(()=>document.querySelector('#toastRegion').textContent.includes('La unidad quedó guardada'));
  assert.equal(posts,1);assert.equal(await page.locator('#wb-revision').innerText(),'Revisión 1');assert.equal(await page.locator('#wb-save').isDisabled(),false);assert.equal(await page.locator('#wb-export-one').isDisabled(),false);assert.ok(!(await page.locator('#toastRegion').innerText()).includes('Elemento no disponible'));
  failList=false;await page.click('[data-action="wbView"][data-view="query"]');await page.selectOption('#wb-period-mode','range');await page.fill('#wb-from','2026-10-07');await page.fill('#wb-to','2026-10-07');await page.click('[data-action="wbLoad"]');await page.waitForSelector('#wb-list [data-action="wbPick"]');assert.equal(await page.locator('#wb-list tr').filter({hasText:folio}).count(),1);
  await page.click('[data-view="format"]');await page.fill('#wb-document-date','2026-10-17');const download=page.waitForEvent('download');await page.click('[data-action="wbExport"]');await page.waitForSelector('#wb-document-viewer .document-spreadsheet');await page.click('#wb-document-viewer [data-doc-action="download"]');await (await download).saveAs('/tmp/alfaro-bascula-save-compat.xlsx');
  await page.reload();await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-bascula');await page.waitForSelector('#wb-list[aria-busy="false"]');await page.selectOption('#wb-period-mode','range');await page.fill('#wb-from','2026-10-07');await page.fill('#wb-to','2026-10-07');await page.click('[data-action="wbLoad"]');await page.waitForSelector('#wb-list [data-action="wbPick"]');const row=page.locator('#wb-list tr').filter({hasText:folio});await row.locator('[data-action="wbPick"]').click();await page.waitForFunction(()=>document.querySelector('#wb-revision').textContent==='Revisión 1');assert.equal(await page.inputValue('#wb-peso_neto_kg'),'26560');assert.equal(await page.locator('[data-line="palets"]').inputValue(),'26');
  await page.click('.wb-subnav [data-view="query"]');await page.click('#wb-new');for(const [key,value]of [['folio_bascula','QA-FAIL'],['placas','QA-FAIL'],['peso_neto_kg','1000']])await page.fill('#wb-'+key,value);
  failSave=true;await page.click('#wb-save');await page.waitForFunction(()=>document.querySelector('#toastRegion').textContent.includes('Fallo de guardado de prueba'));assert.equal(await page.locator('#wb-revision').innerText(),'');assert.equal(await page.locator('#wb-export-one').isDisabled(),true);
  await page.click('[data-action="logout"]');await page.waitForSelector('#loginDialog[open]');assert.deepEqual(errors,[]);
  console.log('Save compatibility browser: missing checkbox, print button, archive and delete dialog repaired on entry/logout, successful POST with failed refresh, no duplicate capture, recovered list, persisted 26 pallets, exported XLSX and genuine save error handling passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
