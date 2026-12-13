export type HourMode='auto'|'keep'|'repair12'|'daytime12';
export type HourChange={field:string;before:string;after:string;method:HourMode};
type Values=Record<string,unknown>;
const fields=['hora_entrada','hora_salida'] as const;
export function chronological(data:Values):boolean{
 if(!data.fecha_salida||!data.fecha_entrada)return true;
 if(data.fecha_salida!==data.fecha_entrada)return String(data.fecha_salida)>String(data.fecha_entrada);
 if(!data.hora_salida||!data.hora_entrada)return true;
 return `${data.fecha_salida}T${data.hora_salida}`>=`${data.fecha_entrada}T${data.hora_entrada}`;
}
/** Try supported interpretations without changing dates or explicit/manual hours. */
export function resolveScaleHours(data:Values,mode:HourMode,locked:Set<string>):HourChange[]{
 if(!['auto','keep','repair12','daytime12'].includes(mode))throw Error('Elige una interpretación de horas válida.');
 const original=Object.fromEntries(fields.map(field=>[field,data[field]]));
 const apply=(method:HourMode)=>{
  Object.assign(data,original);
  if(method==='daytime12')for(const field of fields){const hour=data[field];if(typeof hour==='string'&&!locked.has(field)&&Number(hour.slice(0,2))>=1&&Number(hour.slice(0,2))<=7)data[field]=String(Number(hour.slice(0,2))+12).padStart(2,'0')+hour.slice(2);}
  if(method==='repair12'&&data.fecha_entrada===data.fecha_salida&&!chronological(data)&&!locked.has('hora_salida')){
   const hour=data.hora_salida;if(typeof hour==='string'&&Number(hour.slice(0,2))>=1&&Number(hour.slice(0,2))<12)data.hora_salida=String(Number(hour.slice(0,2))+12).padStart(2,'0')+hour.slice(2);
  }
 };
 const methods:HourMode[]=mode==='auto'?['keep','repair12','daytime12']:[mode];
 for(const method of methods){apply(method);if(chronological(data))return fields.flatMap(field=>original[field]!==data[field]?[{field,before:String(original[field]),after:String(data[field]),method}]:[]);}
 Object.assign(data,original);
 throw Error('La salida es anterior a la entrada. Revisa las fechas y horas.');
}
