/** Private copies and drafts are scoped to server, account, permissions and DB generation. */
export type LocalRecord = {
  version?: string;
  key: string;
  owner: string;
  kind: "copy" | "draft";
  name: string;
  updated: number;
  value: unknown;
};
let opened: Promise<IDBDatabase> | undefined;
function open() {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("alfaro-local-work", 1);
    r.onupgradeneeded = () =>
      r.result.createObjectStore("records", { keyPath: "key" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => {
      opened = undefined;
      reject(new Error("No se pudo abrir el almacenamiento local."));
    };
  }));
}
async function transaction<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("records", mode),
      r = run(tx.objectStore("records"));
    tx.oncomplete = () => resolve(r.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const key = (owner: string, kind: string, name: string) =>
  JSON.stringify([owner, kind, name]);
export async function putLocal(
  owner: string,
  kind: "copy" | "draft",
  name: string,
  value: unknown,
) {
  const record: LocalRecord = {
    key: key(owner, kind, name),
    owner,
    kind,
    name,
    value,
    updated: Date.now(),version:crypto.randomUUID(),
  };
  await transaction("readwrite", (s) => s.put(record));
  return record;
}
export const getLocal = (owner: string, kind: string, name: string) =>
  transaction<LocalRecord | undefined>("readonly", (s) =>
    s.get(key(owner, kind, name)),
  );
export const deleteLocal = (owner: string, kind: string, name: string) =>
  transaction("readwrite", (s) => s.delete(key(owner, kind, name)));
export async function listLocal(owner: string, kind?: string) {
  return (await transaction<LocalRecord[]>("readonly", (s) => s.getAll()))
    .filter((r) => r.owner === owner && (!kind || r.kind === kind))
    .sort((a, b) => b.updated - a.updated);
}
export async function trimCopies(owner: string) {
  const rows = await listLocal(owner, "copy");
  let bytes = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    bytes +=
      r.value instanceof Blob
        ? r.value.size
        : JSON.stringify(r.value).length * 2;
    if (i >= 100 || bytes > 80 * 1024 * 1024)
      await deleteLocal(owner, "copy", r.name);
  }
}

/** Atomic compare-and-swap for portable draft imports; never writes API data. */
export async function mergeLocalDrafts(owner:string,records:{name:string;value:unknown}[],expected:LocalRecord[]){
 const db=await open();await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('records','readwrite'),store=tx.objectStore('records'),read=store.getAll();let conflict=false;
  read.onsuccess=()=>{const rows=(read.result as LocalRecord[]).filter(r=>r.owner===owner&&r.kind==='draft');const stamp=(items:LocalRecord[])=>JSON.stringify(items.map(r=>[r.key,r.updated,r.version??'',r.value]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
   if(stamp(rows)!==stamp(expected)){conflict=true;tx.abort();return;}
   for(const row of records)store.put({key:key(owner,'draft',row.name),owner,kind:'draft',name:row.name,value:row.value,updated:Date.now(),version:crypto.randomUUID()});
  };
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(Error(conflict?'Los borradores cambiaron. Revisa el archivo de nuevo.':'No se pudo guardar el trabajo local.'));
 });
}
