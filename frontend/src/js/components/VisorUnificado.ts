import {element} from './dom';
import {setUnifiedDocumentHost} from '../documents/viewer';
export class VisorUnificado{
 readonly root=element('div',{id:'report-viewer',class:'unified-viewer'});
 constructor(){setUnifiedDocumentHost(this.root.id);}
}
