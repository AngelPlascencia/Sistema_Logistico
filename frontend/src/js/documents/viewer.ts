import {actionIcons} from '../ui/action-icons';
import { readFileBlob, req, copyTime } from '../api/client';
import { el, esc, errorMessage } from '../ui/dom';
import { toast } from '../ui/toast';
interface Cell { font_size?:number;wrap?:boolean;height?:number;borders?:boolean[];column:number;value:string;colspan:number;rowspan:number;bold:boolean;align:string;fill:string;color:string }
interface Sheet { layout?:string;sheets:{index:number;name:string}[];sheet:number;name:string;columns:number[];rows:{index:number;height?:number;cells:Cell[]}[];images:{data:string;width:number;height:number;row?:number;column?:number;left?:number;top?:number}[];offset:number;limit:number;total:number }
interface Sources { title:string;preview:string;pdf:string;xlsx:string;filename:string }
let unifiedId:string|null=null;
export function setUnifiedDocumentHost(id:string){unifiedId=id;}
const viewers=new Map<string,{sources:Sources;sheet:number;offset:number;format:'xlsx'|'pdf';generation:number;blob:string|null}>();

function safeColor(value:string){return /^#[\da-f]{6}$/i.test(value)?value:'#ffffff';}
function px(value:unknown,max=20000){return Math.min(max,Math.max(0,Number(value)||0));}
function spreadsheetMarkup(data:Sheet){
 const scale=data.layout==='scale';
 const topImages=scale?'':data.images.map(i=>`<img alt="Logo del documento" src="${esc(i.data)}" width="${px(i.width)}" height="${px(i.height)}">`).join('');
 return `<div class="document-spreadsheet${scale?' document-scale-sheet':''}" tabindex="0" role="region" aria-label="${esc(data.name)}">${topImages}<table${scale?` style="width:${data.columns.reduce((a,b)=>a+px(b),0)}px"`:''}><colgroup>${data.columns.map(w=>`<col style="width:${px(w)}px">`).join('')}</colgroup><tbody>${data.rows.map(row=>`<tr${scale?` style="height:${px(row.height)}px"`:''}>${row.cells.map(c=>{
  let style=`background:${safeColor(c.fill)};color:${safeColor(c.color)};text-align:${['left','center','right'].includes(c.align)?c.align:'left'};font-weight:${c.bold?700:400}`;
  if(scale){style+=`;font-size:${px(c.font_size,48)}px;white-space:${c.wrap?'pre-wrap':'nowrap'}`;for(const [index,side]of ['top','right','bottom','left'].entries())style+=`;border-${side}:${c.borders?.[index]?'1px solid #000':'0'}`;}
  const images=scale?data.images.filter(i=>i.row===row.index&&i.column===c.column).map(i=>`<img class="document-anchored-logo" alt="Logo del documento" src="${esc(i.data)}" style="left:${px(i.left)}px;top:${px(i.top)}px;width:${px(i.width)}px;height:${px(i.height)}px">`).join(''):'';
  return `<td colspan="${c.colspan}" rowspan="${c.rowspan}" style="${style}"><span${scale?` class="document-cell-text" style="max-height:${px(c.height)}px" title="${esc(c.value)}"`:''}>${esc(c.value)}</span>${images}</td>`;
 }).join('')}</tr>`).join('')}</tbody></table></div>`;
}
export function clearDocuments(){for(const [id,v]of viewers){if(v.blob)URL.revokeObjectURL(v.blob);document.getElementById(id)?.replaceChildren();}viewers.clear();}
export function clearDocument(id:string){id=unifiedId??id;const v=viewers.get(id);if(v?.blob)URL.revokeObjectURL(v.blob);viewers.delete(id);document.getElementById(id)?.replaceChildren();}
export async function showDocument(id:string,sources:Sources,format:'xlsx'|'pdf'='xlsx'){
 const original=id;id=unifiedId??id;if(unifiedId)document.dispatchEvent(new CustomEvent('alfaro:document-open',{detail:{original}}));
 clearDocument(id);viewers.set(id,{sources,sheet:0,offset:0,format,generation:0,blob:null});await render(id);
}
async function render(id:string){
 const v=viewers.get(id);if(!v)return;const version=++v.generation;
 const host=el(id);host.classList.add('document-viewer');host.dataset.documentId=id;
 host.innerHTML=`<div class="document-toolbar"><h3>${esc(v.sources.title)}</h3><div class="segmented">${v.sources.preview?`<button type="button" data-doc-action="xlsx" class="${v.format==='xlsx'?'active':''}">Excel</button>`:''}<button type="button" data-doc-action="pdf" class="${v.format==='pdf'?'active':''}">PDF</button></div><button type="button" class="secondary" data-doc-action="print">Imprimir</button><button type="button" class="icon-button" data-doc-action="download" aria-label="Descargar ${v.format.toUpperCase()}" title="Descargar ${v.format.toUpperCase()}"><svg class="icon" aria-hidden="true"><use href="#i-download"></use></svg></button></div><div class="document-content" aria-busy="true"><p class="document-empty">Cargando documento…</p></div>`;
 actionIcons(host);
 const content=host.querySelector<HTMLElement>('.document-content')!;host.dataset.localCopy='false';
 const markCopy=(value:unknown)=>{const time=copyTime(value);host.dataset.localCopy=String(!!time);if(time){const label=document.createElement('span');label.className='document-local-copy';label.textContent='Copia local · '+new Date(time).toLocaleString('es-MX');host.querySelector('.document-toolbar')!.append(label);}};
 try{
  if(v.format==='pdf'){
   const blob=await readFileBlob(v.sources.pdf);if(viewers.get(id)!==v||version!==v.generation)return;
   markCopy(blob);if(v.blob)URL.revokeObjectURL(v.blob);v.blob=URL.createObjectURL(blob);const frame=document.createElement('iframe');frame.title=v.sources.title+' · PDF';frame.src=v.blob;content.replaceChildren(frame);
  }else{
   const q=new URLSearchParams({hoja:String(v.sheet),offset:String(v.offset)});
   const data=await req<Sheet>(v.sources.preview+(v.sources.preview.includes('?')?'&':'?')+q);
   if(viewers.get(id)!==v||version!==v.generation)return;
   markCopy(data);const tabs=`<div class="document-sheets">${data.sheets.map(s=>`<button type="button" class="${s.index===data.sheet?'active':''}" data-doc-action="sheet" data-sheet="${s.index}">${esc(s.name)}</button>`).join('')}</div>`;
   content.innerHTML=tabs+spreadsheetMarkup(data)+`<div class="document-pages"><button type="button" class="text-button" data-doc-action="prev" ${!data.offset?'disabled':''}>Anterior</button><span>${data.total?data.offset+1:0}–${Math.min(data.offset+data.limit,data.total)} de ${data.total} filas</span><button type="button" class="text-button" data-doc-action="next" ${data.offset+data.limit>=data.total?'disabled':''}>Siguiente</button></div>`;
  }
 }catch(error){if(viewers.get(id)===v&&version===v.generation){content.innerHTML='<p class="document-empty">'+esc(errorMessage(error))+'</p>';throw error;}}
 finally{if(viewers.get(id)===v&&version===v.generation){content.setAttribute('aria-busy','false');actionIcons(host);}}
}
export function initDocuments(){
 document.addEventListener('click',event=>{
  const target=(event.target as Element)?.closest<HTMLElement>('[data-doc-action]');if(!target||target instanceof HTMLButtonElement&&target.disabled)return;
  const id=target.closest<HTMLElement>('[data-document-id]')?.dataset.documentId,v=id?viewers.get(id):null;if(!id||!v)return;
  void (async()=>{
   const action=target.dataset.docAction;
   if(action==='print'){if(v.format!=='pdf'){v.format='pdf';await render(id);}if(viewers.get(id)!==v)return;const frame=el(id).querySelector<HTMLIFrameElement>('iframe');if(frame){await new Promise<void>(resolve=>{const timer=setTimeout(resolve,1500);frame.addEventListener('load',()=>{clearTimeout(timer);resolve();},{once:true});});if(viewers.get(id)!==v)return;frame.contentWindow?.focus();frame.contentWindow?.print();}return;}
   if(action==='download'){
    const blob=await readFileBlob(v.sources[v.format]);if(viewers.get(id)!==v)return;
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=v.sources.filename+'.'+v.format;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
   }
   if(action==='pdf'||action==='xlsx')v.format=action;
   if(action==='sheet'){v.sheet=Number(target.dataset.sheet);v.offset=0;}
   if(action==='prev')v.offset=Math.max(0,v.offset-150);if(action==='next')v.offset+=150;
   await render(id);
  })().catch(error=>toast(errorMessage(error),'error'));
 });
}
