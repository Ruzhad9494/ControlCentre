// store.js - simpanan peranti (F-91): draf, gambar, barisan hantar dan cache config dalam IndexedDB.
// Bukan rekod rasmi sehingga server terima.
const DB = 'voltake-checklist';
const STORES = ['drafts', 'photos', 'jobs', 'cache'];
let dbp = null;

function buka() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: 'id' });
      };
      req.onsuccess = () => { req.result.onversionchange = () => { req.result.close(); dbp = null; }; resolve(req.result); };
      req.onerror = () => reject(req.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

function kedai(nama) {
  const tx = (mode, fn) => buka().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(nama, mode);
    const r = fn(t.objectStore(nama));
    t.oncomplete = () => resolve(r && r.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Simpanan peranti penuh'));
  }));
  return {
    put: (x) => tx('readwrite', (s) => s.put(x)),
    del: (id) => tx('readwrite', (s) => s.delete(id)),
    get: (id) => tx('readonly', (s) => s.get(id)),
    all: () => tx('readonly', (s) => s.getAll()).then((r) => r || []),
  };
}

export const drafts = kedai('drafts');
export const photos = kedai('photos');
export const jobs = kedai('jobs');
export const cache = kedai('cache');

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(16) + '-' + Math.random().toString(16).slice(2, 14));
export const fotoDraf = async (draftId) => (await photos.all()).filter((f) => f.draft_id === draftId).sort((a, b) => a.dicipta - b.dicipta);

export async function buangDraf(id) {
  for (const f of await fotoDraf(id)) await photos.del(f.id);
  await jobs.del(id);
  await drafts.del(id);
}

/** Minta browser jangan buang data ini. Pulang true jika dibenarkan. */
export async function mintaKekal() {
  try { return (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch { return false; }
}

/** Ruang baki terlalu kecil untuk gambar (< 20 MB)? null jika browser tak beritahu. */
export async function ruangHampirPenuh() {
  try {
    const { usage, quota } = await navigator.storage.estimate();
    return quota ? quota - usage < 20 * 1024 * 1024 : null;
  } catch { return null; }
}
