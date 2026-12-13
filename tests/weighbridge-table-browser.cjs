/* Regression for a low-resolution 20-column weighbridge strip, not a clean prose ticket.
   The fixture is drawn at 1919 x 84 px with 11 px serif text and actual grid rules.
   It recreates the supplied layout with fictional personal identifiers. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Use a disposable alfaro_test_* API');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-MX',serviceWorkers:'block'});
  await context.route(UI+'/**',async route=>{const response=await route.fetch();await route.fulfill({response,...(route.request().resourceType()==='document'?{body:(await response.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{})});});
  await context.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(UI);await page.fill('#loginUser','QA_GUI');await page.fill('#loginPass','BasculaGuiTest2026');await page.click('#loginButton');
  await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-bascula');await page.waitForSelector('#wb-list[aria-busy="false"]');
  await page.click('#wb-new');const png=await page.evaluate(()=>{
   const headers=['FOLIO\nBASCULA','FECHA DE\nENTRADA','HORA DE\nENTRADA','FECHA DE\nSALIDA','HORA DE\nSALIDA','PLACAS','ORIGEN/DESTINO','TRANSPORTISTA','CONDUCTOR','CLIENTE/PROVEEDOR','PRODUCTO','PESO\nBRUTO','UNIDAD','PESO\nTARA','UNIDAD','PESO\nNETO','UNIDAD','PESO\nREMISIONES','UNIDAD','OBSERVACIONES\n(PLACAS CAJA)'];
   const values=['11310','7/10/26','09:41','7/10/26','12:14','QA1234','RESGUARDO-ASIPONA','N/A','MARIO PEREZ','ASIPONA-PAJARITOS','LENTEJA Y HARINA\nDE MAIZ','43,090','KG','16,530','KG','26,560','KG','26,000','KG','CAJA-123'];
   const widths=[81,81,81,86,78,75,145,135,160,161,114,65,65,53,65,53,65,80,63,132];
   const canvas=document.createElement('canvas');canvas.width=1919;canvas.height=84;const ctx=canvas.getContext('2d'),total=widths.reduce((a,b)=>a+b,0);
   ctx.fillStyle='#caedf9';ctx.fillRect(0,0,canvas.width,50);ctx.fillStyle='#fce4d6';ctx.fillRect(0,50,canvas.width,34);ctx.textAlign='center';ctx.textBaseline='middle';
   let x=0;
   for(let i=0;i<20;i++){const right=i===19?1919:Math.round(widths.slice(0,i+1).reduce((a,b)=>a+b,0)/total*1919),center=(x+right)/2;
    ctx.fillStyle='#000';ctx.font='bold 11px "Times New Roman"';const h=headers[i].split('\n');h.forEach((line,j)=>ctx.fillText(line,center,25+(j-(h.length-1)/2)*15));
    ctx.font='11px "Times New Roman"';const v=values[i].split('\n');v.forEach((line,j)=>ctx.fillText(line,center,67+(j-(v.length-1)/2)*14));
    ctx.fillStyle='#333';ctx.fillRect(right-1,0,2,84);x=right;
   }
   ctx.fillStyle='#333';ctx.fillRect(0,49,canvas.width,2);
   return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('#wb-photo',{name:'table-strip-qa.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  await page.waitForSelector('#wb-photo-editor:not([hidden])');assert.equal(await page.inputValue('#wb-ocr-layout'),'table');
  await page.click('#wb-read-photo');await page.waitForFunction(()=>!document.querySelector('#wb-read-photo').disabled,{},{timeout:180000});
  console.log('Table OCR status:',await page.locator('#wb-ocr-status').innerText());
  const text=await page.inputValue('#wb-ocr-text');console.log('Table OCR fixture result:\n'+text);
  assert.match(text,/PESO NETO:/);await page.click('[data-action="wbApplyOcr"]');
  for(const [field,value]of Object.entries({folio_bascula:'11310',fecha_entrada:'2026-10-07',hora_entrada:'09:41',fecha_salida:'2026-10-07',hora_salida:'12:14',placas:'QA1234',peso_bruto_kg:'43090',peso_tara_kg:'16530',peso_neto_kg:'26560',peso_remisiones_kg:'26000'}))assert.equal(await page.inputValue('#wb-'+field),value,field);
  assert.match(await page.inputValue('#wb-conductor'),/PEREZ/);assert.match(await page.inputValue('#wb-observaciones'),/123/);
  assert.deepEqual(errors,[]);console.log('Table OCR: narrow strip, grid removal, column mapping, dates, plates, driver, observations and all four weights passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
