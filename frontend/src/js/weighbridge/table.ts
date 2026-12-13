import type { OcrStage } from './progress';
import type { Worker, PSM } from 'tesseract.js';

type Band={start:number;end:number};
export interface TableGrid { columns:Band[]; rows:Band[]; }
export const tableColumns=[
    ['folio_bascula','FOLIO BASCULA'],['fecha_entrada','FECHA ENTRADA'],['hora_entrada','HORA ENTRADA'],
    ['fecha_salida','FECHA SALIDA'],['hora_salida','HORA SALIDA'],['placas','PLACAS'],
    ['origen_destino','ORIGEN/DESTINO'],['transportista','TRANSPORTISTA'],['conductor','CONDUCTOR'],
    ['cliente_proveedor','CLIENTE/PROVEEDOR'],['producto','PRODUCTO'],['peso_bruto_kg','PESO BRUTO'],
    [null,'UNIDAD'],['peso_tara_kg','PESO TARA'],[null,'UNIDAD'],['peso_neto_kg','PESO NETO'],
    [null,'UNIDAD'],['peso_remisiones_kg','PESO REMISIONES'],[null,'UNIDAD'],['observaciones','OBSERVACIONES'],
] as const;
function bands(projection:number[],threshold:number):Band[]{
    const result:Band[]=[];
    projection.forEach((count,i)=>{if(count<threshold)return;const last=result.at(-1);if(last&&i<=last.end+2)last.end=i;else result.push({start:i,end:i});});
    return result;
}
function cells(lines:Band[],length:number):Band[]{
    const boundaries=[...lines];
    if(!boundaries.length||boundaries[0].start>3)boundaries.unshift({start:-1,end:-1});
    if(boundaries.at(-1)!.end<length-4)boundaries.push({start:length,end:length});
    return boundaries.slice(0,-1).map((line,i)=>({start:line.end+2,end:boundaries[i+1].start-2})).filter(c=>c.end-c.start>=6);
}
/** Detect actual long grid rules. No guessed column widths or OCR reading order. */
export function detectTable(pixels:Uint8ClampedArray,width:number,height:number):TableGrid{
    const vertical=new Array<number>(width).fill(0),horizontal=new Array<number>(height).fill(0);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const i=(y*width+x)*4;
        if(pixels[i+3]>128&&.299*pixels[i]+.587*pixels[i+1]+.114*pixels[i+2]<110){vertical[x]++;horizontal[y]++;}
    }
    const columns=cells(bands(vertical,height*.70),width),rows=cells(bands(horizontal,width*.70),height);
    if(![20,21].includes(columns.length))throw new Error(`Se detectaron ${columns.length} columnas. Selecciona la tabla de báscula completa, con sus bordes y sus 20 o 21 columnas.`);
    if(rows.length!==2)throw new Error('Selecciona el encabezado y una sola fila de datos. No mezcles varias unidades en una lectura.');
    return {columns,rows};
}
function cellImage(source:HTMLCanvasElement,column:Band,row:Band):HTMLCanvasElement|null{
    const width=Math.floor(column.end-column.start+1),height=Math.floor(row.end-row.start+1);
    const input=source.getContext('2d',{willReadFrequently:true})!.getImageData(column.start,row.start,width,height);
    let x0=width,y0=height,x1=-1,y1=-1;const inkRows=new Array<number>(height).fill(0);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const i=(y*width+x)*4,grey=.299*input.data[i]+.587*input.data[i+1]+.114*input.data[i+2];
        if(grey<150){inkRows[y]++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
    }
    if(x1<0)return null;
    x0=Math.max(0,x0-1);y0=Math.max(0,y0-1);x1=Math.min(width-1,x1+1);y1=Math.min(height-1,y1+1);
    const cleaned=document.createElement('canvas');cleaned.width=width;cleaned.height=height;
    for(let i=0;i<input.data.length;i+=4){
        const grey=.299*input.data[i]+.587*input.data[i+1]+.114*input.data[i+2];
        const value=grey>=190?255:Math.max(0,(grey-30)*255/160);
        input.data[i]=input.data[i+1]=input.data[i+2]=value;input.data[i+3]=255;
    }
    cleaned.getContext('2d')!.putImageData(input,0,0);
    const heights=bands(inkRows,1).map(b=>b.end-b.start+1).sort((a,b)=>a-b);
    const glyphHeight=heights[Math.floor(heights.length/2)]||y1-y0+1;
    const scale=Math.max(1,Math.min(10,48/glyphHeight)),padding=16;
    const out=document.createElement('canvas');out.width=Math.ceil((x1-x0+1)*scale)+padding*2;out.height=Math.ceil((y1-y0+1)*scale)+padding*2;
    const ctx=out.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height);
    ctx.drawImage(cleaned,x0,y0,x1-x0+1,y1-y0+1,padding,padding,out.width-padding*2,out.height-padding*2);
    return out;
}
export async function readWeighTable(source:HTMLCanvasElement,worker:Worker,progress:OcrStage){
    const ctx=source.getContext('2d',{willReadFrequently:true})!,pixels=ctx.getImageData(0,0,source.width,source.height);
    const grid=detectTable(pixels.data,source.width,source.height);
    const columns:(readonly [string|null,string])[]=grid.columns.length===21?[['numero_unidad','UNIDAD'],...tableColumns]:[...tableColumns];
    const confidence:number[]=[];
    async function read(index:number,header=false):Promise<string>{
        const field=columns[index][0],image=cellImage(source,grid.columns[index],grid.rows[header?0:1]);
        if(!image)return '';
        const numeric=field?.startsWith('peso_')||field==='numero_unidad';
        const whitelist=header?'':numeric?'0123456789.,-':field?.startsWith('fecha_')?'0123456789/-':field?.startsWith('hora_')?'0123456789:':field===null?'KGSkg':'';
        await worker.setParameters({tessedit_pageseg_mode:header||field==='producto'?'6' as PSM:field===null?'8' as PSM:'7' as PSM,tessedit_char_whitelist:whitelist,preserve_interword_spaces:'1',user_defined_dpi:'300'});
        const result=await worker.recognize(image,{}, {text:true});confidence.push(result.data.confidence);
        const text=result.data.text.replace(/\s+/g,' ').trim();
        return !header&&field==='placas'?text.replace(/\s/g,''):text;
    }
    // Validate the selected format before assigning positional values.
    for(const [headerIndex,field] of ['folio_bascula','peso_bruto_kg','peso_neto_kg'].entries()){
        const i=columns.findIndex(([key])=>key===field);progress('Comprobando encabezado '+columns[i][1],.1+headerIndex*.05,.15+headerIndex*.05);
        const header=(await read(i,true)).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
        const expected=field==='folio_bascula'?'FOLIO':field==='peso_bruto_kg'?'BRUTO':'NETO';
        if(!header.includes(expected))throw new Error('No se reconoció el encabezado '+columns[i][1]+'. Incluye los encabezados y una fila completa en el recorte.');
    }
    const values:string[]=[];
    for(let i=0;i<columns.length;i++){
        progress(`Leyendo columna ${i+1}/${columns.length}: ${columns[i][1]}`,.25+.7*i/columns.length,.25+.7*(i+1)/columns.length);values.push(await read(i));
        if(columns[i][0]===null&&!/^KGS?$/i.test(values[i].replace(/\s/g,'')))throw new Error(`Columna ${i+1}: no se pudo confirmar KG (lectura: ${values[i]||'vacía'}). Revisa el recorte de esa celda.`);
    }
    return {text:columns.filter(([key])=>key!==null).map(([key,label])=>`${label}: ${values[columns.findIndex(([field])=>field===key)]}`).join('\n'),confidence:confidence.reduce((a,b)=>a+b,0)/Math.max(1,confidence.length)};
}
