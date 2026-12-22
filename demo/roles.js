import './roles.css'
const key='alfaro-demo-profile-v1'
const roles={
 ADMIN:'Administra usuarios, catálogos y respaldos. Puede registrar y corregir movimientos.',
 SUPERVISOR:'Registra y corrige movimientos, administra catálogos y consulta usuarios.',
 OPERADOR:'Recibe mercancía, captura tickets y carga a buque. Puedes limitar las tareas a una operación.',
 CONSULTA:'Consulta existencias, movimientos y reportes sin registrar entradas ni cargas.'
}
const tasks={recepcion:'Recepción',bascula:'Báscula',carga:'Carga a buque'}
const active=db=>db.operations.filter(o=>o.estado==='ACTIVA')
export function profile(db,admin){
 let choice
 try{choice=JSON.parse(sessionStorage.getItem(key))}catch{return admin}
 if(!choice||!Object.hasOwn(roles,choice.role)||choice.role==='ADMIN')return admin
 const role=choice.role
 const op=role==='OPERADOR'&&active(db).find(o=>o.code===choice.operation)
 const permissions=Object.keys(tasks).filter(k=>choice.tasks?.includes(k))
 if(choice.operation&&(!op||!permissions.length))return admin
 return {...admin,username:'DEMO_'+role,role,simplified:!!op,operation_code:op?.code,
  operation_name:op?.buque_viaje,permissions:op?permissions:Object.keys(tasks)}
}

export function mountRoles(user,operations){
 const trigger=document.createElement('button')
 trigger.id='demoRole'
 trigger.type='button'
 trigger.textContent='Rol · '+user.role
 trigger.setAttribute('aria-haspopup','dialog')
 document.querySelector('.userbar').prepend(trigger)
 document.querySelector('[data-demo=reset]').hidden=user.role!=='ADMIN'
 document.querySelector('.demo-bar strong').textContent='DEMO · '+user.role
 const dialog=document.createElement('dialog')
 dialog.id='rolePicker'
 dialog.setAttribute('aria-labelledby','roleHeading')
 dialog.innerHTML=`<form>
 <small>ALFARO MARINE · SIMULACIÓN LOCAL</small>
 <h2 id="roleHeading">Probar otro rol</h2>
 <div class="choices"></div>
 <p aria-live="polite"></p>
 <fieldset hidden><legend>Acceso del operador</legend>
 <label>Operación<select name="operation"></select></label>
 <div class="permissions"></div>
 <span role="alert"></span></fieldset>
 <p>Al cambiar de rol se recarga la demo. Guarda primero las capturas pendientes. Los perfiles comparten los datos locales.</p>
 <footer><button type="button">Cancelar</button><button type="submit" class="primary">Entrar con este rol</button></footer>
 </form>`
 document.body.append(dialog)
 const form=dialog.querySelector('form'), field=form.querySelector('fieldset')
 const select=form.elements.operation, error=field.querySelector('span')
 function choices(names,type,container){
  for(const [value,label] of Object.entries(names)){
   const item=document.createElement('label'),input=document.createElement('input')
   input.type=type
   input.name=type==='radio'?'role':'tasks'
   input.value=value
   item.append(input,label)
   form.querySelector(container).append(item)
  }
 }
 choices(rolesForDisplay(),'radio','.choices')
 choices(tasks,'checkbox','.permissions')
 function rolesForDisplay(){return {ADMIN:'Administrador',SUPERVISOR:'Supervisor',OPERADOR:'Operador',CONSULTA:'Consulta'}}
 function update(){
  const role=form.elements.role.value
  form.querySelector('p').textContent=roles[role]
  field.hidden=role!=='OPERADOR'
  field.querySelector('.permissions').hidden=!select.value
  error.textContent=''
 }
 trigger.onclick=()=>{
  select.replaceChildren(new Option('Todas las operaciones',''))
  for(const op of active(operations()))select.add(new Option(op.code+' · '+op.buque_viaje,op.code))
  select.value=user.operation_code||''
  form.elements.role.value=user.role
  for(const box of form.elements.tasks)box.checked=user.permissions.includes(box.value)
  update()
  dialog.showModal()
 }
 form.onchange=update
 form.querySelector('footer button').onclick=()=>dialog.close()
 form.onsubmit=e=>{
  e.preventDefault()
  const data=new FormData(form),role=data.get('role'),operation=role==='OPERADOR'?select.value:''
  const selected=data.getAll('tasks')
  if(operation&&!selected.length){error.textContent='Elige al menos una tarea.';return}
  sessionStorage.setItem(key,JSON.stringify({role,operation,tasks:selected}))
  history.replaceState({},'','#/inicio')
  location.reload()
 }
}
