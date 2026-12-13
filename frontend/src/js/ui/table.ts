import { el, esc } from './dom';
export const emptyRow = (columns: number, message = 'No hay registros.'): string => `<tr class="empty-row"><td colspan="${columns}">${esc(message)}</td></tr>`;
export function skeleton(id: string, columns: number): void {
    const body = el(id);
    body.setAttribute('aria-busy', 'true');
    body.innerHTML = `<tr class="table-loading"><td colspan="${columns}"><span class="sr-only">Cargando registros</span></td></tr>` + Array.from({ length: 4 }, () => `<tr aria-hidden="true">${Array.from({ length: columns }, () => '<td><span class="skeleton"></span></td>').join('')}</tr>`).join('');
}
export function tableReady(id: string): void { el(id).setAttribute('aria-busy', 'false'); }
export function tableError(id: string, columns: number, message: string): void { el(id).innerHTML = emptyRow(columns, message); tableReady(id); }
