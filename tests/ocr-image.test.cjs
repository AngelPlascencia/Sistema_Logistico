const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('../frontend/node_modules/typescript');
function decoder(createImageBitmap){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../frontend/src/js/ocr/image.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Uint8Array,atob,Blob,createImageBitmap,fetch:()=>{throw Error('OCR decoding must not fetch');}});return exports.decodeOcrImage;}
test('OCR image bytes bypass fetch and reach the local decoder with the correct MIME',async()=>{
 const decode=decoder(async blob=>({bytes:[...new Uint8Array(await blob.arrayBuffer())],type:blob.type}));
 const result=await decode('data:image/png;base64,iVBORw0KGgo=');assert.deepEqual(result,{bytes:[137,80,78,71,13,10,26,10],type:'image/png'});
});
test('OCR image decoder rejects unsupported URLs and invalid base64 before decoding',async()=>{
 const decode=decoder(()=>assert.fail('Must not decode invalid data'));
 await assert.rejects(decode('https://example.invalid/photo.png'),/formato válido/);
 await assert.rejects(decode('data:image/png;base64,%%%'),/incompleta/);
});
test('Native image decode errors are returned to the optional page-reading fallback',async()=>{
 const failure=new Error('The source image could not be decoded.');const decode=decoder(async()=>{throw failure;});
 await assert.rejects(decode('data:image/png;base64,AA=='),error=>error===failure);
});
