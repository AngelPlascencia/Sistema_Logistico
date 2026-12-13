/** Focus navigation only: native Enter/Space still activates the chosen option. */
const groups='.module-tabs,.wizard-steps,.segmented,[role="tablist"]';
function available(button:HTMLButtonElement){
 return !button.matches(':disabled,[aria-disabled="true"]')&&!button.closest('[inert],[hidden]')&&button.getClientRects().length>0&&getComputedStyle(button).visibility!=='hidden';
}
export function initKeyboardNavigation(){
 document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  if(!(event.target instanceof Element))return;
  const button=event.target.closest<HTMLButtonElement>('button');if(!button||!available(button))return;
  const sidebar=button.closest('.sidebar');
  const group=sidebar??button.closest<HTMLElement>(groups);if(!group)return;
  const items=[...group.querySelectorAll<HTMLButtonElement>('button')].filter(item=>available(item)&&(sidebar?item.matches('.main-nav button,.offline-tools'):item.closest(groups)===group));
  const current=items.indexOf(button);if(current<0||!items.length)return;
  let next:number;
  if(event.key==='Home')next=0;
  else if(event.key==='End')next=items.length-1;
  else {
   const forward=event.key==='ArrowRight'||event.key==='ArrowDown';
   next=(current+(forward?1:-1)+items.length)%items.length;
   // Wrapped tab bars form rows on phones. Up/down keeps the closest column.
   if(!sidebar&&['ArrowUp','ArrowDown'].includes(event.key)){
    const rect=button.getBoundingClientRect(),center=rect.left+rect.width/2;
    const rows=items.map((item,index)=>({index,rect:item.getBoundingClientRect()})).filter(item=>forward?item.rect.top>rect.top+4:item.rect.top<rect.top-4);
    if(rows.length){
     const row=forward?Math.min(...rows.map(item=>item.rect.top)):Math.max(...rows.map(item=>item.rect.top));
     next=rows.filter(item=>Math.abs(item.rect.top-row)<4).sort((a,b)=>Math.abs(a.rect.left+a.rect.width/2-center)-Math.abs(b.rect.left+b.rect.width/2-center))[0].index;
    }
   }
  }
  event.preventDefault();items[next].focus();items[next].scrollIntoView({block:'nearest',inline:'nearest'});
 });
}
