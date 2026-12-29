// gas-browser.js - Apps Script tiruan dalam browser, untuk percubaan sahaja. Kod backend (.gs) yang sebenar jalan di atasnya.
// Sheet, fail dan emel disimpan dalam IndexedDB peranti ini. Tiada apa dihantar ke mana-mana server.
import { ApiError } from '/shared/lib/api.js';
import binaBackend from './backend.js';

const DB = 'voltake-checklist-cuba';

class Julat {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => this.sh.data[this.r - 1 + i]?.[this.c - 1 + j] ?? '')); }
  setValues(v) {
    if (v.length !== this.nr || v.some((l) => l.length !== this.nc)) throw new Error('setValues dimensi tak padan');
    v.forEach((l, i) => { const b = this.sh.data[this.r - 1 + i] ||= []; l.forEach((x, j) => { b[this.c - 1 + j] = x; }); });
    return this;
  }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setNumberFormat() { return this; }
  setDataValidation() { return this; }
  copyFormatToRange() { return this; }
}
class Tab {
  constructor(nama, data = []) { this.nama = nama; this.data = data; }
  getName() { return this.nama; }
  getLastRow() { for (let i = this.data.length; i > 0; i--) if ((this.data[i - 1] || []).some((v) => v !== '' && v != null)) return i; return 0; }
  getLastColumn() { return this.data.reduce((m, l) => { for (let i = (l || []).length; i > m; i--) if (l[i - 1] !== '' && l[i - 1] != null) return i; return m; }, 0); }
  getMaxRows() { return this.data.length + 1000; }
  getMaxColumns() { return Math.max(this.getLastColumn(), 26); }
  getRange(r, c, nr = 1, nc = 1) { if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error('getRange tak sah'); return new Julat(this, r, c, nr, nc); }
  setFrozenRows() {}
  insertRowsAfter() {}
  appendRow(l) { this.data[this.getLastRow()] = [...l]; return this; }
}
const iter = (a) => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
const pad = (n) => String(n).padStart(2, '0');
function formatDate(d, _tz, pola) {
  const x = new Date(d.getTime() + 8 * 36e5);
  const t = { yyyy: String(x.getUTCFullYear()), MM: pad(x.getUTCMonth() + 1), dd: pad(x.getUTCDate()), HH: pad(x.getUTCHours()), mm: pad(x.getUTCMinutes()), ss: pad(x.getUTCSeconds()), XXX: '+08:00' };
  return pola.replace(/'([^']*)'|yyyy|MM|dd|HH|mm|ss|XXX/g, (m, l) => (l !== undefined ? l : t[m]));
}

function bukaDb() {
  return new Promise((ok, x) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('state'); r.result.createObjectStore('fail'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => x(r.error);
  });
}
const minta = (r) => new Promise((ok, x) => { r.onsuccess = () => ok(r.result); r.onerror = () => x(r.error); });

export async function bukaBackend() {
  const db = await bukaDb();
  const baca = db.transaction(['state', 'fail']);
  const [state, kunci, isi] = await Promise.all([minta(baca.objectStore('state').get('semua')), minta(baca.objectStore('fail').getAllKeys()), minta(baca.objectStore('fail').getAll())]);
  const fail = new Map(kunci.map((k, i) => [k, isi[i]]));
  const S = state || { tabs: [], folder: { id: 'akar', nama: 'VP-Files', anak: [] }, seq: 0, emel: [] };
  const tabs = S.tabs.map((t) => new Tab(t.nama, t.data));
  const props = { SPREADSHEET_ID: 'percubaan', ROOT_FOLDER_ID: 'akar', ENV: 'staging', MODULE_SECRET: 'x'.repeat(40) };
  const failBaru = [];
  let anjak = 0;                                   // seed sahaja: masa backend digerakkan ke tarikh lampau
  class Masa extends Date { constructor(...a) { if (a.length) super(...a); else super(Date.now() + anjak); } static now() { return Date.now() + anjak; } }

  const Fail = (id) => ({ getId: () => id, getName: () => fail.get(id).nama, getBlob: () => ({ getBytes: () => new Uint8Array(fail.get(id).buf) }) });
  const Folder = (f) => ({
    getId: () => f.id, getFoldersByName: (n) => iter(f.anak.filter((x) => x.nama === n).map(Folder)),
    createFolder: (n) => { const x = { id: 'fld-' + (++S.seq), nama: n, anak: [] }; f.anak.push(x); return Folder(x); },
    createFile: (b) => { const id = 'fail-' + (++S.seq); const x = { nama: b.nama, buf: b.bytes.buffer }; fail.set(id, x); failBaru.push([id, x]); return Fail(id); },
  });
  const ss = { getName: () => 'VP-STG-Checklist', getSheetByName: (n) => tabs.find((t) => t.nama === n) || null, insertSheet: (n) => { const t = new Tab(n); tabs.push(t); return t; }, getSheets: () => tabs };
  const pengesahan = { requireValueInList: () => pengesahan, setAllowInvalid: () => pengesahan, build: () => ({}) };
  const trig = { timeBased: () => trig, everyDays: () => trig, atHour: () => trig, create: () => trig };
  const B = binaBackend({
    Date: Masa,
    Logger: { log: (m) => console.info('[backend]', m) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    SpreadsheetApp: { openById: () => ss, newDataValidation: () => pengesahan },
    DriveApp: { getFolderById: () => Folder(S.folder), getFileById: (id) => { if (!fail.has(id)) throw new Error('Fail tak dijumpai'); return Fail(id); } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {}, hasLock: () => false }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    ContentService: { MimeType: { JSON: '' }, createTextOutput: () => ({ setMimeType() { return this; } }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => trig },
    MailApp: { sendEmail: (m) => S.emel.push({ ...m, pada: Masa.now() }) },
    Utilities: {
      formatDate, Charset: {}, DigestAlgorithm: {},
      newBlob: (bytes, mime, nama) => ({ bytes, mime, nama }),
      base64Decode: (s) => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; },
      base64Encode: (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); },
    },
  });

  const simpan = () => new Promise((ok, x) => {
    const t = db.transaction(['state', 'fail'], 'readwrite');
    t.objectStore('state').put({ ...S, tabs: tabs.map((q) => ({ nama: q.nama, data: q.data })) }, 'semua');
    for (const [id, f] of failBaru.splice(0)) t.objectStore('fail').put(f, id);
    t.oncomplete = () => ok();
    t.onerror = t.onabort = () => x(t.error || new Error('Ruang peranti penuh'));
  });

  let ikut = Promise.resolve();
  /** Sama seperti handleRequest_: ralat backend jadi ApiError dengan status dan mesej yang sama. */
  const panggil = (action, payload, user) => {
    const r = ikut.then(async () => {
      let out;
      try { out = B.routeChecklist_({ action, payload: JSON.parse(JSON.stringify(payload || {})), user }); } catch (e) {
        if (!e.httpStatus) console.error('[backend]', e);
        await simpan();
        throw new ApiError(e.httpStatus || 500, e.httpStatus ? e.message : 'Ralat dalaman pelayan');
      }
      if (!/^(get|list|export)/.test(action) || action === 'exportReadings') await simpan();
      return out === undefined ? null : JSON.parse(JSON.stringify(out));
    });
    ikut = r.catch(() => {});
    return r;
  };
  return {
    baru: !state, panggil, simpan, emel: S.emel,
    setup: () => B.setupSystem(),
    pada: (iso) => { anjak = iso ? Date.parse(iso) - Date.now() : 0; },
    semakMinggu: async (hari) => { const h = B.semakMingguPada_(ss, hari); await simpan(); return h; },
    kosongkan: () => { db.close(); return minta(indexedDB.deleteDatabase(DB)); },
  };
}
