const {seedDemoPage}=require('./helpers/demo-fixture.cjs');
/* Built PWA + real service worker, with a local demo transport instead of a database. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{build}=require('../frontend/node_modules/esbuild');
const UI=process.env.ALFARO_OFFLINE_UI_URL;assert.ok(UI,'Serve frontend/dist on localhost and set ALFARO_OFFLINE_UI_URL');
(async()=>{
 const transport=fs.readFileSync(path.join(__dirname,'../demo/runtime.js'),'utf8').split("sessionStorage.setItem('alfaro_demo_token'")[0];
 const mock=await build({stdin:{contents:transport,resolveDir:path.join(__dirname,'../demo'),sourcefile:'transport.js'},bundle:true,write:false,format:'iife',target:'es2022'});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
  await context.addInitScript({content:mock.outputFiles[0].text+"\nsessionStorage.setItem('alfaro_token','demo-test');"});
  await context.route(UI+'/**',async route=>{const r=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response:r,body:(await r.text()).replace('name="alfaro-api-base" content=""','name="alfaro-api-base" content="https://demo.alfaro.invalid"')}:{response:r});});
  await seedDemoPage(page,UI);await page.waitForSelector('#wb-list [data-action=wbPick]');
  await page.evaluate(()=>{const b=document.createElement('button');b.dataset.route='/sistema/sistema?panel=offline';document.body.append(b);b.click();b.remove();});
  // Real service worker prepares static assets and OCR locally, independent of the mock API.
  await page.waitForFunction(()=>document.querySelector('#offline-ready-status').textContent.includes('Interfaz y OCR preparados'),null,{timeout:120000});
  await page.click('#offline-prepare');
  await page.waitForFunction(()=>document.querySelector('#offline-ready-status').textContent.includes('ya tiene'));
  async function check(){await page.click('#offline-check');}
  await check();await page.waitForFunction(()=>document.querySelector('#offline-connection-status').textContent.includes('API responde'));
  await page.evaluate(()=>{const original=globalThis.fetch;globalThis.fetch=(url,opts)=>String(url).endsWith('/health')?Promise.reject(new TypeError('offline test')):original(url,opts);});
  await check();await page.waitForFunction(()=>document.querySelector('#offline-connection-status').textContent.includes('No se pudo conectar'));assert.equal(await page.locator('#offline-check').isDisabled(),false);
  assert.deepEqual(errors,[]);console.log('Built PC PWA: real SW/OCR cache, repeated preparation, health success/failure and retry feedback passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
