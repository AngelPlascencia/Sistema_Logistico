import { offlineOwner, apiEvents } from "../api/client";
import { state, canOperate } from "../state";
import { putLocal, deleteLocal, listLocal, getLocal } from "./store";
import { el } from "../ui/dom";
import { toast } from "../ui/toast";
type Snapshot = { id: string; value: unknown; title: string };
type Driver = {
  snapshot: () => Snapshot | null;
  restore: (value: unknown) => Promise<void> | void;
};
const drivers = new Map<string, Driver>(),
  pending = new Map<
    string,
    {
      owner: string;
      kind: string;
      snapshot: Snapshot;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
export function registerDraft(kind: string, driver: Driver) {
  drivers.set(kind, driver);
}
function name(kind: string, id: string) {
  return kind + ":" + id;
}
async function persist(owner: string, kind: string, snapshot: Snapshot) {
  await putLocal(owner, "draft", name(kind, snapshot.id), {
    kind,
    title: snapshot.title,
    data: snapshot.value,
  });
  apiEvents.dispatchEvent(new Event("drafts-changed"));
}
export function scheduleDraft(kind: string) {
  const owner = offlineOwner(),
    driver = drivers.get(kind);
  if (!owner || !canOperate() || !driver) return;
  const snapshot = driver.snapshot();
  if (!snapshot) return;
  const k = owner + "|" + name(kind, snapshot.id),
    old = pending.get(k);
  if (old) clearTimeout(old.timer);
  const timer = setTimeout(() => {
    pending.delete(k);
    void persist(owner, kind, snapshot).catch(() =>
      toast(
        "No se pudo guardar el borrador en este dispositivo. Revisa el espacio disponible.",
        "error",
      ),
    );
  }, 400);
  pending.set(k, { owner, kind, snapshot, timer });
}
export async function saveDraft(kind: string) {
  const owner = offlineOwner(),
    snapshot = drivers.get(kind)?.snapshot();
  if (!owner || !snapshot || !canOperate()) return;
  const k = owner + "|" + name(kind, snapshot.id),
    old = pending.get(k);
  if (old) {
    clearTimeout(old.timer);
    pending.delete(k);
  }
  await persist(owner, kind, snapshot);
  toast(
    "Borrador guardado en este dispositivo. Aún no está confirmado en el servidor.",
  );
}
export async function finishDraft(kind: string, id: string) {
  const owner = offlineOwner();
  if (!owner) return;
  const k = owner + "|" + name(kind, id),
    old = pending.get(k);
  if (old) {
    clearTimeout(old.timer);
    pending.delete(k);
  }
  await deleteLocal(owner, "draft", name(kind, id)).catch(() =>
    toast(
      "El servidor confirmó la operación, pero no se pudo retirar su copia local.",
      "error",
    ),
  );
  apiEvents.dispatchEvent(new Event("drafts-changed"));
}
export async function flushDrafts() {
  const entries = [...pending.values()];
  pending.clear();
  for (const item of entries) {
    clearTimeout(item.timer);
    await persist(item.owner, item.kind, item.snapshot);
  }
}
export async function renderDrafts() {
  const owner = offlineOwner(),
    host = el("offline-drafts");
  host.replaceChildren();
  if (!owner || !state.currentUser) return;
  for (const row of await listLocal(owner, "draft")) {
    if (owner !== offlineOwner()) return;
    const value = row.value as { kind: string; title: string };
    const item = document.createElement("div");
    item.className = "local-draft";
    const text = document.createElement("span");
    text.textContent =
      value.title + " · " + new Date(row.updated).toLocaleString("es-MX");
    item.append(text);
    for (const [action, label] of [
      ["restoreLocalDraft", "Continuar"],
      ["deleteLocalDraft", "Eliminar"],
    ]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "secondary";
      b.dataset.action = action;
      b.dataset.draft = row.name;
      b.textContent = label;
      item.append(b);
    }
    host.append(item);
  }
  if (!host.childElementCount)
    host.textContent = "No hay borradores pendientes para esta cuenta.";
}
export async function restoreDraft(key: string) {
  const owner = offlineOwner();
  if (!owner || !canOperate()) return;
  await flushDrafts();
  const row = await getLocal(owner, "draft", key);
  if (!row || owner !== offlineOwner()) return;
  const value = row.value as { kind: string; data: unknown };
  const driver = drivers.get(value.kind);
  if (!driver) return;
  el<HTMLDialogElement>("offlineDialog").close();
  await driver.restore(value.data);
  document.dispatchEvent(new Event("alfaro:dates-refresh"));
}
export async function deleteDraft(key: string) {
  const owner = offlineOwner();
  if (!owner) return;
  const dialog = el<HTMLDialogElement>("deleteDraftDialog");
  dialog.dataset.draft = key;
  dialog.showModal();
}
export async function confirmDeleteDraft() {
  const dialog = el<HTMLDialogElement>("deleteDraftDialog"),
    key = dialog.dataset.draft,
    owner = offlineOwner();
  dialog.close();
  if (owner && key) {
    const k = owner + "|" + key,
      old = pending.get(k);
    if (old) {
      clearTimeout(old.timer);
      pending.delete(k);
    }
    await deleteLocal(owner, "draft", key);
    await renderDrafts();
  }
}
export function revealDraftPage(id: string, title: string) {
  document
    .querySelectorAll<HTMLElement>(".tab")
    .forEach((tab) => tab.classList.toggle("show", tab.id === id));
  document
    .querySelectorAll<HTMLButtonElement>(".main-nav button[data-tab]")
    .forEach((button) => {
      const active = button.dataset.tab === id;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  document.body.dataset.page = id;
  el("pageTitle").textContent = title;
  document.title = title + " · Alfaro Marine";
}
