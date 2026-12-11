// shared/lib/host.js - alih alamat production pages.dev ke domain rasmi (semakan sistem 11/12/2026, M5).
// Diimport PERTAMA oleh setiap halaman. Di *.pages.dev tiada cache edge, rate limit dan revoke logout.
// URL preview branch (<branch>.voltake-portal.pages.dev) dan localhost tak terjejas.
// Barisan offline GWR disimpan dalam IndexedDB ikut alamat: jika masih ada kerja tertunda (atau offline),
// JANGAN alih dahulu supaya draf dihantar dari alamat lama. Mesti sepadan dengan functions/_lib/host.js.

export const PAGES_DEV_HOST = 'voltake-portal.pages.dev';
export const PORTAL_ORIGIN = 'https://portal.voltake.com';
const OUTBOX_DB = 'voltake-gwr';

/** URL rasmi untuk lokasi ini, atau null jika sudah di alamat betul. */
export function officialUrl(loc) {
  if (!loc || String(loc.hostname || '').toLowerCase() !== PAGES_DEV_HOST) return null;
  return PORTAL_ORIGIN + loc.pathname + loc.search + loc.hash;
}

/** Bilangan kerja dalam barisan offline GWR (ragu-ragu = anggap ada, supaya tak alih). */
export async function pendingOutbox(idb = globalThis.indexedDB) {
  if (!idb) return 0;
  try {
    if (typeof idb.databases === 'function') {
      const list = await idb.databases();
      if (!list.some((d) => d && d.name === OUTBOX_DB)) return 0;
    }
    const db = await new Promise((resolve, reject) => {
      const req = idb.open(OUTBOX_DB, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore('jobs', { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const q = db.transaction('jobs', 'readonly').objectStore('jobs').count();
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return 1;
  }
}

export async function moveToOfficial(loc = globalThis.location, nav = globalThis.navigator) {
  const target = officialUrl(loc);
  if (!target) return false;
  if (nav && nav.onLine === false) return false;
  if ((await pendingOutbox()) > 0) return false;
  loc.replace(target);
  return true;
}

if (typeof location !== 'undefined') moveToOfficial().catch(() => {});
