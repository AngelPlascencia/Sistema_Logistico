const {seedDemoPage}=require('./helpers/demo-fixture.cjs');
/* Real composed interface, local demo data. No production API or database. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const url=process.env.ALFARO_DEMO_URL;assert.ok(url,'Set ALFARO_DEMO_URL');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await seedDemoPage(page,url);await page.waitForSelector('#wb-list [data-action=wbPick]');
  const route=async path=>{await page.evaluate(path=>location.hash=path,path);await page.waitForFunction(path=>location.hash==='#'+path,path);};
  await route('/sistema/sistema');await page.waitForSelector('#appearancePanel:visible');assert.equal(await page.locator('#pageTitle').innerText(),'Apariencia');assert.equal(await page.locator('#backupPanel').isVisible(),false);assert.equal(await page.locator('#offlineDialog').isVisible(),false);
  const nav=page.locator('[data-module-page=sistema] > nav');assert.deepEqual(await nav.locator('button:visible').allTextContents(),['Movimientos','Catálogos','Usuarios','Importaciones','Apariencia','Respaldos']);
  await nav.getByRole('button',{name:'Respaldos',exact:true}).click();await page.waitForSelector('#backupPanel:visible');assert.equal(await page.locator('#appearancePanel').isVisible(),false);assert.equal(await page.locator('#offlineDialog').isVisible(),false);assert.equal(await page.locator('#pageTitle').innerText(),'Respaldos');
  for(const width of [320,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:`/tmp/alfaro-minimal-backups-${width}.png`,fullPage:true});}
  await page.click('.offline-tools');await page.waitForSelector('#offlineDialog[open]');assert.equal(await page.locator('#backupPanel').isVisible(),false);assert.equal(await page.locator('#appearancePanel').isVisible(),false);assert.equal(await nav.isVisible(),false);
  await page.click('#nav-admin');await page.waitForSelector('#movement-central:visible');assert.equal(await page.locator('#offlineDialog').isVisible(),false);
  await route('/operacion/unidades');await page.waitForSelector('#wb-list [data-action=wbPick]');assert.equal(await page.locator('[data-action=wbExport]').isVisible(),false);assert.equal(await page.locator('[data-action=wbPrint]').isVisible(),false);assert.equal(await page.locator('[data-action=wbShowArchives]').isVisible(),false);
  await page.locator('#wb-list [data-action=wbPick]').first().click();await page.waitForSelector('#entry-wizard:not([hidden])');assert.equal(await page.locator('.wizard-footer').getByRole('button',{name:'Movimientos de esta unidad',exact:true}).count(),0);await page.getByRole('button',{name:'Opciones de la entrada',exact:true}).click();await page.getByRole('button',{name:'Movimientos de esta unidad',exact:true}).click();await page.waitForFunction(()=>location.hash.includes('/sistema/movimientos?ticket='));await page.waitForSelector('#movement-central:visible');
  await route('/inventario');await page.waitForSelector('#report-viewer table');
  assert.equal(await page.locator('.report-archive').evaluate(e=>e.open),false);await page.locator('.report-archive > summary').click();assert.equal(await page.locator('.report-archive').evaluate(e=>e.open),true);assert.equal(await page.getByRole('button',{name:'Consultar archivos',exact:true}).isVisible(),true);
  assert.deepEqual(errors,[]);console.log('Minimal navigation: isolated settings, single offline entry, single report engine and collapsible archive passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
