import { putLocal, getLocal, trimCopies } from "../offline/store";
import { listEdits as storedEdits, removeEdit, saveEdit } from "./queue";
export { removeEdit } from "./queue";
const host = new URL(location.href);
host.port = "8000";
export const API = (
  document
    .querySelector<HTMLMetaElement>('meta[name="alfaro-api-base"]')
    ?.content.trim() ||
  (location.protocol === "https:" ? location.origin : host.origin)
).replace(/\/$/, "");
export const apiEvents = new EventTarget();
let session: () => {
  token: string;
  username: string | null;
  databaseEpoch?: string;
  scope?: string;
} = () => ({ token: "", username: null });
export const configureClient = (getter: typeof session): void => {
  session = getter;
};
let reachable: boolean | null = null;
export const serverAvailable = () => reachable !== false;
export function setServerAvailable(value: boolean) {
  if (reachable === value) return;
  reachable = value;
  apiEvents.dispatchEvent(new Event("connectivity"));
}
export class OfflineError extends Error {
  constructor() {
    super("Sin conexión con la PC. Puedes conservar la captura como borrador.");
  }
}
export const offlineOwner = () =>
  queueOwner() ? JSON.stringify([queueOwner(), session().scope ?? ""]) : null;
const copyTimes = new WeakMap<object, number>();
export const copyTime = (value: unknown) =>
  value && typeof value === "object"
    ? copyTimes.get(value as object)
    : undefined;
const cacheable = (path: string) =>
  /^\/(dashboard(?:[?]|$)|catalogos\/|usuarios(?:[/?]|$)|auth\/(operator-context|reception-units)|bascula(?:[/?]|$)|croquis\/|movimientos(?:[/?]|$)|reportes\/|documentos\/vista(?:[?]|$)|configuracion\/apariencia)/.test(
    path,
  ) && !path.includes("/respaldos");
async function cached<T>(
  owner: string | null,
  path: string,
): Promise<T | undefined> {
  if (!owner) return;
  const row = await getLocal(owner, "copy", path).catch(() => undefined);
  if (row) {
    if (row.value && typeof row.value === "object")
      copyTimes.set(row.value as object, row.updated);
    apiEvents.dispatchEvent(
      new CustomEvent("cached-copy", {
        detail: { path, updated: row.updated },
      }),
    );
    return row.value as T;
  }
}
async function remember(owner: string | null, path: string, value: unknown) {
  if (!owner) return;
  try {
    await putLocal(owner, "copy", path, value);
    await trimCopies(owner);
  } catch {
    apiEvents.dispatchEvent(new Event("storage-warning"));
  }
}
export const listEdits = (owner: string) =>
  storedEdits(owner, session().databaseEpoch ?? "0");
export const queueOwner = (): string | null =>
  session().username
    ? `${API}|${session().username}${session().databaseEpoch && session().databaseEpoch !== "0" ? "|" + session().databaseEpoch : ""}`
    : null;
export function canQueue(path: string, method: string): boolean {
  return (
    method === "PUT" && /^\/catalogos\/(productos|bodegas)\/[^/?]+$/.test(path)
  );
}
export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export class QueuedEdit extends Error {
  constructor() {
    super("Cambio pendiente de sincronización.");
  }
}
async function enqueue(
  path: string,
  body: string,
  owner: string,
): Promise<never> {
  await saveEdit({
    id: crypto.randomUUID(),
    owner,
    databaseEpoch: session().databaseEpoch ?? "0",
    path,
    body,
    created: Date.now(),
    attempts: 0,
    nextAttempt: 0,
  });
  apiEvents.dispatchEvent(new Event("queue-changed"));
  if (serverAvailable()) void flushQueue();
  throw new QueuedEdit();
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function fetchRequest<T>(
  path: string,
  opt: RequestInit = {},
): Promise<T> {
  const token = session().token;
  let response: Response;
  try {
    response = await fetch(API + path, {
      ...opt,
      signal:
        opt.signal ?? AbortSignal.timeout(path === "/health" ? 3000 : 20000),
      headers: {
        "Content-Type": "application/json",
        "X-Alfaro-Database-Epoch": session().databaseEpoch ?? "0",
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...opt.headers,
      },
    });
  } catch (error) {
    if (!opt.signal?.aborted) setServerAvailable(false);
    throw error;
  }
  setServerAvailable(response.status < 500);
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    setServerAvailable(false);
    throw error;
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!response.ok) {
    if (response.status === 401 && path !== "/auth/login")
      apiEvents.dispatchEvent(new Event("unauthorized"));
    const detail = body?.detail || body || "No se pudo completar la solicitud.";
    throw new HttpError(
      Array.isArray(detail)
        ? detail.map((x) => x.msg).join(". ")
        : typeof detail === "string"
          ? detail
          : JSON.stringify(detail),
      response.status,
    );
  }
  return body as T;
}
export async function req<
  T = {
    id: string;
  },
>(path: string, opt: RequestInit = {}): Promise<T> {
  const method = (opt.method ?? "GET").toUpperCase();
  const owner = queueOwner();
  if (
    owner &&
    canQueue(path, method) &&
    typeof opt.body === "string" &&
    (await listEdits(owner)).length
  )
    return enqueue(path, opt.body, owner);
  const localOwner = offlineOwner(),
    canRead = method === "GET" && cacheable(path);
  if (
    !serverAvailable() &&
    path !== "/health" &&
    path !== "/auth/login" &&
    path !== "/auth/me"
  ) {
    if (canRead) {
      const value = await cached<T>(localOwner, path);
      if (value !== undefined) return value;
    }
    if (owner && canQueue(path, method) && typeof opt.body === "string")
      return enqueue(path, opt.body, owner);
    throw new OfflineError();
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await fetchRequest<T>(path, opt);
      if (canRead) await remember(localOwner, path, result);
      return result;
    } catch (error) {
      if (
        !(error instanceof HttpError) &&
        owner &&
        canQueue(path, method) &&
        typeof opt.body === "string"
      )
        return enqueue(path, opt.body, owner);
      if (
        canRead &&
        (!(error instanceof HttpError) ||
          [502, 503, 504].includes(error.status))
      ) {
        const value = await cached<T>(localOwner, path);
        if (value !== undefined) return value;
      }
      if (
        method === "GET" &&
        attempt < 2 &&
        serverAvailable() &&
        (!(error instanceof HttpError) ||
          [502, 503, 504].includes(error.status))
      ) {
        await delay(300 * 2 ** attempt);
        continue;
      }
      // Never replay POST/DELETE or a potentially committed movement.
      throw error;
    }
  }
}
let flushing = false;
export async function flushQueue(force = false): Promise<void> {
  if (flushing || !serverAvailable() || !queueOwner()) return;
  flushing = true;
  const run = async () => {
    const owner = queueOwner()!;
    for (const edit of await listEdits(owner)) {
      if (queueOwner() !== owner || !serverAvailable()) break;
      if (!force && (edit.blocked || edit.nextAttempt > Date.now())) break;
      try {
        await fetchRequest(edit.path, { method: "PUT", body: edit.body });
        await removeEdit(edit.id);
        apiEvents.dispatchEvent(new Event("queue-synced"));
      } catch (error) {
        if (error instanceof HttpError && error.status === 401) break;
        edit.attempts++;
        edit.error = error instanceof Error ? error.message : String(error);
        edit.blocked =
          error instanceof HttpError &&
          error.status >= 400 &&
          error.status < 500;
        edit.nextAttempt =
          Date.now() + Math.min(30000, 1000 * 2 ** Math.min(edit.attempts, 5));
        await saveEdit(edit);
        break;
      } finally {
        apiEvents.dispatchEvent(new Event("queue-changed"));
      }
    }
  };
  try {
    if (navigator.locks)
      await navigator.locks.request("alfaro-edit-queue", run);
    else await run();
  } finally {
    flushing = false;
  }
}

export async function readFileBlob(
  path: string,
  timeout = 60000,
): Promise<Blob> {
  if (!session().token) throw new Error("Inicia sesión para abrir el archivo.");
  const owner = offlineOwner(),
    canRead = /^\/(reportes\/|documentos\/export\/|bascula\/archivos\/)/.test(path),
    name = "blob:" + path;
  if (!serverAvailable()) {
    const copy = canRead ? await cached<Blob>(owner, name) : undefined;
    if (copy) return copy;
    throw new OfflineError();
  }
  try {
    const response = await fetch(API + path, {
      signal: AbortSignal.timeout(timeout),
      headers: { Authorization: "Bearer " + session().token },
    });
    setServerAvailable(response.status < 500);
    if (!response.ok) {
      if (response.status === 401)
        apiEvents.dispatchEvent(new Event("unauthorized"));
      const body = await response.json().catch(() => null);
      throw new HttpError(
        typeof body?.detail === "string"
          ? body.detail
          : "No se pudo abrir el archivo.",
        response.status,
      );
    }
    const blob = await response.blob();
    if (canRead && blob.size < 20 * 1024 * 1024)
      await remember(owner, name, blob);
    return blob;
  } catch (error) {
    if (
      !(error instanceof HttpError) ||
      [502, 503, 504].includes(error.status)
    ) {
      setServerAvailable(false);
      const copy = canRead ? await cached<Blob>(owner, name) : undefined;
      if (copy) return copy;
    }
    throw error;
  }
}
export async function downloadFile(
  path: string,
  filename: string,
  timeout = 60000,
): Promise<void> {
  const url = URL.createObjectURL(await readFileBlob(path, timeout));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
