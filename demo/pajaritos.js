// Aprovechar el espacio bajo la navegación en escritorio.
const wide = matchMedia('(min-width: 1025px)')
const tools = document.querySelector('.demo-bar')
function positionTools(){
  if (wide.matches) document.querySelector('#spatial-navigation').append(tools)
  else document.body.append(tools)
}
wide.addEventListener('change', positionTools)
positionTools()
