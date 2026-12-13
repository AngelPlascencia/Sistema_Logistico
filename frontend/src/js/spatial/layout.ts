export function organizeNavigation(){
 const navigation=document.querySelector<HTMLElement>('.sidebar')!;navigation.id='spatial-navigation';navigation.dataset.permanent='true';
 navigation.setAttribute('aria-label','Navegación principal');
 const account=document.createElement('div');account.className='spatial-account';account.innerHTML='<span id="sp-nav-account"></span><button type="button" class="secondary" data-action="spLogout">Salir</button>';navigation.append(account);
 for(const button of navigation.querySelectorAll<HTMLButtonElement>('[data-tab]'))button.title=button.textContent?.trim()??'';
 closeSpatialNavigation();

}
export function closeSpatialNavigation(){
 document.body.classList.remove('spatial-navigation-open');const nav=document.querySelector<HTMLElement>('.sidebar');if(nav)nav.inert=nav.dataset.permanent!=='true';document.querySelector('[data-action="spNavigation"]')?.setAttribute('aria-expanded','false');
 const backdrop=document.querySelector<HTMLElement>('.spatial-nav-backdrop');if(backdrop)backdrop.hidden=true;
}
export function toggleSpatialNavigation(){
 const navigation=document.querySelector<HTMLElement>('.sidebar');if(navigation?.dataset.permanent==='true'){navigation.querySelector<HTMLElement>('.main-nav button.active:not([hidden])')?.focus();return;}
 const open=!document.body.classList.contains('spatial-navigation-open');closeSpatialNavigation();
 if(open){document.body.classList.add('spatial-navigation-open');document.querySelector<HTMLElement>('.sidebar')!.inert=false;document.querySelector('[data-action="spNavigation"]')!.setAttribute('aria-expanded','true');document.querySelector<HTMLElement>('.spatial-nav-backdrop')!.hidden=false;document.querySelector<HTMLElement>('.main-nav button:not(.hidden)')?.focus();}
}
