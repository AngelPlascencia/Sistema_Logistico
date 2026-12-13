/** Portable data contracts, independent of storage, UI and API transports. */
export type PortableRecord={key:string;group:string;label:string;value:unknown};
export type PortableFile={format:'alfaro-offline';version:1;mode:'demo'|'drafts'|'excel';scope:string;created:string;records:PortableRecord[]};
export const MAX_PORTABLE_BYTES=40*1024*1024;
export function clean(value:unknown,depth=0):void{
 if(depth>40)throw Error('El archivo tiene demasiados niveles.');
 if(typeof value==='number'&&!Number.isFinite(value))throw Error('Número no válido.');
 if(value&&typeof value==='object')for(const [key,item]of Object.entries(value)){
  if(['__proto__','prototype','constructor'].includes(key)||/^(password|token|jwt|secret|authorization|contraseña)$/i.test(key))throw Error('El archivo contiene campos no permitidos.');
  clean(item,depth+1);
 }
}
export function canonical(value:unknown):string{
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical((value as Record<string,unknown>)[k])).join(',')+'}';
 return JSON.stringify(value)??'null';
}
export function parsePortable(text:string,mode:PortableFile['mode'],scope:string):PortableFile{
 if(new TextEncoder().encode(text).length>MAX_PORTABLE_BYTES)throw Error('El archivo supera 40 MB.');
 const data=JSON.parse(text) as PortableFile;clean(data);
 if(data.format!=='alfaro-offline'||data.version!==1||data.mode!==mode||data.scope!==scope||!Array.isArray(data.records)||data.records.length>20000)throw Error('El archivo no corresponde a este entorno o cuenta.');
 const keys=new Set<string>();for(const row of data.records){if(!row||typeof row.key!=='string'||!row.key||row.key.length>300||typeof row.group!=='string'||typeof row.label!=='string'||!('value'in row)||keys.has(row.key))throw Error('Registros repetidos o no válidos.');keys.add(row.key);}
 return data;
}
export function mergeRecords(current:PortableRecord[],incoming:PortableRecord[],choices:Map<string,unknown>):PortableRecord[]{
 const result=new Map(current.map(row=>[row.key,structuredClone(row)]));
 for(const row of incoming){if(!choices.has(row.key))throw Error('Falta revisar '+row.label);const value=choices.get(row.key);if(value!==undefined)result.set(row.key,{...row,value:structuredClone(value)});}
 return [...result.values()];
}
/** Arrays are indivisible to avoid mixing pallet lines or identifiers accidentally. */
export function differences(a:unknown,b:unknown,path:string[]=[]):{path:string[];current:unknown;incoming:unknown}[]{
 if(canonical(a)===canonical(b))return [];
 if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)&&!('_file'in a)&&!('_file'in b))return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(key=>differences((a as Record<string,unknown>)[key],(b as Record<string,unknown>)[key],[...path,key]));
 return [{path,current:a,incoming:b}];
}
export function chooseFields(base:unknown,fields:{path:string[];value:unknown}[]):unknown{
 let result=structuredClone(base) as Record<string,unknown>;for(const {path,value}of fields){if(path.some(key=>['__proto__','constructor','prototype'].includes(key)))throw Error('Campo no permitido.');if(!path.length){result=structuredClone(value) as Record<string,unknown>;continue;}let target=result;for(const key of path.slice(0,-1)){if(!target[key]||typeof target[key]!=='object')target[key]={};target=target[key] as Record<string,unknown>;}const key=path.at(-1)!;if(value===undefined)delete target[key];else target[key]=structuredClone(value);}clean(result);return result;
}
export async function encodeFiles(value:unknown):Promise<unknown>{
 if(value instanceof Blob){let binary='';const bytes=new Uint8Array(await value.arrayBuffer());for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));return {_file:true,name:value instanceof File?value.name:'imagen',type:value.type,data:btoa(binary)};}
 if(Array.isArray(value))return Promise.all(value.map(encodeFiles));
 if(value&&typeof value==='object'){const result:Record<string,unknown>={};for(const [key,item]of Object.entries(value))result[key]=await encodeFiles(item);return result;}return value;
}
export function decodeFiles(value:unknown):unknown{
 if(value&&typeof value==='object'&&'_file'in value){const v=value as Record<string,unknown>;if(v._file!==true||typeof v.data!=='string'||typeof v.name!=='string'||!['image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel.sheet.macroenabled','application/octet-stream'].includes(String(v.type)))throw Error('Archivo de borrador no válido.');const bytes=Uint8Array.from(atob(v.data),c=>c.charCodeAt(0));const image=String(v.type).startsWith('image/');if(!image&&!/\.(xlsx|xlsm)$/i.test(v.name))throw Error('Tipo de archivo de borrador no válido.');if(bytes.length>(image?15:40)*1024*1024)throw Error('El archivo del borrador supera su límite.');return new File([bytes],v.name,{type:String(v.type)});}
 if(Array.isArray(value))return value.map(decodeFiles);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,decodeFiles(item)]));return value;
}
