import { closeSpatialNavigation } from './spatial/layout';
import { state } from './state';
import { el } from './ui/dom';
import { routes,allowedRoute,firstRoute,type AppRoute } from './app/routes';
export { routes,allowedRoute } from './app/routes';
let active:AppRoute|null=null;
let activeUrl='';
const aliases:Record<string,AppRoute>={bascula:'/operacion/unidades',operacion:'/operacion/carga',inventario:'/inventario',admin:'/sistema/catalogos',movs:'/sistema/movimientos'};
export function currentRoute(){return active;}
export function navigate(path:string,options:{replace?:boolean;reason?:string}={}){
 let [pathname,query='']=path.split('?');
 let target=pathname.replace(/\/$/,'') as AppRoute;
 if(!(target in routes)||!allowedRoute(target,state.currentUser)){target=firstRoute(state.currentUser);query='';}
 if(!state.currentUser||document.body.dataset.suspending==='true')return;
 const url=target+(query?'?'+query:'');
 if(active==='/operacion/nueva'&&(target!==active||activeUrl!==url)&&options.reason!=='saved'&&options.reason!=='document'&&options.reason!=='draft'){
  const request=new CustomEvent('alfaro:before-entry-leave',{cancelable:true,detail:{path:target+(query?'?'+query:'')}});document.dispatchEvent(request);if(request.defaultPrevented)return;
 }
 const changed=active!==target||activeUrl!==url;active=target;activeUrl=url;
 el('nav-bascula').dataset.route=allowedRoute('/operacion/unidades',state.currentUser)?'/operacion/unidades':'/operacion/carga';
 el('nav-admin').dataset.route=allowedRoute('/sistema/movimientos',state.currentUser)?'/sistema/movimientos':allowedRoute('/sistema/importaciones',state.currentUser)?'/sistema/importaciones':'/sistema/sistema';
 if(location.pathname+location.search!==url)history[options.replace?'replaceState':'pushState']({},'',url);
 closeSpatialNavigation();document.body.dataset.page=routes[target].module;
 for(const page of document.querySelectorAll<HTMLElement>('[data-module-page]'))page.hidden=page.dataset.modulePage!==routes[target].module;
 for(const link of document.querySelectorAll<HTMLElement>('[data-route]')){
  const routePath=link.dataset.route!.split('?')[0] as AppRoute;link.hidden=!allowedRoute(routePath,state.currentUser)||link.hasAttribute('data-route-write')&&!['ADMIN','SUPERVISOR','OPERADOR'].includes(state.currentUser.role);
  const linkQuery=new URL(link.dataset.route!,location.origin).searchParams;const selected=link.closest('.main-nav')?routes[routePath]?.module===routes[target].module:routePath===target&&[...linkQuery].every(([k,v])=>new URLSearchParams(query).get(k)===v);link.classList.toggle('active',selected);if(selected)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
 }
 el('pageTitle').textContent=routes[target].title;document.title=routes[target].title+' · Alfaro Marine';
 document.dispatchEvent(new CustomEvent('alfaro:route',{detail:{path:target,query:new URLSearchParams(query),changed,reason:options.reason}}));
}
export function showTab(id:string,_button?:HTMLElement){navigate(aliases[id]??id);}
export function startRouter(){
 document.addEventListener('click',event=>{const link=(event.target as Element)?.closest<HTMLElement>('[data-route]');if(link){event.preventDefault();navigate(link.dataset.route!);}});
 window.addEventListener('popstate',()=>navigate(location.pathname+location.search,{replace:true}));
}
export function resumeRoute(){navigate(location.pathname+location.search,{replace:true});}
export function resetRouter(){active=null;activeUrl='';history.replaceState({},'','/');document.body.dataset.entryActive='false';}
