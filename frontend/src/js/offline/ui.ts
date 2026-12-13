import {navigationIcon} from '../ui/navigation-icons';
import { el } from "../ui/dom";
import { toast } from "../ui/toast";
import { offlineOwner } from "../api/client";
import { listLocal } from "./store";
import { renderDrafts, flushDrafts } from "./drafts";
let preparing = false,
  ready = false;
export function initOfflineUI() {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary offline-tools";
  button.dataset.action = "openOfflineTools";
  button.append(navigationIcon('offline'));
  const label=document.createElement('span');label.dataset.offlineLabel='';button.append(label);
  const short=document.createElement('span');short.className='nav-short-label';short.textContent='Borradores';short.setAttribute('aria-hidden','true');button.append(short);
  offlineLabel(button,"Sin conexión y borradores");
  document.querySelector(".sidebar")!.append(button);
  const dialog = document.createElement("dialog");
  dialog.id = "offlineDialog";
  dialog.className = "spatial-dialog offline-dialog";
  dialog.setAttribute("aria-labelledby", "offline-title");
  dialog.innerHTML =
    '<div class="offline-heading"><h2 id="offline-title">Sin conexión y borradores</h2><button type="button" class="icon-button" data-action="closeOfflineTools" aria-label="Cerrar">×</button></div><p>Sin Internet puedes seguir conectado a la PC. Si pierdes también esa conexión, las capturas quedan como borradores en este dispositivo.</p><div class="actions"><button id="offline-prepare" type="button" class="secondary" data-action="prepareOffline">Preparar uso sin conexión</button><button type="button" class="secondary" id="offline-check" data-action="reconnectServer">Comprobar conexión</button></div><p id="offline-ready-status" role="status"></p><p id="offline-connection-status" role="status"></p><h3>Borradores</h3><p class="field-hint">Continúa una captura y confirma su guardado al reconectar. Los borradores no alteran inventario.</p><div id="offline-drafts"></div>';
  document.body.append(dialog);
  const confirm = document.createElement("dialog");
  confirm.id = "deleteDraftDialog";
  confirm.className = "spatial-dialog";
  confirm.innerHTML =
    '<h2>Eliminar borrador local</h2><p>Se eliminará esta copia pendiente del dispositivo.</p><div class="actions"><button type="button" class="primary" data-action="cancelDeleteLocalDraft" autofocus>Conservar</button><button type="button" class="secondary" data-action="confirmDeleteLocalDraft">Eliminar</button></div>';
  document.body.append(confirm);
}
export async function openOfflineTools() {
  await flushDrafts();
  if(document.body.dataset.composed==='true'&&document.body.dataset.offlineView!=='true')return;
  const dialog = el<HTMLDialogElement>("offlineDialog");
  if (!dialog.open) {if(document.body.dataset.composed==='true')dialog.show();else dialog.showModal();}
  await renderDrafts();
}
export async function prepareOffline(quiet = false) {
  const status = el("offline-ready-status");
  if (ready) {
    status.textContent = "Este dispositivo ya tiene la interfaz y el OCR preparados para uso sin conexión.";
    return;
  }
  if (preparing) return;
  if (!("serviceWorker" in navigator) || !isSecureContext) {
    status.textContent = "Abre la PWA desde localhost en esta PC o mediante HTTPS para preparar el uso sin conexión.";
    if (!quiet) toast(status.textContent, "error");
    return;
  }
  preparing = true;
  const button = el<HTMLButtonElement>("offline-prepare");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  status.textContent = "Preparando uso sin conexión: activando la interfaz…";
  try {
    const registration = await new Promise<ServiceWorkerRegistration>(
      (resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("No se pudo activar el servicio sin conexión. Recarga la PWA y vuelve a intentarlo.")), 12000);
        navigator.serviceWorker.ready.then((value) => {
          clearTimeout(timer);
          resolve(value);
        });
      },
    );
    const worker = registration.active;
    if (!worker) throw new Error("El servicio sin conexión aún no está activo. Recarga la PWA y vuelve a intentarlo.");
    await new Promise<void>((resolve, reject) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error());
      }, 180000);
      channel.port1.onmessage = (event) => {
        const data = event.data;
        if (data.error) {
          clearTimeout(timer);
          channel.port1.close();
          reject(new Error());
        } else if (data.ready) {
          clearTimeout(timer);
          channel.port1.close();
          resolve();
        } else
          el("offline-ready-status").textContent =
            `Preparando archivos ${data.done} de ${data.total}…`;
      };
      try { worker.postMessage({ type: "PREPARE_OFFLINE" }, [channel.port2]); }
      catch (error) { clearTimeout(timer); channel.port1.close(); reject(error); }
    });
    ready = true;
    el("offline-ready-status").textContent =
      "Interfaz y OCR preparados para este dispositivo.";
    void navigator.storage?.persist?.();
  } catch (error) {
    status.textContent = error instanceof Error && error.message
      ? error.message
      : "No se completó la preparación. Conecta con la PC y vuelve a intentarlo.";
    if (!quiet) toast("No se completó la preparación sin conexión.", "error");
  } finally {
    preparing = false;
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}

function offlineLabel(button:HTMLElement,text:string){
 const label=button.querySelector<HTMLElement>('[data-offline-label]');if(label)label.textContent=text;else button.textContent=text;
 button.title=text;button.setAttribute('aria-label',text);
}
export async function updateDraftCount() {
  const owner = offlineOwner(),
    button = document.querySelector<HTMLElement>(".offline-tools");
  if (!button) return;
  const count = owner
    ? (await listLocal(owner, "draft").catch(() => [])).length
    : 0;
  if (owner !== offlineOwner()) return;
  offlineLabel(button,count ? "Borradores ("+count+") y uso sin conexión" : "Sin conexión y borradores");
}

export function clearOfflineUI() {
  for (const id of ["offlineDialog", "deleteDraftDialog"]) {
    const dialog = document.getElementById(id) as HTMLDialogElement | null;
    dialog?.close();
    if (dialog) delete dialog.dataset.draft;
  }
  const host = document.getElementById("offline-drafts");
  host?.replaceChildren();
  const button = document.querySelector<HTMLElement>(".offline-tools");
  if (button) offlineLabel(button,"Sin conexión y borradores");
}
