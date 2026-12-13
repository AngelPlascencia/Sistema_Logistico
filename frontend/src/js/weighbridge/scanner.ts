/** Local image gallery and modal review. Images never leave this browser. */
import { el } from "../ui/dom";
type Mode = "new" | "replace";
type Hooks = {
  allowed: () => boolean;
  begin: () => boolean;
  apply: (file: File) => Promise<void>;
  dirty: () => boolean;
  saving: () => boolean;
  discard: () => void;
};
type Picture = { id: string; file: File; url: string };
let hooks: Hooks,
  pictures: Picture[] = [],
  selected = "",
  mode: Mode = "new",
  loading = false,
  generation = 0,
  pendingReplace = false;
let footMarker: Comment | null = null;
let headerActionsMarker:Comment|null=null;
let formMarker: Comment | null = null,
  cargoMarker: Comment | null = null,
  cargoDetails: HTMLDetailsElement | null = null;
const picker = () => el<HTMLDialogElement>("wbScanPicker");
const review = () => el<HTMLDialogElement>("wbScanReview");
const discard = () => el<HTMLDialogElement>("wbScanDiscard");
export const isScanReviewOpen = () =>
  !!document.querySelector("#wbScanReview[open]") || document.body.dataset.entryActive==='true';
function error(message: string) {
  el("wb-scan-error").textContent = message;
  el("wb-scan-error").hidden = !message;
}
function render() {
  const query = el<HTMLInputElement>("wb-scan-search")
      .value.trim()
      .toLocaleLowerCase("es"),
    grid = el("wb-scan-gallery");
  const restoreFocus = grid.contains(document.activeElement);
  grid.replaceChildren();
  el("wb-scan-count").textContent = String(pictures.length);
  for (const picture of pictures.filter((p) =>
    p.file.name.toLocaleLowerCase("es").includes(query),
  )) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scan-picture";
    button.dataset.action = "scanChoose";
    button.dataset.picture = picture.id;
    button.setAttribute("aria-pressed", String(selected === picture.id));
    const image = document.createElement("img");
    image.src = picture.url;
    image.alt = "";
    image.loading = "lazy";
    const name = document.createElement("span");
    name.textContent = picture.file.name;
    button.title = picture.file.name;
    button.append(image, name);
    grid.append(button);
  }
  if (restoreFocus)
    grid
      .querySelector<HTMLButtonElement>(`[data-picture="${selected}"]`)
      ?.focus({ preventScroll: true });
  el("wb-scan-empty").hidden = !!grid.childElementCount;
  el("wb-scan-empty").textContent = pictures.length
    ? "No hay imágenes con ese nombre."
    : "Arrastra una imagen aquí o agrégala desde tu dispositivo.";
  el<HTMLButtonElement>("wb-scan-use").disabled = loading || !selected;
  el<HTMLButtonElement>("wb-scan-remove").disabled = loading || !selected;
  el("wb-scan-use").textContent = loading ? "Abriendo imagen…" : "Usar imagen";
}
export function initScanDialogs(callbacks: Hooks) {
  hooks = callbacks;
  const host = el("bascula");
  const first = document.createElement("dialog");
  first.id = "wbScanPicker";
  first.className = "scan-dialog scan-picker";
  first.setAttribute("aria-labelledby", "wb-scan-picker-title");
  first.innerHTML =
    '<header class="scan-heading"><h2 id="wb-scan-picker-title">Imágenes del ticket</h2><button type="button" class="icon-button" data-action="scanClosePicker" aria-label="Cerrar selector" title="Cerrar selector">×</button></header><div class="scan-picker-toolbar"><button type="button" class="secondary" data-action="scanAddDevice"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 6h7l2 2h9v12H3zM3 8V4h7l2 2h7v2"/></svg>Abrir imágenes del dispositivo</button><button type="button" class="secondary" data-action="scanCamera">Tomar foto</button><label class="scan-search-label"><span class="sr-only">Buscar imagen</span><input id="wb-scan-search" type="search" placeholder="Buscar imagen" data-action="scanSearch" data-event="input"></label></div><input id="wb-scan-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-action="scanFiles" data-event="change"><input id="wb-scan-camera" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden data-action="scanFiles" data-event="change"><div class="scan-location"><span>Imágenes disponibles</span><span id="wb-scan-count"></span></div><div id="wb-scan-drop" class="scan-drop"><div id="wb-scan-gallery" class="scan-gallery" role="group" aria-label="Imágenes disponibles"></div><p id="wb-scan-empty" class="scan-empty"></p></div><p id="wb-scan-error" class="scan-error" role="alert" hidden></p><footer class="scan-footer"><button type="button" class="text-button" id="wb-scan-remove" data-action="scanRemove">Quitar imagen</button><button type="button" class="secondary" data-action="scanClosePicker">Cancelar</button><button type="button" class="primary" id="wb-scan-use" data-action="scanUse">Usar imagen</button></footer>';
  const second = document.createElement("dialog");
  second.id = "wbScanReview";
  second.className = "scan-dialog scan-review";
  second.setAttribute("aria-labelledby", "wb-scan-review-title");
  second.innerHTML =
    '<header class="scan-heading"><h2 id="wb-scan-review-title">Revisar ticket de báscula</h2><div class="actions"><button type="button" class="icon-button" data-action="scanCloseReview" aria-label="Cerrar captura" title="Cerrar captura">×</button></div></header><div id="wb-scan-review-body" class="scan-review-body"></div><div id="wb-scan-review-actions" class="scan-review-actions"></div>';
  const third = document.createElement("dialog");
  third.id = "wbScanDiscard";
  third.className = "scan-dialog scan-discard";
  third.setAttribute("aria-labelledby", "wb-scan-discard-title");
  third.innerHTML =
    '<h2 id="wb-scan-discard-title">Cerrar captura</h2><p>Hay cambios sin guardar.</p><div class="actions"><button type="button" class="primary" data-action="scanKeepEditing" autofocus>Seguir editando</button><button type="button" class="secondary" data-action="scanDiscard">Cerrar sin guardar</button></div>';
  const camera = document.createElement("dialog");
  camera.id = "wbScanCamera";
  camera.className = "scan-dialog scan-camera";
  camera.setAttribute("aria-labelledby", "wb-camera-title");
  camera.innerHTML =
    '<header class="scan-heading"><h2 id="wb-camera-title">Escanear ticket</h2><button type="button" class="icon-button" data-action="scanCloseCamera" aria-label="Cerrar cámara">×</button></header><video id="wb-camera-video" autoplay playsinline muted></video><p id="wb-camera-status" role="status"></p><footer class="scan-footer"><button type="button" class="secondary" data-action="scanCameraGallery">Elegir imagen</button><button type="button" class="secondary" data-action="scanSwitchCamera">Cambiar cámara</button><button id="wb-camera-capture" type="button" class="primary" data-action="scanCaptureCamera" disabled>Tomar foto</button></footer>';
  host.append(first, second, third, camera);
  camera.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeScanCamera();
  });
  camera.addEventListener("close", () => {
    if (!camera.open) stopCamera();
  });
  document.addEventListener("visibilitychange", () => {
    if (!camera.open) return;
    if (document.hidden) {
      stopCamera();
      el<HTMLButtonElement>("wb-camera-capture").disabled = true;
    } else if (!cameraStream) void openScanCamera(mode);
  });
  third.addEventListener("cancel", (event) => {
    event.preventDefault();
    keepScanEditing();
  });
  first.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeScanPicker();
  });
  second.addEventListener("cancel", (event) => {
    event.preventDefault();
    requestCloseReview();
  });
  const drop = el("wb-scan-drop");
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("dragging");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("dragging"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("dragging");
    addScanFiles(event.dataTransfer?.files ?? null);
  });
  el("wb-form").addEventListener(
    "invalid",
    (event) => {
      if (!(event.target instanceof HTMLElement) || !second.open) return;
      let details = event.target.closest("details");
      while (details) {
        details.open = true;
        details = details.parentElement?.closest("details") ?? null;
      }
    },
    true,
  );
}
export function openScanPicker(next: Mode) {
  if (!hooks?.allowed() || loading) return;
  mode = next;
  error("");
  el<HTMLInputElement>("wb-scan-search").value = "";
  render();
  if (!picker().open) picker().showModal();
}
export function closeScanPicker() {
  if (!loading) picker().close();
}
export function scanDevice(camera = false) {
  if (loading) return;
  const input = el<HTMLInputElement>(
    camera ? "wb-scan-camera" : "wb-scan-files",
  );
  input.value = "";
  input.click();
}
export function addScanFiles(files: FileList | File[] | null) {
  if (loading || !files) return;
  error("");
  el<HTMLInputElement>("wb-scan-search").value = "";
  let rejected = 0;
  for (const file of Array.from(files)) {
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 15 * 1024 * 1024
    ) {
      rejected++;
      continue;
    }
    if (
      pictures.some(
        (p) =>
          p.file.name === file.name &&
          p.file.size === file.size &&
          p.file.lastModified === file.lastModified,
      )
    )
      continue;
    if (pictures.length >= 12) {
      error(
        "Puedes mantener hasta 12 imágenes. Quita alguna para agregar otra.",
      );
      break;
    }
    const picture = {
      id: crypto.randomUUID(),
      file,
      url: URL.createObjectURL(file),
    };
    pictures.push(picture);
    selected = picture.id;
  }
  if (rejected) error("Usa imágenes JPG, PNG o WebP de hasta 15 MB cada una.");
  render();
}
export function chooseScanPicture(id: string) {
  if (!loading && pictures.some((p) => p.id === id)) {
    selected = id;
    error("");
    render();
  }
}
export function filterScanPictures() {
  const query = el<HTMLInputElement>("wb-scan-search")
    .value.trim()
    .toLocaleLowerCase("es");
  if (
    !pictures
      .find((p) => p.id === selected)
      ?.file.name.toLocaleLowerCase("es")
      .includes(query)
  )
    selected = "";
  render();
}
export function removeScanPicture() {
  if (loading) return;
  const picture = pictures.find((p) => p.id === selected);
  if (picture) URL.revokeObjectURL(picture.url);
  pictures = pictures.filter((p) => p.id !== selected);
  selected = pictures[0]?.id ?? "";
  error("");
  render();
}
export async function useScanPicture(approved = false) {
  const picture = pictures.find((p) => p.id === selected);
  if (!picture || loading || !hooks.allowed()) return;
  const run = generation;
  loading = true;
  error("");
  render();
  try {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(picture.file);
    } catch {
      throw new Error("No se pudo leer esta imagen. Selecciona otra foto.");
    }
    const tooLarge = bitmap.width * bitmap.height > 60000000;
    bitmap.close();
    if (tooLarge)
      throw new Error(
        "La imagen supera 60 megapíxeles. Usa una de menor resolución.",
      );
    if (run !== generation || !hooks.allowed()) return;
    if (mode === "new" && hooks.dirty() && !approved) {
      pendingReplace = true;
      el("wb-scan-discard-title").textContent = "Reemplazar captura";
      discard().querySelector<HTMLElement>(
        '[data-action="scanDiscard"]',
      )!.textContent = "Descartar y abrir imagen";
      discard().showModal();
      return;
    }
    if (mode === "new" && !hooks.begin()) return;
    await hooks.apply(picture.file);
    if (run !== generation || !hooks.allowed()) return;
    picker().close();
    openScanReview();
  } catch (e) {
    if (run === generation)
      error(e instanceof Error ? e.message : "No se pudo abrir la imagen.");
  } finally {
    if (run === generation) {
      loading = false;
      render();
    }
  }
}
let inlineReview:(()=>void)|null=null;
export function configureInlineReview(open:()=>void){closeScanReview();inlineReview=open;}
function openScanReview() {
  if(inlineReview){inlineReview();return;}
  if (!review().open) {
    const form = el("wb-form");
    formMarker = document.createComment("unit capture position");
    form.before(formMarker);
    el("wb-scan-review-body").append(form);
    form.hidden = false;
    const cargo = form.querySelector<HTMLElement>(".wb-cargo-section")!;
    cargoMarker = document.createComment("cargo position");
    cargo.before(cargoMarker);
    cargoDetails = document.createElement("details");
    cargoDetails.className = "scan-cargo";
    cargoDetails.open = !el<HTMLInputElement>("wb-photo").files?.length;
    cargoDetails.innerHTML = "<summary>Mercancía de la unidad</summary>";
    cargoDetails.append(cargo);
    cargoMarker.after(cargoDetails);
    const foot = form.querySelector<HTMLElement>(".form-foot")!;
    footMarker = document.createComment("capture actions position");
    foot.before(footMarker);
    el("wb-scan-review-actions").append(foot);
    el("wb-save").setAttribute("form", "wb-form");
    const headerActions=form.querySelector<HTMLElement>('.card-head .actions')!;
    headerActionsMarker=document.createComment('unit document actions position');
    headerActions.before(headerActionsMarker);
    review().querySelector('.scan-heading .actions')!.prepend(headerActions);
    review().showModal();
  }
  el('wb-scan-review-title').textContent=[el('wb-heading').textContent,el('wb-revision').textContent].filter(Boolean).join(' · ');
  el("wb-folio_bascula").focus({ preventScroll: true });
}
export function closeScanReview() {
  const dialog = document.getElementById(
    "wbScanReview",
  ) as HTMLDialogElement | null;
  if (!dialog) return;
  (
    document.getElementById("wbScanDiscard") as HTMLDialogElement | null
  )?.close();
  dialog.close();
  if(headerActionsMarker){headerActionsMarker.replaceWith(review().querySelector<HTMLElement>('.scan-heading .actions > .actions')!);headerActionsMarker=null;}
  if (cargoMarker) {
    const cargo = cargoDetails!.querySelector(".wb-cargo-section")!;
    cargoMarker.replaceWith(cargo);
    cargoDetails!.remove();
    cargoMarker = null;
    cargoDetails = null;
  }
  if (footMarker) {
    footMarker.replaceWith(
      el("wb-scan-review-actions").querySelector(".form-foot")!,
    );
    footMarker = null;
    el("wb-save").removeAttribute("form");
  }
  if (formMarker) {
    formMarker.replaceWith(el("wb-form"));
    formMarker = null;
  }
}
export function requestCloseReview() {
  if (hooks.saving()) return;
  if (hooks.dirty()) {
    pendingReplace = false;
    el("wb-scan-discard-title").textContent = "Cerrar captura";
    discard().querySelector<HTMLElement>(
      '[data-action="scanDiscard"]',
    )!.textContent = "Cerrar sin guardar";
    if (!discard().open) discard().showModal();
  } else {
    closeScanReview();
    hooks.discard();
  }
}
export function keepScanEditing() {
  pendingReplace = false;
  discard().close();
}
export function discardScanReview() {
  if (hooks.saving()) return;
  if (pendingReplace) {
    pendingReplace = false;
    discard().close();
    return useScanPicture(true);
  }
  closeScanReview();
  hooks.discard();
}
export function clearScanner() {
  generation++;
  if (document.getElementById("wbScanCamera")) closeScanCamera();
  loading = false;
  pendingReplace = false;
  closeScanReview();
  (
    document.getElementById("wbScanPicker") as HTMLDialogElement | null
  )?.close();
  for (const picture of pictures) URL.revokeObjectURL(picture.url);
  pictures = [];
  selected = "";
  if (document.getElementById("wb-scan-gallery")) {
    el("wb-scan-gallery").replaceChildren();
    for (const id of ["wb-scan-files", "wb-scan-camera"])
      el<HTMLInputElement>(id).value = "";
  }
}

let cameraStream: MediaStream | null = null,
  cameraFacing = "environment",
  cameraRun = 0;
function stopCamera() {
  cameraRun++;
  for (const track of cameraStream?.getTracks() ?? []) track.stop();
  cameraStream = null;
  const video = document.getElementById(
    "wb-camera-video",
  ) as HTMLVideoElement | null;
  if (video) video.srcObject = null;
}
export async function openScanCamera(next: Mode = mode) {
  if (!hooks?.allowed() || loading) return;
  mode = next;
  const dialog = el<HTMLDialogElement>("wbScanCamera");
  if (!dialog.open) dialog.showModal();
  el("wb-camera-status").textContent = "Activando cámara…";
  el<HTMLButtonElement>("wb-camera-capture").disabled = true;
  stopCamera();
  const run = cameraRun;
  if (!navigator.mediaDevices?.getUserMedia) {
    el("wb-camera-status").textContent =
      "La cámara necesita HTTPS y un navegador compatible. Puedes elegir una imagen.";
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: cameraFacing },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    if (run !== cameraRun || !dialog.open || !hooks.allowed()) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    cameraStream = stream;
    const video = el<HTMLVideoElement>("wb-camera-video");
    video.srcObject = stream;
    await video.play();
    if (run === cameraRun) {
      el("wb-camera-status").textContent = "";
      el<HTMLButtonElement>("wb-camera-capture").disabled = false;
    }
  } catch (error) {
    if (run !== cameraRun) return;
    stopCamera();
    el("wb-camera-status").textContent =
      error instanceof DOMException && error.name === "NotAllowedError"
        ? "Permite usar la cámara en el navegador o elige una imagen."
        : "No se pudo activar la cámara. Puedes elegir una imagen.";
  }
}
export function closeScanCamera() {
  stopCamera();
  el<HTMLDialogElement>("wbScanCamera").close();
}
export function cameraGallery() {
  closeScanCamera();
  openScanPicker(mode);
}
export function switchScanCamera() {
  cameraFacing = cameraFacing === "environment" ? "user" : "environment";
  return openScanCamera(mode);
}
export async function captureScanCamera() {
  const video = el<HTMLVideoElement>("wb-camera-video");
  if (!cameraStream || !video.videoWidth || !video.videoHeight) return;
  const run = cameraRun;
  const canvas = document.createElement("canvas"),
    scale = Math.min(1, 4096 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.95),
  );
  if (!blob || run !== cameraRun) return;
  const photo = new File([blob], "ticket-" + Date.now() + ".jpg", {
    type: "image/jpeg",
  });
  closeScanCamera();
  openScanPicker(mode);
  addScanFiles([photo]);
  await useScanPicture();
}

export function resumeScanReview() {
  if (hooks) openScanReview();
}
