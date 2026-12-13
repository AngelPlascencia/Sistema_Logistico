/** Weighted work ranges keep one OCR run monotonic across all worker passes. */
export type OcrStage = (label:string,start:number,end:number)=>void;
export class OcrRunProgress {
 private total=0;
 private start=0;
 private end=.1;
 constructor(private render:(value:number)=>void){render(0);}
 stage(start:number,end:number){this.start=start;this.end=end;this.update(0);}
 update(value:number){if(!Number.isFinite(value))return;this.total=Math.max(this.total,Math.min(.99,this.start+(this.end-this.start)*Math.max(0,Math.min(1,value))));this.render(this.total);}
 finish(){this.total=1;this.render(1);}
}
export function ocrProgress(value:number|null,busy=true){
 const host=document.getElementById('wb-ocr-progress')!;
 const bar=host.querySelector('progress')!;const percent=host.querySelector('span')!;
 host.hidden=!busy;host.setAttribute('aria-busy',String(busy&&value!==1));
 if(value===null){bar.removeAttribute('value');percent.textContent='';}
 else {const n=Math.max(0,Math.min(100,Math.round(value*100)));bar.value=n;percent.textContent=n+' %';}
}
