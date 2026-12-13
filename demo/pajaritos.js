import {currentRoute,allowedRoute} from '../frontend/src/js/router'
import {state} from '../frontend/src/js/state'
import './pajaritos.css'

const menu=document.createElement('nav')
menu.id='tasks'
menu.setAttribute('aria-label','Tareas de almacén')
const groups=[
 ['Operación', [['/inicio','Resumen','operation'],['/operacion/nueva','Recepción','receive'],['/operacion/unidades','Báscula','check'],['/operacion/carga','Carga a buque','ship']]],
 ['Control',[['/inventario','Inventario y reportes','box'],['/sistema/movimientos','Movimientos','movements'],['/sistema/importaciones','Importaciones','download']]],
 ['Administración',[['/sistema/catalogos','Catálogos','reports'],['/sistema/usuarios','Usuarios','shield'],['/sistema/sistema','Ajustes','admin']]]
]
for(const [name,items] of groups){
 const section=document.createElement('section')
 const heading=document.createElement('strong')
 heading.textContent=name
 section.append(heading)
 for(const [path,title,icon] of items){
  const button=document.createElement('button')
  button.type='button'
  button.dataset.route=path
  button.innerHTML='<svg class="icon" aria-hidden="true"><use href="#i-'+icon+'"></use></svg>'
  button.append(title)
  section.append(button)
 }
 menu.append(section)
}
document.querySelector('.main-nav').after(menu)
function refresh(event){
 const settings=currentRoute()==='/sistema/sistema' && event?.detail.query.get('panel')!=='offline'
 document.querySelector('.system-navigation').classList.toggle('settings-open',settings)
 for(const button of menu.querySelectorAll('button')){
  button.hidden=!allowedRoute(button.dataset.route,state.currentUser)
  if(currentRoute()===button.dataset.route && (currentRoute()!=='/sistema/sistema'||settings))button.setAttribute('aria-current','page')
  else button.removeAttribute('aria-current')
 }
 for(const group of menu.children)group.hidden=!group.querySelector('button:not([hidden])')
}
document.addEventListener('alfaro:route',refresh)
refresh()


// Aprovechar el espacio bajo la navegación en escritorio.
const wide = matchMedia('(min-width: 1025px)')
const tools = document.querySelector('.demo-bar')
function positionTools(){
  if (wide.matches) document.querySelector('#spatial-navigation').append(tools)
  else document.body.append(tools)
}
wide.addEventListener('change', positionTools)
positionTools()
