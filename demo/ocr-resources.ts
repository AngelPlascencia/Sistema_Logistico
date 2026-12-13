import type { OcrResources } from '../frontend/src/js/ocr/resources';
// Build-time payloads: never fetched from a CDN or attached to window.
import workerSource from 'demo-ocr:worker';
import coreSource from 'demo-ocr:core';
import spanishBase64 from 'demo-ocr:spanish';

export async function acquireOcrResources():Promise<OcrResources> {
 // Tesseract skips importScripts when the portable core is already in the worker.
 // Its WASM is embedded; the language request resolves from memory in that worker.
 // Use the supported string language path (Lang[] is broken in Tesseract 7 init).
 const langPath='https://embedded.alfaro.invalid/ocr';
 const languageLoader=`self.fetch=async function(input){
  if(input!==${JSON.stringify(langPath+'/spa.traineddata.gz')})throw new Error('Recurso OCR no incluido en la demo');
  return new Response(Uint8Array.from(atob(${JSON.stringify(spanishBase64)}),c=>c.charCodeAt(0)));
 };`;
 const workerPath=URL.createObjectURL(new Blob([coreSource,'\n',languageLoader,'\n',workerSource],{type:'text/javascript'}));
 return {languages:'spa',options:{workerPath,langPath},release:()=>URL.revokeObjectURL(workerPath)};
}
