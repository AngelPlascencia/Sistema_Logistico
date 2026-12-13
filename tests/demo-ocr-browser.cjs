/* Real OCR in the single-file demo, offline after load. No API or fixtures on a server. */
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const url=process.env.ALFARO_DEMO_URL;
assert.ok(url,'Set ALFARO_DEMO_URL to the standalone demo URL');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:1000}}),page=await context.newPage(),requests=[],errors=[],workers=[];
  page.setDefaultTimeout(180000);
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
  page.on('request',r=>{if(!r.url().startsWith('blob:')&&!r.url().startsWith('data:')&&r.url().split('#')[0]!==url.split('#')[0])requests.push(r.url());});
  page.on('worker',worker=>workers.push(worker));
  await page.goto(url);await page.waitForSelector('#initialSetupDialog[open]');await page.getByRole('button',{name:'Usar valores predeterminados',exact:true}).click();await page.waitForSelector('#initialSetupDialog',{state:'hidden'});await context.setOffline(true);
  await page.evaluate(()=>{location.hash='/operacion/nueva';});await page.waitForSelector('#wb-folio_bascula:visible');
  await page.fill('#wb-conductor','CAPTURA MANUAL');
  const image=await page.evaluate(()=>{
   const c=document.createElement('canvas');c.width=1400;c.height=1050;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='black';ctx.font='28px Arial';
   const rows=[['Folio','55123'],['Fecha de Entrada','07/10/2026 10:03:18a. m.'],['Fecha de Salida','07/10/2026 01:17:36p. m.'],['Placas','63AJ8H'],['Origen/Destino','ALMACEN-BODEGAS'],['Transportista','NA'],['Conductor','PEDRO HERNANDEZ LUNA'],['Cliente/Proveedor','ASIPONA-PAJARITOS'],['Producto','LENTEJA'],['Peso Bruto','42,740 kg'],['Peso Tara','15,990 kg'],['Peso Neto','26,750 kg'],['Observaciones','211-29UF8Z']];
   rows.forEach(([label,value],i)=>{const y=90+i*65;ctx.fillText(label,70,y);ctx.fillText(':',480,y);ctx.fillText(value,550,y);});
   // Sideways source exercises actual rotation controls before recognition.
   const r=document.createElement('canvas');r.width=c.height;r.height=c.width;const x=r.getContext('2d');x.translate(r.width,0);x.rotate(Math.PI/2+0.025);x.drawImage(c,0,0);return r.toDataURL().split(',')[1];
  });
  await page.click('[data-action=wbChoosePhoto]');await page.locator('#wb-scan-files').setInputFiles({name:'ticket-real.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});await page.click('#wb-scan-use');await page.waitForSelector('#wb-photo-editor:not([hidden])');
  await page.locator('[data-action=wbRotate][data-direction="-90"]').click();await page.click('[data-action=wbResetCrop]');
  await page.evaluate(()=>{
   globalThis.ocrTestProgress=[];const node=document.querySelector('#wb-ocr-progress progress');
   new MutationObserver(()=>globalThis.ocrTestProgress.push(Number(node.value))).observe(node,{attributes:true,attributeFilter:['value']});
  });
  await page.click('#wb-read-photo');await page.waitForFunction(()=>!document.querySelector('#wb-read-photo').disabled);assert.equal(await page.locator('#wb-ocr-progress progress').evaluate(e=>String(e.value)), '100', await page.locator('#wb-ocr-status').innerText());
  console.log(await page.inputValue('#wb-ocr-text'));
  for(const [name,value] of Object.entries({folio_bascula:'55123',hora_entrada:'10:03:18',hora_salida:'13:17:36',peso_bruto_kg:'42740',peso_tara_kg:'15990',peso_neto_kg:'26750',conductor:'CAPTURA MANUAL'}))assert.equal(await page.inputValue('#wb-'+name),value,name);
  assert.equal(await page.isChecked('#wb-ocr-reviewed'),false,'Human review remains required');
  const progress=await page.evaluate(()=>globalThis.ocrTestProgress);assert.ok(progress.length>5);assert.equal(progress.at(-1),100);assert.ok(progress.every((value,i)=>i===0||value>=progress[i-1]));
  assert.ok(workers.length>0,'A real local OCR worker must run');
  await page.screenshot({path:'/tmp/alfaro-demo-real-ocr.png',fullPage:true});
  // A second real reading must use changed pixels rather than a canned result.
  await page.fill('#wb-folio_bascula','');await page.fill('#wb-peso_bruto_kg','');await page.fill('#wb-peso_tara_kg','');await page.fill('#wb-peso_neto_kg','');
  const second=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1400;c.height=500;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='black';ctx.font='34px Arial';[['Folio','66224'],['Peso Bruto','32,500 kg'],['Peso Tara','12,500 kg'],['Peso Neto','20,000 kg']].forEach(([k,v],i)=>{ctx.fillText(k+' :',80,90+i*90);ctx.fillText(v,600,90+i*90);});return c.toDataURL().split(',')[1];});
  await page.click('[data-action=wbChoosePhoto]');await page.locator('#wb-scan-files').setInputFiles({name:'ticket-diferente.png',mimeType:'image/png',buffer:Buffer.from(second,'base64')});await page.click('#wb-scan-use');await page.waitForSelector('#wb-photo-editor:not([hidden])');await page.click('#wb-read-photo');await page.waitForFunction(()=>!document.querySelector('#wb-read-photo').disabled);assert.equal(await page.locator('#wb-ocr-progress progress').evaluate(e=>String(e.value)), '100', await page.locator('#wb-ocr-status').innerText());
  for(const [name,value]of Object.entries({folio_bascula:'66224',peso_bruto_kg:'32500',peso_tara_kg:'12500',peso_neto_kg:'20000'}))assert.equal(await page.inputValue('#wb-'+name),value,name);
  assert.ok(workers.length>=2,'Each image starts a real worker');assert.equal(page.workers().length,0,'Workers terminate after each reading');
  assert.deepEqual(requests,[],'No network requests, including OCR assets');assert.deepEqual(errors,[]);
  console.log('Demo OCR passed offline: real images, rotation, distinct results, manual protection, monotonic progress and no API/resources.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
