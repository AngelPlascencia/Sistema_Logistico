const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('../frontend/node_modules/typescript');
function moduleFrom(name,dependencies={},context={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../frontend/src/js/weighbridge/'+name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:key=>dependencies[key],Uint32Array,Float32Array,...context});return exports;}
const parser=moduleFrom('parser'),fields=moduleFrom('ticket-fields',{'./parser':parser}),{ticketRows,ticketMarkers,flattenLighting}=moduleFrom('ticket',{'./parser':parser,'./ticket-fields':fields});
const word=(text,x,y,w=90,h=20)=>({text,bbox:{x0:x,y0:y,x1:x+w,y1:y+h}});
test('ticket values are associated with labels by position, not OCR column order',()=>{
 const text=ticketRows([word('Folio',10,10),word('Peso Bruto',10,50,130),word('Peso Tara',10,90,130),word('Peso Neto',10,130,130),word('11520',500,11),word('43,220 kg',500,51,120),word('15,680 kg',500,91,120),word('27,540 kg',500,131,120)]);
 const values=parser.parseTicketText(text);assert.equal(values.folio_bascula,'11520');assert.equal(values.peso_bruto_kg,'43220');assert.equal(values.peso_tara_kg,'15680');assert.equal(values.peso_neto_kg,'27540');
 assert.equal(ticketMarkers('FIRMA BASCULA\nCHOFER UNIDAD\nMARINA\n07924'),0);
});
test('local illumination corrects a shadow without removing dark printed strokes',()=>{
 const width=192,height=128,pixels=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4,value=x<96?235:105;pixels[i]=pixels[i+1]=pixels[i+2]=value;pixels[i+3]=255;}
 for(let y=30;y<44;y++)for(let x=120;x<170;x++){const i=(y*width+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=25;}
 flattenLighting(pixels,width,height);assert.ok(pixels[(80*width+160)*4]>245);assert.ok(pixels[(35*width+140)*4]<80);assert.equal(pixels[3],255);
});
test('ASIPONA multiline products and consecutive small-unit weights preserve their actual values',()=>{
 const value=parser.parseTicketText('Folio : 11522\nFecha de Entrada : 17/10/2026 10:53:11a. m.\nFecha de Salida : 17/10/2026 11:36:36a. m.\nProducto : HARINA\nDE TRIGO, HARINA DE MAÍZ, ARROZ\nPeso Bruto : 2,990 kg\nPeso Tara : 1,860 kg\nPeso Neto : 1,130 kg\nObservaciones : N/A\nCLIENTE');
 assert.equal(value.producto,'HARINA DE TRIGO, HARINA DE MAÍZ, ARROZ');assert.equal(value.peso_neto_kg,'1130');assert.equal(value.hora_entrada,'10:53:11');assert.equal(value.observaciones,'N/A');
});
test('aligned separator noise is removed without changing letters inside a value',()=>{
 const text=ticketRows([word('Folio',10,10),word(':',300,10,8),word('11520',500,10),word('Peso Bruto',10,50,130),word(':',300,50,8),word('43,220 kg',500,50,120),word('Peso Tara',10,90,130),word(':',300,90,8),word('15,680 kg',500,90,120),word('Placas',10,130),word('E',300,130,9),word('QA526A16',500,130,140),word('Producto',10,170),word('S',300,170,9),word('E',500,170,12),word('FRIJOL',540,170,130)]);
 const fields=parser.parseTicketText(text);assert.equal(fields.placas,'QA526A16');assert.equal(fields.producto,'E FRIJOL');
});
function alignedTicket(){
 const rows=[['Folio','11311'],['Fecha de Entrada','07/10/2026 10:03:18a. m.'],['Fecha de Salida','07/10/2026 01:17:36p. m.'],['Placas','63AJ8H'],['Origen/Destino','ALMACEN-BODEGAS'],['Transportista','NA'],['Conductor','PEDRO A. HERNANDEZ LUNA TORRES'],['Cliente/Proveedor','ASIPONA-PAJARITOS'],['Producto','Harina'],['Peso Bruto','42,740 kg'],['Peso Tara','15,990 kg'],['Peso Neto','26,750 kg'],['Observaciones','211-29UF8Z']];
 return rows.flatMap(([label,value],i)=>{const y=120+i*50;return[word(label,100,y,190),word(':',320,y,6),word(value,400,y,Math.max(70,value.length*9)),word('W',1150,y,14)];});
}
test('ASIPONA field crops isolate values, ignoring rotated margin letters and the separate stamp',()=>{
 const input=[word('07916',1000,20,90,30),word('MARINA',300,55,130,30),...alignedTicket()];
 const regions=fields.fieldRegions(input,1200,900);assert.equal(regions.length,13);
 const plates=regions.find(r=>r.field==='placas'),observations=regions.find(r=>r.field==='observaciones');
 assert.ok(plates.x>320&&plates.x<400);assert.ok(plates.x+plates.width<550);
 assert.ok(observations.x+observations.width<600);
 assert.ok(regions.every(r=>r.x+r.width<1100&&r.y>=110));
});
test('multiline product stays within its field and label/value coordinates work at any scale',()=>{
 const input=alignedTicket().map(w=>({...w,bbox:{...w.bbox,y0:w.bbox.y0+(w.bbox.y0>520?30:0),y1:w.bbox.y1+(w.bbox.y0>520?30:0)}}));input.push(word('Agranel',400,550,90));
 const crop=fields.fieldRegions(input,1200,1000).find(r=>r.field==='producto');assert.ok(crop.y<520&&crop.y+crop.height>=570);
 const scaled=input.map(w=>({...w,bbox:Object.fromEntries(Object.entries(w.bbox).map(([k,v])=>[k,v*2]))}));
 const second=fields.fieldRegions(scaled,2400,2000).find(r=>r.field==='producto');assert.equal(second.x,crop.x*2);assert.equal(second.height,crop.height*2);
 assert.equal(fields.fieldRegions([...alignedTicket(),...alignedTicket().map(w=>({...w,bbox:{...w.bbox,y0:w.bbox.y0+1000,y1:w.bbox.y1+1000}}))],1200,2000).length,0);
 assert.equal(fields.fieldRegions([word('Folio',10,10),word('11311',100,10)],400,200).length,0);
});
test('conflicting identifiers stay pending rather than converting B/8, Z/2 or inventing missing digits',()=>{
 assert.equal(fields.agreeingIdentifier('placas','63AJ8H','63AJBH'),null);
 assert.equal(fields.agreeingIdentifier('placas','E3AJBH','63AJ8H'),null);
 assert.equal(fields.agreeingIdentifier('observaciones','211-29UF8Z','211-29UF 87'),null);
 assert.equal(fields.agreeingIdentifier('folio_bascula','11311','1131'),null);
 assert.equal(fields.agreeingIdentifier('placas','63 AJ8H','63AJ8H'),'63AJ8H');
 assert.equal(fields.agreeingIdentifier('observaciones','Caja con harina','Caja con harina'),'Caja con harina');
 const canonical=fields.formatTicketFields({folio_bascula:'11311',fecha_entrada:'2026-10-07',hora_entrada:'10:03:18',fecha_salida:'2026-10-07',hora_salida:'13:17:36',producto:'Harina Agranel',peso_bruto_kg:'42740',peso_tara_kg:'15990',peso_neto_kg:'26750'});
 const parsed=parser.parseTicketText(canonical);assert.equal(parsed.placas,undefined);assert.equal(parsed.observaciones,undefined);assert.equal(parsed.hora_salida,'13:17:36');assert.equal(parsed.producto,'Harina Agranel');assert.equal(parsed.peso_neto_kg,'26750');
});

test('field reading omits conflicting or low confidence identifiers even when whole-page OCR looked complete',async()=>{
 const fakeDocument={createElement:()=>({width:0,height:0,getContext:()=>({fillStyle:'',fillRect(){},drawImage(){}})})};
 const isolated=moduleFrom('ticket-fields',{'./parser':parser},{document:fakeDocument});
 const words=alignedTicket(),regions=isolated.fieldRegions(words,1200,900),values={folio_bascula:'11311',fecha_entrada:'07/10/2026 10:03:18a. m.',fecha_salida:'07/10/2026 01:17:36p. m.',placas:'63AJ8H',origen_destino:'ALMACEN-BODEGAS',transportista:'NA',conductor:'PEDRO A. HERNANDEZ LUNA TORRES',cliente_proveedor:'ASIPONA-PAJARITOS',producto:'Harina Agranel',peso_bruto_kg:'42,740 kg',peso_tara_kg:'15,990 kg',peso_neto_kg:'26,750 kg',observaciones:'211-29UF87'};
 const responses=[];
 for(const {field}of regions){responses.push({text:values[field],confidence:95});if(['folio_bascula','placas','observaciones'].includes(field))responses.push({text:field==='placas'?'63AJBH':values[field],confidence:field==='observaciones'?30:95});}
 const worker={setParameters:async()=>{},recognize:async()=>({data:responses.shift()})};
 const page={blocks:[{paragraphs:[{lines:[{words}]}]}],rotateRadians:0};
 const result=await isolated.readTicketFields({width:1200,height:900},page,worker,()=>{}),parsed=parser.parseTicketText(result.text);
 assert.equal(parsed.folio_bascula,'11311');assert.equal(parsed.placas,undefined);assert.equal(parsed.observaciones,undefined);assert.equal(parsed.hora_salida,'13:17:36');assert.equal(parsed.peso_neto_kg,'26750');
 assert.ok(result.uncertainFields.includes('placas'));assert.ok(result.uncertainFields.includes('observaciones'));assert.equal(responses.length,0);
});
test('canonical text retains standalone times and remittance weight on generic tickets',()=>{
 const text=fields.formatTicketFields({hora_entrada:'08:01',hora_salida:'09:25',peso_remisiones_kg:'26000',placas:'QA-123'});
 const result=parser.parseTicketText(text);assert.equal(result.hora_entrada,'08:01');assert.equal(result.hora_salida,'09:25');assert.equal(result.peso_remisiones_kg,'26000');
});

test('OCR total advances once across worker resets, skipped passes and verification',()=>{
 const {OcrRunProgress}=moduleFrom('progress'),values=[],run=new OcrRunProgress(v=>values.push(v));
 for(const [start,end]of [[0,.1],[.15,.2],[.35,.45],[.45,.55],[.55,.65],[.65,.75],[.95,.99]]){
  run.stage(start,end);for(const value of [0,.5,1,0,.7,1])run.update(value);
 }
 run.update(NaN);run.update(Infinity);assert.equal(values[0],0);assert.ok(values.at(-1)<1);
 run.finish();assert.equal(values.at(-1),1);assert.ok(values.every((value,index)=>index===0||value>=values[index-1]));
 const retry=[];new OcrRunProgress(v=>retry.push(v));assert.equal(retry[0],0);
});
