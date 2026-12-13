import {localButton} from '../components/dom';
const key='alfaro-console-contrast';
export function resetConsoleContrast(){
 delete document.documentElement.dataset.consoleContrast;
 try{sessionStorage.removeItem(key);}catch{/* Preference is optional. */}
}
export function initConsoleAppearance(){
 const root=document.documentElement;
 try{const saved=sessionStorage.getItem(key);if(saved==='light'||saved==='dark')root.dataset.consoleContrast=saved;}catch{/* Private mode. */}
 const button=localButton('',()=>{
  const mode=root.dataset.consoleEffective==='dark'?'light':'dark';root.dataset.consoleContrast=mode;
  try{sessionStorage.setItem(key,mode);}catch{/* Preference is optional. */}
  update();
 });
 button.id='console-contrast';button.className='icon-button console-contrast';
 const update=()=>{
  const ink=root.style.getPropertyValue('--palette-background')||'#ffffff',rgb=[1,3,5].map(i=>parseInt(ink.slice(i,i+2),16));
  const dark=(root.dataset.consoleContrast||((rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722)<128?'dark':'light'))==='dark';
  root.dataset.consoleEffective=dark?'dark':'light';
  button.title=dark?'Activar vista clara en este dispositivo':'Activar vista oscura en este dispositivo';button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed',String(dark));
  button.innerHTML=dark?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></svg>':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M20.5 14.2A9 9 0 0 1 9.8 3.5a9 9 0 1 0 10.7 10.7Z"/></svg>';
 };
 document.querySelector('.userbar')!.prepend(button);
 new MutationObserver(update).observe(root,{attributes:true,attributeFilter:['style','data-console-contrast']});update();
}
