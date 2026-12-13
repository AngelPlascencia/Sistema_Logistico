const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const expected=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../docs/MAPA_PWA.json'),'utf8'));
const URL=process.env.ALFARO_MAP_URL;assert.ok(URL,'Serve docs and set ALFARO_MAP_URL');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true,serviceWorkers:'block'}),page=await context.newPage(),errors=[],requests=[];
  page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));
  await page.goto(URL);await page.waitForSelector('#tree-view .tree-root');
  assert.equal(await page.locator('#tree-view > details').count(),expected.sections.length);
  assert.equal(await page.locator('#tree-view [data-node]').count(),expected.coverage.nodes);
  assert.equal(await page.locator('#section-filter option').count(),expected.sections.length+1);
  assert.match(await page.locator('#coverage').innerText(),/11 rutas/);
  assert.equal(await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(node=>node.id);return ids.length===new Set(ids).size;}),true,'Unique IDs across tree and window copies');
  await page.fill('#search','restaurar respaldo');assert.match(await page.locator('#status').innerText(),/filtrados/);
  await page.click('[data-view=windows]');assert.equal(await page.locator('.window-card:visible').count(),1);assert.match(await page.locator('.window-card:visible').innerText(),/RESTAURAR/);
  await page.click('#clear');await page.click('[data-view=inventory]');const normal=await page.locator('#inventory-view tbody tr').count();
  await page.check('#technical');assert.ok(await page.locator('#inventory-view tbody tr').count()>normal);
  await page.fill('#search','wb-folio_bascula');assert.ok(await page.locator('#inventory-view tbody tr').count()>0);assert.match(await page.locator('#inventory-view').innerText(),/wb-folio_bascula/);
  await page.click('#clear');await page.click('[data-view=tree]');await page.selectOption('#kind-filter','campo');assert.ok((await page.locator('#tree-view .tree-leaf:visible .badge').evaluateAll(nodes=>nodes.map(node=>node.dataset.kind))).every(kind=>['campo','opción'].includes(kind)));await page.click('#clear');await page.locator('#section-nav [data-target=plano]').click();assert.equal(await page.locator('#section-filter').inputValue(),'plano');assert.equal(await page.locator('#tree-view > details:visible').count(),1);
  await page.click('#overview a[href="#resumen"]');assert.equal(await page.locator('#section-filter').inputValue(),'resumen');
  await page.click('#clear');await page.click('#expand');assert.equal(await page.locator('#tree-view details:not([open])').count(),0);
  await page.click('#collapse');assert.equal(await page.locator('#tree-view details[open]').count(),0);
  await page.fill('#search','texto sin coincidencias abcxyz');assert.equal(await page.locator('#empty').isVisible(),true);await page.click('#clear');
  const downloading=page.waitForEvent('download');await page.click('#download-json');const download=await downloading;await download.saveAs('/tmp/alfaro-pwa-map-export.json');
  const exported=JSON.parse(fs.readFileSync('/tmp/alfaro-pwa-map-export.json'));assert.equal(exported.coverage.routes,11);assert.equal(exported.coverage.nodes,expected.coverage.nodes);
  await page.uncheck('#technical');await page.click('#expand');
  for(const width of [320,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+width);await page.screenshot({path:`/tmp/alfaro-pwa-map-${width}.png`,fullPage:false});}
  await context.setOffline(true);await page.fill('#search','calendario');assert.ok(await page.locator('#tree-view [data-node]:visible').count()>0);await page.click('#clear');
  await page.pdf({path:process.env.ALFARO_MAP_PDF||'/tmp/alfaro-pwa-map.pdf',format:'A4',printBackground:true,preferCSSPageSize:true,displayHeaderFooter:true,headerTemplate:'<span></span>',footerTemplate:'<div style="font:9px Arial;color:#64748b;width:100%;text-align:center">Alfaro Marine · Mapa funcional · <span class="pageNumber"></span> / <span class="totalPages"></span></div>'});
  assert.deepEqual(errors,[]);assert.equal(requests.filter(url=>url!==URL).length,0,'Standalone map needs no API, scripts, fonts or external resources');
  console.log('PWA map: 811 nodes, 11 routes, unique IDs, search, section/type views, source inventory, navigation, expand/collapse, JSON export, offline, printing and 320/768/1440px passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
