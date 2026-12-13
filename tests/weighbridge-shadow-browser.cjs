/* Reconstructed ASIPONA layouts, not the user's original photo files. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||''),'Set disposable API/UI/database URLs');
(async()=>{
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1100},locale:'es-MX',serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await context.route(UI+'/**',async route=>{const response=await route.fetch();if(route.request().resourceType()==='document')return route.fulfill({response,body:(await response.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)});await route.fulfill({response});});await context.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
  await page.goto(UI);await page.fill('#loginUser','QA_GUI');await page.fill('#loginPass','BasculaGuiTest2026');await page.click('#loginButton');await page.waitForSelector('#loginDialog',{state:'hidden'});await page.click('#nav-bascula');await page.waitForSelector('#wb-list[aria-busy="false"]');
  const cases=[{folio:'11520',date:'16/10/2026',bruto:'43,220',tara:'15,680',neto:'27,540',producto:['HARINA','DE TRIGO, HARINA DE MAIZ, ARROZ'],angle:90,manual:true},
   {folio:'11521',date:'16/10/2026',bruto:'42,860',tara:'16,530',neto:'26,330',producto:['FRIJOL'],angle:90},
   {folio:'11522',date:'17/10/2026',bruto:'2,990',tara:'1,860',neto:'1,130',producto:['FRIJOL'],angle:180}];
  for(const [index,item]of cases.entries()){
   await page.click('.wb-subnav [data-view="query"]');await page.click('#wb-new');
   const data=await page.evaluate(item=>{
    const c=document.createElement('canvas');c.width=1600;c.height=1100;const x=c.getContext('2d');x.fillStyle='#e5e3dc';x.fillRect(0,0,c.width,c.height);x.fillStyle='#242424';x.font='bold 40px Arial';x.fillText('MARINA',140,90);x.font='bold 25px Arial';x.fillText('SERVICIO PESAJE DE UNIDAD',650,85);x.fillText('ASIPONA PAJARITOS',700,130);x.font='22px Arial';x.fillText('Ticket Salida',760,165);x.fillText('Material Recibido',760,195);
    const rows=[['Folio',item.folio],['Fecha de Entrada',item.date+' 08:55:52a. m.'],['Fecha de Salida',item.date+' 03:01:20p. m.'],['Placas','QA526A16'],['Origen/Destino','ALMACEN-BODEGAS 2'],['Transportista','N/A'],['Conductor','PERSONA DE PRUEBA'],['Cliente/Proveedor','ASIPONA-PAJARITOS'],['Producto',item.producto[0]]];
    let y=260;for(const [label,value]of rows){x.fillText(label,260,y);x.fillText(':',565,y);x.fillText(value,625,y);y+=38;}for(const line of item.producto.slice(1)){x.fillText(line,625,y);y+=38;}y+=25;
    for(const [label,value]of [['Peso Bruto',item.bruto+' kg'],['Peso Tara',item.tara+' kg'],['Peso Neto',item.neto+' kg'],['Observaciones','QA-CAJA123']]){x.fillText(label,260,y);x.fillText(':',565,y);x.fillText(value,625,y);y+=38;}
    x.font='bold 30px Arial';x.fillText('FIRMA BASCULA',90,1030);x.fillText('CHOFER UNIDAD',1130,1030);x.font='bold 42px Arial';x.fillText('BASCULA 2',1180,720);x.font='18px Arial';x.fillText('Administración del Sistema Portuario Nacional',350,1070);
    const shadow=x.createLinearGradient(600,0,1500,0);shadow.addColorStop(0,'rgba(55,35,10,0)');shadow.addColorStop(.6,'rgba(55,35,10,.46)');shadow.addColorStop(1,'rgba(55,35,10,.65)');x.fillStyle=shadow;x.fillRect(0,0,1600,1100);
    const rotated=document.createElement('canvas');rotated.width=item.angle%180?1200:1700;rotated.height=item.angle%180?1700:1200;const r=rotated.getContext('2d');r.fillStyle='#b9b5aa';r.fillRect(0,0,rotated.width,rotated.height);r.translate(rotated.width/2,rotated.height/2);r.rotate((item.angle+2)*Math.PI/180);r.drawImage(c,-800,-550);return rotated.toDataURL('image/jpeg',.8).split(',')[1];
   },item);
   await page.setInputFiles('#wb-photo',{name:'ticket-shadow-'+index+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(data,'base64')});await page.waitForSelector('#wb-photo-editor:not([hidden])');if(index===1)await page.selectOption('#wb-ocr-layout','block');if(item.manual)await page.click('[data-action="wbRotate"][data-direction="-90"]');
   if(index===1)await page.fill('#wb-conductor','EDICION MANUAL');
   await page.click('#wb-read-photo');await page.waitForFunction(()=>!document.querySelector('#wb-read-photo').disabled&&document.querySelector('#wb-ocr-text').value.length>0,{},{timeout:180000});console.log('Ticket '+item.folio+' OCR:\n'+await page.inputValue('#wb-ocr-text'));
   for(const [field,expected]of Object.entries({folio_bascula:item.folio,placas:'QA526A16',peso_bruto_kg:item.bruto.replaceAll(',',''),peso_tara_kg:item.tara.replaceAll(',',''),peso_neto_kg:item.neto.replaceAll(',',''),fecha_entrada:item.date==='17/10/2026'?'2026-10-17':'2026-10-16',hora_entrada:'08:55:52',hora_salida:'15:01:20'}))assert.equal(await page.inputValue('#wb-'+field),expected,'ticket '+index+' '+field);
   assert.equal(await page.inputValue('#wb-conductor'),index===1?'EDICION MANUAL':'PERSONA DE PRUEBA');assert.equal(await page.locator('#wb-ocr-reviewed').isChecked(),false);assert.equal(await page.inputValue('#wb-observaciones'),'QA-CAJA123');
   if(index===0)assert.equal(await page.inputValue('#wb-producto'),'HARINA DE TRIGO, HARINA DE MAIZ, ARROZ');
  }
  assert.deepEqual(errors,[]);await page.click('[data-action="logout"]');assert.equal(await page.inputValue('#wb-ocr-text'),'');console.log('Shadow OCR browser: three reconstructed tickets, manual 90° rotation, automatic 90°/180° orientation, shadows, two-column rows, multiline product, four/five-digit weights, Spanish times, automatic suggestions, preserved manual edits and required review passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
