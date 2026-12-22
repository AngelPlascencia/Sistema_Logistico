import { el } from "../ui/dom";
import { req, serverAvailable, setServerAvailable } from "../api/client";
import { updateManifestButton } from "./reports";
export function renderConnection() {
  const available = serverAvailable();
  document
    .querySelectorAll<HTMLFormElement>(
      '#wb-form,form[data-action="submitOperation"]',
    )
    .forEach((form) => (form.noValidate = form.dataset.stepValidation==='true'||!available));
  el("offlineBanner").classList.toggle("hidden", available);
  el("loginOffline").classList.toggle("hidden", available);
  document
    .querySelectorAll<HTMLButtonElement>("[data-write]")
    .forEach((button) => {
      button.disabled =
        (!available &&
          !button.hasAttribute("data-queueable") &&
          !button.hasAttribute("data-offline-capture")) ||
        button.dataset.busy === "true";
    });
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '#wb-save,#sp-save,form[data-action="submitOperation"] button[type="submit"]',
  )) {
    button.dataset.onlineLabel ??= button.textContent?.trim() ?? "Guardar";
    const label = available ? button.dataset.onlineLabel : "Guardar borrador";
    const span = button.querySelector<HTMLElement>(".action-label");
    if (span) span.textContent = label;
    else {
      const text = [...button.childNodes].find(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
      );
      if (text) text.textContent = label;
    }
    button.title = label;
  }
  el("health").textContent = available
    ? "En línea"
    : "Sin conexión";
  el("health").classList.toggle("online", available);
  el("health").classList.toggle("offline", !available);
  updateManifestButton();
}
let checking: Promise<boolean> | null = null;
export function health(): Promise<boolean> {
  if (checking) return checking;
  checking = (async () => {
    try {
      const result = await req<{status:string}>("/health");
      const available = result.status === "ok";
      setServerAvailable(available);
      return available;
    } catch {
      setServerAvailable(false);
      return false;
    } finally {
      checking = null;
      renderConnection();
    }
  })();
  return checking;
}
export async function checkConnection() {
  const button = el<HTMLButtonElement>("offline-check");
  const status = el("offline-connection-status");
  if (button.disabled) return;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  status.textContent = "Comprobando conexión con la PC…";
  try {
    const available = await health();
    status.textContent = available
      ? "Conexión con la PC disponible. La API responde correctamente."
      : "No se pudo conectar con la PC. Verifica que el sistema esté iniciado y vuelve a comprobar. Tus borradores se conservan.";
  } finally {
    button.disabled = false;
    button.removeAttribute("aria-busy");
  }
}
export function updateConnection() {
  renderConnection();
  void health();
}
