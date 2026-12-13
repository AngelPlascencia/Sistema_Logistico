const {seedDemoPage}=require('./helpers/demo-fixture.cjs');
/* Navigation/role rendering only: built PWA with an in-memory test transport. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{build}=require('../frontend/node_modules/esbuild');
const UI=process.env.ALFARO_SIDEBAR_UI_URL;assert.ok(UI,'Serve frontend/dist and set ALFARO_SIDEBAR_UI_URL');
(async()=>{
 const transport=fs.readFileSync(path.join(__dirname,'../demo/runtime.js'),'utf8').split("sessionStorage.setItem('alfaro_demo_token'")[0];
 const mock=await build({stdin:{contents:transport,resolveDir:path.join(__dirname,'../demo'),sourcefile:'transport.js'},bundle:true,write:false,format:'iife',target:'es2022'});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  for(const [username,role,simplified,permissions,expected]of [['ADMIN','ADMIN',false,['recepcion','bascula','carga'],5],['SUPERVISOR','SUPERVISOR',false,['recepcion','bascula','carga'],5],['BODEGA2','OPERADOR',true,['recepcion','bascula','carga'],2],['BASCULA','OPERADOR',true,['bascula'],2],['LECTURA','CONSULTA',false,[],5]]){
   const profile={username,role,simplified,permissions,active:true,database_epoch:'demo-local',operation_code:simplified?'OP-DEMO-01':null,operation_name:simplified?'Operación de prueba':null};
   const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
   await context.addInitScript({content:mock.outputFiles[0].text+`\nconst profile=${JSON.stringify(profile)},transport=globalThis.fetch;globalThis.fetch=async(input,opts)=>{const pathname=new URL(typeof input==='string'?input:input.url).pathname;if(pathname==='/auth/me')return new Response(JSON.stringify(profile));if(pathname==='/auth/operator-context'){const values=await Promise.all(['/catalogos/productos','/catalogos/bodegas','/catalogos/operaciones'].map(async path=>(await transport('https://demo.alfaro.invalid'+path)).json()));return new Response(JSON.stringify({products:values[0],warehouses:values[1],operation:values[2][0],mixed:[]}));}return transport(input,opts);};sessionStorage.setItem('alfaro_token','sidebar-test');`});
   await context.route(UI+'/**',async route=>{const r=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response:r,body:(await r.text()).replace('name="alfaro-api-base" content=""','name="alfaro-api-base" content="https://demo.alfaro.invalid"')}:{response:r});});
   await seedDemoPage(page,UI);await page.waitForSelector('#loginDialog',{state:'hidden'});await page.waitForSelector('#wb-list [data-action=wbPick]');
   assert.equal(await page.locator('[data-quick-catalog]:not([hidden])').count(),['ADMIN','SUPERVISOR'].includes(username)?6:0,'Catalog creation shortcuts respect profile');
   await page.locator('#nav-bascula').focus();await page.keyboard.press('ArrowDown');assert.equal(await page.evaluate(()=>document.activeElement.id),simplified?'nav-admin':'nav-inventario','Hidden modules are skipped');await page.keyboard.press('End');assert.equal(await page.evaluate(()=>document.activeElement.matches('.offline-tools')),true);await page.keyboard.press('Home');assert.equal(await page.evaluate(()=>document.activeElement.id),simplified?'nav-bascula':'nav-dashboard');
   for(const width of [320,768,1440]){
    await page.setViewportSize({width,height:1000});assert.equal(await page.locator('.main-nav button:visible').count(),expected,username);assert.equal(await page.locator('.sidebar').evaluate(e=>e.inert),false);
    assert.ok(await page.evaluate(()=>document.querySelector('.workspace').getBoundingClientRect().left>=document.querySelector('.sidebar').getBoundingClientRect().right-1));
    if(simplified){assert.equal(await page.locator('#nav-inventario').isVisible(),false);assert.equal(await page.locator('#nav-croquis').isVisible(),false);}
    await page.locator('#nav-admin').click();await page.waitForFunction(()=>location.pathname.startsWith('/sistema/'));assert.equal(await page.locator('.sidebar').evaluate(e=>e.inert),false);
    await page.locator('#nav-bascula').click();await page.waitForFunction(()=>location.pathname==='/operacion/unidades');
    await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));assert.equal(await page.locator('.sidebar').evaluate(e=>Math.round(e.getBoundingClientRect().top)),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   await page.click('.offline-tools');await page.waitForURL(UI+'/sistema/sistema?panel=offline');await page.waitForSelector('#offlineDialog[open]');await page.waitForFunction(()=>document.activeElement.id==='offline-title');assert.equal(await page.locator('#appearancePanel').isVisible(),false);assert.equal(await page.locator('#backupPanel').isVisible(),false);assert.equal(await page.locator('#pageTitle').innerText(),'Sin conexión y borradores');assert.equal(await page.locator('.offline-tools').getAttribute('aria-current'),'page');assert.equal(await page.locator('[data-action=closeOfflineTools]').isVisible(),false);for(const width of [320,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));if(username==='ADMIN')await page.screenshot({path:`/tmp/alfaro-offline-direct-${width}.png`,fullPage:true});}
   await page.locator('#nav-admin').click();assert.equal(await page.locator('.offline-tools').getAttribute('aria-current'),null);
   await page.locator('#nav-admin').focus();await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.matches('.offline-tools')),true);assert.equal(await page.locator('.offline-tools .navigation-icon').count(),1);
   await page.click('[data-action=logout]');await page.waitForSelector('#loginDialog[open]');assert.equal(await page.locator('.sidebar').isVisible(),false);assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Permanent sidebar: ADMIN/BODEGA2/scale-only/read-only visibility, routes, fixed scrolling, keyboard, logout and 320/768/1440px passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
