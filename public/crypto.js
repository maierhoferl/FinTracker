// AES-256-GCM, Schlüssel per PBKDF2-SHA256 aus dem Passwort. Läuft nur im Browser.
import { tr } from './i18n.js';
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

/* ---------- Dokumente ---------- */
// Jedes Dokument hat einen eigenen Schlüssel, der im Tresor liegt. So muss ein Passwortwechsel keine Datei neu verschlüsseln.
export async function sealFile(bytes) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12)), body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
  const data = new Uint8Array(12 + body.byteLength); data.set(iv); data.set(new Uint8Array(body), 12);
  return { key: b64(await crypto.subtle.exportKey('raw', key)), data };
}
export async function openFile(rawKey, buf) {
  const key = await crypto.subtle.importKey('raw', unb64(rawKey), 'AES-GCM', false, ['decrypt']), u = new Uint8Array(buf);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12) }, key, u.subarray(12));
}

/* ---------- Sicherungsdatei ---------- */
// Erste Zeile: Tresor als JSON, dazu Kennung und Größe der Dokumente. Danach die verschlüsselten Dokumente hintereinander.
// Ohne Dokumente ist die Datei ein normaler Tresor, wie in data/backups.
export const pack = (vault, files) => files.length
  ? [JSON.stringify({ ...vault, files: files.map(f => ({ id: f.id, size: f.data.byteLength })) }) + '\n', ...files.map(f => f.data)]
  : [JSON.stringify(vault)];
export async function unpack(blob) {
  const start = new Uint8Array(await blob.slice(0, 51e6).arrayBuffer()), nl = start.indexOf(10), end = nl < 0 ? start.length : nl;
  let head; try { head = JSON.parse(dec.decode(start.subarray(0, end))); } catch { /* unten gemeldet */ }
  if (!head?.data || !head.salt || !head.iv || !(head.iter > 0)) throw new Error(tr('Das ist keine FinTracker-Sicherung.'));
  const { files = [], ...vault } = head;
  let pos = end + 1;
  const out = files.map(f => ({ id: f.id, blob: blob.slice(pos, pos += f.size) }));
  if (files.length && pos !== blob.size) throw new Error(tr('Die Sicherung ist unvollständig. Bitte neu kopieren oder eine andere wählen.'));
  return { vault, files: out };
}
