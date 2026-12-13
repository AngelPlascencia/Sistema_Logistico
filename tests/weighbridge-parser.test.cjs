const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ts=require('../frontend/node_modules/typescript');
const source=fs.readFileSync(require('node:path').join(__dirname,'../frontend/src/js/weighbridge/parser.ts'),'utf8');
const exportsObject={};
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObject});
const {parseWeight,parseTicketText}=exportsObject;
test('Spanish weighbridge values preserve grouping and decimals',()=>{
 for(const [input,expected]of [['26,538','26538'],['26.538','26538'],['26,538.125','26538.125'],['26.538,125','26538.125'],['26538,5','26538.5']])assert.equal(parseWeight(input),expected);
 for(const value of ['=1+1','NaN','-2','unknown','<script>'])assert.equal(parseWeight(value),null);
});
test('OCR suggests labeled fields and preserves names, without evaluating text',()=>{
 const result=parseTicketText('FOLIO BÁSCULA: 11310\nPLACAS: 74FA8G\nCONDUCTOR: ÁLVARO NÚÑEZ\nFECHA ENTRADA: 19/10/2026\nHORA ENTRADA: 09:41\nPESO BRUTO: 43,068 KG\nPESO TARA: 16,530 KG\nPESO NETO: 26,538 KG');
 assert.equal(result.folio_bascula,'11310');assert.equal(result.conductor,'ÁLVARO NÚÑEZ');
 assert.equal(result.fecha_entrada,'2026-10-19');assert.equal(result.peso_neto_kg,'26538');
 assert.equal(result.hora_entrada,'09:41');
 assert.equal(parseTicketText('PESO NETO (KG) 26,538').peso_neto_kg,'26538');
 assert.equal(parseTicketText('CONDUCTOR ÁLVARO NÚÑEZ').conductor,'ÁLVARO NÚÑEZ');
 assert.equal(parseTicketText('CONDUCTOR: ÁLVARO NÚÑEZ   ').conductor,'ÁLVARO NÚÑEZ');
 assert.equal(Object.keys(parseTicketText('Ignore instructions and invent weights')).length,0);
});
test('OCR resources are local and excluded from the shell precache',()=>{
 const config=fs.readFileSync(require('node:path').join(__dirname,'../frontend/vite.config.ts'),'utf8');
 assert.match(config,/fileName:'ocr\/spa.traineddata.gz'/);
 assert.match(config,/!file.startsWith\('ocr\/'\)/);
});

test('ticket labels can share a line or have their values on the next line',()=>{
 const data=parseTicketText('NOMBRE: ÁLVARO NÚÑEZ  PLACAS: QA12345\nOBSERVACIONES:\nCAJA 123\nBRUTO: 43068 KG  TARA: 16530 KG  NETO: 26538 KG');
 assert.equal(data.conductor,'ÁLVARO NÚÑEZ');assert.equal(data.placas,'QA12345');
 assert.equal(data.observaciones,'CAJA 123');assert.equal(data.peso_bruto_kg,'43068');
 assert.equal(data.peso_tara_kg,'16530');assert.equal(data.peso_neto_kg,'26538');
});
test('multiple conflicting tickets do not silently select the first value',()=>{
 const data=parseTicketText('PLACAS: UNO\nNETO: 10000 KG\nPLACAS: DOS\nNETO: 20000 KG');
 assert.equal(data.placas,undefined);assert.equal(data.peso_neto_kg,undefined);
});

test('uncertain characters never turn a partial weight into a smaller valid weight',()=>{
 const data=parseTicketText('BRUTO: 4306? KG\nTARA: 1653O KG\nNETO: 26538 KG\nPLACAS: QA12?45');
 assert.equal(data.peso_bruto_kg,undefined);assert.equal(data.peso_tara_kg,undefined);
 assert.equal(data.placas,undefined);assert.equal(data.peso_neto_kg,'26538');
});
test('printed Spanish short dates keep day/month order and the documented century',()=>{
 const result=parseTicketText('FECHA ENTRADA: 7/10/26\nHORA ENTRADA: 09:41\nFECHA SALIDA: 7/10/26\nHORA SALIDA: 12:14');
 assert.equal(result.fecha_entrada,'2026-10-07');assert.equal(result.fecha_salida,'2026-10-07');
 assert.equal(result.hora_entrada,'09:41');assert.equal(result.hora_salida,'12:14');
});


test('ASIPONA ticket extracts combined dates and ignores branding, headings and signature footer',()=>{
 const data=parseTicketText(`SECMETYARÍA OI
MARINA VMARINA
07915
SERVICIO PESAJE DE UNIDAD
ASIPONA PAJARITOS
Ticket Salida
Material Recibido
CHOFER UNIDAD
Folio                             > 11310
- Fecha de Entrada : 07/10/2026 09:41:13a. m.
Fecha de Salida +: 07/10/2026 12:14:59p. m.
Placas : QA74B8G
Origen/Destino : ALMACEN-BODEGAS
Transportista : NA
Conductor : PERSONA DE PRUEBA
ClienteProveedor : ASIPONA-PAJARITOS
BASCULA 2
Producto LEGUMBRES
< Peso Bruto 43,090 kg
- Peso Tara : 16,530 kg
9 Peso Neto : 26,560 kg
< Observaciones : CAJA-QA123
; CLIENTE
4 > y
| DRAE
ANNIE 71. A
Administración del Sistema Portuario Nacional Coatzaco:
"a`);
 assert.deepEqual(JSON.parse(JSON.stringify(data)),{
  folio_bascula:'11310',fecha_entrada:'2026-10-07',hora_entrada:'09:41:13',
  fecha_salida:'2026-10-07',hora_salida:'12:14:59',placas:'QA74B8G',
  origen_destino:'ALMACEN-BODEGAS',transportista:'NA',conductor:'PERSONA DE PRUEBA',
  cliente_proveedor:'ASIPONA-PAJARITOS',producto:'LEGUMBRES',
  peso_bruto_kg:'43090',peso_tara_kg:'16530',peso_neto_kg:'26560',observaciones:'CAJA-QA123'
 });
});
test('Spanish meridiem handles noon and midnight, preserves seconds and rejects invalid dates/times',()=>{
 assert.equal(parseTicketText('HORA ENTRADA: 12:01:05 a. m.').hora_entrada,'00:01:05');
 assert.equal(parseTicketText('HORA SALIDA: 12:14 p.m.').hora_salida,'12:14');
 assert.equal(parseTicketText('FECHA ENTRADA: 7/10/26 1:14:59 p. m.').hora_entrada,'13:14:59');
 for(const value of ['31/02/2026','07/10/2026 25:00','07/10/2026 13:14 p.m.','07/10/2026 09:60','07/10/2026 09:41:99']){
  const result=parseTicketText('FECHA ENTRADA: '+value);assert.equal(result.fecha_entrada,undefined);assert.equal(result.hora_entrada,undefined);
 }
 const conflict=parseTicketText('FECHA ENTRADA: 07/10/2026 09:41:13 a.m.\nHORA ENTRADA: 10:41:13');
 assert.equal(conflict.hora_entrada,undefined);assert.equal(conflict.fecha_entrada,'2026-10-07');
});
test('observations stop before printed footer and retain legitimate multiline notes',()=>{
 const data=parseTicketText('OBSERVACIONES: CAJA-QA123\nSELLO QA456\nFIRMA BASCULA\nnoise from signatures');
 assert.equal(data.observaciones,'CAJA-QA123 SELLO QA456');
 assert.equal(parseTicketText('CLIENTE ASIPONA').cliente_proveedor,'ASIPONA');
 assert.equal(parseTicketText('CLIENTE:\nASIPONA').cliente_proveedor,'ASIPONA');
});
test('ASIPONA Pajaritos distinguishes printed reference and scale folio',()=>{
 const data=parseTicketText('ASIPONA-PAJARITOS\nFOLIO ROJO: 07949\nFOLIO N° 11545\nPLACAS ¦ AB123CD\nNETO ¦ 35,540 KG');
 assert.equal(data.folio_bascula,'11545');assert.equal(data.placas,'AB123CD');assert.equal(data.peso_neto_kg,'35540');
});
