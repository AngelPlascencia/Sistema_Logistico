import {element} from '../../components/dom';
import {onRoute} from '../../app/events';
import {loadAdmin} from '../../controllers/catalogs';
export const catalogDefinitions=[{key:'productos',title:'Productos'},{key:'bodegas',title:'Bodegas y buques'},{key:'operaciones',title:'Operaciones'}] as const;
/** A common shell for record selection, list/editor layout and catalog-specific fields/actions. */
export class CatalogoCRUD{
 readonly root=element('section',{'data-system-view':'catalogos'});private panels:HTMLElement[]=[];
 constructor(){
  const nav=element('nav',{class:'module-tabs','aria-label':'Catálogos',role:'tablist'});
  for(const catalog of catalogDefinitions){const button=document.getElementById('admin-'+catalog.key)!;button.dataset.route='/sistema/catalogos?tipo='+catalog.key;button.removeAttribute('data-action');nav.append(button);const panel=document.querySelector<HTMLElement>(`[data-admin-view="${catalog.key}"]`)!;panel.classList.remove('hidden');panel.classList.add('catalog-crud');this.panels.push(panel);}
  this.root.append(nav,...this.panels);
  onRoute(async route=>{if(route.path!=='/sistema/catalogos')return;const key=route.query.get('tipo')||'productos';for(const catalog of catalogDefinitions)document.getElementById('admin-'+catalog.key)!.setAttribute('aria-selected',String(catalog.key===key));this.panels.forEach(p=>p.hidden=p.dataset.adminView!==key);await loadAdmin();});
 }
}
