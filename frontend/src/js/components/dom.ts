import {actionIcons,setButtonIcon,type ActionIcon} from '../ui/action-icons';
export function element<K extends keyof HTMLElementTagNameMap>(tag:K,attributes:Record<string,string>={},text=''):HTMLElementTagNameMap[K]{
 const node=document.createElement(tag);for(const [key,value]of Object.entries(attributes))node.setAttribute(key,value);if(text)node.textContent=text;return node;
}
export function page(module:string,title:string){const root=element('section',{'data-module-page':module,class:'module-page','aria-label':title});root.hidden=true;document.getElementById('mainContent')!.append(root);return root;}
export function tabs(items:[string,string][],label:string){const nav=element('nav',{class:'module-tabs','aria-label':label});for(const [route,title]of items)nav.append(element('button',{type:'button','data-route':route},title));actionIcons(nav);return nav;}
const handlers=new WeakMap<HTMLElement,()=>unknown>();
export function localButton(text:string,handler:()=>unknown,icon?:ActionIcon){const button=element('button',{type:'button',class:'secondary','data-action':'componentAction'},text);handlers.set(button,handler);if(icon){button.dataset.icon=icon;setButtonIcon(button,icon);}return button;}
export function componentAction(button:HTMLElement){return handlers.get(button)?.();}
