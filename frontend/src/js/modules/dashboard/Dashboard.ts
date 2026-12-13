import {element,localButton} from '../../components/dom';
import {req,copyTime} from '../../api/client';
import {state,isSimplified,canOperate} from '../../state';
import {navigate} from '../../router';
import {onRoute,runUI} from '../../app/events';
import {bindCalendarPeriod} from '../../ui/calendar';
import {todayISO,monthBounds,shiftDay} from '../../ui/calendar-dates';
import {navigationIcon} from '../../ui/navigation-icons';
type Balance={code:string;name:string;peso_mt:number|string;palets:number|string;type?:string};
type Overview={pesaje?:{neto_kg:number|string;remision_kg:number|string;comparados:number;alertas:number};packing?:{operacion:string;buque:string;producto:string;palets:number|string;peso_mt:number|string}[];desde:string;hasta:string;recibido_mt:number|string;cargado_mt:number|string;recibido_palets:number|string;cargado_palets:number|string;unidades:number;bascula_pendiente:number;serie:{fecha:string;recibido:number|string;cargado:number|string}[];ubicaciones:Balance[];productos:Balance[];recientes:{id:string;fecha:string;tipo:string;producto:string;origen:string;destino:string;peso_mt:number|string;palets:number|string}[]};
const number=(value:number|string)=>new Intl.NumberFormat('es-MX',{maximumFractionDigits:3}).format(Number(value));
const short=(date:string)=>new Intl.DateTimeFormat('es-MX',{day:'2-digit',month:'short',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
function label(text:string,field:HTMLElement){const node=element('label',{},text);node.append(field);return node;}
function section(title:string,subtitle:string){const node=element('section',{class:'overview-panel'}),head=element('header');head.append(element('h3',{},title),element('p',{},subtitle));node.append(head);return node;}

export class Dashboard{
 readonly root=element('div',{class:'overview'});
 private from=element('input',{id:'overview-from',type:'date',required:''});
 private to=element('input',{id:'overview-to',type:'date',required:''});
 private location=element('select',{'aria-label':'Almacén o buque del resumen'});
 private operation=element('select',{'aria-label':'Operación del resumen'});
 private content=element('div',{class:'overview-content'});
 private status=element('p',{class:'overview-status',role:'status','aria-live':'polite'});
 private refresh=localButton('Actualizar',()=>this.load(),'refresh');
 private serial=0;
 private goals=new Map<string,string>();
 private timer:ReturnType<typeof setTimeout>|undefined;
 constructor(){
  [this.from.value,this.to.value]=monthBounds(todayISO().slice(0,7));
  const head=element('div',{class:'overview-heading'}),title=element('div');
  title.append(element('p',{class:'overview-eyebrow'},'OPERACIÓN'),element('h2',{},'Panel general de operaciones'),element('p',{},'Recepción, báscula y embarque'));
  const actions=element('div',{class:'actions'}),receive=localButton('Recibir unidad',()=>navigate('/operacion/nueva'),'truck');receive.dataset.write='';receive.className='primary action-with-label';
  const load=localButton('Cargar a buque',()=>navigate('/operacion/carga'),'next');
  load.dataset.write='';
  actions.append(this.refresh,receive,load);head.append(title,actions);
  const filters=element('div',{class:'overview-filters'});filters.append(label('Desde',this.from),label('Hasta',this.to),label('Ubicación',this.location),label('Operación',this.operation));
  const periods=element('div',{class:'periods'});
  for(const [text,range] of [['Hoy',1],['7 días',7],['Este mes',0]] as const){
   periods.append(localButton(text,()=>{
    const today=todayISO();
    [this.from.value,this.to.value]=range?[shiftDay(today,1-range),today]:monthBounds(today.slice(0,7));
    document.dispatchEvent(new Event('alfaro:dates-refresh'));
    return this.load();
   }));
  }
  const tools=element('div',{class:'period-tools'});tools.append(periods,this.status);
  this.root.append(head,filters,tools,this.content);queueMicrotask(()=>bindCalendarPeriod('overview-period',['overview-from','overview-to'],filters));
  this.fillFilters();
  filters.addEventListener('change',event=>{if(event.target instanceof HTMLInputElement||event.target instanceof HTMLSelectElement){clearTimeout(this.timer);this.timer=setTimeout(()=>runUI(()=>this.load()),80);}});
  onRoute(route=>{if(route.path==='/inicio'){load.hidden=receive.hidden=!canOperate();this.fillFilters();if(route.changed)return this.load();}});
  document.addEventListener('alfaro:catalogs-ready',()=>{this.fillFilters();if(this.visible())runUI(()=>this.load());});
  document.addEventListener('alfaro:session-cleared',()=>{++this.serial;this.goals.clear();clearTimeout(this.timer);this.content.replaceChildren();this.status.textContent='';this.location.value='';this.operation.value='';[this.from.value,this.to.value]=monthBounds(todayISO().slice(0,7));});
 }
 private visible(){return document.body.dataset.page==='dashboard'&&!!state.currentUser&&!isSimplified();}
 private fillFilters(){
  for(const [select,items,title]of [[this.location,state.inventoryWarehouses.length?state.inventoryWarehouses:state.warehouses,'Todas las ubicaciones'],[this.operation,state.operations.map(o=>({code:o.code,name:o.buque_viaje})),'Todas las operaciones']] as const){
   const value=select.value;select.replaceChildren(element('option',{value:''},title));
   for(const item of items)select.append(element('option',{value:item.code},item.name));
   if([...select.options].some(o=>o.value===value))select.value=value;
  }
 }
 async load(){
  if(!this.visible())return;
  const run=++this.serial,user=state.currentUser;
  this.content.replaceChildren();this.status.textContent='';
  const start=this.from.value,end=this.to.value;
  if(!start||!end||start>end||(Date.parse(end)-Date.parse(start))/86400000>366){this.status.textContent='Selecciona una fecha o un periodo de hasta 367 días.';return;}
  this.content.setAttribute('aria-busy','true');
  const skeleton=element('div',{class:'overview-kpis','aria-label':'Cargando resumen'});for(let i=0;i<4;i++)skeleton.append(element('div',{class:'overview-skeleton'}));this.content.append(skeleton);
  const params=new URLSearchParams({desde:start,hasta:end});if(this.location.value)params.set('bodega',this.location.value);if(this.operation.value)params.set('operacion',this.operation.value);
  try{
   const data=await req<Overview>('/dashboard?'+params);
   if(run!==this.serial||user!==state.currentUser||!this.visible())return;
   this.content.replaceChildren();this.render(data);
   const cached=copyTime(data);
   this.status.textContent=(cached?'Sin conexión · Copia del '+new Date(cached).toLocaleString('es-MX'):'Actualizado '+new Date().toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}))+' · '+short(start)+' — '+short(end);
  }catch(error){if(run!==this.serial||user!==state.currentUser)return;this.content.replaceChildren(element('div',{class:'overview-empty'},'No se pudo cargar el resumen. Usa Actualizar para volver a intentarlo.'));this.status.textContent=error instanceof Error?error.message:'No se pudo consultar la información.';}
  finally{if(run===this.serial)this.content.removeAttribute('aria-busy');}
 }
 private shipment(data:Overview){
  const panel=section('Carga a buque · Packing List','Movimientos válidos del periodo y filtros seleccionados · peso teórico');
  const goal=element('input',{type:'number',min:'0.001',step:'0.001',placeholder:'Meta opcional'});
  const scope=JSON.stringify([data.desde,data.hasta,this.location.value,this.operation.value]);
  goal.value=this.goals.get(scope)??'';
  const progress=element('progress',{max:'100','aria-label':'Avance de carga'});
  const summary=element('strong',{'aria-live':'polite'});
  panel.classList.add('shipment');
  const controls=element('div',{class:'shipment-controls'});
  controls.append(label('Meta de sesión (MT)',goal),progress,summary);
  const update=()=>{
   const target=goal.valueAsNumber,mt=Number(data.cargado_mt);
   progress.hidden=!(target>0);
   progress.value=target>0?Math.min(100,mt/target*100):0;
   summary.textContent=number(mt)+' MT cargadas'+(target>0?' · '+number(mt/target*100)+' % · '+number(Math.max(0,target-mt))+' MT pendientes':'');
  };
  goal.addEventListener('input',()=>{this.goals.set(scope,goal.value);update();});update();panel.append(controls);
  if(!data.packing?.length){
   panel.append(element('p',{},data.packing?'Sin cargas en este periodo.':'Detalle no disponible en esta copia.'));
   return panel;
  }
  const wrap=element('div',{style:'overflow:auto'}),table=element('table',{'aria-label':'Lista de carga por operación y buque'});
  table.innerHTML='<thead><tr><th>Operación</th><th>Buque</th><th>Producto</th><th>Palets</th><th>MT</th></tr></thead>';
  const body=element('tbody');
  for(const item of data.packing){
   const row=element('tr');
   for(const value of [item.operacion,item.buque,item.producto,number(item.palets),number(item.peso_mt)])row.append(element('td',{},value||'—'));
   body.append(row);
  }
  table.append(body);wrap.append(table);panel.append(wrap);
  panel.append(localButton('Descargar lista CSV',()=>{
   const rows=[...table.rows].map((r,i)=>[...r.cells].map((c,k)=>{
    const raw=c.textContent??'';
    if(i&&k>=3)return raw.replaceAll(',','');
    return '"'+(/^[\s]*[=+@-]/.test(raw)?"'":'')+raw.replaceAll('"','""')+'"';
   }).join(','));
   const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
   const link=element('a',{href:url,download:'Embarque_'+data.desde+'_'+data.hasta+'.csv'});
   link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  },'download'));
  return panel;
 }
 private render(data:Overview){
  const kpis=element('div',{class:'overview-kpis'}),stored=this.location.value?data.ubicaciones:data.ubicaciones.filter(w=>w.type==='ALMACEN'),weight=stored.reduce((n,w)=>n+Number(w.peso_mt),0),pallets=stored.reduce((n,w)=>n+Number(w.palets),0);
  for(const [title,value,unit,detail,icon]of [
   ['Recibido',data.recibido_mt,'MT',number(data.recibido_palets)+' palets · peso teórico','operacion'],
   ['Cargado a buque',data.cargado_mt,'MT',number(data.cargado_palets)+' palets · peso teórico','inventario'],
   [this.location.value?'Existencias al cierre':'En almacenes',weight,'MT',number(pallets)+' palets · al cierre','plano'],
   ['Unidades recibidas',data.unidades,'',number(data.bascula_pendiente)+' con báscula pendiente','dashboard'],
  ] as const){const card=element('section',{class:'overview-kpi'}),head=element('div',{class:'overview-kpi-head'});head.append(element('h3',{},title),navigationIcon(icon));const metric=element('p',{class:'overview-value'});metric.append(element('strong',{},number(value)),element('span',{},unit));card.append(head,metric,element('p',{class:'overview-detail'},detail));kpis.append(card);}
  const grid=element('div',{class:'overview-grid'}),chart=section('Recepciones y cargas','Peso teórico del periodo · MT');
  const legend=element('div',{class:'overview-legend'});legend.append(element('span',{class:'received'},'Recibido'),element('span',{class:'loaded'},'Cargado'));chart.append(legend);
  if(data.serie.length){
   const days=[];for(let date=data.desde,i=0;date<=data.hasta&&i<367;date=shiftDay(date,1),i++)days.push(date);
   const step=Math.ceil(days.length/24),buckets=[];
   for(let i=0;i<days.length;i+=step){const dates=days.slice(i,i+step),rows=data.serie.filter(r=>dates.includes(r.fecha));buckets.push({label:short(dates[0])+(dates.length>1?' – '+short(dates.at(-1)!):''),recibido:rows.reduce((n,r)=>n+Number(r.recibido),0),cargado:rows.reduce((n,r)=>n+Number(r.cargado),0)});}
   const max=Math.max(...buckets.flatMap(b=>[b.recibido,b.cargado]),1),bars=element('div',{class:'overview-chart',role:'img','aria-label':'Peso recibido y cargado por fecha; los valores están en la tabla de datos.'});
   for(const [index,b]of buckets.entries()){const group=element('div',{class:'overview-chart-group',title:b.label+': recibido '+number(b.recibido)+' MT, cargado '+number(b.cargado)+' MT'}),tracks=element('div',{class:'overview-chart-track'});for(const key of ['recibido','cargado']as const){const bar=element('span',{class:key});bar.style.height=(b[key]/max*100)+'%';tracks.append(bar);}group.append(tracks,element('small',{},index%Math.max(1,Math.ceil(buckets.length/6))===0?b.label.split(' – ')[0]:''));bars.append(group);}
   const details=element('details',{class:'overview-chart-data'});details.append(element('summary',{},'Ver valores por fecha'));
   const table=element('table');table.innerHTML='<thead><tr><th>Fecha</th><th>Recibido MT</th><th>Cargado MT</th></tr></thead>';const tbody=element('tbody');for(const row of data.serie){const tr=element('tr');for(const value of [row.fecha,number(row.recibido),number(row.cargado)])tr.append(element('td',{},value));tbody.append(tr);}table.append(tbody);details.append(table);chart.append(bars,details);
  }else chart.append(element('div',{class:'overview-empty'},'No hay recepciones ni cargas en este periodo.'));
  const stock=section('Existencias por producto','Todas las operaciones · al '+short(data.hasta));
  const positive=data.productos.filter(p=>Number(p.peso_mt)>0),total=positive.reduce((n,p)=>n+Number(p.peso_mt),0);
  for(const p of positive.slice(0,6)){const row=element('div',{class:'overview-product'}),text=element('div');text.append(element('span',{},p.name),element('strong',{},number(p.peso_mt)+' MT · '+(Number(p.peso_mt)/total*100).toFixed(1)+' %'));const track=element('div',{class:'overview-product-track'}),fill=element('span');fill.style.width=(Number(p.peso_mt)/total*100)+'%';track.append(fill);row.append(text,track);stock.append(row);}
  if(!positive.length)stock.append(element('div',{class:'overview-empty'},'Sin existencias en esta ubicación y fecha.'));
  stock.append(localButton('Consultar inventario',()=>navigate('/inventario'),'document'));grid.append(chart,stock);
  const bottom=element('div',{class:'overview-grid overview-bottom'}),recent=section('Últimos movimientos','Movimientos válidos del periodo'),locations=section('Existencias por ubicación','Todas las operaciones · al '+short(data.hasta));
  if(data.recientes.length){const scroll=element('div',{class:'scroll',tabindex:'0','aria-label':'Últimos movimientos'}),table=element('table');table.innerHTML='<thead><tr><th>Fecha / actividad</th><th>Producto</th><th>Palets</th><th>MT</th></tr></thead>';const body=element('tbody');for(const m of data.recientes){const row=element('tr'),activity=element('td');activity.append(element('strong',{},m.tipo==='RECEPCION BODEGA'?'Recepción':m.tipo==='CARGA A BUQUE'?'Carga a buque':m.tipo),element('small',{},short(m.fecha)));row.append(activity,element('td',{},state.products.find(p=>p.code===m.producto)?.name_es||m.producto),element('td',{},number(m.palets)),element('td',{},number(m.peso_mt)));body.append(row);}table.append(body);scroll.append(table);recent.append(scroll);}else recent.append(element('div',{class:'overview-empty'},'No hay movimientos en el periodo seleccionado.'));
  recent.append(localButton('Ver movimientos',()=>navigate('/sistema/movimientos'),'movements'));
  for(const w of data.ubicaciones.filter(w=>Number(w.peso_mt)||Number(w.palets)).slice(0,6)){const row=element('div',{class:'overview-location'}),name=element('div');name.append(element('strong',{},w.name),element('small',{},(w.type==='ALMACEN'?'Almacén':'Buque')+' · '+number(w.palets)+' palets'));row.append(name,element('strong',{},number(w.peso_mt)+' MT'));locations.append(row);}
  if(!data.ubicaciones.some(w=>Number(w.peso_mt)||Number(w.palets)))locations.append(element('div',{class:'overview-empty'},'Sin existencias al cierre.'));
  const balance=element('section',{class:'balance-strip','aria-label':'Conciliación de báscula'});
  const b=data.pesaje, paired=b?.comparados??0;
  const net=Number(b?.neto_kg),rem=Number(b?.remision_kg);
  for(const [title,value] of [['Báscula',net],['Remisiones',rem],['Diferencia',net-rem]] as const){
   const cell=element('div');
   cell.append(element('small',{},title),element('strong',{},paired?(value>0&&title==='Diferencia'?'+':'')+number(value)+' kg':'—'));
   balance.append(cell);
  }
  const review=localButton('Control de báscula',()=>navigate('/operacion/unidades'),'scale');
  const detail=element('div');detail.append(element('strong',{},b?b.alertas+' con diferencia > 500 kg':'Actualiza la copia'),element('small',{},b?paired+' comparados · '+(data.unidades-paired)+' sin ambos pesos':'Sin conciliación'));
  balance.append(detail,review);
  bottom.append(recent,locations);this.content.append(kpis,balance,element('p',{class:'overview-stock-note'},'Las existencias incluyen todas las operaciones hasta la fecha final. Los filtros de operación y periodo se aplican a la actividad y las unidades.'),grid,this.shipment(data),bottom);
 }
}
