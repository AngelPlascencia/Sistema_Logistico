// Small, dependency-free demonstration exports. Production uses its existing renderers.
const xml = value => String(value ?? '').replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));
const encoder = new TextEncoder();
function crc32(bytes) {
 let crc = -1;
 for (const byte of bytes) { crc ^= byte; for(let bit=0;bit<8;bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
 return (crc ^ -1) >>> 0;
}
export function xlsx(rows) {
 const files = {
  '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Demo ADMIN" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml':'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((v,c)=>{let col='',n=c+1;while(n){col=String.fromCharCode(65+(n-1)%26)+col;n=Math.floor((n-1)/26);}const ref=col+(r+1);return typeof v==='number'?`<c r="${ref}"><v>${Number.isFinite(v)?v:0}</v></c>`:`<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;}).join('')+'</row>').join('')+'</sheetData></worksheet>'
 };
 const chunks=[],directory=[];let offset=0;
 const header=(size,values)=>{const b=new Uint8Array(size),d=new DataView(b.buffer);for(const [position,value,length]of values)d[length===2?'setUint16':'setUint32'](position,value,true);return b;};
 for(const [name,text]of Object.entries(files)) {
  const path=encoder.encode(name),data=encoder.encode(text),crc=crc32(data);
  const local=header(30,[[0,0x04034b50,4],[4,20,2],[14,crc,4],[18,data.length,4],[22,data.length,4],[26,path.length,2]]);
  directory.push(header(46,[[0,0x02014b50,4],[4,20,2],[6,20,2],[16,crc,4],[20,data.length,4],[24,data.length,4],[28,path.length,2],[42,offset,4]]),path);
  chunks.push(local,path,data);offset+=local.length+path.length+data.length;
 }
 const size=directory.reduce((n,b)=>n+b.length,0),count=Object.keys(files).length;
 return new Blob([...chunks,...directory,header(22,[[0,0x06054b50,4],[8,count,2],[10,count,2],[12,size,4],[16,offset,4]])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function pdf(rows) {
 const clean=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e]/g,'').replace(/[\\()]/g,'\\$&');
 const pages=[];
 for(let start=0;start<rows.length;start+=38)pages.push(rows.slice(start,start+38));
 if(!pages.length)pages.push([]);
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 const kids=[];
 for(const page of pages){const id=objects.length+1;kids.push(`${id} 0 R`);const text='BT /F1 9 Tf 32 560 Td 13 TL '+page.map((row,i)=>`${i?'T* ':''}(${clean(row.join(' | ')).slice(0,145)}) Tj`).join('\n')+' ET';objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id+1} 0 R >>`,`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);}
 objects[1]=`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`;
 let out='%PDF-1.4\n',offsets=[0];objects.forEach((obj,i)=>{offsets.push(out.length);out+=`${i+1} 0 obj\n${obj}\nendobj\n`;});const xref=out.length;
 out+=`xref\n0 ${objects.length+1}\n0000000000 65535 f\r\n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n\r\n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
 return new Blob([out],{type:'application/pdf'});
}
export function preview(rows,offset=0){
 const widths=Array.from({length:Math.max(1,...rows.map(r=>r.length))},(_,i)=>i===0?150:130);
 return {sheets:[{index:0,name:'Demo ADMIN'}],sheet:0,name:'Demo ADMIN',columns:widths,rows:rows.slice(offset,offset+60).map((row,index)=>({index:offset+index+1,height:24,cells:row.map((value,c)=>({column:c,value:String(value??''),colspan:1,rowspan:1,bold:offset+index===0,align:typeof value==='number'?'right':'left',fill:offset+index===0?'#15314d':'#ffffff',color:offset+index===0?'#ffffff':'#111111',font_size:11}))})),images:[],offset,limit:60,total:rows.length};
}
