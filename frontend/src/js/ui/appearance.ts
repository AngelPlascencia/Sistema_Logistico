import {resetConsoleContrast} from './console-appearance';
import { req } from '../api/client';
import { state } from '../state';
import { el } from './dom';
import { toast } from './toast';
type Palette = { fondo:string; tinta:string };
const defaults:Palette={fondo:'#ffffff',tinta:'#111111'};
const themes=[
 {id:'claro',name:'Blanco y negro',...defaults},
 {id:'oscuro',name:'Oscuro',fondo:'#111827',tinta:'#f8fafc'},
 {id:'marino',name:'Marino',fondo:'#f2f6fc',tinta:'#15314d'},
 {id:'arena',name:'Arena',fondo:'#faf6ef',tinta:'#403329'},
 {id:'grafito',name:'Grafito',fondo:'#eef1f3',tinta:'#303740'},
];
let saved:Palette={...defaults}, generation=0, saving=false;
export function initThemes(){
 const host=el('appearance-themes');
 for(const theme of themes){
  const button=document.createElement('button');button.type='button';button.className='theme-preset';button.dataset.action='chooseTheme';button.dataset.theme=theme.id;
  button.style.setProperty('--theme-background',theme.fondo);button.style.setProperty('--theme-ink',theme.tinta);
  button.setAttribute('aria-pressed','false');button.title=theme.name;
  // Miniature lighthouse and window use only the two colors of this preset.
  button.innerHTML='<span class="theme-preview" aria-hidden="true"><span class="theme-preview-bar"></span><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 40h14l-3-21h-8ZM17 19h14v-8H17Zm-2-8 9-7 9 7M24 4V1M13 40h22M21 26h6M20 32h8M13 15H6m36 0h-7"/></svg><span class="theme-preview-line"></span></span><span>'+theme.name+'</span>';
  host.append(button);
 }
 updateThemeSelection();
}
function updateThemeSelection(){
 const current=candidate();
 for(const button of document.querySelectorAll<HTMLButtonElement>('[data-action="chooseTheme"]')){
  const theme=themes.find(p=>p.id===button.dataset.theme)!;
  button.setAttribute('aria-pressed',String(theme.fondo===current.fondo&&theme.tinta===current.tinta));
  button.disabled=state.currentUser?.role!=='ADMIN';
 }
}
export function chooseTheme(id:string){
 if(state.currentUser?.role!=='ADMIN')return;
 const theme=themes.find(p=>p.id===id);if(!theme)return;
 fill(theme);previewAppearance();
}
export function contrast(p:Palette){
 const luminance=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);
 const [a,b]=[luminance(p.fondo),luminance(p.tinta)].sort((a,b)=>a-b);return (b+.05)/(a+.05);
}
function apply(p:Palette){
 const root=document.documentElement;root.style.setProperty('--palette-background',p.fondo);root.style.setProperty('--palette-ink',p.tinta);
 root.style.colorScheme=parseInt(p.fondo.slice(1,3),16)<128?'dark':'light';
 document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content',p.fondo);
}
function fill(p:Palette){el<HTMLInputElement>('appearance-background').value=p.fondo;el<HTMLInputElement>('appearance-ink').value=p.tinta;updateThemeSelection();}
function candidate():Palette{return {fondo:el<HTMLInputElement>('appearance-background').value,tinta:el<HTMLInputElement>('appearance-ink').value};}
export function previewAppearance(){
 if(state.currentUser?.role!=='ADMIN')return;
 updateThemeSelection();
 resetConsoleContrast();
 const p=candidate(),ratio=contrast(p);el('appearance-status').textContent=ratio>=4.5?'Vista previa sin guardar.':'Elige colores con más contraste (mínimo 4.5:1).';
 if(ratio>=4.5)apply(p);
}
export function cancelAppearance(){fill(saved);apply(saved);el('appearance-status').textContent='';}
export function resetAppearance(){if(state.currentUser?.role!=='ADMIN')return;fill(defaults);previewAppearance();}
export function clearAppearance(){++generation;saved={...defaults};cancelAppearance();}
export function accessAppearance(){el('admin-apariencia').classList.toggle('hidden',state.currentUser?.role!=='ADMIN');updateThemeSelection();}
export async function loadAppearance(){
 const run=++generation,user=state.currentUser;if(!user)return;
 try{const p=await req<Palette>('/configuracion/apariencia');
 if(run!==generation||user!==state.currentUser)return;
 saved=p;cancelAppearance();}
 catch(error){if(run===generation&&user===state.currentUser)throw error;}
}
export async function saveAppearance(){
 if(state.currentUser?.role!=='ADMIN'||saving)return;
 const p=candidate();if(contrast(p)<4.5)throw new Error('Los colores requieren un contraste mínimo de 4.5:1.');
 const run=generation,user=state.currentUser;saving=true;
 try{const result=await req<Palette>('/configuracion/apariencia',{method:'PUT',body:JSON.stringify(p)});
 if(run!==generation||user!==state.currentUser)return;saved=result;cancelAppearance();el('appearance-status').textContent='Paleta guardada para todos los usuarios.';toast('Apariencia guardada.','success');}
 finally{saving=false;}
}
