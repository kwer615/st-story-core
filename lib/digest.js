export async function digest(text) {
    if (!globalThis.crypto?.subtle) {
        const {default: sha256} = await import('../vendor/sha256/sha256.js');
        return sha256(new TextEncoder().encode(text));
    }
    const value = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(value), (n) => n.toString(16).padStart(2, '0')).join('');
}
