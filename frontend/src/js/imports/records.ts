import {readXlsx,type Sheet,type Cell} from './xlsx';
import type {PortableRecord} from '../offline/portable';
import {resolveScaleHours,type HourMode,type HourChange} from './scale-hours';
export type ExcelKind='bascula'|'inventario';
export const norm=(value:unknown)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const folioIdentity=(value:unknown)=>JSON.stringify(String(value??'').trim().toLowerCase().split(/(\d+)/).filter(Boolean).map(part=>/^\d+$/.test(part)?[1,part.replace(/^0+(?=\d)/,'')]:[0,part]));
export const scaleIdentity=(day:unknown,folio:unknown)=>String(day??'').slice(0,7)+'|'+folioIdentity(folio);
const text=(value:unknown)=>String(value??'').trim();
function value(row:Map<number,Cell>,col:number){const cell=row.get(col);if(cell?.formula||typeof cell?.value==='string'&&cell.value.startsWith('='))throw Error('Reemplaza las fórmulas de datos base por sus valores.');return cell?.value??null;}
function number(value:unknown,optional=false){if(value===null||value===''||['—','-','N/A'].includes(text(value)))return optional?null:0;const n=Number(text(value).replace(/,/g,''));if(!Number.isFinite(n)||n<0||n>1e9)throw Error('Cantidad o peso inválido.');return n;}
function date(value:unknown,epoch1904=false){if(value==null||value==='')return null;let iso:string;if(typeof value==='number'){if(value<(epoch1904?0:1)||value>2958465)throw Error('Fecha Excel inválida.');iso=new Date((epoch1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30))+Math.floor(value)*86400000).toISOString().slice(0,10);}else{const raw=text(value),m=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(raw);iso=m?`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:raw;}
 const parsed=new Date(iso+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==iso)throw Error('Fecha inválida. Usa DD/MM/AAAA o una fecha Excel.');return iso;
}
function clock(value:unknown,daytime:boolean,explicit=false){if(value===null||value==='')return null;let h:number,m:number,s:number;
 if(typeof value==='number'){if(value<0||value>=1)throw Error('Hora Excel inválida.');const sec=Math.round(value*86400)%86400;h=Math.floor(sec/3600);m=Math.floor(sec/60)%60;s=sec%60;}else{const match=/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP])?\.?\s*M?\.?$/i.exec(text(value));if(!match)throw Error('Hora inválida.');h=Number(match[1]);m=Number(match[2]);s=Number(match[3]??0);if(match[4]){if(h<1||h>12)throw Error('Hora AM/PM inválida.');h=h%12+(match[4].toUpperCase()==='P'?12:0);explicit=true;}}
 if(h>23||m>59||s>59)throw Error('Hora fuera de rango.');if(daytime&&!explicit&&h>=1&&h<=7)h+=12;return [h,m,s].map(n=>String(n).padStart(2,'0')).join(':');
}
const flag=(value:unknown)=>{if(!['SI','NO','TRUE','FALSE','1','0'].includes(norm(value)))throw Error('ACTIVO debe indicar SI o NO.');return ['SI','TRUE','1'].includes(norm(value));};
export async function excelId(key:string){const data=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))),hex=[...data.slice(0,16)].map(n=>n.toString(16).padStart(2,'0')).join('');return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20)}`;}
const headers=['Nº DE UNIDAD','FOLIO BASCULA','FECHA DE ENTRADA','HORA DE ENTRADA','FECHA DE SALIDA','HORA DE SALIDA','PLACAS','ORIGEN/DESTINO','TRANSPORTISTA','CONDUCTOR','CLIENTE/PROVEEDOR','PRODUCTO','PESO BRUTO','UNIDAD','PESO TARA','UNIDAD','PESO NETO','UNIDAD','PESO REMISIONES','UNIDAD','OBSERVACIONES (PLACAS CAJA)'];
export class ScaleRowError extends Error{
 constructor(public row:number,message:string,public data:Record<string,unknown>){super(`Báscula, fila ${row}: ${message}`);}
}
export type ScaleCorrections=Record<string,Record<string,string|null>>;
function scaleHeader(sheet:Sheet){
 const values=sheet.rows.get(3),aliases:Record<number,string[]>={0:['Nº DE UNIDAD','Nº UNIDAD','N° DE UNIDAD','N° UNIDAD','N DE UNIDAD','N UNIDAD','NO DE UNIDAD','NO UNIDAD','NUMERO DE UNIDAD'],15:['UNIDAD','UNIDAD2'],17:['UNIDAD','UNIDAD3'],19:['UNIDAD','UNIDAD4']};
 for(const [index,label]of headers.entries()){const cell=values?.get(index);if(cell?.formula||String(cell?.value??'').trimStart().startsWith('=')||!(aliases[index]??[label]).some(alias=>norm(alias)===norm(cell?.value)))throw Error(`${sheet.name}: los encabezados de la fila 3 no corresponden al formato compatible: columna ${String.fromCharCode(65+index)}, se esperaba «${label}» y se encontró «${String(cell?.value??'Sin encabezado').slice(0,100)}».`);}
}
const columns:Record<number,string>={1:'folio_bascula',2:'fecha_entrada',3:'hora_entrada',4:'fecha_salida',5:'hora_salida',6:'placas',7:'origen_destino',8:'transportista',9:'conductor',10:'cliente_proveedor',11:'producto',12:'peso_bruto_kg',14:'peso_tara_kg',16:'peso_neto_kg',18:'peso_remisiones_kg',20:'observaciones'};
function requiredSheet(sheets:Sheet[],name:string){const sheet=sheets.find(s=>norm(s.name)===norm(name));if(!sheet)throw Error('Falta la hoja '+name+'.');return sheet;}
function checkHeader(sheet:Sheet,row:number,expected:string[]){const values=sheet.rows.get(row);if(!values||expected.some((label,i)=>values.get(i)?.formula||norm(values.get(i)?.value)!==norm(label)))throw Error(`${sheet.name}: los encabezados de la fila ${row} no corresponden al formato compatible.`);}
export async function excelRecords(file:File,kind:ExcelKind,current:PortableRecord[],context:{warehouse:string;operation:string;daytime:boolean;hourMode?:HourMode;onHourChange?:(row:number,change:HourChange)=>void;corrections?:ScaleCorrections}):Promise<PortableRecord[]>{
 if(kind==='bascula'&&file.size>12*1024*1024)throw Error('El Excel de báscula admite hasta 12 MB.');
 const sheets=await readXlsx(file),records:PortableRecord[]=[],seen=new Set<string>();
 function add(key:string,group:string,label:string,data:unknown){
  const previous=current.find(row=>row.key===key)?.value as Record<string,unknown>|undefined,candidate=data as Record<string,unknown>;
  const normalizeNumbers=(before:Record<string,unknown>|undefined,next:Record<string,unknown>)=>{if(!before)return;for(const field of ['palets','piezas','peso_mt','piezas_por_palet','peso_mt_por_palet','largo_m','ancho_m','alto_m','peso_bruto_kg','peso_tara_kg','peso_neto_kg','peso_remisiones_kg'])if(before[field]!=null&&next[field]!=null&&Number.isFinite(Number(next[field]))&&Number(before[field])===Number(next[field]))next[field]=before[field];};
  normalizeNumbers(previous,candidate);if(candidate.data&&typeof candidate.data==='object')normalizeNumbers(previous?.data as Record<string,unknown>|undefined,candidate.data as Record<string,unknown>);
  if(seen.has(key))throw Error('Folio repetido dentro del archivo: '+label);seen.add(key);records.push({key,group,label,value:data});if(records.length>20000)throw Error('El archivo supera 20000 registros.');}
 if(kind==='bascula'){
  const sheet=requiredSheet(sheets,'INVENTARIO BASCULA');scaleHeader(sheet);if([...sheet.rows.keys()].some(r=>r>2000))throw Error('Báscula admite hasta 2000 filas de hoja.');
  for(const [row,cells]of sheet.rows){if(row<4)continue;if(['TOTAL','TOTALES'].includes(norm(cells.get(0)?.value)))break;if(![...cells.values()].some(c=>c.formula||c.value!==null&&c.value!==''))continue;
   const data:Record<string,unknown>={};
   try{const locked=new Set<string>(),edits=context.corrections?.[row]??{};for(const [index,key]of Object.entries(columns)){const col=Number(index),raw=Object.hasOwn(edits,key)?edits[key]:value(cells,col);if(key.startsWith('hora_')&&(Object.hasOwn(edits,key)||/am\/pm|a\/p/i.test(cells.get(col)?.format??'')||/[ap]\.?\s*m\.?\s*$/i.test(text(raw))))locked.add(key);data[key]=key.startsWith('fecha_')?date(raw,sheet.date1904):key.startsWith('hora_')?clock(raw,false,locked.has(key)):key.startsWith('peso_')?number(raw,true):text(raw);}
    if(!data.folio_bascula||!data.fecha_entrada)throw Error('Se requiere folio y fecha de entrada.');
    for(const col of [13,15,17,19]){const unit=norm(value(cells,col));if(unit&&!['KG','KGS'].includes(unit))throw Error('Los pesos deben estar en KG.');}
    for(const change of resolveScaleHours(data,context.hourMode??(context.daytime?'daytime12':'keep'),locked))context.onHourChange?.(row,change);
    const weights=['peso_bruto_kg','peso_tara_kg','peso_neto_kg'];if(weights.every(k=>data[k]!=null)&&Math.abs(Number(data.peso_bruto_kg)-Number(data.peso_tara_kg)-Number(data.peso_neto_kg))>.001)throw Error('Bruto menos tara no coincide con neto.');
    const key=scaleIdentity(data.fecha_entrada,data.folio_bascula),matches=current.filter(r=>r.group==='Unidades'&&(()=>{const d=(r.value as {data:Record<string,unknown>}).data;return scaleIdentity(d.fecha_entrada,d.folio_bascula)===key;})());if(matches.length>1)throw Error('Hay varios registros con ese folio.');
    const previous=matches[0]?.value as {id:string;data:Record<string,unknown>;revision:number}|undefined;
    const id=previous?.id??await excelId('scale:'+key),capture={...(previous?.data??{lineas:[],recepciones_ids:[],metodo:'PENDIENTE',fuente:'MANUAL'}),...data};
    if(!previous){capture.bodega=context.warehouse||null;capture.operacion=context.operation||null;}
    for(const [field,address]of [['lugar',[1,9]],['ubicacion',[1,14]],['empresa',[2,14]]] as const){const v=sheet.rows.get(address[0])?.get(address[1]);if(v?.formula)throw Error('Encabezado con fórmula.');if(v?.value)capture[field]=text(v.value);}
    add('tickets:'+id,'Unidades',`Folio ${data.folio_bascula} · ${data.fecha_entrada}`,{...(previous??{id,revision:1,estado:'ACTIVA',created_by:'ADMIN',updated_by:'ADMIN'}),data:capture});if(records.length>500)throw Error('Máximo 500 unidades.');
   }catch(error){throw new ScaleRowError(row,error instanceof Error?error.message:'Datos inválidos.',data);}
  }
 }else{
  const specs:[string,number,string,string,string[]][]=[['PRODUCTOS',5,'products','Productos',['FOLIO PRODUCTO','PRODUCTO ES','PRODUCT EN','TIPO','ID PALET MIXTO','PIEZAS / PALET','PESO MT / PALET','ACTIVO','UNIDAD','OBSERVACIONES']],['BODEGAS',5,'warehouses','Ubicaciones',['ID BODEGA','NOMBRE','TIPO','ACTIVO','OBSERVACIONES']],['OPERACIONES',5,'operations','Operaciones',['FOLIO OPERACIÓN','BUQUE / VIAJE','FECHA INICIO','FECHA CIERRE','RESPONSABLE','ESTADO','TERMINAL / MUELLE','OBSERVACIONES']],['MOVIMIENTOS',4,'movements','Movimientos',['ID MOVIMIENTO','FECHA','HORA','FOLIO OPERACIÓN','TIPO MOVIMIENTO','BODEGA ORIGEN','BODEGA DESTINO','FOLIO PRODUCTO','ID PALET MIXTO','PALETS','PIEZAS','PESO MT','RESPONSABLE','OBSERVACIONES','ESTADO','TIMESTAMP','USUARIO']]];
  for(const [name,header,key,group,labels]of specs){const sheet=requiredSheet(sheets,name);checkHeader(sheet,header,labels);
   for(const [row,cells]of sheet.rows){if(row<=header||![...cells.values()].some(c=>c.formula||c.value!==null&&c.value!==''))continue;if(key==='movements'&&(text(cells.get(0)?.value).startsWith('SYS-SHARED-')||norm(cells.get(14)?.value)==='SISTEMA'))continue;
    try{const v=labels.map((_,i)=>value(cells,i)),id=text(v[0]);if(!id)throw Error('Falta el identificador.');const previous=current.find(r=>r.key===key+':'+id)?.value as Record<string,unknown>|undefined;let data:Record<string,unknown>={...(previous??{})};
     if(key==='products'){data={...data,code:id,name_es:text(v[1]),name_en:text(v[2])||null,product_type:norm(v[3])||'REGULAR',id_palet_mixto_default:text(v[4])||null,piezas_por_palet:number(v[5],true),peso_mt_por_palet:number(v[6],true),active:flag(v[7]),unidad:text(v[8])||'PIEZAS',observaciones:text(v[9])};for(const [col,cell]of sheet.rows.get(header)!){const key=({LARGO:'largo_m',LARGOM:'largo_m',ANCHO:'ancho_m',ANCHOM:'ancho_m',ALTO:'alto_m',ALTOM:'alto_m'} as Record<string,string>)[norm(cell.value)];if(key){const raw=value(cells,col);if(raw!=null&&raw!==''){const n=number(raw);if(!n||n<=0)throw Error('Dimensión no válida.');data[key]=n;}}}if(!data.name_es||!['REGULAR','MIXTO'].includes(String(data.product_type)))throw Error('Nombre o tipo de producto inválido.');}
     if(key==='warehouses'){data={...data,code:id,name:text(v[1]),type:norm(v[2])==='BODEGABUQUE'?'BUQUE':norm(v[2]),active:flag(v[3]),observaciones:text(v[4])};if(!data.name||!['ALMACEN','BUQUE'].includes(String(data.type)))throw Error('Nombre o tipo de ubicación inválido.');}
     if(key==='operations'){data={...data,code:id,buque_viaje:text(v[1]),fecha_inicio:date(v[2],sheet.date1904),fecha_cierre:date(v[3],sheet.date1904),responsable:text(v[4]),estado:norm(v[5]),terminal_muelle:text(v[6]),observaciones:text(v[7])};if(!data.buque_viaje||!['ACTIVA','CERRADA'].includes(String(data.estado)))throw Error('Operación inválida.');}
     if(key==='movements'){data={...data,id,fecha:date(v[1],sheet.date1904),hora:clock(v[2],false)??'00:00:00',folio_operacion:text(v[3]),tipo_movimiento:norm(v[4])==='RECEPCIONBODEGA'?'RECEPCION BODEGA':norm(v[4])==='CARGAABUQUE'?'CARGA A BUQUE':text(v[4]),bodega_origen_id:text(v[5])||null,bodega_destino_id:text(v[6])||null,folio_producto:text(v[7]),id_palet_mixto:text(v[8])||null,palets:number(v[9]),piezas:number(v[10]),peso_mt:number(v[11]),responsable:text(v[12]),observaciones:text(v[13]),estado:norm(v[14]),usuario_original:text(v[16])};if(!data.fecha||!data.folio_operacion||!data.folio_producto||!['VALIDO','ANULADO'].includes(String(data.estado)))throw Error('Movimiento inválido.');}
     add(key+':'+id,group,String(data.name_es??data.name??data.buque_viaje??id),data);
    }catch(error){throw Error(`${name}, fila ${row}: ${error instanceof Error?error.message:'Datos inválidos.'}`);}
   }
  }
  const pallets=new Map<string,{id:string;parent_product_code:string;operation_code:string}>();
  const remember=(id:string,parent:string,operation:string)=>{const row={id,parent_product_code:parent,operation_code:operation},old=pallets.get(id);if(old&&(old.parent_product_code!==parent||old.operation_code!==operation))throw Error('Palet mixto con referencias incompatibles: '+id);pallets.set(id,row);};
  for(const record of records.filter(r=>r.group==='Movimientos')){const d=record.value as Record<string,unknown>;if(d.id_palet_mixto)remember(String(d.id_palet_mixto),String(d.folio_producto),String(d.folio_operacion));}
  const mixed=sheets.find(s=>norm(s.name)==='DETALLEMIXTOS');if(mixed){checkHeader(mixed,4,['ID DETALLE','FOLIO OPERACIÓN','FOLIO PRODUCTO PADRE','ID PALET MIXTO','FOLIO COMPONENTE','DESCRIPCIÓN COMPONENTE','PIEZAS','PESO MT','RESPONSABLE','TIMESTAMP','ACTIVO','OBSERVACIONES']);
   for(const [row,cells]of mixed.rows){if(row<=4||![...cells.values()].some(c=>c.formula||c.value!=null&&c.value!==''))continue;try{const v=Array.from({length:12},(_,i)=>value(cells,i)),id=text(v[0]);if(!id||!v[1]||!v[2]||!v[3]||!v[4])throw Error('Faltan referencias del componente.');remember(text(v[3]),text(v[2]),text(v[1]));add('mixed_details:'+id,'Componentes mixtos',text(v[5])||id,{id,folio_operacion:text(v[1]),parent_product_code:text(v[2]),id_palet_mixto:text(v[3]),componente_code:text(v[4]),descripcion_componente:text(v[5]),piezas:number(v[6]),peso_mt:number(v[7]),responsable:text(v[8]),active:flag(v[10]),observaciones:text(v[11])});}catch(error){throw Error(`DETALLE_MIXTOS, fila ${row}: ${error instanceof Error?error.message:'Datos inválidos.'}`);}}
  }
  for(const pallet of pallets.values())add('mixed:'+pallet.id,'Palets mixtos',pallet.id,pallet);

 }
 if(!records.length)throw Error('El libro no contiene registros importables.');return records;
}
