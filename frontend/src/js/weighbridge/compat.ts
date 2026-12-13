/** Completa controles ausentes conservando campos y valores de la captura. */
export function ensureWeighbridgeControls():void {
    const section=document.getElementById('bascula');
    if(!section)return;
    const list=document.getElementById('wb-list');
    const inventory=list?.closest<HTMLElement>('.card')??section;
    const actions=inventory.querySelector<HTMLElement>('.actions')??inventory;
    if(!document.getElementById('wb-show-deleted')){
        const label=document.createElement('label');label.className='wb-checkbox wb-deleted-filter';
        const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.id='wb-show-deleted';checkbox.dataset.action='wbLoad';checkbox.dataset.event='change';
        label.append(checkbox,document.createTextNode('Mostrar entradas eliminadas'));actions.after(label);
    }
    if(!document.getElementById('wb-print-one')){
        const button=document.createElement('button');button.id='wb-print-one';button.type='button';button.className='secondary';button.dataset.action='wbPrintOne';button.textContent='PDF para imprimir';button.disabled=true;
        const excel=document.getElementById('wb-export-one');(excel?.parentElement??section).append(button);
    }
    for(const [action,label]of [['wbPrint','PDF del periodo para imprimir'],['wbShowArchives','Archivos guardados']]){
        if(section.querySelector(`[data-action="${action}"]`))continue;
        const button=document.createElement('button');button.type='button';button.className='secondary';button.dataset.action=action;button.textContent=label;actions.append(button);
    }
    let archive=document.getElementById('wb-archive-card');
    if(!archive){archive=document.createElement('div');archive.id='wb-archive-card';archive.className='card wb-archive';archive.innerHTML='<div class="card-head"><h2>Archivos guardados</h2></div>';section.append(archive);}
    if(!document.getElementById('wb-archive-date')){
        const filters=document.createElement('div');filters.className='row wb-filters';
        filters.innerHTML='<label>Fecha del archivo<input id="wb-archive-date" type="date" data-action="wbArchiveFilter" data-event="change"></label><div class="actions"><button type="button" class="secondary" data-action="wbArchiveFilter">Consultar archivos</button></div>';archive.append(filters);
    }
    if(!document.getElementById('wb-archives')){
        const scroll=document.createElement('div');scroll.className='scroll';scroll.innerHTML='<table><thead><tr><th>Fecha del archivo</th><th>Entradas desde / hasta</th><th>Unidades</th><th>Ubicación</th><th>Generado por</th><th>Generado el</th><th>Descargar</th></tr></thead><tbody id="wb-archives"></tbody></table>';archive.append(scroll);
    }
    if(!document.getElementById('wb-archive-prev')||!document.getElementById('wb-archive-next')||!document.getElementById('wb-archive-page')){
        for(const id of ['wb-archive-prev','wb-archive-next','wb-archive-page'])document.getElementById(id)?.remove();
        const pages=document.createElement('div');pages.className='actions wb-archive-pages';pages.innerHTML='<button type="button" id="wb-archive-prev" class="secondary" data-action="wbArchivePage" data-step="-1">Anterior</button><span id="wb-archive-page" role="status"></span><button type="button" id="wb-archive-next" class="secondary" data-action="wbArchivePage" data-step="1">Siguiente</button>';archive.append(pages);
    }
    if(!document.getElementById('wb-delete-dialog')){
        const dialog=document.createElement('dialog');dialog.id='wb-delete-dialog';dialog.className='spatial-dialog';dialog.setAttribute('aria-labelledby','wb-delete-title');
        dialog.innerHTML='<form data-action="wbConfirmDelete" data-event="submit"><h2 id="wb-delete-title">Eliminar entrada</h2><p id="wb-delete-description"></p><label>Motivo<textarea id="wb-delete-reason" minlength="3" maxlength="500" required></textarea></label><div class="actions"><button type="button" class="secondary" data-action="wbCancelDelete" autofocus>Cancelar</button><button type="submit" class="danger" id="wb-delete-confirm">Eliminar entrada</button></div></form>';section.append(dialog);
    }
}
