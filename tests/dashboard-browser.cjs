/* Disposable demo data only. Screenshot fixtures are never bundled in the demo. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {seedDemoPage}=require('./helpers/demo-fixture.cjs');
const url=process.env.ALFARO_DEMO_URL;assert.ok(url,'Set ALFARO_DEMO_URL');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1050},reducedMotion:'reduce',serviceWorkers:'block'}),page=await context.newPage(),errors=[],network=[];
  page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().split('#')[0]!==url.split('#')[0])network.push(r.url());});
  await seedDemoPage(page,url,{overview:true});await page.waitForSelector('.overview-value');
  assert.equal(await page.locator("#nav-croquis,#croquis,#sp-canvas").count(),0);await page.fill(".overview input[placeholder='Meta opcional']","6");assert.equal(await page.locator(".overview progress").evaluate(p=>p.value),50);
  assert.deepEqual(await page.locator('.overview-value strong').allTextContents(),['44','3','41','1']);
  assert.match(await page.locator('.balance-strip').innerText(),/560 kg/);
  const download=page.waitForEvent('download');
  await page.locator('.shipment button').click();
  const csv=require('node:fs').readFileSync(await (await download).path(),'utf8');
  assert.ok(csv.includes('BUQ-01')&&csv.includes('PRD-001'));
  await page.click('.overview-chart-data summary');assert.equal(await page.locator('.overview-chart-data tbody tr').count(),1);
  await page.locator('.overview-filters select').first().selectOption('ALM-01');
  await page.waitForFunction(()=>document.querySelector('.overview-value strong')?.textContent==='26');
  assert.deepEqual(await page.locator('.overview-value strong').allTextContents(),['26','3','23','1']);
  await page.locator('.overview-filters select').first().selectOption('BUQ-01');await page.waitForFunction(()=>document.querySelector('.overview-value strong')?.textContent==='0');assert.deepEqual(await page.locator('.overview-value strong').allTextContents(),['0','3','3','0']);
  await page.locator('.overview-filters select').first().selectOption('');await page.waitForFunction(()=>document.querySelector('.overview-value strong')?.textContent==='44');
  assert.equal(await page.locator('.shipment input').inputValue(),'6');
  await page.click('[data-calendar="overview-period"]');await page.waitForSelector('#calendarDialog[open]');await page.keyboard.press('Escape');
  await page.click('#console-contrast');assert.equal(await page.locator('html').getAttribute('data-console-effective'),'dark');
  await page.reload();await page.waitForSelector('.overview-value');assert.equal(await page.locator('html').getAttribute('data-console-effective'),'dark');
  await context.setOffline(true);await page.getByRole('button',{name:'Actualizar',exact:true}).click();await page.waitForSelector('.overview-value');
  assert.deepEqual(await page.locator('.overview-value strong').allTextContents(),['44','3','41','1']);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+width);await page.screenshot({path:`/tmp/alfaro-dashboard-dark-${width}.png`,fullPage:true});}
  await page.click('#console-contrast');await page.setViewportSize({width:1440,height:1050});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:'/tmp/alfaro-dashboard-light-1440.png',fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(network,[]);console.log('Overview: real fixture metrics, filters, calendar, contrast persistence, offline, 320/390/768/1440px, zero resource/API requests passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
