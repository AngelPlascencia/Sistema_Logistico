export interface PendingEdit {
    id: string;
    owner: string;
    databaseEpoch?: string;
    path: string;
    body: string;
    created: number;
    attempts: number;
    nextAttempt: number;
    error?: string;
    blocked?: boolean;
}
const DB = 'alfaro-offline-edits', STORE = 'requests';
let database: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
    return database ??= new Promise((resolve, reject) => {
        const request = indexedDB.open(DB, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => { database = undefined; reject(new Error('No se pudo abrir la cola local.')); };
    });
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode), request = run(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}
export const saveEdit = (edit: PendingEdit) => transaction('readwrite', store => store.put(edit));
export const removeEdit = (id: string) => transaction('readwrite', store => store.delete(id));
export async function listEdits(owner: string,epoch?:string): Promise<PendingEdit[]> { return (await transaction<PendingEdit[]>('readonly', store => store.getAll())).filter(item => item.owner === owner&&(epoch===undefined||(item.databaseEpoch??'0')===epoch)).sort((a, b) => a.created - b.created); }

export async function pendingApiEdits(api:string,epoch='0'):Promise<number>{return (await transaction<PendingEdit[]>('readonly',store=>store.getAll())).filter(item=>item.owner.startsWith(api+'|')&&(item.databaseEpoch??'0')===epoch).length;}
export async function discardApiEdits(api:string):Promise<void>{const items=await transaction<PendingEdit[]>('readonly',store=>store.getAll());for(const item of items)if(item.owner.startsWith(api+'|'))await removeEdit(item.id);}
