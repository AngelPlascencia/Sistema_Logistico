import {toast} from '../../ui/toast';
import {serverAvailable} from '../../api/client';
import {errorMessage} from '../../ui/dom';
import {element,localButton} from '../../components/dom';
import {Drawer} from '../../components/Drawer';
import {onRoute} from '../../app/events';
import {state,canOperate,canVoid} from '../../state';
import {navigate,currentRoute,allowedRoute} from '../../router';
import * as units from '../../controllers/weighbridge';
import {configureInlineReview} from '../../weighbridge/scanner';
import {configureInlineProduct} from '../../controllers/reception-product';
export class WizardEntrada{
 readonly root=element('section',{id:'entry-wizard',class:'entry-wizard'});readonly drawer=new Drawer('Opciones de la entrada');
 private steps:HTMLElement[]=[];private step=0;private leaving=false;private heading=element('nav',{'aria-label':'Pasos de la entrada',class:'wizard-steps'});
 constructor(){
  const form=document.getElementById('wb-form')!;form.hidden=false;form.setAttribute('novalidate','');form.dataset.stepValidation='true';
  const fields=document.getElementById('wb-fields')!;
  const foot=form.querySelector<HTMLElement>('.form-foot')!;form.append(foot);
  for(const optional of form.querySelectorAll<HTMLElement>('.wb-optional'))this.drawer.body.append(optional);
  const unit=form.querySelector<HTMLElement>('.wb-unit-section')!,weights=form.querySelector<HTMLElement>('.wb-weight-section')!,cargo=form.querySelector<HTMLElement>('.wb-cargo-section')!;
  const ocr=form.querySelector<HTMLElement>('.wb-scan-section')!,workspace=form.querySelector<HTMLElement>('.wb-ocr-workspace')!;
  for(const [i,title]of ['Unidad y báscula','Mercancía'].entries()){
   const section=element('section',{'data-wizard-step':String(i),'aria-label':title});this.steps.push(section);
   const button=localButton(`${i+1}. ${title}`,()=>this.go(i),i===0?'scale':'product');button.dataset.step=String(i);this.heading.append(button);
  }
  const photoAction=element('div',{class:'entry-photo-action'});photoAction.append(...ocr.querySelector('.row')!.children,...ocr.querySelectorAll(':scope > .field-hint'));
  const check=element('div',{id:'weight-check',role:'status'},'Captura el neto y las remisiones para comparar los pesos.');
  weights.append(check);
  photoAction.prepend(element('strong',{class:'scan-title'},'Ticket de báscula · Foto o captura manual'));
  this.steps[0].append(photoAction,workspace,unit,weights);this.steps[1].append(cargo);fields.replaceChildren(...this.steps);
  form.querySelector('.card-head')!.prepend(this.heading);
  const options=localButton('Opciones de la entrada',()=>this.drawer.open(),'settings');form.querySelector('.card-head')!.append(options);
  const oldBack=form.querySelector<HTMLElement>('[data-action=wbView]');if(oldBack)oldBack.hidden=true;
  foot.classList.add('wizard-footer');
  foot.prepend(localButton('Anterior',()=>this.go(this.step-1),'back'),localButton('Siguiente',()=>this.go(this.step+1),'next'));
  const actions=form.querySelector('.card-head .actions');if(actions)foot.append(actions);
  const remove=localButton('Movimientos de esta unidad',()=>{const unit=units.entryContext();navigate('/sistema/movimientos?ticket='+encodeURIComponent(unit.id));},'movements');this.drawer.body.append(remove);
  const save=document.getElementById('wb-save')!;const saveLabel=save.querySelector('span');if(saveLabel)saveLabel.textContent='Guardar ticket';else save.textContent='Guardar ticket';save.title='Guardar ticket';save.dataset.onlineLabel='Guardar ticket';
  const quick=element('section',{class:'inline-product',hidden:''});this.root.append(form,quick);configureInlineProduct(quick);
  configureInlineReview(()=>{const unit=units.entryContext();navigate('/operacion/nueva'+(unit.revision?'?ticket='+unit.id:''),{reason:'edit'});this.go(0,false);});
  document.addEventListener('alfaro:unit-view',event=>{const view=(event as CustomEvent).detail;
   if(view==='editor'){const unit=units.entryContext();navigate('/operacion/nueva'+(unit.revision?'?ticket='+unit.id:''),{reason:'edit'});this.go(0,false);}
   else if(view==='query'&&currentRoute()!=='/operacion/unidades')navigate('/operacion/unidades',{reason:'saved'});
  });
  document.addEventListener('alfaro:before-entry-leave',event=>{if(units.entryContext().dirty||this.leaving){event.preventDefault();if(this.leaving)return;if(confirm('¿Salir de la entrada sin guardar en la PC? Se conservará un borrador local.')){this.leaving=true;void units.preserveEntryDraft().then(()=>{this.leaving=false;navigate((event as CustomEvent).detail.path,{reason:'draft'});}).catch(error=>{this.leaving=false;toast(errorMessage(error),'error');});}}});
  onRoute(async route=>{remove.hidden=!canVoid()||!allowedRoute('/sistema/movimientos',state.currentUser)||!units.entryContext().receipts.length;if(route.path==='/operacion/nueva'&&!canOperate()&&route.reason!=='edit'&&!route.query.get('ticket')){navigate('/operacion/unidades',{replace:true});return;}this.root.hidden=route.path!=='/operacion/nueva';this.drawer.close();if(route.path==='/operacion/nueva'&&route.changed){if(route.reason!=='edit'){if(route.query.get('ticket'))await units.pickTicket(route.query.get('ticket')!);else units.newTicket(false);}this.go(0,false);}for(const panel of this.drawer.body.querySelectorAll<HTMLDetailsElement>('.wb-optional')){panel.hidden=!!state.currentUser?.simplified&&!!panel.querySelector('#wb-fixed-options,#wb-lugar');}for(const fields of this.drawer.body.querySelectorAll<HTMLFieldSetElement>('fieldset'))fields.disabled=(document.getElementById('wb-fields') as HTMLFieldSetElement).disabled;});
  this.go(0,false);
 }
 go(index:number,validate=true){
  if(index<0||index>=this.steps.length)return;
  if(validate&&index>this.step){const invalid=this.steps[this.step].querySelector<HTMLInputElement>('input:invalid,select:invalid,textarea:invalid');if(invalid){invalid.reportValidity();return;}}
  this.step=index;this.steps.forEach((node,i)=>node.hidden=i!==index);
  for(const button of this.heading.querySelectorAll<HTMLButtonElement>('button')){const active=Number(button.dataset.step)===index;button.setAttribute('aria-current',active?'step':'false');button.classList.toggle('active',active);}
 }
 prepareSubmit(){if(!serverAvailable())return true;const invalid=document.getElementById('wb-form')!.querySelector<HTMLInputElement>('input:invalid,select:invalid,textarea:invalid');if(invalid){const step=invalid.closest<HTMLElement>('[data-wizard-step]');if(step)this.go(Number(step.dataset.wizardStep),false);invalid.reportValidity();return false;}return true;}
}
