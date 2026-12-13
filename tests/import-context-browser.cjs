const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{build}=require('../frontend/node_modules/esbuild');
const {seedDemoPage}=require('./helpers/demo-fixture.cjs');
const DEMO=process.env.ALFARO_DEMO_URL,UI=process.env.ALFARO_IMPORT_UI_URL,FILE=process.env.ALFARO_IMPORT_CONTEXT_FILE;
assert.ok(DEMO&&UI&&FILE,'Set demo URL, built PWA URL and a synthetic scale XLSX fixture');
(async()=>{
 const transport=fs.readFileSync(path.join(__dirname,'../demo/runtime.js'),'utf8').split("sessionStorage.setItem('alfaro_demo_token'")[0];
 const mock=await build({stdin:{contents:transport,resolveDir:path.join(__dirname,'../demo')},bundle:true,write:false,format:'iife',target:'es2022'});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const local of [true,false]){
   const url=local?DEMO:UI,context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(15000);
   if(!local){
    await context.addInitScript({content:mock.outputFiles[0].text+"\nsessionStorage.setItem('alfaro_token','import-context-test');"});
    await context.route(UI+'/**',async route=>{const request=route.request();if(request.resourceType()==='document'){const response=await route.fetch({url:UI+'/'});await route.fulfill({response,body:(await response.text()).replace('name="alfaro-api-base" content=""','name="alfaro-api-base" content="https://demo.alfaro.invalid"')});}else await route.continue();});
   }
   await seedDemoPage(page,url);await page.waitForSelector('#wb-list [data-action=wbPick]');
   await page.evaluate(async()=>{const response=await fetch('https://demo.alfaro.invalid/catalogos/operaciones',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'OP-DEMO-02',buque_viaje:'Segunda operación de prueba',estado:'ACTIVA'})});if(!response.ok)throw Error('Fixture setup failed');});
   await page.reload();await page.waitForSelector('#nav-bascula');
   await page.evaluate(()=>{const button=document.createElement('button');button.dataset.route='/sistema/importaciones?tipo=bascula';document.body.append(button);button.click();button.remove();});
   const selects=local?page.locator('.offline-excel select'):page.locator('#scale-import-warehouse,#scale-import-operation,#scale-import-hours');
   if(!local)await page.locator('#scale-import-file').setInputFiles(FILE);
   await page.waitForFunction(local=>{const root=local?document.querySelector('.offline-excel select'):document.querySelector('#scale-import-warehouse');return root?.value==='ALM-01';},local);
   assert.equal(await selects.nth(1).inputValue(),'OP-DEMO-01');
   await selects.nth(0).selectOption('ALM-02');await selects.nth(1).selectOption('OP-DEMO-02');await selects.nth(2).selectOption('daytime12');
   await page.reload();
   if(!local){await page.waitForSelector('#scale-import-file',{state:'attached'});await page.locator('#scale-import-file').setInputFiles(FILE);}
   await page.waitForFunction(local=>(local?document.querySelector('.offline-excel select'):document.querySelector('#scale-import-warehouse'))?.value==='ALM-02',local);
   assert.equal(await selects.nth(1).inputValue(),'OP-DEMO-02');assert.equal(await selects.nth(2).inputValue(),'daytime12');
   if(local){
    await page.locator('.offline-excel input[type=file]').setInputFiles(FILE);await page.waitForSelector('.portable-dialog[open]');
    await page.keyboard.press('Escape');
   }
   for(const width of [320,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
   await page.evaluate(()=>{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith('alfaro-import-context:'))localStorage.setItem(key,JSON.stringify({warehouse:'REMOVED',operation:'REMOVED',hours:'not-a-mode'}));}});
   await page.reload();if(!local)await page.locator('#scale-import-file').setInputFiles(FILE);
   await page.waitForFunction(local=>(local?document.querySelector('.offline-excel select'):document.querySelector('#scale-import-warehouse'))?.value==='ALM-01',local);
   assert.equal(await selects.nth(1).inputValue(),'OP-DEMO-01');assert.ok(['auto','keep'].includes(await selects.nth(2).inputValue()));
   assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Import defaults: demo and built PWA, first active choices, persistent manual context/hours, stale choices and 320/1440px passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
