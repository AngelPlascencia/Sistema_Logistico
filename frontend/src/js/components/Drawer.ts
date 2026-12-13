import {element,localButton} from './dom';
export class Drawer{
 readonly dialog=element('dialog',{class:'composition-drawer','aria-label':'Opciones'});readonly body=element('div',{class:'drawer-body'});
 constructor(readonly title:string){this.dialog.setAttribute('aria-label',title);this.dialog.append(element('h2',{},title),localButton('Cerrar',()=>this.close(),'close'),this.body);document.body.append(this.dialog);}
 open(){if(!this.dialog.open)this.dialog.showModal();}
 close(){this.dialog.close();}
}
