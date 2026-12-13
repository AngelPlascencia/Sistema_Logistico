/** Image preparation stays local. Crop coordinates refer to the rotated source. */
import { el, field } from '../ui/dom';
let image:ImageBitmap|null=null, rotation=0, version=0;
let crop={x:0,y:0,w:1,h:1};
let drag:{x:number;y:number;pointer:number}|null=null;
export const photoVersion=()=>version;
export const photoAspect=()=>image?size().width/size().height:0;
function size(){return rotation%180?{width:image!.height,height:image!.width}:{width:image!.width,height:image!.height};}
function coordinate(event:PointerEvent){const r=el('wb-photo-preview').getBoundingClientRect();return{x:Math.max(0,Math.min(1,(event.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(event.clientY-r.top)/r.height))};}
function controls(){for(const [key,value]of Object.entries(crop))field('wb-crop-'+key).value=(value*100).toFixed(1);}
function paint(){
    if(!image)return;
    const canvas=el<HTMLCanvasElement>('wb-photo-preview'),s=size(),scale=Math.min(1,1200/Math.max(s.width,s.height));
    canvas.width=Math.round(s.width*scale);canvas.height=Math.round(s.height*scale);
    const ctx=canvas.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(rotation*Math.PI/180);ctx.drawImage(image,-image.width*scale/2,-image.height*scale/2,image.width*scale,image.height*scale);ctx.restore();
    const x=crop.x*canvas.width,y=crop.y*canvas.height,w=crop.w*canvas.width,h=crop.h*canvas.height;
    ctx.fillStyle='rgba(0,0,0,.45)';ctx.beginPath();ctx.rect(0,0,canvas.width,canvas.height);ctx.rect(x,y,w,h);ctx.fill('evenodd');
    ctx.strokeStyle='white';ctx.lineWidth=5;ctx.strokeRect(x+1,y+1,Math.max(1,w-2),Math.max(1,h-2));
    ctx.strokeStyle=getComputedStyle(document.documentElement).getPropertyValue('--palette-ink').trim()||'#111111';ctx.lineWidth=3;ctx.strokeRect(x+1,y+1,Math.max(1,w-2),Math.max(1,h-2));
    document.dispatchEvent(new Event('alfaro:photo-change'));
    el('wb-photo-size').textContent=`Imagen ${s.width} × ${s.height} px · selección ${Math.round(s.width*crop.w)} × ${Math.round(s.height*crop.h)} px`;
}
function cancelDrag(){const canvas=el<HTMLCanvasElement>('wb-photo-preview'),pointer=drag?.pointer;drag=null;if(pointer!==undefined&&canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer);}
export function clearPhoto(){cancelDrag();version++;image?.close();image=null;drag=null;el('wb-photo-editor').hidden=true;const c=el<HTMLCanvasElement>('wb-photo-preview');c.width=1;c.height=1;}
export async function loadPhoto(file:File){
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024)throw new Error('Usa una foto JPG, PNG o WebP de hasta 15 MB.');
    const current=++version,bitmap=await createImageBitmap(file);
    if(current!==version){bitmap.close();return false;}
    if(bitmap.width*bitmap.height>60000000){bitmap.close();throw new Error('La imagen supera 60 megapíxeles. Usa una foto de menor resolución.');}
    image?.close();image=bitmap;rotation=0;crop={x:0,y:0,w:1,h:1};controls();paint();el('wb-photo-editor').hidden=false;return true;
}
export function rotatePhoto(direction:number){if(!image)return;rotation=(rotation+direction+360)%360;resetCrop();}
export function resetCrop(){cancelDrag();crop={x:0,y:0,w:1,h:1};version++;controls();paint();}
export function setCrop(){
    const get=(key:string,fallback:number)=>{const n=Number(field('wb-crop-'+key).value);return Number.isFinite(n)?n/100:fallback;};
    const x=Math.max(0,Math.min(.99,get('x',0))),y=Math.max(0,Math.min(.99,get('y',0)));
    crop={x,y,w:Math.max(.01,Math.min(1-x,get('w',1))),h:Math.max(.01,Math.min(1-y,get('h',1)))};version++;controls();paint();
}
export function initPhotoEditor(){
    const canvas=el<HTMLCanvasElement>('wb-photo-preview');
    canvas.addEventListener('pointerdown',event=>{if(!image||event.button!==0)return;const p=coordinate(event);drag={...p,pointer:event.pointerId};canvas.setPointerCapture(event.pointerId);});
    canvas.addEventListener('pointermove',event=>{if(!drag||drag.pointer!==event.pointerId)return;if(!(event.buttons&1)){cancelDrag();return;}const p=coordinate(event);const x=Math.min(.99,Math.min(drag.x,p.x)),y=Math.min(.99,Math.min(drag.y,p.y));crop={x,y,w:Math.max(.01,Math.min(1-x,Math.abs(p.x-drag.x))),h:Math.max(.01,Math.min(1-y,Math.abs(p.y-drag.y)))};version++;controls();paint();});
    const finish=(event:PointerEvent)=>{if(!drag||drag.pointer!==event.pointerId)return;drag=null;if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);};
    canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);canvas.addEventListener('lostpointercapture',finish);
}
export function preparedPhoto():HTMLCanvasElement {
    if(!image)throw new Error('Selecciona una foto antes de iniciar la lectura.');
    const s=size(),width=Math.max(1,s.width*crop.w),height=Math.max(1,s.height*crop.h);
    // Do not shrink a full-resolution table to 2400 px. Enlarge small crops only.
    const scale=Math.min(Math.max(width,height)<1800?2:1,6000/Math.max(width,height),Math.sqrt(18000000/(width*height)));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true})!;ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.save();ctx.scale(scale,scale);ctx.translate(-crop.x*s.width,-crop.y*s.height);ctx.translate(s.width/2,s.height/2);ctx.rotate(rotation*Math.PI/180);ctx.drawImage(image,-image.width/2,-image.height/2);ctx.restore();
    if(field('wb-photo-contrast').value==='contrast'){
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),histogram=new Uint32Array(256);
        for(let i=0;i<pixels.data.length;i+=4){const grey=Math.round(.299*pixels.data[i]+.587*pixels.data[i+1]+.114*pixels.data[i+2]);histogram[grey]++;}
        const count=canvas.width*canvas.height;let sum=0,low=0,high=255;
        for(let i=0;i<256;i++){sum+=histogram[i];if(sum>=count*.01){low=i;break;}}
        sum=0;for(let i=255;i>=0;i--){sum+=histogram[i];if(sum>=count*.01){high=i;break;}}
        if(high-low<40){low=0;high=255;}
        for(let i=0;i<pixels.data.length;i+=4){const grey=.299*pixels.data[i]+.587*pixels.data[i+1]+.114*pixels.data[i+2];const value=Math.max(0,Math.min(255,(grey-low)*255/(high-low)));pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;}
        ctx.putImageData(pixels,0,0);
    }
    return canvas;
}
export const photoTransform=()=>({rotation,crop:{...crop}});
export function restorePhotoTransform(value:ReturnType<typeof photoTransform>){rotation=[0,90,180,270].includes(value.rotation)?value.rotation:0;crop={...value.crop};controls();paint();}
