// DIJANA oleh alat/selaras.mjs dari gas/Rules.gs. Jangan edit di sini.
import { SEBAB_TAK_DIAMBIL, gabung as gabung_, buatNota as buatNota_, labelPenuh as labelPenuh_, nombor as nombor_ } from './fields.js';
/**
 * Rules.gs - semakan nilai dan peraturan tanda F-92 (BSD modul 3.4).
 * SUMBER TUNGGAL: web/rules.js dijana dari fail ini oleh alat/selaras.mjs. Jangan edit rules.js.
 *
 * data[key] = { v: nilai, c: catatan, x: sebab tak diambil }.
 * Tanda: { key, label, kod, nilai, had, catatan, perlu, alert, sebab }. perlu = catatan wajib diisi.
 */

var MAKS_CATATAN = 500;
var KOD_LABEL = {
  LUAR_HAD: 'Luar had', STATUS_TAK_OK: 'Status tak OK', MCCB_OFF: 'MCCB Off', MCCB_TRIP: 'MCCB Trip',
  BERUBAH: 'Berubah', SUIS_BERUBAH: 'Suis berubah', TAK_DIAMBIL: 'Tak dapat diambil'
};

function adaNilai_(d) { return !!d && d.v !== undefined && d.v !== null && d.v !== ''; }

/** Nilai tak sah untuk jenis medan? Pulang mesej atau ''. */
function semakNilai_(f, d) {
  if (d.x !== undefined && d.x !== '') {
    if (SEBAB_TAK_DIAMBIL.indexOf(d.x) < 0) return 'Sebab tak dapat diambil tak sah';
    if (adaNilai_(d)) return 'Pilih nilai atau "Tak dapat diambil", bukan kedua-duanya';
    return '';
  }
  if (!adaNilai_(d)) return '';
  if (f.jenis === 'pilih') return f.pilihan.indexOf(d.v) >= 0 ? '' : 'Pilihan tak sah';
  if (f.jenis === 'masa') return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(d.v)) ? '' : 'Masa mesti HH:MM';
  if (!nombor_(d.v)) return 'Mesti nombor';
  if (f.jenis === 'integer' && Math.floor(d.v) !== d.v) return 'Mesti nombor bulat';
  if (d.v < f.julat.min || d.v > f.julat.max) return 'Mesti antara ' + f.julat.min + ' hingga ' + f.julat.max;
  return '';
}

/** Jalur oil level dari graf borang (anggaran, Q-95). null jika tiada had / suhu. */
function jalurOil_(cfg, suhu) {
  var o = cfg.had && cfg.had.oil_level;
  if (!o || !nombor_(suhu)) return null;
  return { min: bundar_(o.bawah_pada_0C + o.kecerunan * suhu), max: bundar_(o.atas_pada_0C + o.kecerunan * suhu), aktif: o.aktif === true };
}
function bundar_(n) { return Math.round(n * 100) / 100; }

/** Tanda untuk satu medan, atau null. lepas = data checklist terdahulu (null jika tiada). */
function tandaMedan_(cfg, f, data, lepas) {
  var d = data[f.key];
  if (f.spare || !d || semakNilai_(f, d)) return null;
  var asas = { key: f.key, label: labelPenuh_(f), nilai: adaNilai_(d) ? String(d.v) : '', had: '', catatan: String(d.c || '').trim(), perlu: true, alert: true };
  if (d.x) {
    // Sebab dari senarai sudah memadai; "Lain-lain" perlu diterangkan
    return gabung_(asas, { kod: 'TAK_DIAMBIL', alert: false, perlu: d.x === 'Lain-lain', sebab: d.x, catatan: asas.catatan ? d.x + ': ' + asas.catatan : d.x, ada: !!asas.catatan });
  }
  if (!adaNilai_(d)) return null;
  if (f.mccb) {
    if (d.v === 'On') return null;
    return gabung_(asas, { kod: d.v === 'Trip' ? 'MCCB_TRIP' : 'MCCB_OFF', sebab: 'MCCB ' + d.v });
  }
  if (f.jenis === 'pilih' && f.tak_ok.indexOf(d.v) >= 0) return gabung_(asas, { kod: 'STATUS_TAK_OK', sebab: 'Status ' + d.v });
  var h = f.had;
  if (f.oil) {
    var j = jalurOil_(cfg, (data[f.oil] || {}).v);
    h = j && j.aktif ? j : null;
  }
  if (h && (d.v < h.min || d.v > h.max)) {
    var julat = h.min + ' hingga ' + h.max + (f.unit && !f.oil ? ' ' + f.unit : '');
    return gabung_(asas, { kod: 'LUAR_HAD', had: julat, sebab: 'Had ' + julat });
  }
  var l = lepas && lepas[f.key];
  if (f.berubah && adaNilai_(l) && l.v !== d.v) {
    var turun = f.menaik && d.v < l.v;
    return gabung_(asas, {
      kod: f.berubah, alert: f.berubah === 'SUIS_BERUBAH', had: 'Lepas: ' + l.v,
      sebab: 'Berubah dari ' + l.v + ' ke ' + d.v + (turun ? '. Counter menurun, sahkan semula bacaan' : '')
    });
  }
  return null;
}

function tandaCukup_(t) { return !t.perlu || (t.kod === 'TAK_DIAMBIL' ? t.ada : !!t.catatan); }

/**
 * Semak seluruh borang. Pulang { tanda, kosong, tiada_catatan, ralat: [{ key, label, mesej }], isi, jumlah }.
 * Key yang tiada dalam config dan nilai pada MCCB spare dikira ralat.
 */
function semakBorang_(cfg, katalog, data, lepas) {
  var out = { tanda: [], kosong: [], tiada_catatan: [], ralat: [], isi: 0, jumlah: 0 };
  var kenal = {};
  katalog.forEach(function (f) {
    kenal[f.key] = true;
    var d = data[f.key];
    if (f.spare) {
      if (d) out.ralat.push({ key: f.key, label: labelPenuh_(f), mesej: 'MCCB spare dikunci' });
      return;
    }
    out.jumlah++;
    var ada = !!d && (adaNilai_(d) || !!d.x);
    if (ada) out.isi++;
    else if (f.wajib) out.kosong.push(f.key);
    if (!d) return;
    if (typeof d !== 'object' || Array.isArray(d)) { out.ralat.push({ key: f.key, label: labelPenuh_(f), mesej: 'Format tak sah' }); return; }
    var m = semakNilai_(f, d);
    if (!m && d.c !== undefined && (typeof d.c !== 'string' || d.c.length > MAKS_CATATAN)) m = 'Catatan maksimum ' + MAKS_CATATAN + ' aksara';
    if (m) { out.ralat.push({ key: f.key, label: labelPenuh_(f), mesej: m }); return; }
    var t = tandaMedan_(cfg, f, data, lepas);
    if (!t) return;
    out.tanda.push(t);
    if (!tandaCukup_(t)) out.tiada_catatan.push(f.key);
  });
  buatNota_(cfg).forEach(function (n) {
    kenal[n.key] = true;
    var d = data[n.key];
    if (d && (typeof d.c !== 'string' || d.c.length > MAKS_CATATAN)) out.ralat.push({ key: n.key, label: n.label, mesej: 'Catatan maksimum ' + MAKS_CATATAN + ' aksara' });
  });
  Object.keys(data).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(kenal, k)) out.ralat.push({ key: k, label: String(k).slice(0, 60), mesej: 'Medan tiada dalam config plant' }); });
  return out;
}

/** Nombor sahaja, untuk trend. */
function bacaanNombor_(katalog, data) {
  var o = {};
  katalog.forEach(function (f) {
    var d = data[f.key];
    if ((f.jenis === 'nombor' || f.jenis === 'integer') && d && nombor_(d.v)) o[f.key] = d.v;
  });
  return o;
}
export { MAKS_CATATAN, KOD_LABEL, adaNilai_ as adaNilai, semakNilai_ as semakNilai, jalurOil_ as jalurOil, bundar_ as bundar, tandaMedan_ as tandaMedan, tandaCukup_ as tandaCukup, semakBorang_ as semakBorang, bacaanNombor_ as bacaanNombor };
