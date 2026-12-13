/** Organización de controles de captura y consulta. */
export function organizeWeighbridge(){
 const root=document.getElementById('bascula');if(!root||document.getElementById('wb-period-mode'))return;
 const list=document.getElementById('wb-list')!,card=list.closest('.card')!;
 const head=list.closest('table')!.querySelector('thead tr')!;if(head.children.length!==13)head.innerHTML=['Unidad','Folio','Entrada','Placas','Producto','Neto MT','Remisiones MT','Palets en unidad','Piezas descargadas','Descargado MT','Promedio kg/palet','Desglose',''].map(label=>`<th>${label}</th>`).join('');
 head.children[7].textContent='Palets en unidad';
 card.id='wb-controls-card';
 const nav=document.createElement('div');nav.className='wb-subnav';nav.innerHTML=[['query','Unidades recibidas'],['format','Reporte de báscula'],['warehouse','Reporte de bodega'],['archives','Archivos guardados']].map(([view,label])=>`<button type="button" data-action="wbView" data-view="${view}" class="${view==='query'?'active':''}">${label}</button>`).join('');card.before(nav);
 const controls=document.createElement('div');controls.className='query-toolbar';controls.innerHTML='<label>Consultar por<select id="wb-period-mode" data-action="wbPeriod" data-event="change"><option value="day">Día</option><option value="range">Periodo</option><option value="month" selected>Mes</option></select></label><label id="wb-day-label" hidden>Día<input id="wb-day" type="date" data-action="wbPeriod" data-event="change"></label><label id="wb-month-label">Mes<input id="wb-month" type="month" data-action="wbPeriod" data-event="change"></label>';
 card.querySelector('.card-head')!.after(controls);
 const panel=document.createElement('div');panel.id='wb-query-panel';panel.className='wb-panel';
 const stats=document.createElement('div');stats.id='wb-summary';stats.className='wb-summary';card.after(stats);
 const scroll=list.closest('.scroll')!;scroll.before(panel);panel.append(scroll);
 const format=document.createElement('div');format.id='wb-format-panel';format.className='wb-panel';format.hidden=true;format.innerHTML='<div id="wb-document-viewer"></div>';stats.after(format);
 const warehouse=document.createElement('div');warehouse.id='wb-warehouse-panel';warehouse.className='wb-panel';warehouse.hidden=true;warehouse.innerHTML='<div class="card"><div class="card-head"><h2>Inventario bodega del periodo</h2></div><div class="query-toolbar"><label>Almacén o buque<select id="wb-report-warehouse"></select></label><label>Contenido<select id="wb-warehouse-mode"><option value="entradas">Recepciones del periodo</option><option value="existencias">Existencias al cierre</option></select></label><button type="button" class="primary" data-action="wbWarehouseReport">Ver formato</button></div></div><div id="wb-warehouse-viewer"></div>';format.after(warehouse);
 const exportButton=root.querySelector<HTMLButtonElement>('[data-action="wbExport"]')!;exportButton.textContent='Generar formato';exportButton.className='primary';const reportControls=document.createElement('div');reportControls.className='wb-generate-actions';reportControls.append(document.getElementById('wb-document-date')!.closest('label')!,exportButton);format.prepend(reportControls);
 for(const action of ['wbPrint','wbShowArchives']){const button=root.querySelector<HTMLElement>('[data-action="'+action+'"]');if(button)button.hidden=true;}
 root.querySelector<HTMLElement>('[data-action="wbLoad"]')!.dataset.queryOnly='true';
 const form=document.getElementById('wb-form')!;form.classList.add('wb-panel');form.hidden=true;
 const back=document.createElement('button');back.type='button';back.className='text-button';back.dataset.action='wbView';back.dataset.view='query';back.textContent='Volver a unidades';form.querySelector('.card-head')!.prepend(back);
 const unit=document.getElementById('wb-numero_unidad') as HTMLInputElement;unit.type='text';unit.readOnly=true;unit.removeAttribute('required');unit.removeAttribute('min');unit.removeAttribute('max');unit.placeholder='';unit.closest('label')!.hidden=true;
 const receipts=document.createElement('fieldset');receipts.className='form-section';receipts.innerHTML='<legend>Recepciones vinculadas</legend><div class="actions"><button type="button" class="secondary" data-action="wbReceipts">Buscar recepciones</button><button type="button" class="secondary" data-action="wbUseReceipts">Usar productos de las recepciones</button></div><div id="wb-receipt-totals" class="field-hint"></div><div class="scroll" style="max-height:260px"><table><thead><tr><th></th><th>Fecha / movimiento</th><th>Producto</th><th>Bodega</th><th>Palets</th><th>Piezas</th><th>MT</th></tr></thead><tbody id="wb-receipts"></tbody></table></div>';
 document.getElementById('wb-fields')!.append(receipts);
 document.getElementById('wb-print-one')!.hidden=true;
 // One compact form for ADMIN, all current profiles, and future accounts.
 const fields=document.getElementById('wb-fields')!;fields.classList.add('wb-capture-grid');
 const fixed=document.getElementById('wb-fixed-options')!.closest('fieldset')!;
 const reportSettings=document.getElementById('wb-lugar')!.closest('fieldset')!;
 for(const [section,title]of [[fixed,'Datos fijos para las siguientes unidades'],[reportSettings,'Encabezado del reporte'],[receipts,'Vincular recepciones anteriores']] as const){
  const details=document.createElement('details');details.className='wb-optional';details.innerHTML='<summary>'+title+'</summary>';section.before(details);details.append(section);
 }
 const hint=document.querySelector<HTMLElement>('#wb-photo-editor > .field-hint');if(hint)hint.textContent='Arrastra sobre la imagen para marcar el área de lectura.';
 const ocr=document.getElementById('wb-photo')!.closest('fieldset')!;ocr.classList.add('wb-scan-section');
 const unitFields=document.getElementById('wb-folio_bascula')!.closest('fieldset')!;unitFields.classList.add('wb-unit-section');
 const weights=document.getElementById('wb-peso_bruto_kg')!.closest('fieldset')!;weights.classList.add('wb-weight-section');
 const cargo=document.getElementById('wb-load-lines')?.closest('fieldset')??document.getElementById('wb-metodo')!.closest('fieldset')!;cargo.classList.add('wb-cargo-section');
 const entryColumn=document.createElement('div');entryColumn.className='wb-entry-column';entryColumn.append(unitFields,weights,cargo);
 fields.prepend(ocr,entryColumn);
 const scanWorkspace=document.createElement('div');scanWorkspace.className='wb-ocr-workspace';
 scanWorkspace.append(ocr.querySelector('.wb-ocr-feedback')!,document.getElementById('wb-photo-editor')!,document.getElementById('wb-ocr-panel')!);
 unitFields.after(scanWorkspace);
 const readingOptions=document.createElement('details');readingOptions.className='wb-reading-options';readingOptions.innerHTML='<summary>Opciones de lectura</summary>';
 const optionRow=document.getElementById('wb-ocr-layout')!.closest('.row')!;optionRow.before(readingOptions);readingOptions.append(optionRow);
 const raw=document.createElement('details');raw.innerHTML='<summary>Texto reconocido</summary>';
 const text=document.getElementById('wb-ocr-text')!.closest('label')!,apply=root.querySelector('[data-action="wbApplyOcr"]')!;text.before(raw);raw.append(text,apply);
 // A single filter row replaces the separate date/location/refresh blocks.
 const filters=card.querySelector<HTMLElement>('.wb-filters')!;controls.append(...filters.children);filters.remove();
 controls.append(root.querySelector<HTMLElement>('[data-action="wbLoad"]')!);
 card.querySelector<HTMLElement>('.wb-report-actions')!.hidden=true;
 // Keep totals with the received-unit list instead of repeating a row of cards below it.
 panel.prepend(stats);
 const archive=document.getElementById('wb-archive-card')!;archive.classList.add('wb-panel');archive.hidden=true;
}
