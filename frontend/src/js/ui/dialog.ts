import { el } from './dom';
export function openLogin(): void {
    const dialog = el<HTMLDialogElement>('loginDialog');
    if (dialog.open)
        return;
    dialog.showModal();
    el('loginUser').focus();
}
export function closeLogin(): void { document.body.append(el('toastRegion')); el<HTMLDialogElement>('loginDialog').close(); }
export function initDialogs(): void {
    document.addEventListener('close', event => {
        if (event.target instanceof HTMLDialogElement && event.target.contains(el('toastRegion')))
            document.body.append(el('toastRegion'));
    }, true);
    const dialog = el<HTMLDialogElement>('loginDialog');
    dialog.addEventListener('close', () => { if (!el('sessionGate').hidden)
        el('openLoginButton').focus(); });
    dialog.addEventListener('keydown', event => {
        if (event.key !== 'Tab')
            return;
        const elements = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]')].filter(e => e.getClientRects().length);
        const first = elements[0], last = elements.at(-1);
        if (!first) {
            event.preventDefault();
            dialog.focus();
            return;
        }
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
        }
        else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    });
    // Native dialog handles Escape/cancel and makes the rest of the document inert.
}
