const fixture=require('../fixtures/legacy-demo-session.json');

// Business fixtures belong only to tests. The distributed demo always starts empty.
async function seedDemoPage(page,url,{overview=false}={}){
 const setup=new URL(url).href;
 const blank=route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Test setup</title>'});
 await page.route(setup,blank);
 await page.goto(setup);
 const data=structuredClone(fixture),day=new Date().toISOString().slice(0,10);
 data.operations[0].fecha_inicio=day;
 for(const m of data.movements)m.fecha=day;
 for(const t of data.tickets){t.data.fecha_entrada=day;t.data.fecha_salida=day;}
 // Deliberately distinct from the untouched legacy seed, which must be migrated.
 data.tickets[0].data.conductor='Conductor de prueba automatizada';
 await page.evaluate(data=>new Promise((resolve,reject)=>{
  const r=indexedDB.open('alfaro-demo-session',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('session');
  r.onerror=()=>reject(r.error);
  r.onsuccess=()=>{const db=r.result,tx=db.transaction('session','readwrite');tx.objectStore('session').put({data,revision:1},'current');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};
 }),data);
 await page.unroute(setup,blank);
 await page.goto(url);
 if(!overview)await page.locator('#nav-bascula:visible, #tasks [data-route="/operacion/unidades"]:visible').click();
}
module.exports={seedDemoPage};
