import { renderConnection } from './connection';
import { registerDraft, scheduleDraft, saveDraft, finishDraft, revealDraftPage } from '../offline/drafts';
import { state, canOperate, isSimplified, hasTask } from '../state';
import { el, field, val, esc, errorMessage } from '../ui/dom';
import { msg } from '../ui/toast';
import { req, serverAvailable, copyTime } from '../api/client';
import type { Stock } from '../types';
import { toast } from '../ui/toast';
import { loadMovs } from './movements';
let draftIds:Record<'recepcion'|'carga',string>={recepcion:crypto.randomUUID(),carga:crypto.randomUUID()},draftDirty={recepcion:false,carga:false},draftEdits={recepcion:0,carga:0};
export function initOperationDrafts(){
 for(const mode of ['recepcion','carga'] as const){const prefix=mode==='carga'?'c':'r',form=document.querySelector<HTMLFormElement>(`form[data-action="submitOperation"][data-mode="${mode}"]`)!;
 const changed=()=>{if(!canOperate())return;draftDirty[mode]=true;draftEdits[mode]++;scheduleDraft(mode);};form.addEventListener('input',changed);form.addEventListener('change',changed);
 registerDraft(mode,{snapshot:()=>draftDirty[mode]?{id:draftIds[mode],title:mode==='carga'?'Carga a buque':'Recepción a almacén',value:{id:draftIds[mode],fields:Object.fromEntries([...form.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input[id],select[id],textarea[id]')].filter(f=>f.id.startsWith(prefix+'-')).map(f=>[f.id,f.value]))}}:null,restore:raw=>{
  const d=raw as {id:string;fields:Record<string,string>};for(const [id,value]of Object.entries(d.fields)){const f=field(id);if(f instanceof HTMLSelectElement&&value&&![...f.options].some(o=>o.value===value))f.add(new Option(value,value));f.value=value;}
  draftIds[mode]=d.id;draftDirty[mode]=true;revealDraftPage('operacion',mode==='carga'?'Carga a buque':'Recepción de unidades');setOperationMode(mode);
 }});}
}
let stockRequest = 0, stockTimer: ReturnType<typeof setTimeout>;
export function updatePalletPreview() {
    const prefix = el('mode-carga').getAttribute('aria-selected') === 'true' ? 'c' : 'r';
    const product = state.products.find(x => x.code === val(prefix + '-prod'));
    const dimensions = (['largo_m', 'ancho_m', 'alto_m'] as const).map(key => product?.[key] == null ? NaN : Number(product[key]));
    const format = (value: number) => value.toLocaleString('es-MX', { maximumFractionDigits: 6 });
    const complete = dimensions.every(value => Number.isFinite(value) && value > 0);
    const input = field(prefix + '-pal'), quantity = input.valueAsNumber;
    el('palletProduct').textContent = product ? (isSimplified()?'':product.code+' · ')+product.name_es : 'Selecciona un producto';
    ['palletLength', 'palletWidth', 'palletHeight'].forEach((id, index) => {
        el(id).textContent = Number.isFinite(dimensions[index]) ? format(dimensions[index]) + ' m' : '—';
    });
    const unit = complete ? dimensions.reduce((volume, value) => volume * value, 1) : NaN;
    const total = unit * quantity;
    el('palletUnitVolume').textContent = Number.isFinite(unit) ? format(unit) + ' m³' : 'Pendiente';
    el('palletTotalVolume').textContent = Number.isFinite(total) && quantity >= 0 ? format(total) + ' m³' : 'Pendiente';
    el('palletQuantity').textContent = Number.isFinite(quantity) && quantity >= 0 ? format(quantity) + ' palets' : 'Cantidad pendiente';
    el('operationDimensionButton').lastChild!.textContent = complete ? ' Editar dimensiones' : ' Capturar dimensiones';
}
export async function recepcion() { const user=state.currentUser,id=draftIds.recepcion,edits=draftEdits.recepcion;try {
    const b = { weigh_ticket_id:val('r-ticket')||null,folio_operacion: val('r-op'), folio_producto: val('r-prod'), bodega_destino_id: val('r-dest'), palets: +val('r-pal'), piezas: +val('r-pz'), peso_mt: +val('r-mt'), id_palet_mixto: val('r-mix') || null, responsable: (state.currentUser?.username ?? ''), observaciones: val('r-obs') || null };
    const x = await req('/movimientos/recepcion', { method: 'POST', body: JSON.stringify(b) });
    if(state.currentUser!==user)return;
    if(draftIds.recepcion===id&&draftEdits.recepcion===edits){void finishDraft('recepcion',id);draftDirty.recepcion=false;draftIds.recepcion=crypto.randomUUID();}
    msg('r-msg', isSimplified()?'Recepción registrada.':'Recepción registrada: '+x.id);
    void loadReceiptTickets().catch(error=>toast('La recepción quedó guardada. '+errorMessage(error),'error'));
    await loadMovs();
}
catch (e) {
    if(state.currentUser===user)msg('r-msg', errorMessage(e), false);
} }
export async function carga() { const user=state.currentUser,id=draftIds.carga,edits=draftEdits.carga;try {
    const b = { folio_operacion: val('c-op'), folio_producto: val('c-prod'), bodega_origen_id: val('c-orig'), bodega_destino_id: val('c-dest'), palets: +val('c-pal'), piezas: +val('c-pz'), peso_mt: +val('c-mt'), id_palet_mixto: val('c-mix') || null, responsable: (state.currentUser?.username ?? ''), observaciones: val('c-obs') || null };
    const x = await req('/movimientos/carga-buque', { method: 'POST', body: JSON.stringify(b) });
    if(state.currentUser!==user)return;
    if(draftIds.carga===id&&draftEdits.carga===edits){void finishDraft('carga',id);draftDirty.carga=false;draftIds.carga=crypto.randomUUID();}
    msg('c-msg', isSimplified()?'Carga a buque registrada.':'Carga registrada: '+x.id);
    await loadMovs();
}
catch (e) {
    if(state.currentUser===user)msg('c-msg', errorMessage(e), false);
} }
export function updateProductDetails(prefix: string) {
    const product = state.products.find(x => x.code === val(prefix + '-prod'));
    const mixed = product?.product_type === 'MIXTO';
    if(isSimplified()){const select=el<HTMLSelectElement>(prefix+'-mix'),previous=select.value;select.innerHTML='<option value="">Seleccionar palet</option>'+state.mixed.filter(p=>p.parent_product_code===product?.code).map((p,i)=>`<option value="${esc(p.id)}">${esc(p.id)}</option>`).join('');if([...select.options].some(o=>o.value===previous))select.value=previous;select.closest('label')!.classList.toggle('simple-hidden',!mixed);}
    field(prefix + '-mix').required = mixed;
    if (mixed)
        el<HTMLDetailsElement>(prefix + '-details').open = true;
    updatePalletPreview();
}
export function setOperationMode(mode: string) {
    document.querySelectorAll<HTMLElement>('.operation-panel').forEach(x => x.classList.toggle('hidden', x.id !== mode + '-panel'));
    document.querySelectorAll<HTMLElement>('[id^="mode-"]').forEach(x => {
        const selected = x.id === 'mode-' + mode;
        x.classList.toggle('active', selected);
        x.setAttribute('aria-selected', String(selected));
    });
    updatePalletPreview();
    if (mode === 'carga')
        loadStockPreview();
}
export async function submitOperation(event: SubmitEvent, mode: string) {
    event.preventDefault();
    const button = (event.target as HTMLFormElement).querySelector<HTMLButtonElement>('[type="submit"]')!;
    if (button.disabled || !canOperate())
        return;
    if(!serverAvailable()){draftDirty[mode as 'carga'|'recepcion']=true;await saveDraft(mode);return;}
    draftDirty[mode as 'carga'|'recepcion']=true;scheduleDraft(mode);
    const label = button.innerHTML,user=state.currentUser,run=crypto.randomUUID();button.dataset.operationRun=run;
    button.dataset.busy = 'true';
    button.disabled = true;
    button.textContent = 'Registrando…';
    try {
        await (mode === 'carga' ? carga() : recepcion());
        if (mode === 'carga'&&state.currentUser===user)
            await loadStockPreview();
    }
    finally {
        if(button.dataset.operationRun===run){delete button.dataset.operationRun;delete button.dataset.busy;button.disabled=false;button.innerHTML=label;renderConnection();}
    }
}
export function scheduleStockPreview() { clearTimeout(stockTimer); stockTimer = setTimeout(loadStockPreview, 300); }
export async function loadStockPreview() {
    const version = ++stockRequest, output = el('stockValue');
    if (!val('c-prod') || !val('c-orig')) {
        output.textContent = 'Selecciona un producto y un almacén.';
        return;
    }
    output.textContent = 'Consultando stock…';
    try {
        const query = new URLSearchParams({ producto: val('c-prod'), bodega: val('c-orig'), id_mixto: val('c-mix').trim() });
        const stock = await req<Stock>('/movimientos/stock/disponible?' + query);
        if (version !== stockRequest)
            return;
        const number = (x: number | string) => new Intl.NumberFormat('es-MX', { maximumFractionDigits: 6 }).format(Number(x));
        output.textContent = `${number(stock.stock_palets)} palets · ${number(stock.stock_piezas)} piezas · ${number(stock.stock_peso_mt)} MT${copyTime(stock)?' · copia local':''}`;
    }
    catch {
        if (version === stockRequest)
            output.textContent = 'No se pudo consultar el stock. Revisa la conexión.';
    }
}
export function invalidateStockPreview(): void { ++stockRequest; el('stockValue').textContent = 'Sin conexión para consultar stock.'; }

interface ReceiptUnit {id:string;folio:string;placas:string;fecha:string;bodega:string|null;productos:{producto:string;palets:number|string;piezas:number|string|null;peso_mt:number|string|null}[]}
let receiptUnits:ReceiptUnit[]=[],unitRequest=0;
const picker=document.createElement('div');picker.className='receipt-unit-picker form-section';picker.innerHTML='<label>Ticket de báscula<select id="r-ticket" data-action="receiptTicket" data-event="change"><option value="">Sin ticket todavía</option></select></label><button type="button" class="text-button" data-action="refreshReceiptTickets">Actualizar tickets</button>';
el('r-op').closest('fieldset')!.after(picker);
el('r-op').dataset.action='refreshReceiptTickets';el('r-op').dataset.event='change';
export function clearReceiptUnits(){unitRequest++;receiptUnits=[];el('r-ticket').innerHTML='<option value="">Sin ticket todavía</option>';}
export async function loadReceiptTickets(){
 if(!state.currentUser||!hasTask('recepcion'))return;
 const run=++unitRequest,user=state.currentUser,previous=val('r-ticket');
 const data=await req<ReceiptUnit[]>('/auth/reception-units?'+new URLSearchParams({operacion:val('r-op')}));
 if(run!==unitRequest||user!==state.currentUser)return;receiptUnits=data;
 el('r-ticket').innerHTML='<option value="">Sin ticket todavía</option>'+data.map(u=>`<option value="${esc(u.id)}">${esc(u.fecha)} · ${esc(u.placas)} · ticket ${esc(u.folio)}</option>`).join('');
 if(data.some(u=>u.id===previous))field('r-ticket').value=previous;
}
export function chooseReceiptTicket(selectProduct=true){
 const unit=receiptUnits.find(u=>u.id===val('r-ticket'));if(!unit)return;
 if(unit.bodega&&state.warehouses.some(w=>w.code===unit.bodega))field('r-dest').value=unit.bodega;
 if(selectProduct&&unit.productos.length===1)field('r-prod').value=unit.productos[0].producto;
 const product=unit.productos.find(p=>p.producto===val('r-prod'));
 if(product)fillReceiptProduct(product);else for(const id of ['r-pal','r-pz','r-mt'])field(id).value='';
 if(selectProduct)updateProductDetails('r');
}
function fillReceiptProduct(product:ReceiptUnit['productos'][number]){
 field('r-pal').value=String(product.palets);field('r-pz').value=product.piezas===null?'':String(product.piezas);field('r-mt').value=product.peso_mt===null?'':String(product.peso_mt);
}

export function clearOperationDrafts(){draftDirty={recepcion:false,carga:false};draftEdits={recepcion:0,carga:0};draftIds={recepcion:crypto.randomUUID(),carga:crypto.randomUUID()};document.querySelectorAll<HTMLFormElement>('form[data-action="submitOperation"]').forEach(form=>{form.reset();const button=form.querySelector<HTMLButtonElement>('button[type="submit"]')!;delete button.dataset.busy;delete button.dataset.operationRun;button.disabled=false;});}
