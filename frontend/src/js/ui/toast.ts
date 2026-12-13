import { el, errorMessage } from './dom';
export type ToastTone = 'success' | 'error' | 'info';
export function toast(message: string, tone: ToastTone = 'info'): void {
    const region = el('toastRegion');
    const dialog = document.activeElement?.closest<HTMLDialogElement>('dialog[open]') ?? [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
    (dialog ?? document.body).append(region);
    const item = document.createElement('div');
    item.className = `toast toast-${tone}`;
    item.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    const text = document.createElement('span');
    text.textContent = message;
    const close = document.createElement('button');
    close.type = 'button';
    close.dataset.action = 'dismiss-toast';
    close.setAttribute('aria-label', 'Cerrar notificación');
    close.textContent = '×';
    item.append(text, close);
    region.append(item);
    while (region.children.length > 4)
        region.firstElementChild?.remove();
    if (tone !== 'error')
        setTimeout(() => item.remove(), 7000);
}
export function msg(_legacyId: string, message: unknown, ok = true): void {
    const text = errorMessage(message);
    toast(text, text.startsWith('Cambio pendiente') ? 'info' : ok ? 'success' : 'error');
}
