// Change this version whenever the application shell changes.
const CACHE='alfaro-shell-v8-__CACHE_VERSION__';
const ASSETS=__PRECACHE_ASSETS__;
const OCR=__OCR_ASSETS__;
const OCR_CACHE='alfaro-ocr-__OCR_VERSION__';
const ocrPaths=new Set(OCR.map(path=>new URL(path,self.location.href).pathname));
const allowedPaths=new Set([...ASSETS,...OCR].map(path=>new URL(path,self.location.href).pathname));

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith('alfaro-shell-')&&key!==CACHE).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  const appRoute=request.method==='GET'&&url.origin===self.location.origin&&!request.headers.has('Authorization')&&request.mode==='navigate'&&/^\/(?:operacion\/(?:nueva|unidades|carga)|inventario|plano|sistema\/(?:catalogos|movimientos|importaciones|usuarios|sistema))\/?$/.test(url.pathname);
  if(appRoute){event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>caches.open(CACHE).then(cache=>cache.match(new URL('./index.html',self.location.href).href))));return;}
  if(request.method!=='GET'||url.origin!==self.location.origin||request.headers.has('Authorization')||!allowedPaths.has(url.pathname)||url.search)return;
  event.respondWith((async()=>{
    const cache=await caches.open(ocrPaths.has(url.pathname)?OCR_CACHE:CACHE);
    try{
      // Revalidate the entry HTML even when the browser has a heuristic HTTP cache.
      const response=await fetch(request,request.mode==='navigate'||url.pathname.endsWith('/index.html')||url.pathname.endsWith('/')?{cache:'no-store'}:undefined);
      if(response.ok)await cache.put(request,response.clone());
      return response;
    }catch(error){
      const cached=await cache.match(request);
      if(cached)return cached;
      throw error;
    }
  })());
});

self.addEventListener('message',event=>{
 if(event.data?.type!=='PREPARE_OFFLINE')return;
 event.waitUntil((async()=>{let done=0;try{for(const path of [...ASSETS,...OCR]){const cache=await caches.open(OCR.includes(path)?OCR_CACHE:CACHE);const url=new URL(path,self.location.href).href;if(!await cache.match(url)){const response=await fetch(url,{cache:'reload'});if(!response.ok)throw new Error('No se pudo preparar '+path);await cache.put(url,response);}event.ports[0]?.postMessage({done:++done,total:ASSETS.length+OCR.length});}const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('alfaro-ocr-')&&k!==OCR_CACHE).map(k=>caches.delete(k)));event.ports[0]?.postMessage({ready:true});}catch{event.ports[0]?.postMessage({error:true});}})());
});
