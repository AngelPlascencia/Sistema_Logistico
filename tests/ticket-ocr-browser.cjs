/* Real local Tesseract with a generated ASIPONA-style ticket, no DB/API access. */
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright'),esbuild=require('../frontend/node_modules/esbuild');
(async()=>{
 const frontend=path.join(__dirname,'../frontend');
 const bundle=await esbuild.build({stdin:{contents:"export {readTicket} from './src/js/weighbridge/ticket';export {parseTicketText} from './src/js/weighbridge/parser';export {readTicketFields} from './src/js/weighbridge/ticket-fields';export {createTicketWorker} from './src/js/ocr/engine';",resolveDir:frontend},bundle:true,write:false,format:'esm',platform:'browser'});
 const server=http.createServer((req,res)=>{
  if(req.url==='/reader.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].contents);return;}
  if(/^\/ocr\/[a-z0-9_.-]+$/.test(req.url)){const file=path.join(frontend,'dist',req.url);if(fs.existsSync(file)){if(file.endsWith('.js'))res.setHeader('Content-Type','text/javascript');if(file.endsWith('.wasm'))res.setHeader('Content-Type','application/wasm');fs.createReadStream(file).pipe(res);return;}}
  res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="es"><title>OCR aislado</title><body></body></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
 const page=await browser.newPage();page.setDefaultTimeout(150000);page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
 await page.goto('http://127.0.0.1:'+server.address().port);
 const result=await page.evaluate(async()=>{
  const {readTicket,parseTicketText,readTicketFields,createTicketWorker}=await import('/reader.js');
  const worker=await createTicketWorker(()=>{});
  try{
   const source=document.createElement('canvas');source.width=1450;source.height=1150;const ctx=source.getContext('2d');
   ctx.fillStyle='#e5e6e1';ctx.fillRect(0,0,source.width,source.height);ctx.fillStyle='#184f4b';ctx.font='bold 44px Arial';ctx.fillText('MARINA',450,75);ctx.fillStyle='#a63b50';ctx.fillText('07916',100,85);
   ctx.fillStyle='#222';ctx.font='24px Arial';ctx.fillText('SERVICIO PESAJE DE UNIDAD',440,130);ctx.fillText('ASIPONA PAJARITOS',500,165);ctx.fillText('Ticket Salida',550,200);
   const rows=[['Folio','11311'],['Fecha de Entrada','07/10/2026 10:03:18a. m.'],['Fecha de Salida','07/10/2026 01:17:36p. m.'],['Placas','63AJ8H'],['Origen/Destino','ALMACEN-BODEGAS'],['Transportista','NA'],['Conductor','PEDRO A. HERNANDEZ LUNA TORRES'],['Cliente/Proveedor','ASIPONA-PAJARITOS'],['Producto','Harina'],['','Agranel'],['Peso Bruto','42,740 kg'],['Peso Tara','15,990 kg'],['Peso Neto','26,750 kg'],['Observaciones','211-29UF8Z']];
   rows.forEach(([label,value],i)=>{const y=275+i*43;if(label){ctx.fillText(label,180,y);ctx.fillText(':',520,y);}ctx.fillText(value,600,y);});
   ctx.fillText('CLIENTE',180,915);ctx.font='bold 44px Arial';ctx.fillText('FIRMA BASCULA',300,1030);ctx.fillText('CHOFER UNIDAD',900,1030);
   ctx.save();ctx.translate(1360,300);ctx.rotate(Math.PI/2);ctx.font='bold 38px Arial';ctx.fillText('BASCULA 2 OBSERVACIONES',0,0);ctx.restore();
   const shadow=ctx.createLinearGradient(0,0,1450,0);shadow.addColorStop(0,'rgba(0,0,0,.25)');shadow.addColorStop(.6,'rgba(0,0,0,0)');ctx.fillStyle=shadow;ctx.fillRect(0,0,1450,1150);
   const rotated=document.createElement('canvas');rotated.width=1150;rotated.height=1450;const r=rotated.getContext('2d');r.translate(1150,0);r.rotate(Math.PI/2+0.025);r.drawImage(source,0,0);
   const stages=[],trace=[];const tracked={setParameters:async p=>worker.setParameters(p),recognize:async(...args)=>{const r=await worker.recognize(...args);trace.push({stage:stages.at(-1),text:r.data.text,confidence:r.data.confidence,deskew:r.data.rotateRadians});return r;}};const start=performance.now();const result=await readTicket(rotated,tracked,label=>stages.push(label));
   const invalidImage=await readTicketFields(source,{blocks:[],rotateRadians:.025,imageColor:'data:image/png;base64,AA=='},worker,()=>{});if(invalidImage!==null)throw new Error('Missing page fallback for invalid internal image');
   return {...result,values:parseTicketText(result.text),stages,trace,seconds:(performance.now()-start)/1000};
  }finally{await worker.terminate();}
 });
 console.log(JSON.stringify({...result,trace:undefined},null,2));
 assert.ok(result.trace.some(t=>Math.abs(t.deskew??0)>0),'Exercise the deskewed image decode');assert.equal(result.strategy,'fields');assert.ok(result.stages.some(s=>s==='Comprobando Placas'));
 const values=result.values;
 for(const [key,value]of Object.entries({folio_bascula:'11311',fecha_entrada:'2026-10-07',hora_entrada:'10:03:18',fecha_salida:'2026-10-07',hora_salida:'13:17:36',conductor:'PEDRO A. HERNANDEZ LUNA TORRES',peso_bruto_kg:'42740',peso_tara_kg:'15990',peso_neto_kg:'26750'}))assert.equal(values[key],value,key);
 for(const [key,value,label]of [['placas','63AJ8H','Placas'],['observaciones','211-29UF8Z','Observaciones']]){if(values[key]!==undefined)assert.equal(values[key],value,key);else assert.ok(result.warnings.includes(label),'Pending '+label+' must be explicit');}
 assert.match(values.producto,/Harina\s+Agranel/i);assert.ok(!/MARINA|FIRMA|07916/.test(result.text));assert.ok(result.seconds<150);
 console.log('Real OCR: rotated shadowed ticket, per-field strategy, multiline product, correct or explicitly pending identifiers, date/time and weights passed.');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
