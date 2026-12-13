export interface Geometry { ancho_m:number; largo_m:number; margen_m:number; separacion_m:number; celda_ancho_m:number; celda_largo_m:number }
export interface Item { color?:string|null;id:string;tipo:'PALET'|'ESPECIAL'|'OBJETO';movimiento_id:string|null;nombre:string;ancho_m:number;largo_m:number;alto_m:number|null;cantidad:number;fila:number;columna:number;x_m:number;y_m:number }
export interface Plan { colores?:Record<string,string>;geometria:Geometry;elementos:Item[] }
export interface Entry { id:string;fecha:string;operacion:string;producto:string;nombre:string;mixto:string;palets:number;ubicados:number;disponibles:number;ancho_m:number|null;largo_m:number|null;alto_m:number|null }
export interface Stock { producto:string;nombre:string;mixto:string;stock_palets:number;ubicados:number;pendientes:number;retirar:number;peso_mt:number }
export interface Snapshot { ubicacion:{code:string;name:string;type:string;active:boolean};revision:number;data:Plan|null;updated_by:string|null;updated_at:string|null;entradas:Entry[];stock:Stock[];elementos_sin_entrada_valida:string[];estadisticas:{stock_palets:number;peso_mt:number;entradas_30d:number;salidas_30d:number} }
export type Rect=[number,number,number,number];
export interface Cell { row:number; col:number }
export function grid(g:Geometry):[number,number]{return [Math.floor((g.largo_m-2*g.margen_m+g.separacion_m+1e-8)/(g.celda_largo_m+g.separacion_m)),Math.floor((g.ancho_m-2*g.margen_m+g.separacion_m+1e-8)/(g.celda_ancho_m+g.separacion_m))];}
export function rect(i:Item,g:Geometry):Rect{return i.tipo==='PALET'?[g.margen_m+i.columna*(g.celda_ancho_m+g.separacion_m),g.margen_m+i.fila*(g.celda_largo_m+g.separacion_m),i.ancho_m,i.largo_m]:[i.x_m,i.y_m,i.ancho_m,i.largo_m];}
export function intersects(a:Rect,b:Rect,gap=0):boolean{return a[0]<b[0]+b[2]+gap-1e-7&&b[0]<a[0]+a[2]+gap-1e-7&&a[1]<b[1]+b[3]+gap-1e-7&&b[1]<a[1]+a[3]+gap-1e-7;}
export function geometryError(g:Geometry):string|null{
 if(Object.values(g).some(n=>!Number.isFinite(n))||g.ancho_m<=0||g.largo_m<=0||g.ancho_m>1000||g.largo_m>1000||g.margen_m<0||g.margen_m>50||g.separacion_m<0||g.separacion_m>20||g.celda_ancho_m<=0||g.celda_largo_m<=0||g.celda_ancho_m>50||g.celda_largo_m>50)return 'Revisa las medidas: ubicación hasta 1000 m, celda hasta 50 m y separaciones no negativas.';
 const [rows,cols]=grid(g);return rows<1||cols<1?'No cabe una celda con esas medidas y márgenes.':rows*cols>20000?'La retícula admite hasta 20000 celdas. Aumenta el tamaño de celda.':null;
}
export function placementError(i:Item,plan:Plan):string|null{
 const g=plan.geometria,[rows,cols]=grid(g),a=rect(i,g),[x,y,w,h]=a;
 if(![w,h,x,y,i.cantidad].every(Number.isFinite)||w<=0||h<=0||i.cantidad<=0||i.cantidad>1||i.alto_m!==null&&(!Number.isFinite(i.alto_m)||i.alto_m<=0||i.alto_m>100))return 'Revisa las medidas y la cantidad del elemento.';
 if(i.tipo==='PALET'&&(i.fila<0||i.columna<0||i.fila>=rows||i.columna>=cols||!Number.isInteger(i.fila)||!Number.isInteger(i.columna)||w>g.celda_ancho_m+1e-7||h>g.celda_largo_m+1e-7))return 'El palet no cabe en la celda indicada. Revisa sus medidas y la retícula.';
 if(x<g.margen_m-1e-7||y<g.margen_m-1e-7||x+w>g.ancho_m-g.margen_m+1e-7||y+h>g.largo_m-g.margen_m+1e-7)return 'El elemento queda fuera del margen de paredes.';
 if(plan.elementos.some(b=>b.id!==i.id&&((i.tipo==='PALET'&&b.tipo==='PALET'&&i.fila===b.fila&&i.columna===b.columna)||intersects(a,rect(b,g),g.separacion_m))))return 'La posición está ocupada o no respeta la separación.';
 return null;
}
/** Build a batch atomically. Obstacles and occupied cells are skipped; no partial batch on failure. */
export function pack(plan:Plan,template:Item,quantity:number,columns:number,startRow:number,startCol:number):Item[]{
 const error=geometryError(plan.geometria);if(error)throw new Error(error);
 const [rows,cols]=grid(plan.geometria);
 if(!Number.isFinite(quantity)||quantity<=0||quantity>5000||![columns,startRow,startCol].every(Number.isInteger)||columns<1||startRow<0||startCol<0||startCol+columns>cols)throw new Error('Revisa cantidad, columnas y celda inicial.');
 if(plan.elementos.length+Math.ceil(quantity)>5000)throw new Error('Máximo 5000 elementos por croquis.');
 const draft:Plan={...plan,geometria:plan.geometria,elementos:[...plan.elementos]},added:Item[]=[];let remaining=quantity;
 for(let row=startRow;row<rows&&remaining>1e-7;row++)for(let col=startCol;col<startCol+columns&&remaining>1e-7;col++){
  const item={...template,id:crypto.randomUUID(),fila:row,columna:col,cantidad:Math.min(1,remaining)};
  if(placementError(item,draft))continue;
  added.push(item);draft.elementos.push(item);remaining=Math.max(0,remaining-item.cantidad);
 }
 if(remaining>1e-7)throw new Error('No hay espacio suficiente en esas columnas. Amplía el rango, cambia la celda inicial o retira elementos.');
 return added;
}

/** A stroke visits every crossed grid cell, including fast pointer movements. */
export function cellLine(a:Cell,b:Cell):Cell[]{
 const result:Cell[]=[];let x=a.col,y=a.row;
 const dx=Math.abs(b.col-x),dy=-Math.abs(b.row-y),sx=x<b.col?1:-1,sy=y<b.row?1:-1;let error=dx+dy;
 for(;;){result.push({row:y,col:x});if(x===b.col&&y===b.row)break;const twice=2*error;if(twice>=dy){error+=dy;x+=sx;}if(twice<=dx){error+=dx;y+=sy;}}
 return result;
}
export function rectangleCells(a:Cell,b:Cell):Cell[]{
 const cells:Cell[]=[];
 for(let row=Math.min(a.row,b.row);row<=Math.max(a.row,b.row);row++)for(let col=Math.min(a.col,b.col);col<=Math.max(a.col,b.col);col++)cells.push({row,col});
 return cells;
}
/** Fill empty cells atomically; neither collisions nor a stock shortage leave a partial result. */
export function fillCells(plan:Plan,template:Item,cells:Cell[],quantity:number,available:number):{plan:Plan;added:Item[];remaining:number}{
 const error=geometryError(plan.geometria);if(error)throw new Error(error);
 if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(available)||available<0)throw new Error('Indica cuántos palets quieres ubicar.');
 const occupied=new Set(plan.elementos.filter(i=>i.tipo==='PALET').map(i=>i.fila+':'+i.columna));
 const unique=[...new Map(cells.map(c=>[c.row+':'+c.col,c])).values()].filter(c=>!occupied.has(c.row+':'+c.col));
 const wanted=Math.min(quantity,unique.length);
 if(wanted>available+1e-7)throw new Error('No hay stock suficiente para llenar la zona. Reduce la cantidad o la selección.');
 if(plan.elementos.length+Math.ceil(wanted)>5000)throw new Error('Máximo 5000 elementos por croquis.');
 const draft={...plan,geometria:plan.geometria,elementos:[...plan.elementos]},added:Item[]=[];let remaining=quantity;
 for(const cell of unique){
  if(remaining<1e-7)break;
  const item={...template,id:crypto.randomUUID(),fila:cell.row,columna:cell.col,cantidad:Math.min(1,remaining)};
  const error=placementError(item,draft);if(error)throw new Error(error);
  draft.elementos.push(item);added.push(item);remaining=Math.max(0,Math.round((remaining-item.cantidad)*1000)/1000);
 }
 return {plan:draft,added,remaining};
}
/** Pallets snap to cells; special objects in the same group preserve their relative offsets. */
export function translateSelection(plan:Plan,ids:Set<string>,rows:number,cols:number,validate=true):Plan{
 if(!Number.isInteger(rows)||!Number.isInteger(cols)||!ids.size)throw new Error('Selecciona las posiciones que quieres mover.');
 const g=plan.geometria;
 const next={...plan,geometria:g,elementos:plan.elementos.map(item=>!ids.has(item.id)?item:item.tipo==='PALET'?{...item,fila:item.fila+rows,columna:item.columna+cols}:{...item,x_m:Math.round((item.x_m+cols*(g.celda_ancho_m+g.separacion_m))*1000)/1000,y_m:Math.round((item.y_m+rows*(g.celda_largo_m+g.separacion_m))*1000)/1000})};
 if(validate)for(const item of next.elementos)if(ids.has(item.id)){const error=placementError(item,next);if(error)throw new Error(error);}
 return next;
}

export function assignmentError(plan:Plan,entries:Entry[],stock:Stock[]):string|null{
 const bySource=new Map<string,number>(),byProduct=new Map<string,number>();
 for(const item of plan.elementos){
  if(item.tipo==='OBJETO')continue;
  const source=entries.find(e=>e.id===item.movimiento_id);if(!source)return 'El croquis contiene una entrada inexistente o anulada en esta ubicación.';
  bySource.set(source.id,(bySource.get(source.id)??0)+item.cantidad);
  const key=JSON.stringify([source.producto,source.mixto]);byProduct.set(key,(byProduct.get(key)??0)+item.cantidad);
 }
 for(const entry of entries)if((bySource.get(entry.id)??0)>entry.palets+1e-7)return 'El croquis supera los palets recibidos de una entrada.';
 for(const [key,quantity]of byProduct){const [product,mixed]=JSON.parse(key);const balance=stock.find(s=>s.producto===product&&s.mixto===mixed)?.stock_palets??0;if(quantity>balance+1e-7)return 'El croquis supera el stock actual. Retira las posiciones correspondientes.';}
 return null;
}

/** Fill a product across historical receipts, retaining each pallet's real source. */
export function fillFromEntries(plan:Plan,candidates:{item:Item;available:number}[],cells:Cell[],quantity:number){
 const occupied=new Set(plan.elementos.filter(i=>i.tipo==='PALET').map(i=>i.fila+':'+i.columna));
 let empty=[...new Map(cells.map(c=>[c.row+':'+c.col,c])).values()].filter(c=>!occupied.has(c.row+':'+c.col));
 const wanted=Math.min(quantity,empty.length),total=candidates.reduce((sum,c)=>sum+c.available,0);
 if(!Number.isFinite(quantity)||quantity<=0)throw new Error('No quedan palets disponibles para colocar.');
 if(wanted>total+1e-7)throw new Error('No hay stock suficiente para llenar la zona.');
 let draft=plan,remaining=wanted;const added:Item[]=[];
 for(const candidate of candidates){
  if(remaining<=1e-7)break;const take=Math.min(remaining,candidate.available);
  if(take<=0)continue;const result=fillCells(draft,candidate.item,empty,take,candidate.available);
  draft=result.plan;added.push(...result.added);remaining=Math.max(0,remaining-result.added.reduce((sum,item)=>sum+item.cantidad,0));
  const placed=new Set(result.added.map(i=>i.fila+':'+i.columna));empty=empty.filter(c=>!placed.has(c.row+':'+c.col));
 }
 if(remaining>1e-7)throw new Error('No hay celdas suficientes para separar los palets parciales de sus recepciones.');
 return {plan:draft,added,remaining:Math.max(0,Math.round((quantity-wanted)*1000)/1000)};
}
