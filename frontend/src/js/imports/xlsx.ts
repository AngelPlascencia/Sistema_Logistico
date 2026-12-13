/** Small read-only OOXML reader. No macros, links or formula evaluation. */
export type Cell={value:string|number|boolean|null;formula:boolean;format:string};
export type Sheet={name:string;date1904:boolean;rows:Map<number,Map<number,Cell>>};
const names=(node:Document|Element,name:string)=>[...node.getElementsByTagNameNS('*',name)];
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc(bytes:Uint8Array){let value=0xffffffff;for(const b of bytes)value=crcTable[(value^b)&255]^(value>>>8);return (value^0xffffffff)>>>0;}
export async function readXlsx(file:File):Promise<Sheet[]>{
 if(!/\.(xlsx|xlsm)$/i.test(file.name)||file.size>40*1024*1024)throw Error('Usa un .xlsx o .xlsm de hasta 40 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer);let end=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(view.getUint32(p,true)===0x06054b50){end=p;break;}
 if(end<0||view.getUint16(end+4,true)||view.getUint16(end+6,true))throw Error('El Excel está dañado o usa un ZIP no compatible.');
 const count=view.getUint16(end+10,true),entries=new Map<string,{start:number;packed:number;size:number;method:number;crc:number}>();let position=view.getUint32(end+16,true),xmlBytes=0;
 if(count>5000)throw Error('El libro contiene demasiados archivos.');
 for(let i=0;i<count;i++){
  if(position+46>bytes.length||view.getUint32(position,true)!==0x02014b50)throw Error('Directorio ZIP inválido.');
  const flags=view.getUint16(position+8,true),method=view.getUint16(position+10,true),packed=view.getUint32(position+20,true),size=view.getUint32(position+24,true),length=view.getUint16(position+28,true),extra=view.getUint16(position+30,true),comment=view.getUint16(position+32,true),offset=view.getUint32(position+42,true),name=new TextDecoder().decode(bytes.subarray(position+46,position+46+length));
  if(flags&1||[packed,size,offset].includes(0xffffffff)||!['0','8'].includes(String(method))||name.includes('..')||name.startsWith('/')||entries.has(name))throw Error('El ZIP está cifrado o contiene entradas no válidas.');
  if(offset+30>bytes.length||view.getUint32(offset,true)!==0x04034b50)throw Error('Entrada ZIP inválida.');
  const start=offset+30+view.getUint16(offset+26,true)+view.getUint16(offset+28,true);if(start+packed>bytes.length)throw Error('El Excel está incompleto.');
  entries.set(name,{start,packed,size,method,crc:view.getUint32(position+16,true)});if(/\.(xml|rels)$/.test(name))xmlBytes+=size;position+=46+length+extra+comment;
 }
 if(xmlBytes>50*1024*1024)throw Error('El contenido XML supera 50 MB.');
 async function xml(name:string,optional=false){const entry=entries.get(name);if(!entry){if(optional)return new DOMParser().parseFromString('<empty/>','application/xml');throw Error('Falta '+name+' en el libro.');}
  if(entry.size>25*1024*1024)throw Error('Una hoja supera el tamaño permitido.');
  const source=bytes.subarray(entry.start,entry.start+entry.packed);let decoded:Uint8Array;
  if(entry.method===0)decoded=source;else{
   const reader=new Blob([source]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts:Uint8Array[]= [];let size=0;
   try{while(true){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>entry.size||size>25*1024*1024)throw Error('El contenido descomprimido supera su límite.');parts.push(item.value);}}catch(error){await reader.cancel();throw error;}
   decoded=new Uint8Array(size);let at=0;for(const part of parts){decoded.set(part,at);at+=part.length;}
  }
  if(decoded.length!==entry.size||crc(decoded)!==entry.crc)throw Error('El Excel tiene una entrada dañada.');
  const text=new TextDecoder().decode(decoded);if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('XML con entidades no admitidas.');
  const document=new DOMParser().parseFromString(text,'application/xml');if(document.getElementsByTagName('parsererror').length)throw Error('XML del Excel inválido.');return document;
 }
 const workbook=await xml('xl/workbook.xml'),rels=await xml('xl/_rels/workbook.xml.rels'),strings=names(await xml('xl/sharedStrings.xml',true),'si').map(item=>names(item,'t').map(t=>t.textContent??'').join(''));
 const styles=await xml('xl/styles.xml',true),formats=new Map(names(styles,'numFmt').map(n=>[Number(n.getAttribute('numFmtId')),n.getAttribute('formatCode')??''])),cellFormats=names(styles,'cellXfs')[0];
 const styleFormats=cellFormats?names(cellFormats,'xf').map(n=>{const id=Number(n.getAttribute('numFmtId'));return formats.get(id)??([18,19,22].includes(id)?'AM/PM':'');}):[];
 const relationships=new Map(names(rels,'Relationship').filter(r=>r.getAttribute('TargetMode')!=='External').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')??''])),result:Sheet[]=[];
 for(const item of names(workbook,'sheet')){
  const name=item.getAttribute('name')??'';if(!['INVENTARIO BASCULA','PRODUCTOS','BODEGAS','OPERACIONES','MOVIMIENTOS','DETALLE_MIXTOS'].includes(name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()))continue;
  const id=item.getAttribute('r:id')??item.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'),target=relationships.get(id);if(!target)throw Error('Relación de hoja no válida.');
  const path=new URL(target,'https://xlsx.invalid/xl/').pathname.slice(1);if(!path.startsWith('xl/'))throw Error('Ruta de hoja no válida.');
  const doc=await xml(path),rows=new Map<number,Map<number,Cell>>();let cells=0;
  for(const row of names(doc,'row')){const number=Number(row.getAttribute('r'));if(!Number.isInteger(number)||number<1||number>10005)throw Error('Máximo 10000 filas de datos por hoja.');const values=new Map<number,Cell>();
   for(const cell of names(row,'c')){const address=cell.getAttribute('r')??'',match=/^([A-Z]+)(\d+)$/.exec(address);if(!match||Number(match[2])!==number)throw Error('Celda sin referencia válida.');let col=0;for(const letter of match[1])col=col*26+letter.charCodeAt(0)-64;if(col>128||++cells>300000)throw Error('La hoja supera el límite de celdas.');
    const raw=names(cell,'v')[0]?.textContent??'',type=cell.getAttribute('t'),formula=names(cell,'f').length>0;let value:Cell['value']=raw;
    if(type==='s'){const index=Number(raw);if(!Number.isInteger(index)||index<0||index>=strings.length)throw Error('Texto compartido no válido.');value=strings[index];}else if(type==='inlineStr')value=names(cell,'t').map(t=>t.textContent??'').join('');else if(type==='b')value=raw==='1';else if(type==='e'&&raw)throw Error('La hoja contiene un error de Excel en '+address);else if((!type||type==='n')&&raw!==''){value=Number(raw);if(!Number.isFinite(value))throw Error('Número inválido en '+address);}else if(!type||type==='n')value=null;
    values.set(col-1,{value,formula,format:styleFormats[Number(cell.getAttribute('s')??0)]??''});
   }rows.set(number,values);
  }result.push({name,rows,date1904:['1','true'].includes(names(workbook,'workbookPr')[0]?.getAttribute('date1904')??'')});
 }
 if(!result.length)throw Error('No se encontró un formato de báscula o inventario compatible.');return result;
}
