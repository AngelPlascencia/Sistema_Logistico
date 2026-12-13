import { el } from './ui/dom';
interface InstallEvent extends Event {
    prompt(): Promise<void>;
    userChoice: Promise<{
        outcome: string;
    }>;
}
let installPrompt: InstallEvent | null = null;
export function initPwa(): void {
    window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event as InstallEvent; el('installButton').classList.remove('hidden'); });
    window.addEventListener('appinstalled', () => { installPrompt = null; el('installButton').classList.add('hidden'); });
    if ('serviceWorker' in navigator && window.isSecureContext && import.meta.env.PROD)
        navigator.serviceWorker.register('/sw.js').catch(() => { });
}
export async function installApp(): Promise<void> { if (!installPrompt)
    return; const prompt = installPrompt; installPrompt = null; el('installButton').classList.add('hidden'); await prompt.prompt(); await prompt.userChoice; }
