import { geometryError, placementError } from './geometry';
import type { Geometry, Item, Plan } from './geometry';

const geometryKeys=['ancho_m','largo_m','margen_m','separacion_m','celda_ancho_m','celda_largo_m'];
const itemKeys=['id','tipo','movimiento_id','nombre','ancho_m','largo_m','alto_m','cantidad','fila','columna','x_m','y_m'];
const record=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value);
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
function exact(value:Record<string,unknown>,keys:string[]){return Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));}

/** Only our versioned plan format is accepted; files cannot create stock or executable content. */
export function readPlanFile(text:string,location:string):Plan{
 if(text.length>2_000_000)throw new Error('El archivo supera el límite de 2 MB.');
 let file:unknown;try{file=JSON.parse(text);}catch{throw new Error('El archivo no contiene JSON válido.');}
 if(!record(file)||file.formato!=='alfaro-croquis'||file.version!==1||file.ubicacion!==location)throw new Error('Selecciona un archivo de croquis de esta misma ubicación, exportado desde Alfaro Marine.');
 const data=file.data;
 if(!record(data)||!exact(Object.fromEntries(Object.entries(data).filter(([key])=>key!=='colores')),['geometria','elementos'])||!record(data.geometria)||!exact(data.geometria,geometryKeys)||!Object.values(data.geometria).every(finite)||!Array.isArray(data.elementos)||data.elementos.length>5000)throw new Error('La estructura o las medidas del croquis no son válidas.');
 if(data.colores!==undefined&&(!record(data.colores)||Object.keys(data.colores).length>1000||Object.entries(data.colores).some(([key,value])=>key.length>300||typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))))throw new Error('La paleta del croquis no es válida.');
 const geometry=data.geometria as unknown as Geometry,error=geometryError(geometry);if(error)throw new Error(error);
 const ids=new Set<string>();
 for(const item of data.elementos){
  if(!record(item))throw new Error('Elemento inválido.');
  if(!exact(Object.fromEntries(Object.entries(item).filter(([key])=>key!=='color')),itemKeys)||item.color!=null&&(typeof item.color!=='string'||!/^#[0-9a-f]{6}$/i.test(item.color))||typeof item.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(item.id)||ids.has(item.id)||!['PALET','ESPECIAL','OBJETO'].includes(String(item.tipo))||typeof item.nombre!=='string'||item.nombre.length>180)throw new Error('Hay elementos inválidos o identificadores duplicados.');
  ids.add(item.id);
  if(!['ancho_m','largo_m','cantidad','fila','columna','x_m','y_m'].every(key=>finite(item[key]))||item.alto_m!==null&&!finite(item.alto_m)||!Number.isInteger(item.fila)||!Number.isInteger(item.columna)||(item.fila as number)<0||(item.columna as number)<0||(item.x_m as number)<0||(item.y_m as number)<0||(item.x_m as number)>1000||(item.y_m as number)>1000)throw new Error('Las posiciones y medidas deben ser números válidos.');
  if(item.tipo==='OBJETO'?item.movimiento_id!==null:typeof item.movimiento_id!=='string'||!item.movimiento_id||item.movimiento_id.length>100)throw new Error('Cada palet debe vincularse con una entrada de inventario.');
 }
 const plan:Plan={...(data.colores?{colores:data.colores as Record<string,string>} : {}),geometria:geometry,elementos:data.elementos as Item[]};
 for(const item of plan.elementos){const error=placementError(item,plan);if(error)throw new Error(error);}
 return plan;
}
