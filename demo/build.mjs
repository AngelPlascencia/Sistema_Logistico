import {build} from '../frontend/node_modules/esbuild/lib/main.js';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {deflateRawSync} from 'node:zlib';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const result=await build({absWorkingDir:root,entryPoints:['demo/entry.js'],bundle:true,write:false,outfile:'demo-bundle.js',format:'esm',target:'es2022',minify:true,legalComments:'inline',loader:{'.woff':'dataurl','.woff2':'dataurl','.png':'dataurl','.svg':'dataurl'},define:{'import.meta.env.PROD':'false'},plugins:[{
 name:'demo-only-adapters',setup(b){
  b.onResolve({filter:/^demo-ocr:/},args=>({path:args.path,namespace:'demo-ocr'}));
  b.onLoad({filter:/.*/,namespace:'demo-ocr'},async args=>{
   const files={worker:'tesseract.js/dist/worker.min.js',core:'tesseract.js-core/tesseract-core-lstm.wasm.js',spanish:'@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz'};
   const key=args.path.split(':')[1],data=await readFile(resolve(root,'frontend/node_modules',files[key]));
   return {contents:'export default '+JSON.stringify(data.toString(key==='spanish'?'base64':'utf8')),loader:'js'};
  });
  b.onLoad({filter:/frontend\/src\/js\/.*\.ts$/},async args=>{
   if(args.path.endsWith('/ocr/resources.ts'))return {contents:await readFile(resolve(root,'demo/ocr-resources.ts'),'utf8'),loader:'ts'};
   let contents=await readFile(args.path,'utf8');
   contents=contents.replaceAll('new URLSearchParams(location.search)',"new URLSearchParams(location.hash.split('?')[1]||'')").replaceAll('alfaro_token','alfaro_demo_token').replaceAll('alfaro_identity','alfaro_demo_identity').replaceAll('alfaro-local-work','alfaro-admin-demo');
   if(args.path.endsWith('/router.ts')){
    contents=contents.replaceAll('location.origin',"'https://demo.alfaro.invalid'").replaceAll('location.pathname+location.search',"(location.hash.slice(1)||'/inicio')").replace("({},'',url)","({},'','#'+url)").replace("({},'','/')","({},'','#/inicio')").replace("'popstate'","'hashchange'");
   }
   if(args.path.endsWith('/backups.ts'))contents=contents.replace("'ALFARO_'","'DEMO_ALFARO_'");
   if(args.path.endsWith('/offline/draft-transfer.ts'))contents='export function initDraftTransfer(){}';
   if(args.path.endsWith('/pwa.ts'))contents='export function initPwa(){} export async function installApp(){}';
   return {contents,loader:'ts'};
  });
 }
}]});
let html=await readFile(resolve(root,'frontend/index.html'),'utf8');
html=html.replace(/<link[^>]+rel="(?:manifest|icon|apple-touch-icon)"[^>]*>/g,'').replace(/<script type="module" src="[^"]+"><\/script>/,'').replace('name="alfaro-api-base" content=""','name="alfaro-api-base" content="https://demo.alfaro.invalid"').replace('<title>ALFARO MARINE · Sistema Logístico</title>','<title>Alfaro Marine · Demo ADMIN</title>');
const fontLicense=await readFile(resolve(root,'frontend/node_modules/@fontsource/inter/LICENSE'),'utf8');
html=html.replace('</head>',()=>`<!-- Bundled Inter font: ${fontLicense.replaceAll('-->','-- >')} --></head>`);
for(const [dependency,file] of [['tesseract.js','LICENSE.md'],['tesseract.js-core','LICENSE']]){
 const license=await readFile(resolve(root,'frontend/node_modules',dependency,file),'utf8');
 html=html.replace('</head>',()=>`<!-- ${dependency}: ${license.replaceAll('-->','-- >')} --></head>`);
}
html=html.replace('</head>','<!-- Spanish traineddata: @tesseract.js-data/spa 1.0.0 (MIT), https://github.com/naptha/tessdata --> </head>');
const css=result.outputFiles.find(f=>f.path.endsWith('.css')).text;
const js=result.outputFiles.find(f=>f.path.endsWith('.js')).text;
html=html.replace('</head>',()=>`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src blob:; connect-src 'none'; frame-src blob:; worker-src blob:; base-uri 'none'"><style>${css.replaceAll('</style','<\\/style')}</style><style>.demo-bar{margin:16px 12px 16px calc(var(--navigation-width,0px) + 12px);background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:12px;padding:8px 12px;font:12px Inter,sans-serif;box-shadow:0 4px 20px #0002;display:flex;gap:10px;align-items:center;flex-wrap:wrap;max-width:calc(100vw - var(--navigation-width,0px) - 24px)}.demo-bar button{font-size:12px;padding:6px 10px}body{padding-bottom:70px}@media print{.demo-bar{display:none}}</style></head>`);
html=html.replace('</body>',()=>`<aside class="demo-bar" aria-label="Controles de demostración"><strong>DEMO ADMIN</strong><span>Sin API · guardado local</span><button type="button" data-demo="help">Ayuda</button><button type="button" data-demo="reset">Reiniciar demo</button></aside><script type="module">${js.replaceAll('</script','<\\/script')}</script></body>`);
await mkdir(resolve(root,'demo'),{recursive:true});await writeFile(resolve(root,'demo/ALFARO_ADMIN_DEMO.html'),html);
console.log(`Demo autocontenida: ${(Buffer.byteLength(html)/1024/1024).toFixed(2)} MB`);

// ZIP provides a direct downloadable asset; it contains the same standalone HTML.
function crc32(bytes){let crc=-1;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^(0xedb88320&-(crc&1));}return (crc^-1)>>>0;}
const parts=[],central=[];let offset=0;
const header=(size,values)=>{const b=Buffer.alloc(size);for(const [at,value,length]of values)b[length===2?'writeUInt16LE':'writeUInt32LE'](value,at);return b;};
for(const [name,content]of [['ALFARO_ADMIN_DEMO.html',Buffer.from(html)],['LEEME.txt',await readFile(resolve(root,'demo/README.md'))]]){
 const path=Buffer.from(name),compressed=deflateRawSync(content),crc=crc32(content);
 const local=header(30,[[0,0x04034b50,4],[4,20,2],[8,8,2],[14,crc,4],[18,compressed.length,4],[22,content.length,4],[26,path.length,2]]);
 central.push(header(46,[[0,0x02014b50,4],[4,20,2],[6,20,2],[10,8,2],[16,crc,4],[20,compressed.length,4],[24,content.length,4],[28,path.length,2],[42,offset,4]]),path);
 parts.push(local,path,compressed);offset+=local.length+path.length+compressed.length;
}
const size=central.reduce((n,b)=>n+b.length,0);await writeFile(resolve(root,'demo/ALFARO_ADMIN_DEMO.zip'),Buffer.concat([...parts,...central,header(22,[[0,0x06054b50,4],[8,2,2],[10,2,2],[12,size,4],[16,offset,4]])]));
console.log('ZIP descargable generado.');
