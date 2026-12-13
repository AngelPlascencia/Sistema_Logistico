import {offlineOwner} from '../api/client';

type Choice = {code:string;active?:boolean;estado?:string;type?:string};
type Field = 'warehouse'|'operation'|'hours';
type Preferences = Partial<Record<Field,string>>;
const hours = new Set(['auto','keep','repair12','daytime12']);
const bound = new WeakMap<HTMLSelectElement,Field>();
const preferenceKey = () => {
 const owner=offlineOwner();return owner?'alfaro-import-context:'+owner:null;
};
function read():Preferences{
 try{
  const key=preferenceKey(),value=key?JSON.parse(localStorage.getItem(key)||'{}'):{};
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  return Object.fromEntries(Object.entries(value).filter(([key,value])=>['warehouse','operation','hours'].includes(key)&&typeof value==='string'&&value.length<=180));
 }catch{return {};}
}
function remember(field:Field,value:string){
 try{const key=preferenceKey();if(key)localStorage.setItem(key,JSON.stringify({...read(),[field]:value}));}catch{/* Selection still works when browser storage is unavailable. */}
}
function bind(select:HTMLSelectElement,field:Field){
 if(bound.has(select))return;bound.set(select,field);
 select.addEventListener('change',()=>remember(field,select.value));
}
export function importContextValue(items:readonly Choice[],field:'warehouse'|'operation',remembered:string|undefined,preferred='',forced?:string){
 const valid=(code:string)=>items.some(item=>item.code===code);
 if(forced!==undefined)return valid(forced)?forced:'';
 if(remembered!==undefined&&(remembered===''||valid(remembered)))return remembered;
 if(preferred&&valid(preferred))return preferred;
 const available=items.filter(item=>item.active!==false&&(!item.estado||item.estado==='ACTIVA'));
 return (field==='warehouse'?available.find(item=>item.type==='ALMACEN'):undefined)?.code??available[0]?.code??'';
}
export function fillImportContext<T extends Choice>(select:HTMLSelectElement,field:'warehouse'|'operation',items:readonly T[],label:(item:T)=>string,options:{preferred?:string;forced?:string;emptyLabel?:string}={}){
 bind(select,field);
 const value=importContextValue(items,field,read()[field],options.preferred,options.forced);
 select.replaceChildren(new Option(options.emptyLabel??'Sin asignar',''),...items.map(item=>new Option(label(item)||item.code,item.code)));
 select.value=value;
 if(value)remember(field,value);
}
export function restoreImportHours(select:HTMLSelectElement){
 bind(select,'hours');const value=read().hours,available=new Set([...select.options].map(option=>option.value));
 select.value=value&&hours.has(value)&&available.has(value)?value:available.has('auto')?'auto':select.options[0]?.value??'';
}
export function setImportSelection(select:HTMLSelectElement,value:string){
 select.value=value;const field=bound.get(select);
 if(field&&select.value===value)remember(field,value);
}
