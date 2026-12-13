import type { OcrStage } from './progress';
/** Local ticket OCR: illumination, quarter turns and spatial reading order. */
import type { Worker, PSM, Word, Page } from 'tesseract.js';
import { parseTicketText } from './parser';
import { wordRows, fieldRegions, formatTicketFields, readTicketFields, ticketFieldLabels, agreeingIdentifier } from './ticket-fields';
export type TicketWord=Pick<Word,'text'|'bbox'>;
const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const markers=[/\bFOLIO\b/,/\bFECHA\s+(?:DE\s+)?ENTRADA\b/,/\bFECHA\s+(?:DE\s+)?SALIDA\b/,/\bPLACAS\b/,/\bORIGEN\s*\/\s*DESTINO\b/,/\bTRANSPORTISTA\b/,/\bCONDUCTOR\b/,/\bCLIENTE\s*\/?\s*PROVEEDOR\b/,/\bPRODUCTO\b/,/\bPESO\s+BRUTO\b/,/\bPESO\s+TARA\b/,/\bPESO\s+NETO\b/,/\bOBSERVACIONES\b/];
export function ticketMarkers(text:string){const value=normalize(text);return markers.reduce((sum,pattern)=>sum+Number(pattern.test(value)),0);}
function quality(text:string){
 const fields=parseTicketText(text),weights=['peso_bruto_kg','peso_tara_kg','peso_neto_kg'];
 const balanced=weights.every(key=>key in fields)&&Math.abs(Number(fields.peso_bruto_kg)-Number(fields.peso_tara_kg)-Number(fields.peso_neto_kg))<.0005;
 return Object.keys(fields).length+ticketMarkers(text)*.1+(balanced?3:0);
}
/** Ignore OCR block order: associate words on the same physical row. */
export function ticketRows(words:TicketWord[]):string{
 const ordered=wordRows(words),heights=words.map(w=>w.bbox.y1-w.bbox.y0).filter(h=>Number.isFinite(h)&&h>0).sort((a,b)=>a-b),height=heights[Math.floor(heights.length/2)]||12;
 const isLabel=(row:TicketWord[])=>/^(FOLIO|FECHA|HORA|PLACAS|ORIGEN|TRANSPORTISTA|CONDUCTOR|NOMBRE|CLIENTE|PROVEEDOR|PRODUCTO|PESO|OBSERVACIONES)/.test(normalize(row.map(w=>w.text).join(' ')));
 // Several aligned separators establish the label/value gutter. A misread colon
 // in that gutter is not part of a plate or product; characters in values stay intact.
 const separators=ordered.filter(isLabel).flatMap(row=>row.filter(w=>/^[:;|=\-]$/.test(w.text.trim())).map(w=>(w.bbox.x0+w.bbox.x1)/2));
 const groups=separators.map(x=>separators.filter(other=>Math.abs(other-x)<height*.7));groups.sort((a,b)=>b.length-a.length);
 const gutter=groups[0]?.length>=3?groups[0].reduce((a,b)=>a+b,0)/groups[0].length:null;
 return ordered.map(row=>row.filter((word,index)=>{
  if(gutter===null||!isLabel(row)||!index||word.text.trim().length>2)return true;
  const center=(word.bbox.x0+word.bbox.x1)/2;
  return Math.abs(center-gutter)>height*.65||!row.some(w=>w.bbox.x0>gutter+height);
 }).map(w=>w.text.trim()).join(' ')).join('\n');
}
/** Estimate paper brightness per tile, keeping the strokes instead of a global threshold. */
export function flattenLighting(data:Uint8ClampedArray,width:number,height:number){
 const tile=64,cols=Math.ceil(width/tile),rows=Math.ceil(height/tile),background=new Float32Array(cols*rows);
 for(let ty=0;ty<rows;ty++)for(let tx=0;tx<cols;tx++){
  const histogram=new Uint32Array(256);let count=0;
  for(let y=ty*tile;y<Math.min(height,(ty+1)*tile);y+=2)for(let x=tx*tile;x<Math.min(width,(tx+1)*tile);x+=2){const i=(y*width+x)*4;histogram[Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2])]++;count++;}
  let sum=0;for(let value=0;value<256;value++){sum+=histogram[value];if(sum>=count*.85){background[ty*cols+tx]=Math.max(45,value);break;}}
 }
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const gx=Math.max(0,Math.min(cols-1,x/tile-.5)),gy=Math.max(0,Math.min(rows-1,y/tile-.5)),x0=Math.floor(gx),y0=Math.floor(gy),x1=Math.min(cols-1,x0+1),y1=Math.min(rows-1,y0+1),fx=gx-x0,fy=gy-y0;
  const bg=(background[y0*cols+x0]*(1-fx)+background[y0*cols+x1]*fx)*(1-fy)+(background[y1*cols+x0]*(1-fx)+background[y1*cols+x1]*fx)*fy;
  const i=(y*width+x)*4,grey=.299*data[i]+.587*data[i+1]+.114*data[i+2],value=Math.max(0,Math.min(255,(grey/bg*255-20)*255/235));
  data[i]=data[i+1]=data[i+2]=value;data[i+3]=255;
 }
}
function turn(source:HTMLCanvasElement,degrees:number,maxSide=6000){
 const scale=Math.min(1,maxSide/Math.max(source.width,source.height)),swap=degrees%180!==0,canvas=document.createElement('canvas');
 canvas.width=Math.round((swap?source.height:source.width)*scale);canvas.height=Math.round((swap?source.width:source.height)*scale);
 const ctx=canvas.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(degrees*Math.PI/180);ctx.drawImage(source,-source.width*scale/2,-source.height*scale/2,source.width*scale,source.height*scale);return canvas;
}
function spatialText(data:Page){
 const words=(data.blocks??[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words)));
 const rows=ticketRows(words);return rows&&quality(rows)>=quality(data.text)?rows:data.text;
}
export async function readTicket(source:HTMLCanvasElement,worker:Worker,progress:OcrStage,block=false){
 const clean=turn(source,0,3600),ctx=clean.getContext('2d',{willReadFrequently:true})!,pixels=ctx.getImageData(0,0,clean.width,clean.height);
 progress('Ajustando sombras del ticket',.1,.15);flattenLighting(pixels.data,clean.width,clean.height);ctx.putImageData(pixels,0,0);
 await worker.setParameters({tessedit_pageseg_mode:'11' as PSM,tessedit_char_whitelist:'',preserve_interword_spaces:'1',user_defined_dpi:'300'});
 let rotation=0,bestMarkers=-1;
 for(const [index,angle] of [0,270,90,180].entries()){
  progress('Comprobando orientación del ticket'+(angle?' · '+angle+'°':''),.15+index*.05,.2+index*.05);
  const result=await worker.recognize(turn(clean,angle,1600),{rotateAuto:false},{text:true});const score=ticketMarkers(result.data.text);
  if(score>bestMarkers){bestMarkers=score;rotation=angle;}
  if(score>=8)break;
 }
 if(bestMarkers<4)rotation=0;
 const upright=turn(clean,rotation);let best={text:'',confidence:0},page:Page|null=null,bestRegions=0;const readings:Record<string,string>[]=[];
 for(const [index,psm] of [block?'6':'3','11'].entries()){
  progress(psm!=='11'?'Leyendo filas del ticket':'Revisando campos del ticket',.35+index*.1,.45+index*.1);
  await worker.setParameters({tessedit_pageseg_mode:psm as PSM});
  const result=await worker.recognize(upright,{rotateAuto:true},{text:true,blocks:true,imageColor:true});const text=spatialText(result.data);readings.push(parseTicketText(text));
  const words=(result.data.blocks??[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words)));
  const regions=fieldRegions(words,upright.width,upright.height).length;
  if(regions>bestRegions||regions===bestRegions&&quality(text)>quality(best.text)){best={text,confidence:result.data.confidence};page=result.data;bestRegions=regions;}
 }
 if(page){const fields=await readTicketFields(upright,page,worker,progress);if(fields)return {...fields,rotation,strategy:'fields' as const};}
 const fields=parseTicketText(best.text),uncertainFields:string[]=[];
 for(const key of ['folio_bascula','placas','observaciones']){
  const agreement=agreeingIdentifier(key,readings[0]?.[key],readings[1]?.[key]);
  if(!agreement){if(readings.some(r=>r[key]))uncertainFields.push(key);delete fields[key];}else fields[key]=agreement;
 }
 return {...best,text:formatTicketFields(fields),rotation,warnings:uncertainFields.map(key=>ticketFieldLabels[key]),uncertainFields,strategy:'page' as const};
}
