// AES-256-GCM, Schlüssel per PBKDF2-SHA256 aus dem Passwort. Läuft nur im Browser.
const ITER = 600_000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function derive(password, salt, iter) {
  const raw = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function newKey(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await derive(password, salt, ITER), salt: b64(salt), iter: ITER };
}
export async function seal(k, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.key, enc.encode(JSON.stringify(obj)));
  return JSON.stringify({ app: 'FinTracker', v: 1, kdf: 'PBKDF2-SHA256', iter: k.iter, salt: k.salt, iv: b64(iv), data: b64(data) });
}
// Wirft bei falschem Passwort oder beschädigter Datei.
export async function open(password, vault) {
  const k = { key: await derive(password, unb64(vault.salt), vault.iter), salt: vault.salt, iter: vault.iter };
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(vault.iv) }, k.key, unb64(vault.data));
  return { k, db: JSON.parse(dec.decode(plain)) };
}
