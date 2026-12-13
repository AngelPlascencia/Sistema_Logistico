import {readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {sections,flows} from '../docs/mapa/estructura.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),require=createRequire(import.meta.url),ts=require('../frontend/node_modules/typescript');
const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const plain=value=>String(value??'').replace(/\$\{[^}]*\}/g,'…').replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|amp);/g,' ').replace(/\s+/g,' ').trim();
const slug=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const records=[],recordKeys=new Set(),handlers=[],routes=[],windows=[];
function record(item){
 item.label=plain(item.label)||({input:'Campo de captura',select:'Selección de catálogo',textarea:'Texto de captura',button:'Botón con etiqueta dinámica',option:'Opción del catálogo',summary:'Panel desplegable'}[item.kind]??item.kind);
 const key=JSON.stringify([item.source,item.kind,item.id,item.action,item.label]);if(recordKeys.has(key))return;recordKeys.add(key);records.push(item);
}
function constraints(attrs){
 const out={};for(const key of ['min','max','step','maxlength','accept','pattern'])if(attrs[key])out[key]=attrs[key];
 if(Object.hasOwn(attrs,'required'))out.required=true;if(Object.hasOwn(attrs,'readonly'))out.readonly=true;
 return out;
}
const internalIds=new Set(['nav-operacion','nav-movs','nav-reportes','wb-numero_unidad','wb-print-one','rep-mode','wb-period-mode','wb-day','wb-month','wb-report-warehouse','wb-warehouse-mode']);
const internalActions=new Set(['mode','submitReception','wbView','wbExport','wbPrint','wbShowArchives','wbWarehouseReport','closeMovements']);
function internal(attrs,parents=[]){
 return internalIds.has(attrs.id)||attrs.id?.startsWith('wb-crop-')||attrs.id?.startsWith('r-')||internalActions.has(attrs['data-action'])||parents.some(p=>['reportes','wb-archive-card','recepcion-panel'].includes(p.attrs?.id)||p.attrs?.class?.includes('legacy-storage'));
}
function parseMarkup(html,source,line=1){
 const nodes=[{tag:'root',attrs:{},children:[],line}],stack=[nodes[0]],voids=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
 const text=node=>node.children.map(c=>typeof c==='string'?c:text(c)).join(' ');
 for(const match of html.matchAll(/<!--[\s\S]*?-->|<\/?([\w:-]+)\b([^>]*?)>|([^<]+)/g)){
  if(match[0].startsWith('<!--'))continue;
  if(match[3]){stack.at(-1).children.push(match[3]);continue;}
  const tag=match[1].toLowerCase();
  if(match[0].startsWith('</')){const index=stack.findLastIndex(n=>n.tag===tag);if(index>0)stack.splice(index);continue;}
  const attrs={};for(const a of match[2].matchAll(/([^\s=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))attrs[a[1]]=a[2]??a[3]??a[4]??'';
  const node={tag,attrs,children:[],line:line+html.slice(0,match.index).split('\n').length-1};stack.at(-1).children.push(node);
  if(!voids.has(tag)&&!match[0].endsWith('/>'))stack.push(node);
 }
 function walk(node,parents){
  const attrs=node.attrs,kind=node.tag;
  if(['input','select','textarea','button','summary'].includes(kind)){
   const parentLabel=parents.findLast(p=>p.tag==='label');
   const form=parents.findLast(p=>p.tag==='form'),submit=kind==='button'&&attrs.type!=='button'&&attrs.type!=='reset'&&form;
   let label=attrs['aria-label']||attrs.title||(['button','summary'].includes(kind)?text(node):'')||(parentLabel?text(parentLabel).split('<')[0]:'')||attrs.placeholder||attrs.id||attrs['data-line'];
   const choices=node.children.filter(c=>typeof c!=='string'&&c.tag==='option').map(c=>plain(text(c)));
   if(kind==='select'&&choices.length&&parentLabel)label=parentLabel.children.filter(c=>typeof c==='string').join(' ').trim()||label;
   record({kind,id:attrs.id||attrs['data-line']||'',label,action:attrs['data-action']||(submit?form.attrs['data-action']:'')||'',event:attrs['data-event']||(submit?'submit':kind==='button'?'click':''),type:attrs.type||'',options:choices,constraints:constraints(attrs),source,line:node.line,internal:!!internal(attrs,parents),owner:parents.filter(p=>p.attrs?.id).map(p=>p.attrs.id).slice(-3).join(' / ')});
  }
  if(kind==='dialog')windows.push({id:attrs.id||'',source,line:node.line,mode:attrs.id==='movementDialog'?'contenedor interno':'diálogo declarado'});
  for(const child of node.children)if(typeof child!=='string')walk(child,[...parents,node]);
 }
 walk(nodes[0],[]);
}
const html=await readFile(resolve(root,'frontend/index.html'),'utf8');parseMarkup(html,'frontend/index.html');
const sourceFiles=[];
async function scan(dir){for(const item of await readdir(resolve(root,dir),{withFileTypes:true})){const name=dir+'/'+item.name;if(item.isDirectory())await scan(name);else if(name.endsWith('.ts'))sourceFiles.push(name);}}
await scan('frontend/src/js');
function texts(node){
 if(!node)return [];
 if(ts.isStringLiteralLike(node))return [node.text];
 if(ts.isTemplateExpression(node))return [node.head.text+node.templateSpans.map(span=>'…'+span.literal.text).join('')];
 if(ts.isConditionalExpression(node))return [...texts(node.whenTrue),...texts(node.whenFalse)];
 return [];
}
function object(node){const attrs={};if(node&&ts.isObjectLiteralExpression(node))for(const p of node.properties)if(ts.isPropertyAssignment(p))attrs[p.name.getText().replace(/^['"]|['"]$/g,'')]=texts(p.initializer)[0]??(ts.isNumericLiteral(p.initializer)?p.initializer.text:'');return attrs;}
for(const file of sourceFiles){
 const contents=await readFile(resolve(root,file),'utf8'),source=ts.createSourceFile(file,contents,ts.ScriptTarget.Latest,true);
 function visit(node){
  const line=source.getLineAndCharacterOfPosition(node.getStart()).line+1;
  if(ts.isVariableDeclaration(node)&&node.name.getText(source)==='actions'&&node.initializer&&ts.isObjectLiteralExpression(node.initializer)){
   for(const prop of node.initializer.properties)if(ts.isPropertyAssignment(prop)){
    const name=prop.name.getText(source).replace(/^['"]|['"]$/g,'');handlers.push({name,source:file,line:source.getLineAndCharacterOfPosition(prop.getStart()).line+1});
   }
  }
  if(file.endsWith('/app/routes.ts')&&ts.isPropertyAssignment(node)&&ts.isStringLiteralLike(node.name)&&node.name.text.startsWith('/')){
   const data=object(node.initializer);routes.push({path:node.name.text,title:data.title,module:data.module});
  }
  if(ts.isStringLiteralLike(node)||ts.isTemplateExpression(node)){
   const markup=texts(node)[0];if(markup&&/<(?:button|input|select|textarea|dialog|label|summary)\b/i.test(markup))parseMarkup(markup,file,line);
  }
  if(ts.isCallExpression(node)){
   const name=node.expression.getText(source),args=node.arguments;
   if(name==='localButton')for(const title of texts(args[0]))record({kind:'button',label:title,action:'componentAction',id:'',source:file,line,options:[],internal:false});
   if(name==='element'&&['button','input','select','textarea','dialog'].includes(texts(args[0])[0])){
    const kind=texts(args[0])[0],attrs=object(args[1]),labels=texts(args[2]);
    if(kind==='dialog')windows.push({id:attrs.id||'',source:file,line,mode:'diálogo generado'});
    else for(const label of labels.length?labels:[attrs['aria-label']||attrs.title||attrs.id||''])record({kind,label,id:attrs.id||'',action:attrs['data-action']||'',source:file,line,options:[],constraints:constraints(attrs),internal:!!internal(attrs),type:attrs.type||''});
   }
  }
  if(ts.isNewExpression(node)&&['Option','Drawer'].includes(node.expression.getText(source))){
   if(node.expression.getText(source)==='Option')for(const title of texts(node.arguments?.[0]))record({kind:'option',label:title,id:'',action:'',source:file,line,options:[],internal:false});
   else for(const title of texts(node.arguments?.[0]))windows.push({title,id:'',source:file,line,mode:'panel lateral'});
  }
  if(ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isPropertyAccessExpression(node.left)&&node.left.name.text==='id'){
   const id=texts(node.right)[0];if(id&&/Dialog$|^wbScan|^calendarDialog$/.test(id))windows.push({id,source:file,line,mode:'diálogo generado'});
  }
  ts.forEachChild(node,visit);
 }
 visit(source);
}
const uniqueWindows=[...new Map(windows.map(item=>[item.id||item.title||item.source+':'+item.line,item])).values()];
for(const h of handlers)record({kind:'handler',label:h.name,id:'',action:h.name,source:h.source,line:h.line,options:[],internal:internalActions.has(h.name)});
records.sort((a,b)=>a.source.localeCompare(b.source)||a.line-b.line||a.label.localeCompare(b.label));
const version=JSON.parse(await readFile(resolve(root,'frontend/package.json'),'utf8')).version;
const commit=execFileSync('git',['log','-1','--format=%H','--','frontend/src','frontend/index.html','frontend/package.json','backend/app'],{cwd:root,encoding:'utf8'}).trim();
const ids=new Set(),flat=[],kinds={};
function enrich(items,parent=[],source='',access=''){
 for(const item of items){
  const base=item.id||slug([...parent,item.title].join('-'));let id=base,count=1;while(ids.has(id))id=base+'-'+(++count);ids.add(id);item.id=id;
  item.source??=source;item.effectiveAccess=item.access??access;item.breadcrumb=[...parent,item.title].join(' / ');flat.push(item);kinds[item.kind]=(kinds[item.kind]??0)+1;enrich(item.children??[],[...parent,item.title],item.source,item.effectiveAccess);
 }
}
enrich(sections);
for(const route of routes)if(!flat.some(item=>item.route?.split('?')[0]===route.path))throw Error('Route missing from map: '+route.path);
for(const item of flat)if(item.source&&!await readFile(resolve(root,item.source)).then(()=>true,()=>false))throw Error('Missing source '+item.source);
for(const item of flat)if(item.link&&!flat.some(target=>target.id===item.link||target.route===item.link))throw Error('Broken map link: '+item.link);
const data={title:'Mapa funcional de la PWA Alfaro Marine',version,branch:'main',commit,sections,flows,routes,inventory:records,windows:uniqueWindows,coverage:{nodes:flat.length,kinds,routes:routes.length,handlers:handlers.length,sourceFiles:sourceFiles.length,sourceControls:records.length},scope:'Las filas y controles repetidos por producto, unidad o registro se describen una vez. Las opciones de catálogo dependen de los datos y permisos de cada cuenta. El inventario técnico incluye controles de soporte internos que no representan páginas adicionales.'};
await writeFile(resolve(root,'docs/MAPA_PWA.json'),JSON.stringify(data,null,2)+'\n');
const primary=sections.filter(item=>['resumen','operacion','inventario','plano','sistema'].includes(item.id));
function svg(){
 const parts=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 590" role="img" aria-labelledby="title desc"><title id="title">Mapa general de Alfaro Marine</title><desc id="desc">Resumen, Operación, Inventario y reportes, Plano y Sistema, con acceso, herramientas sin conexión y funciones compartidas.</desc><style>text{font-family:Arial,sans-serif;fill:#16243b}.title{font-size:21px;font-weight:700}.sub{font-size:14px;fill:#506179}.box{fill:#fff;stroke:#ccd7e7;stroke-width:1.5}.line{fill:none;stroke:#9ab0d1;stroke-width:2}.small{font-size:12px;fill:#506179}</style><rect width="1280" height="590" rx="20" fill="#f3f6fc"/><rect x="460" y="22" width="360" height="64" rx="14" fill="#16243b"/><text x="640" y="51" text-anchor="middle" style="fill:white;font-size:21px;font-weight:700">PWA ALFARO MARINE</text><text x="640" y="71" text-anchor="middle" style="fill:#cfddf4;font-size:13px">'+esc(version)+' · main</text><path class="line" d="M640 86V116M136 116H1144"/>'];
 const subtitles=[['Indicadores y gráfica','Filtros y movimientos recientes'],['Nueva entrada y OCR','Unidades y carga a buque'],['Cinco contenidos','Visor e historial de archivos'],['Canvas y herramientas','Configuración y estadísticas'],['Movimientos y catálogos','Usuarios, importaciones y ajustes']];
 for(const [i,item]of primary.entries()){
  const x=20+i*252,cx=x+116;parts.push(`<path class="line" d="M${cx} 116v28"/><a href="#${item.id}"><rect class="box" x="${x}" y="144" width="232" height="130" rx="12"/><text class="title" x="${cx}" y="178" text-anchor="middle" style="font-size:${item.title.length>18?17:21}px">${esc(item.title)}</text><text class="sub" x="${cx}" y="210" text-anchor="middle">${esc(subtitles[i][0])}</text><text class="sub" x="${cx}" y="233" text-anchor="middle">${esc(subtitles[i][1])}</text></a>`);
 }
 parts.push('<text class="sub" x="40" y="320">FUNCIONES COMPARTIDAS</text>');
 for(const [i,[id,title,lines]]of [['acceso','Acceso y navegación',['Sesión, roles y configuración inicial','Menú, contraste e instalación']],['offline','Sin conexión y borradores',['Preparación, archivos de trabajo y cola','Continuación y revisión al reconectar']],['compartidos','Ventanas compartidas',['Cámara, imágenes, calendario y visor','Altas rápidas y conflictos de archivos']]].entries()){
  const x=20+i*420;parts.push(`<a href="#${id}"><rect class="box" x="${x}" y="340" width="400" height="110" rx="12"/><text class="title" x="${x+20}" y="372">${esc(title)}</text><text class="sub" x="${x+20}" y="400">${esc(lines[0])}</text><text class="sub" x="${x+20}" y="423">${esc(lines[1])}</text></a>`);
 }
 parts.push('<text class="small" x="40" y="490">FLUJO DE MERCANCÍA</text><text class="sub" x="40" y="518">Catálogos y operación → Entrada → Mercancía teórica → Confirmación → Movimientos válidos → Inventario y plano</text><text class="small" x="40" y="556">Cada cuenta ve las funciones autorizadas por su rol, tareas y operación. El árbol HTML contiene el detalle de ventanas, campos y botones.</text></svg>');
 return parts.join('');
}
const overview=svg();await writeFile(resolve(root,'docs/MAPA_PWA.svg'),overview);
function treeLines(items,prefix=''){
 return items.flatMap((item,i)=>{const end=i===items.length-1;return [prefix+(end?'└── ':'├── ')+`[${item.kind}] ${item.title}`+(item.route?'  '+item.route:'')+(item.access?' — '+item.access:''),...(item.note?[prefix+(end?'    ':'│   ')+'↳ '+item.note]:[]),...treeLines(item.children??[],prefix+(end?'    ':'│   '))];});
}
const overviewMermaid='```mermaid\nflowchart TD\n APP["PWA Alfaro Marine"]\n'+sections.map(item=>` APP --> ${item.id}["${item.title}"]`).join('\n')+'\n operacion --> ENTRADA["Unidad y báscula → Mercancía"]\n operacion --> CARGA["Carga a buque"]\n ENTRADA --> MOV["Movimientos válidos"]\n CARGA --> MOV\n MOV --> inventario\n MOV --> plano\n MOV --> resumen\n offline --> REVISAR["Revisar y confirmar al reconectar"]\n REVISAR --> operacion\n```';
const md=`# ${data.title}\n\nVersión **${version}**, rama **main**. Fuente de interfaz: \`${commit.slice(0,7)}\`.\n\n[Mapa HTML navegable](MAPA_PWA.html) · [Vista general SVG](MAPA_PWA.svg) · [PDF completo](MAPA_PWA.pdf) · [Datos completos JSON](MAPA_PWA.json).\n\n${data.coverage.nodes} elementos organizados en ${sections.length} secciones; ${kinds['acción']??0} acciones, ${kinds.campo??0} campos y ${(kinds.ventana??0)+(kinds.panel??0)} ventanas/paneles. El inventario técnico recoge ${records.length} declaraciones de controles y ${handlers.length} acciones delegadas de ${sourceFiles.length} módulos.\n\n${data.scope}\n\n## Vista general\n\n${overviewMermaid}\n\n## Árbol completo\n\n\`\`\`text\nPWA ALFARO MARINE\n${treeLines(sections).join('\n')}\n\`\`\`\n\n## Acceso y estados\n\n- ADMIN reúne todas las funciones; SUPERVISOR administra operación y catálogos, con usuarios de lectura y ajustes restringidos.\n- OPERADOR registra según sus permisos. CONSULTA lee; la API valida cada acción aunque exista un control en el HTML.\n- Los perfiles simplificados requieren operación activa asignada y tareas de Recepción/Báscula/Carga. No acceden al resumen global, inventario o plano.\n- BODEGA2 simplificado puede anular movimientos dentro de su operación; reactivar exige ADMIN/SUPERVISOR.\n- El mapa describe posibilidades y condiciones; no contiene cuentas, contraseñas, tickets ni datos operativos de una instalación.\n\n## Inventario y mantenimiento\n\nEl HTML incluye vistas de árbol, ventanas/paneles e inventario técnico con búsqueda y filtros. Los controles internos se identifican aparte para no confundirlos con pantallas activas.\n\nLa estructura funcional está en \`docs/mapa/estructura.mjs\`. Para regenerar HTML, Markdown, JSON y SVG desde la estructura y los controles declarados en el código:\n\n\`\`\`bash\nnode scripts/build-pwa-map.mjs\n\`\`\`\n\nEl generador comprueba que todas las rutas canónicas estén descritas, conserva referencias de código y utiliza únicamente las dependencias de desarrollo existentes.\n`;
await writeFile(resolve(root,'docs/MAPA_PWA.md'),md);
const template=await readFile(resolve(root,'docs/mapa/plantilla.html'),'utf8');
const page=template.replace('<!--OVERVIEW-->',overview).replace('/*MAP_DATA*/',JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029'));
await writeFile(resolve(root,'docs/MAPA_PWA.html'),page);
console.log(JSON.stringify(data.coverage));
