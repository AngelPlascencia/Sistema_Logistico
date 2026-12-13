import {defineConfig} from 'vite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
export default defineConfig({
 server:{allowedHosts:['bb9919a2620c81918c7cb4dbf977299a--3000--preview.chatgpt.site']},
 base:'/',build:{target:'es2022'},
 plugins:[{
  name:'alfaro-local-ocr',
  generateBundle(){
   this.emitFile({type:'asset',fileName:'ocr/worker.min.js',source:readFileSync('node_modules/tesseract.js/dist/worker.min.js')});
   this.emitFile({type:'asset',fileName:'ocr/spa.traineddata.gz',source:readFileSync('node_modules/@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz')});
   for(const file of readdirSync('node_modules/tesseract.js-core').filter(file=>/lstm\.wasm(?:\.js)?$/.test(file)))
    this.emitFile({type:'asset',fileName:'ocr/'+file,source:readFileSync('node_modules/tesseract.js-core/'+file)});
  }
 },{
  name:'alfaro-shell-cache',
  generateBundle(_,bundle){
   const files=Object.keys(bundle);
   const assets=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png',...files.filter(file=>file!=='index.html'&&!file.startsWith('ocr/')).map(file=>'./'+file)];
   const version=createHash('sha256').update(JSON.stringify(files)+readFileSync('index.html','utf8')).digest('hex').slice(0,12);
   const ocrHash=createHash('sha256');for(const file of files.filter(f=>f.startsWith('ocr/'))){const item=bundle[file];if(item.type==='asset')ocrHash.update(item.source);}
   const source=readFileSync('src/sw.template.js','utf8').replace('__CACHE_VERSION__',version).replace('__PRECACHE_ASSETS__',JSON.stringify(assets)).replace('__OCR_VERSION__',ocrHash.digest('hex').slice(0,12)).replace('__OCR_ASSETS__',JSON.stringify(files.filter(file=>file.startsWith('ocr/')).map(file=>'./'+file)));
   this.emitFile({type:'asset',fileName:'sw.js',source});
  }
 }]
});
