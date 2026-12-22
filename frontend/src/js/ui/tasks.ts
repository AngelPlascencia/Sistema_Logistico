import {currentRoute,allowedRoute} from '../router'
import {state,canOperate} from '../state'
import type {AppRoute} from '../app/routes'

const groups: [string, [AppRoute,string,string][]][] = [
 ['Operación', [
  ['/inicio','Resumen','operation'],
  ['/operacion/nueva','Recepción','receive'],
  ['/operacion/unidades','Báscula','check'],
  ['/operacion/carga','Carga a buque','ship']]],
 ['Historial y reportes', [
  ['/inventario','Inventario en bodega','box'],
  ['/sistema/movimientos','Movimientos','movements'],
  ]],
 ['Administración', [
  ['/sistema/importaciones','Importar Excel','download'],
  ['/sistema/catalogos','Catálogos','box'],
  ['/sistema/usuarios','Usuarios','shield'],
  ['/sistema/sistema','Ajustes','admin']]]
]

export function initTasks(){
 const menu=document.createElement('nav')
 menu.id='tasks'
 menu.setAttribute('aria-label','Tareas de almacén')
 const mobile=document.createElement('details')
 mobile.className='task-picker'
 const summary=document.createElement('summary')
 summary.textContent='Menú de tareas'
 mobile.append(summary)
 document.getElementById('mainContent')!.prepend(mobile)
 const controls=new Map<HTMLButtonElement,AppRoute>()
 for(const [name,items] of groups){
  const section=document.createElement('section')
  const heading=document.createElement('strong')
  heading.textContent=name
  section.append(heading)
  for(const [path,title,icon] of items){
   const button=document.createElement('button')
   button.type='button'
   button.dataset.route=path
   if(path==='/operacion/nueva')button.dataset.routeWrite=''
   button.innerHTML='<svg class="icon" aria-hidden="true"><use href="#i-'+icon+'"></use></svg>'
   button.append(title)
   controls.set(button,path)
   section.append(button)
  }
  menu.append(section)
 }
 const desktop=matchMedia('(min-width:1025px)')
 function place(){
  mobile.hidden=desktop.matches
  if(desktop.matches)document.querySelector('.main-nav')!.after(menu)
  else mobile.append(menu)
 }
 desktop.addEventListener('change',place)
 place()
 function refresh(){
  const route=currentRoute()
  const settings=route==='/sistema/sistema' && document.body.dataset.offlineView!=='true'
  document.querySelector('.system-navigation')!.classList.toggle('settings-open',settings)
  for(const [button,path] of controls){
   button.hidden=!allowedRoute(path,state.currentUser)||(path==='/operacion/nueva'&&!canOperate())
   if(route===path && (route!=='/sistema/sistema'||settings))button.setAttribute('aria-current','page')
   else button.removeAttribute('aria-current')
  }
  for(const group of menu.children) (group as HTMLElement).hidden=!group.querySelector('button:not([hidden])')
  mobile.open=false
 }
 document.addEventListener('alfaro:route',refresh)
 refresh()
}
