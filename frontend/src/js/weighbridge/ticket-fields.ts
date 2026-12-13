import { decodeOcrImage } from '../ocr/image';
import type { OcrStage } from './progress';
/** Locate the ticket's aligned label/value block, excluding branding and margins. */
import type { Page, PSM, Worker, Word } from 'tesseract.js';
import { parseTicketText } from './parser';
type TicketWord=Pick<Word,'text'|'bbox'>;
export const ticketFieldLabels:Record<string,string>={folio_bascula:'Folio',fecha_entrada:'Fecha de Entrada',hora_entrada:'Hora de Entrada',fecha_salida:'Fecha de Salida',hora_salida:'Hora de Salida',placas:'Placas',origen_destino:'Origen/Destino',transportista:'Transportista',conductor:'Conductor',cliente_proveedor:'Cliente/Proveedor',producto:'Producto',peso_bruto_kg:'Peso Bruto',peso_tara_kg:'Peso Tara',peso_neto_kg:'Peso Neto',peso_remisiones_kg:'Peso Remisiones',observaciones:'Observaciones'};
const patterns:Record<string,RegExp>={folio_bascula:/^FOLIO(?: BASCULA)?$/,fecha_entrada:/^FECHA (?:DE )?ENTRADA$/,fecha_salida:/^FECHA (?:DE )?SALIDA$/,placas:/^PLACAS$/,origen_destino:/^ORIGEN\s*\/\s*DESTINO$/,transportista:/^TRANSPORTISTA$/,conductor:/^CONDUCTOR$/,cliente_proveedor:/^CLIENTE\s*\/?\s*PROVEEDOR$/,producto:/^PRODUCTOS?$/,peso_bruto_kg:/^PESO BRUTO$/,peso_tara_kg:/^PESO TARA$/,peso_neto_kg:/^PESO NETO$/,observaciones:/^OBSERVACIONES$/};
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[:;]+$/,'').trim();
export function wordRows(words:TicketWord[]):TicketWord[][]{
 const valid=words.filter(w=>w.text.trim()&&Object.values(w.bbox).every(Number.isFinite)&&w.bbox.x1>w.bbox.x0&&w.bbox.y1>w.bbox.y0);
 const heights=valid.map(w=>w.bbox.y1-w.bbox.y0).sort((a,b)=>a-b),height=heights[Math.floor(heights.length/2)]||12;
 const rows:{center:number;words:TicketWord[]}[]=[];
 for(const word of valid.sort((a,b)=>(a.bbox.y0+a.bbox.y1-b.bbox.y0-b.bbox.y1)||a.bbox.x0-b.bbox.x0)){
  const center=(word.bbox.y0+word.bbox.y1)/2,last=rows.at(-1);
  if(last&&Math.abs(center-last.center)<=Math.max(3,height*.55)){last.words.push(word);last.center=last.words.reduce((s,w)=>s+(w.bbox.y0+w.bbox.y1)/2,0)/last.words.length;}
  else rows.push({center,words:[word]});
 }
 return rows.map(row=>row.words.sort((a,b)=>a.bbox.x0-b.bbox.x0));
}
export interface FieldRegion {field:string;x:number;y:number;width:number;height:number;glyphHeight:number}
/** Require a coherent single ticket. Never guess fixed percentages of the photo. */
export function fieldRegions(words:TicketWord[],width:number,height:number):FieldRegion[]{
 const rows=wordRows(words),anchors:{field:string;x:number;right:number;y:number;bottom:number;glyph:number;row:TicketWord[]}[]=[];
 for(const row of rows)for(let start=0;start<row.length;start++)for(let count=1;count<=4&&start+count<=row.length;count++){
  const label=row.slice(start,start+count);if(/^[:;=|]$/.test(label.at(-1)!.text.trim()))continue;
  const text=normalize(label.map(w=>w.text).join(' '));
  const field=Object.keys(patterns).find(key=>patterns[key].test(text));if(!field)continue;
  anchors.push({field,x:label[0].bbox.x0,right:label.at(-1)!.bbox.x1,y:Math.min(...label.map(w=>w.bbox.y0)),bottom:Math.max(...label.map(w=>w.bbox.y1)),glyph:Math.max(...label.map(w=>w.bbox.y1-w.bbox.y0)),row});
 }
 const aligned=anchors.map(a=>anchors.filter(b=>Math.abs(b.x-a.x)<=Math.max(a.glyph*2.5,width*.025))).sort((a,b)=>new Set(b.map(x=>x.field)).size-new Set(a.map(x=>x.field)).size)[0]??[];
 const folios=aligned.filter(a=>a.field==='folio_bascula');if(folios.length!==1)return [];
 const folio=folios[0],net=aligned.find(a=>a.field==='peso_neto_kg'&&a.y>folio.y),end=net&&aligned.find(a=>a.field==='observaciones'&&a.y>net.y);
 if(!net||!end)return [];
 const body=aligned.filter(a=>a.y>=folio.y&&a.y<=end.y).sort((a,b)=>a.y-b.y);
 if(body.length<6||new Set(body.map(a=>a.field)).size!==body.length)return [];
 // The repeated colon column identifies the gutter even if a colon was misread.
 const separators=body.flatMap(a=>a.row.filter(w=>w.bbox.x0>=a.right&&/^[:;=|]$/.test(w.text.trim())).map(w=>(w.bbox.x0+w.bbox.x1)/2));
 const groups=separators.map(x=>separators.filter(other=>Math.abs(x-other)<folio.glyph)).sort((a,b)=>b.length-a.length);
 const gutter=groups[0]?.length>=3?groups[0].reduce((a,b)=>a+b,0)/groups[0].length:null;
 const result:FieldRegion[]=[];
 for(let i=0;i<body.length;i++){
  const a=body[i],top=Math.max(0,a.y-a.glyph*.25),next=body[i+1];
  const footer=rows.find(row=>row[0].bbox.y0>a.bottom&&/^(CLIENTE|FIRMA|CHOFER UNIDAD)\b/.test(normalize(row.map(w=>w.text).join(' '))));
  const bottom=Math.min(height,next?next.y-a.glyph*.2:Math.min(a.bottom+a.glyph*3,(footer?.[0].bbox.y0??height)-a.glyph*.2));
  const left=Math.max(a.right+a.glyph*.15,gutter===null?0:gutter+a.glyph*.5);
  // A remote word/letter in the margin must not widen the field crop.
  const values=rows.flat().filter(w=>w.bbox.x0>=left&&w.bbox.y0>=top&&w.bbox.y1<=bottom).sort((a,b)=>a.bbox.x0-b.bbox.x0);
  if(!values.length)continue;
  const first=values[0];let right=first.bbox.x1;
  for(const w of values.slice(1)){if(w.bbox.x0-right>Math.max(a.glyph*3,width*.04))break;right=Math.max(right,w.bbox.x1);}
  const x=Math.max(left,first.bbox.x0-a.glyph*.35),x1=Math.min(width,right+a.glyph*.4);
  const ink=values.filter(w=>w.bbox.x0<=right),y=Math.max(top,Math.min(...ink.map(w=>w.bbox.y0))-a.glyph*.2),y1=Math.min(bottom,Math.max(...ink.map(w=>w.bbox.y1))+a.glyph*.2);
  if(x1>x&&y1>y)result.push({field:a.field,x,y,width:x1-x,height:y1-y,glyphHeight:a.glyph});
 }
 return result;
}
export function formatTicketFields(fields:Record<string,string>):string{
 return Object.entries(ticketFieldLabels).filter(([key])=>fields[key]&&!(key.startsWith('hora_')&&fields[key.replace('hora_','fecha_')])).map(([key,label])=>{
  const date=fields[key],time=fields[key.replace('fecha_','hora_')];
  return label+': '+date+(key.startsWith('fecha_')&&time?' '+time:'');
 }).join('\n');
}
function isolatedField(source:HTMLCanvasElement,region:FieldRegion,native=false){
 const scale=native?1:Math.min(3,Math.max(1,44/region.glyphHeight),4800/region.width,1400/region.height),padding=10;
 const canvas=document.createElement('canvas');canvas.width=Math.ceil(region.width*scale)+padding*2;canvas.height=Math.ceil(region.height*scale)+padding*2;
 const ctx=canvas.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,region.x,region.y,region.width,region.height,padding,padding,region.width*scale,region.height*scale);return canvas;
}
export function agreeingIdentifier(field:string,first:string|undefined,second:string|undefined):string|null{
 if(!first||!second)return null;
 const clean=(v:string)=>v.normalize('NFC').trim().replace(/\s+/g,field==='placas'?'':' ');
 return clean(first).toUpperCase()===clean(second).toUpperCase()?(field==='placas'?clean(first).toUpperCase():clean(first)):null;
}
/** Read values separately; dictionary guesses cannot silently decide identifiers. */
export async function readTicketFields(source:HTMLCanvasElement,page:Page,worker:Worker,progress:OcrStage){
 const words=(page.blocks??[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words)));
 let aligned=source;
 // OCR boxes belong to Tesseract's deskewed image, not the unrotated input.
 if(page.rotateRadians){
  if(!page.imageColor)return null;
  let image:ImageBitmap;
  try{image=await decodeOcrImage(page.imageColor);}catch{return null;} // Keep the page-reading fallback if this optional image is unavailable.
  aligned=document.createElement('canvas');aligned.width=image.width;aligned.height=image.height;aligned.getContext('2d')!.drawImage(image,0,0);image.close();
 }
 const regions=fieldRegions(words,aligned.width,aligned.height);if(!regions.length)return null;
 const fields:Record<string,string>={},warnings:string[]=[],confidences:number[]=[];
 for(const [index,region] of regions.entries()){
  const {field}=region,label=ticketFieldLabels[field],identifier=['folio_bascula','placas','observaciones'].includes(field);
  progress('Leyendo '+label,.55+.4*index/regions.length,.55+.4*(index+.5)/regions.length);const crop=isolatedField(aligned,region);
  await worker.setParameters({tessedit_pageseg_mode:(['producto','observaciones'].includes(field)?'6':'7') as PSM,tessedit_char_whitelist:'',preserve_interword_spaces:'1',user_defined_dpi:'300'});
  const first=await worker.recognize(crop,{rotateAuto:false},{text:true});
  let parsed=parseTicketText(label+': '+first.data.text.trim());confidences.push(first.data.confidence);
  if(identifier||!parsed[field]||first.data.confidence<60){
   progress('Comprobando '+label,.55+.4*(index+.5)/regions.length,.55+.4*(index+1)/regions.length);await worker.setParameters({tessedit_pageseg_mode:(['producto','observaciones'].includes(field)?'6':'7') as PSM});
   const second=await worker.recognize(isolatedField(aligned,region,true),{rotateAuto:false},{text:true});
   const candidate=parseTicketText(label+': '+second.data.text.trim());
   if(identifier){
    const agreement=agreeingIdentifier(field,parsed[field],candidate[field]);
    if(!agreement||Math.min(first.data.confidence,second.data.confidence)<65){warnings.push(label);continue;}
    parsed={[field]:agreement};
   }else if(candidate[field]&&second.data.confidence>=60)parsed=candidate;
   else if(!parsed[field]||first.data.confidence<45){warnings.push(label);continue;}
  }
  if(!parsed[field]){warnings.push(label);continue;}
  Object.assign(fields,parsed);
 }
 for(const key of ['folio_bascula','fecha_entrada','fecha_salida','placas','conductor','peso_bruto_kg','peso_tara_kg','peso_neto_kg'])if(!fields[key]&&!warnings.includes(ticketFieldLabels[key]))warnings.push(ticketFieldLabels[key]);
 return {text:formatTicketFields(fields),confidence:confidences.reduce((a,b)=>a+b,0)/Math.max(1,confidences.length),warnings,uncertainFields:Object.keys(ticketFieldLabels).filter(key=>warnings.includes(ticketFieldLabels[key]))};
}
