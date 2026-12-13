export function el<T extends HTMLElement = HTMLElement>(id: string): T {
    const node = document.getElementById(id);
    if (!node)
        throw new Error(`Elemento no disponible: ${id}`);
    return node as T;
}
export const field = (id: string) => el<HTMLInputElement>(id);
export const val = (id: string) => field(id).value;
export const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error);
