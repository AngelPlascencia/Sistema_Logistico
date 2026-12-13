/** Shared across profiles; permissions remain in the controllers and API. */
const paths={
 plus:'M12 5v14M5 12h14',
 open:'M14 3h7v7m0-7L10 14M10 3H4a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-6',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
 refresh:'M20 7V3m0 4h-4M4 17v4m0-4h4M5 8a8 8 0 0 1 13-3l2 2M4 17l2 2a8 8 0 0 0 13-3',
 close:'m6 6 12 12M6 18 18 6',back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',
 rotate:'M4 9V3m0 6h6M4 9a8 8 0 1 1 0 6',undo:'m8 3-5 5 5 5M3 8h10a7 7 0 0 1 0 14',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',edit:'m16 3 5 5-12 12-6 1 1-6Z',
 fit:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',
 truck:'M2 7h12v10H2ZM14 10h4l4 4v3h-3M14 17h1M6 17h5M6 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0M19 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
 productAdd:'M3 7l7-4 7 4-7 4ZM3 7v10l7 4 5-2M10 11v10M17 7v5M20 15v6m-3-3h6',
 movements:'M4 6h16m-4-4 4 4-4 4M20 18H4m4-4-4 4 4 4',
 save:'M5 3h12l4 4v14H3V3h2Zm2 0v6h10V3M7 21v-8h10v8',
 search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
 document:'M14 2H4v20h16V8Zm0 0v6h6M8 12h8M8 16h8',
 upload:'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5',
 check:'m5 12 4 4L19 6',
 scan:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M2 12h20M8 8h8M8 16h8',
 calculate:'M5 2h14v20H5ZM8 6h8M8 11h1m6 0h1M8 15h1m6 0h1M8 19h1m6 0h1',
 lock:'M5 10h14v12H5Zm3 0V6a4 4 0 0 1 8 0v4M12 15v3',
 palette:'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h5a4 4 0 0 0 4-4c0-3-4-6-9-6ZM7 9h.01M10 6h.01M15 7h.01M6 14h.01',
 scale:'M4 3h16v18H4zM7 6h10v6H7zM9 15h6m-3-8 2 3M8 18h8',
 product:'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
 warehouse:'M3 21V9l9-6 9 6v12M7 21V11h10v10M7 15h10M7 18h10',
 ship:'M3 15l9-4 9 4-3 5H6zM7 13V6h10v7M10 6V3h4v3M2 22c2-2 3-2 5 0 2-2 3-2 5 0 2-2 3-2 5 0 2-2 3-2 5 0',
 units:'M3 4h12v16H3zM7 8h4M7 12h4M18 7h3v14H8m10-10h3m-3 4h3',
 report:'M14 3H4v18h16V9zM14 3v6h6M8 17v-3m4 3v-5m4 5v-2',
 archive:'M3 4h18v5H3zM5 9v12h14V9M10 13h4',
 history:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
 excel:'M4 3h12l4 4v14H4zM16 3v4h4M7 10l5 7m0-7-5 7M15 11h2m-2 4h2',
 pdf:'M14 3H4v18h16V9zM14 3v6h6M7 16c5-1 6-5 5-5-1 0 0 6 5 6M8 18l2-4',
 print:'M7 8V3h10v5M7 17H3V9h18v8h-4M7 14h10v7H7zM17 11h1',
 settings:'M3 6h18M3 12h18M3 18h18M7 4v4m10 2v4m-8 2v4',
 users:'M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0M5 21v-3a7 7 0 0 1 14 0v3M18 4a3 3 0 0 1 0 6M20 14c2 1 2 3 2 5M6 4a3 3 0 0 0 0 6M4 14c-2 1-2 3-2 5',
 userAdd:'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 21v-2a7 7 0 0 1 13-3M19 12v8m-4-4h8',
 catalog:'M3 4h5v5H3zM12 5h9m-9 3h6M3 15h5v5H3zM12 16h9m-9 3h6',
 brush:'M14 4l6 6m-12 6L20 4l2 2-12 12M10 18c-1 4-4 4-8 3 3-1 1-4 4-5 2-1 4 0 4 2',
 eraser:'M3 14l11-11 8 8-10 10H8zM7 10l8 8M12 21h10',
 rectangle:'M3 3h4v4H3zM17 3h4v4h-4zM3 17h4v4H3zM17 17h4v4h-4zM7 5h10M5 7v10m14-10v10M7 19h10',
 move:'M12 2v20M2 12h20M8 6l4-4 4 4m-8 12 4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4',
 chart:'M3 3v18h18M7 17v-6h3v6m3 0V7h3v10m3 0V4h2',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 ruler:'M3 16L16 3l5 5L8 21zM13 6l2 2m-5 1 2 2m-5 1 2 2m-5 1 2 2',
 offline:'M6 15a4 4 0 0 1 0-8 6 6 0 0 1 11-1 4 4 0 0 1 1 9M12 10v11m-3-3 3 3 3-3',
 connect:'M8 4h8v7a4 4 0 0 1-8 0zM10 1v3m4-3v3m-2 11v7m5-13h5m-3-3 3 3-3 3',
 analyze:'M13 3H3v18h7M13 3v6h6l-6-6M7 12h3m-3 4h2M20 16a4 4 0 1 1-8 0 4 4 0 0 1 8 0m-1 3 3 3',
 link:'M10 14l4-4M8 16l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m4 2 1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0',
 camera:'M3 6h4l2-3h6l2 3h4v15H3zM17 13a5 5 0 1 1-10 0 5 5 0 0 1 10 0',

} as const;
export type ActionIcon=keyof typeof paths;
// Named actions keep their label; compact row/editor controls keep their existing layout.
const labeledActions:Record<string,ActionIcon>={
 wbNew:'truck',submitOperation:'check',showMovements:'movements',newProduct:'productAdd',newWarehouse:'warehouse',newOperation:'ship',createUser:'userAdd',
 editProduct:'save',editWarehouse:'save',editOperation:'save',updateUser:'save',deleteOperation:'lock',
 editPalletDimensions:'edit',openReport:'document',openManifest:'document',
 wbCreateProduct:'productAdd',wbAddLine:'productAdd','retry-queue':'refresh',scanAddDevice:'plus',scanCamera:'camera',wbScanUnit:'scan',wbChoosePhoto:'scan',wbPhoto:'scan',wbApplyOcr:'check',wbCalculate:'calculate',wbSave:'save',wbConfirmReceipt:'check',
 wbSaveDefaults:'save',wbClearDefaults:'undo',wbExport:'document',wbWarehouseReport:'document',
 wbReceipts:'search',wbUseReceipts:'check',
 spSave:'save',spNewProduct:'productAdd',spReceiveUnit:'truck',spMove:'edit',spExportPlan:'download',spImportOpen:'upload',
 exportBackup:'download',chooseBackup:'upload',restoreBackup:'upload',saveAppearance:'save',resetAppearance:'palette',
 analyzeScaleImport:'analyze',confirmScaleImport:'check',analyzeExcel:'analyze',confirmExcelImport:'check',resolveExcelProduct:'check',
 restoreMovement:'refresh',saveReceptionProduct:'productAdd',prepareOffline:'offline',reconnectServer:'connect',
 confirmMovementDelete:'trash',wbConfirmDelete:'trash',chooseScaleImport:'excel',chooseExcel:'excel',
 spGeometry:'ruler',spPack:'layers',spObject:'product',spFillZone:'rectangle',spEraseZone:'eraser',spApplySelection:'edit',
 scaleImportEdit:'edit',applyScaleImportEdit:'check',confirmDeleteLocalDraft:'trash',
 scanCaptureCamera:'camera',scanSwitchCamera:'refresh',scanCameraGallery:'document',scanUse:'check',

};
const actions:Record<string,ActionIcon>={wbAddLine:'plus',wbPick:'open',wbDelete:'trash',wbArchiveDelete:'trash',wbRemoveLine:'trash',spRemove:'trash',deleteOperation:'trash',
 wbLoad:'refresh',loadMovs:'refresh',loadInventory:'refresh',spReload:'refresh',wbArchiveFilter:'refresh',
 closeMovements:'close',spDeselect:'close',wbRotate:'rotate',spRotate:'rotate',spUndo:'undo',wbResetCrop:'fit',
 wbExportOne:'open',wbPrintOne:'open',spSelectSource:'open'};
const routeIcons:Record<string,ActionIcon>={
 '/operacion/nueva':'truck','/operacion/carga':'ship','/operacion/unidades':'units',
 '/sistema/movimientos':'movements','/sistema/catalogos':'catalog','/sistema/usuarios':'users','/sistema/importaciones':'upload','/sistema/sistema':'settings',
};
function routeIcon(route:string){
 const [pathname,query]=route.split('?');
 if(pathname==='/sistema/catalogos'&&query){const kind=new URLSearchParams(query).get('tipo');return ({productos:'product',bodegas:'warehouse',operaciones:'ship'} as Record<string,ActionIcon>)[kind??'']??'catalog';}
 return routeIcons[pathname];
}
export function setButtonIcon(button:HTMLButtonElement,kind:ActionIcon){
 button.classList.add('action-with-label');
 let label=button.querySelector<HTMLElement>('.action-label');
 if(!label){label=document.createElement('span');label.className='action-label';for(const child of [...button.childNodes])if(!(child instanceof SVGElement))label.append(child);button.append(label);}
 if(button.dataset.renderedIcon!==kind||!button.querySelector('svg')){
  for(const old of button.querySelectorAll(':scope > svg'))old.remove();
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [key,value]of Object.entries({class:'action-icon',viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))icon.setAttribute(key,value);
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',paths[kind]);icon.append(path);button.prepend(icon);button.dataset.renderedIcon=kind;
 }
 button.title=button.textContent?.trim()||button.getAttribute('aria-label')||'Acción';
}
export function actionIcons(root:ParentNode=document){
 for(const button of root.querySelectorAll<HTMLButtonElement>('button[data-action],button[data-void],button[type="submit"],button[data-route],button[data-icon],button[data-doc-action]')){
  if(button.closest('.main-nav')||button.classList.contains('offline-tools'))continue;
  const namedAction=button.dataset.action??(button.type==='submit'?button.closest('form')?.dataset.action:'')??'';
  const explicit=button.dataset.icon&&Object.hasOwn(paths,button.dataset.icon)?button.dataset.icon as ActionIcon:undefined;
  const docIcon=({xlsx:'excel',pdf:'pdf',print:'print',prev:'back',next:'next'} as Record<string,ActionIcon>)[button.dataset.docAction??''];
  const toolIcon=namedAction==='spTool'?({brush:'brush',eraser:'eraser',rectangle:'rectangle',move:'move',pallets:'product',objects:'layers'} as Record<string,ActionIcon>)[button.dataset.tool??'']:undefined;
  const operationIcon=namedAction==='submitOperation'?(button.closest('form')?.dataset.mode==='carga'?'ship':'truck'):undefined;
  const labeledKind=explicit??docIcon??toolIcon??operationIcon??labeledActions[namedAction]??(button.dataset.route?routeIcon(button.dataset.route):undefined)??(['setProductActive','setWarehouseActive','setUserActive'].includes(namedAction)?button.dataset.active==='true'?'check':'lock':undefined);
  if(labeledKind){setButtonIcon(button,labeledKind);continue;}
  const action=button.dataset.action??'',kind=actions[action]??(button.hasAttribute('data-void')?'trash':action==='wbView'&&button.closest('#wb-form')&&button.dataset.view==='query'?'back':action==='wbArchiveDownload'?'open':action==='wbArchivePage'?Number(button.dataset.step)<0?'back':'next':action==='spZoom'&&button.dataset.factor==='0'?'fit':undefined);
  if(!kind||button.dataset.iconified)continue;
  const label=button.textContent?.trim()||button.getAttribute('aria-label')||'Acción';
  button.title=label;button.setAttribute('aria-label',label);button.classList.add('icon-action');button.dataset.iconified='true';
  button.innerHTML=`<svg ${action==='wbRotate'&&button.dataset.direction==='90'?'style="transform:scaleX(-1)"':''} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[kind]}"/></svg>`;
 }
}
