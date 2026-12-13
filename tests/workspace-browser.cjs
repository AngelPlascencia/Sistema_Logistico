/* Shared workspace checks against disposable services, including future role profiles. */
const {chromium}=require('playwright'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const API=process.env.ALFARO_E2E_API_URL,UI=process.env.ALFARO_E2E_UI_URL;
assert.ok(API&&UI&&/^alfaro_test_/.test(process.env.ALFARO_E2E_DATABASE_NAME||'')) ;
(async()=>{
 let token='';async function api(path,method='GET',body){const r=await fetch(API+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const d=await r.json();assert.ok(r.ok,JSON.stringify(d));return d;}
 token=(await api('/auth/login','POST',{username:'QA_GUI',password:'BasculaGuiTest2026'})).access_token;
 const stamp=Date.now(),op='UI-OP-'+stamp,warehouse='UI-ALM-'+stamp,product='UI-PRD-'+stamp,password='QA_UiWorkspace2026';
 await api('/catalogos/operaciones','POST',{code:op,buque_viaje:'Viaje de interfaz',responsable:'QA_GUI'});
 await api('/catalogos/bodegas','POST',{code:warehouse,name:'Bodega interfaz',type:'ALMACEN'});
 await api('/catalogos/productos','POST',{code:product,name_es:'Frijol',ancho_m:1.2,largo_m:1.2,alto_m:1});
 for(let i=0;i<2;i++)await api('/movimientos/recepcion','POST',{folio_operacion:op,folio_producto:product,bodega_destino_id:warehouse,palets:13,piezas:1300,peso_mt:13,responsable:'QA_GUI'});
 const date=new Date().toISOString().slice(0,10);
 const ticket=await api('/bascula','POST',{id:randomUUID(),revision:0,data:{folio_bascula:'UI-'+stamp,fecha_entrada:date,hora_entrada:'08:00',fecha_salida:date,hora_salida:'09:00',placas:'UI-123',conductor:'Conductor QA',peso_bruto_kg:'36000',peso_tara_kg:'10000',peso_neto_kg:'26000',operacion:op,bodega:warehouse}});
 const report=await api('/bascula/archivos','POST',{id:randomUUID(),desde:date,hasta:date,fecha:date,ticket_id:ticket.id});
 const users=[];
 for(const [role,simple]of [['ADMIN',false],['SUPERVISOR',false],['OPERADOR',false],['CONSULTA',false],['OPERADOR',true]]){
  const username='QA-UI-'+role+(simple?'-S':'')+'-'+stamp;users.push({username,role,simple});
  await api('/usuarios','POST',{username,password,role,...(simple?{simplified:true,operation_code:op,permissions:['recepcion','carga','bascula']}:{})});
 }
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--no-proxy-server']});
 try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route(UI+'/**',async route=>{const r=await route.fetch();await route.fulfill(route.request().resourceType()==='document'?{response:r,body:(await r.text()).replace('name="alfaro-api-base" content=""',`name="alfaro-api-base" content="${API}"`)}:{response:r});});
 await context.route(API+'/**',async route=>route.fulfill({response:await route.fetch()}));
 async function navigate(id){if(!await page.locator('.sidebar').isVisible())await page.click('[data-action="spNavigation"]');await page.click('#nav-'+id);}
 async function login(user){await page.goto(UI);await page.fill('#loginUser',user.username);await page.fill('#loginPass',password);await page.click('#loginButton');await page.waitForSelector('#loginDialog',{state:'hidden'});await navigate('bascula');await page.waitForFunction(()=>document.querySelector('#wb-list').getAttribute('aria-busy')==='false');}
 for(const user of users){
  console.log('Checking shared UI:',user.role,user.simple?'simplified':'full');await login(user);
  if(user.role==='CONSULTA'){await navigate('bascula');assert.equal(await page.locator('#wb-new').isVisible(),false);}
  else {
   await page.click('#wb-new');assert.equal(await page.locator('#wb-fields').evaluate(e=>getComputedStyle(e).display),'grid');
   assert.equal(await page.locator('.wb-crop-controls').isVisible(),false);
   assert.equal(await page.locator('#wb-fixed-options').isVisible(),false);
   assert.equal(await page.locator('.wb-scan-section').count(),1);
   assert.equal(await page.locator('#wb-folio_bascula').isVisible(),true);
   assert.equal(await page.locator('#wb-confirm-receipt').isVisible(),true);
   for(const width of [320,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+user.role+' '+width);}
  }
  await page.click('[data-action="logout"]');
 }
 await login(users[0]);
 console.log('Checking icons and OCR');const open=page.locator('[data-action="wbPick"][data-id="'+ticket.id+'"]');assert.equal(await open.getAttribute('title'),'Abrir');assert.equal(await open.locator('svg').count(),1);await open.click();
 const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1200;c.height=800;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1200,800);ctx.fillStyle='black';ctx.font='28px Arial';['Folio: 11520','Fecha de Entrada: 16/10/2026 08:55:52','Placas: 526AJ6','Conductor: PRISCILIANO GALLEGOS','Producto: FRIJOL','Peso Bruto: 43,220 kg','Peso Tara: 15,680 kg','Peso Neto: 27,540 kg'].forEach((t,i)=>ctx.fillText(t,60,65+i*70));return c.toDataURL().split(',')[1];});
 await page.setInputFiles('#wb-photo',{name:'ticket.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});await page.waitForSelector('#wb-photo-editor:not([hidden])');
 assert.ok((await page.locator('#wb-photo-preview').boundingBox()).height<=251);
 // Select with the blue rectangle; percentages are no longer part of the visible workflow.
 const box=await page.locator('#wb-photo-preview').boundingBox();await page.mouse.move(box.x+3,box.y+3);await page.mouse.down();await page.mouse.move(box.x+box.width-3,box.y+box.height-3,{steps:5});await page.mouse.up();
 assert.equal(await page.locator('[data-action="wbRotate"]').first().locator('svg').count(),1);await page.click('#wb-read-photo');await page.waitForSelector('#wb-ocr-progress:not([hidden])');assert.equal(await page.locator('#wb-ocr-progress progress').getAttribute('max'),'100');
 await page.waitForFunction(()=>!document.querySelector('#wb-read-photo').disabled,{},{timeout:120000});assert.equal(await page.locator('#wb-ocr-progress').isVisible(),false);
 assert.ok((await page.inputValue('#wb-ocr-text')).length>20);
 await page.screenshot({path:'/tmp/alfaro-compact-reception.png',fullPage:true});
 console.log('Checking croquis');await navigate('croquis');await page.selectOption('#sp-location',warehouse);await page.waitForFunction(code=>document.querySelector('#sp-title').textContent.includes('Bodega interfaz'),warehouse);
 assert.equal(await page.locator('.spatial-tools [data-action="spTool"]:visible').count(),4);assert.equal(await page.locator('.spatial-selection').isVisible(),false);
 for(const [id,value]of [['sp-ancho_m','12'],['sp-largo_m','15']])await page.fill('#'+id,value);
 await page.locator('#sp-geometry button[type="submit"]').click();assert.notEqual(await page.locator('#sp-settings-panel').getAttribute('open'),null);
 await page.click('[data-action="spProduct"][data-product="'+product+'"]');
 async function point(row,col){return page.locator('#sp-canvas').evaluate((canvas,{row,col})=>{const p=canvas.createSVGPoint();p.x=.5+col*1.3+.5;p.y=.5+row*1.3+.5;const q=p.matrixTransform(canvas.getScreenCTM());return {x:q.x,y:q.y};},{row,col});}
 let a=await point(0,0);await page.mouse.click(a.x,a.y);assert.equal(await page.locator('[data-sp-item]').count(),1);
 await page.mouse.click(a.x,a.y);assert.equal(await page.locator('#sp-selected-editor').isVisible(),true);
 await page.fill('#sp-selected-color','#c04759');await page.fill('#sp-selected-height','1.5');await page.click('[data-action="spMove"]');assert.equal(await page.locator('[data-sp-item] > rect').first().getAttribute('fill'),'#c04759');
 await page.click('[data-action="spDeselect"]');await page.locator('#sp-product-color').evaluate(e=>{e.value='#2f4c6b';e.dispatchEvent(new Event('change',{bubbles:true}));});await page.click('[data-tool="rectangle"]');a=await point(1,0);let b=await point(5,4);await page.mouse.move(a.x,a.y);await page.mouse.down();await page.mouse.move(b.x,b.y,{steps:8});await page.mouse.up();assert.equal(await page.locator('[data-sp-item]').count(),1);await page.click('[data-action="spFillZone"]');assert.equal(await page.locator('[data-sp-item]').count(),26);
 await page.click('[data-tool="eraser"]');a=await point(2,2);await page.mouse.click(a.x,a.y);assert.equal(await page.locator('[data-sp-item]').count(),25);
 await page.click('#sp-save');await page.waitForFunction(()=>document.querySelector('#sp-save').disabled);await page.click('[data-action="spReload"]');await page.waitForSelector('[data-sp-item]');assert.equal(await page.locator('[data-sp-item] > rect').first().getAttribute('fill'),'#2f4c6b');
 const saved=await api('/croquis/'+warehouse);assert.equal(saved.data.elementos[0].alto_m,1.5);assert.equal(saved.data.elementos.length,25);assert.equal(new Set(saved.data.elementos.map(i=>i.movimiento_id)).size,2);assert.equal(saved.data.colores[JSON.stringify([product,''])],'#2f4c6b');
 await page.screenshot({path:'/tmp/alfaro-simple-croquis.png',fullPage:true});
 for(const width of [320,768,1440]){await page.setViewportSize({width,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Croquis overflow '+width);}
 await page.click('[data-action="spNavigation"]');await navigate('bascula');await page.click('[data-view="archives"]');const remove=page.locator('[data-action="wbArchiveDelete"][data-id="'+report.id+'"]');await remove.waitFor();assert.equal(await remove.getAttribute('title'),'Eliminar archivo guardado');
 page.once('dialog',d=>d.dismiss());await remove.click();assert.equal(await remove.count(),1);
 page.once('dialog',d=>d.accept());await remove.click();await page.waitForFunction(id=>!document.querySelector('[data-action="wbArchiveDelete"][data-id="'+id+'"]'),report.id);
 assert.equal((await fetch(API+'/bascula/archivos/'+report.id+'/pdf',{headers:{Authorization:'Bearer '+token}})).status,404);
 assert.deepEqual(errors,[]);console.log('Workspace: ADMIN/SUPERVISOR/OPERADOR/CONSULTA/future simplified account; compact reception, icon labels, real OCR progress, direct pallet/rectangle/erase, color/dimensions persistence, responsive layouts and archive deletion passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
