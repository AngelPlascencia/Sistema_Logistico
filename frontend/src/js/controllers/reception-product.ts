import { req, serverAvailable } from '../api/client';
import { state, canOperate, hasTask } from '../state';
import type { Product } from '../types';
import { el, val, errorMessage } from '../ui/dom';
import { toast } from '../ui/toast';

const dialog=()=>el<HTMLDialogElement>('receptionProductDialog');
let inlineHost:HTMLElement|null=null;
const form=()=> (inlineHost??dialog()).querySelector<HTMLFormElement>('form')!;
export function configureInlineProduct(host:HTMLElement){inlineHost=host;host.append(dialog().querySelector('form')!);host.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();cancelReceptionProduct();}});}

let target:HTMLSelectElement|null=null,onSelect:((element:HTMLElement)=>void)|null=null;
let busy=false,version=0;
export function clearReceptionProduct(){
 version++;target=null;onSelect=null;dialog().close();if(inlineHost)inlineHost.hidden=true;form().reset();
}
export function cancelReceptionProduct(){if(!busy){const previous=target;clearReceptionProduct();previous?.focus();}}
export function chooseReceptionProduct(select:HTMLSelectElement,selected:(element:HTMLElement)=>void){
 select.value=select.dataset.catalogValue??'';
 if(busy||!canOperate()||!hasTask('recepcion'))return;
 if(!serverAvailable())throw new Error('Conecta con la PC para agregar un producto al catálogo.');
 clearReceptionProduct();target=select;onSelect=selected;
 const row=select.closest('.wb-load-line')!;
 for(const [id,key]of [['name','producto'],['weight','referencia_kg_palet'],['pieces','piezas_por_palet'],['length','largo_m'],['width','ancho_m'],['height','alto_m']]){
  el<HTMLInputElement>('reception-product-'+id).value=row.querySelector<HTMLInputElement>(`[data-line="${key}"]`)?.value??'';
 }
 if(inlineHost){inlineHost.hidden=false;inlineHost.scrollIntoView({block:'nearest'});}else dialog().showModal();el('reception-product-name').focus();
}
export async function saveReceptionProduct(event:Event){
 event.preventDefault();if(busy||!target||!canOperate()||!hasTask('recepcion'))return;
 if(!form().reportValidity())return;
 if(!serverAvailable())throw new Error('Conecta con la PC para agregar un producto al catálogo.');
 const current=version,user=state.currentUser,select=target,callback=onSelect;
 const data={operation:val('wb-operacion')||null,name_es:val('reception-product-name').trim(),
  referencia_kg_palet:val('reception-product-weight')||null,piezas_por_palet:val('reception-product-pieces')===''?null:Number(val('reception-product-pieces')),
  largo_m:val('reception-product-length')||null,ancho_m:val('reception-product-width')||null,alto_m:val('reception-product-height')||null};
 busy=true;(inlineHost??dialog()).querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button').forEach(input=>input.disabled=true);
 try{
  const product=await req<Product>('/bascula/productos',{method:'POST',body:JSON.stringify(data)});
  if(current!==version||state.currentUser!==user)return;
  if(!state.products.some(p=>p.code===product.code))state.products.push(product);
  for(const other of document.querySelectorAll<HTMLSelectElement>('[data-line=producto_code],#r-prod,#c-prod')){
   if(![...other.options].some(option=>option.value===product.code))other.add(new Option(product.name_es,product.code));
  }
  clearReceptionProduct();
  if(select.isConnected){select.value=product.code;callback?.(select);select.closest('.wb-load-line')?.scrollIntoView({block:'center'});select.focus();}
  toast('Producto agregado y seleccionado.','success');
 }catch(error){if(current===version&&state.currentUser===user)toast(errorMessage(error),'error');}
 finally{busy=false;(inlineHost??dialog()).querySelectorAll<HTMLInputElement|HTMLButtonElement>('input,button').forEach(input=>input.disabled=false);}
}
dialog().addEventListener('cancel',event=>{if(busy)event.preventDefault();else cancelReceptionProduct();});
