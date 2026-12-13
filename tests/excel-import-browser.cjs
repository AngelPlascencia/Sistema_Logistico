/* ADMIN-only preview, commit, deduplication and mobile layout on a disposable API. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL,FILE=process.env.ALFARO_E2E_EXCEL_FILE;
assert.ok(API&&UI&&FILE&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Disposable API/database and generated Excel fixture required');
(async()=>{
 let token='';async function api(path,body){const r=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});assert.ok(r.ok,path+' '+r.status);return r.json();}
 token=(await api('/auth/login',{username:'QA_GUI',password:'BasculaGuiTest2026'})).access_token;
 const reader='IMPORT-READER-'+Date.now();await api('/usuarios',{username:reader,password:'ImportReader2026',role:'SUPERVISOR'});
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1050},serviceWorkers:'block',reducedMotion:'reduce'}),p=await context.newPage(),errors=[];p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));
  await context.route(UI+'/**',async route=>{const r=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response:r,body:(await r.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{response:r});});await context.route(API+'/**',async r=>r.fulfill({response:await r.fetch()}));
  async function login(username,password){await p.goto(UI);await p.fill('#loginUser',username);await p.fill('#loginPass',password);await p.click('#loginButton');await p.waitForSelector('#loginDialog',{state:'hidden'});}
  async function admin(){await p.click('[data-action=spNavigation]');await p.click('#nav-admin');}
  await login(reader,'ImportReader2026');await admin();assert.equal(await p.locator('#admin-importar').isVisible(),false);await p.click('[data-action=logout]');
  await login('QA_GUI','BasculaGuiTest2026');await admin();await p.click('#admin-importar');assert.equal(await p.locator('#excelImportPanel').isVisible(),true);
  await p.setInputFiles('#excel-file',{name:'invalid.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('not Excel')});await p.waitForFunction(()=>/inválido|dañado/.test(document.querySelector('#excel-status').textContent));
  await p.setInputFiles('#excel-file',FILE);await p.waitForSelector('#excelImportDialog[open]');assert.match(await p.locator('#excel-dialog-status').innerText(),/Revisa/);assert.equal(await p.locator('#excel-summary tr').filter({hasText:'Movimientos'}).locator('td').nth(1).innerText(),'1');assert.equal(await p.locator('#excel-confirm').isDisabled(),true);
  await p.locator('#excel-rows details').first().locator('summary').click();assert.match(await p.locator('#excel-rows').innerText(),/Frijol de prueba/);
  for(const width of[1440,768,320]){await p.setViewportSize({width,height:1050});assert.ok(await p.locator('#excelImportDialog').evaluate(e=>e.scrollWidth<=e.clientWidth),'Dialog overflow '+width);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Page overflow '+width);await p.screenshot({path:'/tmp/alfaro-excel-import-'+width+'.png',fullPage:true});}
  await p.fill('#excel-confirmation','IMPORTAR');assert.equal(await p.locator('#excel-confirm').isEnabled(),true);
  const saving=p.waitForResponse(r=>r.url().endsWith('/excel/confirmar'));await p.click('#excel-confirm');const imported=await saving;assert.equal(imported.status(),200,await imported.text());await p.waitForSelector('#excelImportDialog',{state:'hidden'});await p.waitForFunction(()=>/Importación completada/.test(document.querySelector('#excel-status').textContent));await p.waitForFunction(()=>!document.querySelector('[data-action=chooseExcel]').disabled);
  await p.setInputFiles('#excel-file',FILE);await p.waitForSelector('#excelImportDialog[open]');assert.equal(await p.locator('#excel-summary tr').filter({hasText:'Movimientos'}).locator('td').nth(2).innerText(),'1');assert.equal(await p.locator('#excel-summary tr').filter({hasText:'Movimientos'}).locator('td').nth(1).innerText(),'0');await p.fill('#excel-confirmation','IMPORTAR');assert.equal(await p.locator('#excel-confirm').isDisabled(),true);await p.keyboard.press('Escape');
  await p.setInputFiles('#excel-file',[]);await p.setInputFiles('#excel-file',FILE);await p.waitForSelector('#excelImportDialog[open]');await p.evaluate(()=>document.querySelector('#excelImportDialog').close());await p.click('[data-action=logout]');assert.equal(await p.locator('#excel-rows').innerText(),'');assert.deepEqual(errors,[]);
  console.log('Excel import UI: ADMIN-only, invalid file, preview/details, explicit confirmation, real commit, reimport deduplication, responsive 320/768/1440, ESC and logout passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
