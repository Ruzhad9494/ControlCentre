/**
 * Maintenance.gs - servis & repair kenderaan (28/12/2026).
 *
 * Keputusan pemilik:
 * - Satu baris setiap repair dalam tab `Maintenance`, dipadankan ke tab Kenderaan melalui kenderaan_no.
 * - Tiada kelulusan: Dilapor -> Di bengkel -> Siap (atau Dibatal dengan sebab). Admin boleh terus rekod repair yang dah siap.
 * - PIC lapor masalah kenderaan sendiri + gambar; admin aset isi bengkel, kos dan invois.
 * - Kos, no. invois, invois dan quotation: admin + auditor sahaja. PIC nampak status dan kerja dibuat. HR (roadtax) dan
 *   staf lain tidak nampak maintenance.
 * - Keadaan kenderaan dan jumlah kos TIDAK disimpan: dikira dari rekod supaya tak bercanggah.
 *   Kos dikira ikut tarikh_siap, rekod berstatus Siap sahaja.
 * - AMS merekod kos, bukan proses bayaran (tuntutan staf kekal dalam ClaimPro).
 */

var MAINT_TAB = 'Maintenance';
var MAINT_OPEN = ['Dilapor', 'Di bengkel'];
var MAINT_KOS_MAX = 1000000;
var MAINT_ODO_MAX = 2000000;

function maintSheet_(ss) {
  var sh = ss.getSheetByName(MAINT_TAB);
  if (!sh) throw httpError_(409, 'Maintenance belum diaktifkan. Admin sistem perlu jalankan setupSystem() dalam Apps Script AMS.');
  return sh;
}
function maintRows_(ss) {
  var sh = ss.getSheetByName(MAINT_TAB);
  return sh ? readTable_(sh).rows.filter(function (m) { return !isDeleted_(m) && String(m.maint_id) !== ''; }) : [];
}
function findMaint_(rows, id) {
  var m = rows.filter(function (x) { return !isDeleted_(x) && String(x.maint_id) === String(id || ''); })[0];
  if (!m) throw httpError_(404, 'Rekod maintenance tidak dijumpai');
  return m;
}
function canSeeMaint_(v, user) { return canAudit_(user) || isPic_(v, user); }

/**
 * Keadaan kenderaan dari rekod terbuka: Repairing (ada yang di bengkel) > Need to repair > Satisfactory (masih boleh guna) > Good.
 * nota = komponen / masalah rekod yang menentukan keadaan itu.
 */
function maintState_(rows) {
  var open = rows.filter(function (m) { return MAINT_OPEN.indexOf(String(m.status)) >= 0; });
  var by = function (f) { return open.filter(f); };
  var bengkel = by(function (m) { return String(m.status) === 'Di bengkel'; });
  var perlu = by(function (m) { return String(m.status) === 'Dilapor' && String(m.tahap) !== 'Boleh guna'; });
  var hit = bengkel.length ? bengkel : perlu.length ? perlu : open;
  var seen = {}, nota = [];
  hit.forEach(function (m) {
    var s = textVal_(m.komponen).trim() || textVal_(m.masalah).trim().slice(0, 60);
    var k = s.toUpperCase();
    if (s && !seen[k]) { seen[k] = true; nota.push(s); }
  });
  return { keadaan: bengkel.length ? 'Repairing' : perlu.length ? 'Need to repair' : open.length ? 'Satisfactory' : 'Good', nota: nota.join(', '), terbuka: open.length };
}

/** { kenderaan_no: keadaan } semua kenderaan yang ada rekod (untuk listAssets). */
function maintMap_(ss) {
  var by = {}, out = {};
  maintRows_(ss).forEach(function (m) { var k = String(m.kenderaan_no); (by[k] = by[k] || []).push(m); });
  Object.keys(by).forEach(function (k) { out[k] = maintState_(by[k]); });
  return out;
}

/** Bentuk awam. Kos + dokumen berharga: admin / auditor sahaja. */
function maintPublic_(m, user) {
  var o = {
    maint_id: String(m.maint_id), kenderaan_no: String(m.kenderaan_no), pic_nama: textVal_(m.pic_nama), status: String(m.status),
    tarikh_lapor: dateStr_(m.tarikh_lapor), jenis: String(m.jenis || ''), komponen: textVal_(m.komponen), masalah: textVal_(m.masalah),
    tahap: String(m.tahap || ''), odometer: m.odometer === '' || m.odometer === undefined || m.odometer === null ? null : Number(m.odometer),
    bengkel: textVal_(m.bengkel), tarikh_hantar: dateStr_(m.tarikh_hantar), tarikh_siap: dateStr_(m.tarikh_siap), kerja_dibuat: textVal_(m.kerja_dibuat),
    ada_gambar: String(m.gambar_file_id || '') !== '', dilapor_nama: textVal_(m.dilapor_nama), sebab_batal: textVal_(m.sebab_batal),
    dikemas_kini: isoStr_(m.updated_at)
  };
  if (canAudit_(user)) {
    o.kos = m.kos === '' || m.kos === undefined || m.kos === null ? null : Number(m.kos);
    o.no_invois = textVal_(m.no_invois);
    o.ada_invois = String(m.invois_file_id || '') !== '';
    o.ada_quotation = String(m.quotation_file_id || '') !== '';
  }
  return o;
}

/** Terbaharu dahulu, ikut tarikh siap / hantar / lapor. */
function maintOrder_(a, b) {
  var d = function (x) { return x.tarikh_siap || x.tarikh_hantar || x.tarikh_lapor; };
  return d(b).localeCompare(d(a)) || b.maint_id.localeCompare(a.maint_id);
}

/** Rekod satu kenderaan (halaman butiran); null jika pengguna tak boleh lihat atau tab belum wujud. */
function vehicleMaint_(ss, v, user) {
  if (!ss.getSheetByName(MAINT_TAB) || !canSeeMaint_(v, user)) return null;
  var rows = maintRows_(ss).filter(function (m) { return String(m.kenderaan_no) === String(v.asset_no); });
  return { state: maintState_(rows), rekod: rows.map(function (m) { return maintPublic_(m, user); }).sort(maintOrder_) };
}

/** Semua rekod + kenderaan (termasuk yang dilupus tetapi ada rekod) untuk skrin Maintenance dan report. */
function listMaintenance_(ss, user) {
  maintSheet_(ss);
  var rows = maintRows_(ss);
  var used = {};
  rows.forEach(function (m) { used[String(m.kenderaan_no)] = true; });
  var map = maintMap_(ss);
  var kenderaan = readVehicles_(ss).rows.filter(function (v) { return String(v.asset_no) !== '' && (!isDeleted_(v) || used[String(v.asset_no)]); }).map(function (v) {
    return {
      kenderaan_no: String(v.asset_no), no_plat: textVal_(v.serial_no), jenis: textVal_(v.kategori), make: textVal_(v.make), model: textVal_(v.model),
      pic_nama: textVal_(v.pic_nama), dilupus: isDeleted_(v), state: map[String(v.asset_no)] || maintState_([])
    };
  }).sort(function (a, b) { return Number(a.kenderaan_no.slice(1)) - Number(b.kenderaan_no.slice(1)); });
  return { hari_ini: todayIso_(), kenderaan: kenderaan, rekod: rows.map(function (m) { return maintPublic_(m, user); }).sort(maintOrder_) };
}

// ---------------------------------------------------------------- semakan input

function cleanKos_(v, required) {
  var s = String(v === null || v === undefined ? '' : v).replace(/RM/i, '').replace(/[,\s]/g, '');
  if (!s) { if (required) throw httpError_(400, 'Kos wajib diisi (isi 0 jika percuma / warranty)'); return ''; }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw httpError_(400, 'Kos mesti nombor, contoh 1108.00');
  var n = Number(s);
  if (n > MAINT_KOS_MAX) throw httpError_(400, 'Kos melebihi RM' + MAINT_KOS_MAX);
  return Math.round(n * 100) / 100;
}
function cleanOdo_(v) {
  var s = String(v === null || v === undefined ? '' : v).replace(/[,\s]/g, '');
  if (!s) return '';
  if (!/^\d+$/.test(s) || Number(s) > MAINT_ODO_MAX) throw httpError_(400, 'Odometer mesti nombor bulat (km)');
  return Number(s);
}
function pastDate_(v, label, required) {
  var d = cleanDate_(v, label, required);
  if (d && d > todayIso_()) throw httpError_(400, label + ' tak boleh pada masa depan');
  return d;
}

function appendMaint_(ss, v, f, user, now) {
  var sh = maintSheet_(ss);
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var o = Object.assign({
    maint_id: nextId_(ss, 'MNT', 5), kenderaan_no: String(v.asset_no), pic_nama: textVal_(v.pic_nama), dilapor_nama: String(user.nama || ''), dilapor_email: user.email,
    created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: ''
  }, f);
  appendObj_(sh, h, o);
  return o;
}

// ---------------------------------------------------------------- tindakan

/** PIC (kenderaan sendiri) / admin. payload: { kenderaan_no, tahap, masalah, komponen?, odometer?, gambar? } */
function reportMaintenance_(ss, user, p) {
  needKenderaan_(ss);
  maintSheet_(ss);
  var v = mustVehicleNo_(ss, readVehicles_(ss), p.kenderaan_no);
  if (!isAdmin_(user) && !isPic_(v, user)) {
    audit_(user.email, 'FORBIDDEN', 'reportMaintenance', String(v.asset_no));
    throw httpError_(403, 'Hanya PIC kenderaan ini atau admin aset boleh lapor masalah kenderaan ini');
  }
  var f = {
    status: 'Dilapor', tarikh_lapor: todayIso_(), jenis: 'Repair', tahap: pick_(p.tahap, MAINT_TAHAP, 'Tahap'), masalah: cleanNote_(p.masalah, 'Masalah', true),
    komponen: cleanText_(p.komponen, 'Komponen', LIMITS.teks, false), odometer: cleanOdo_(p.odometer)
  };
  var up = optUpload_(p.gambar, 'Gambar');
  if (up && up.mime === 'application/pdf') throw httpError_(400, 'Gambar: hanya gambar dibenarkan');
  f.gambar_file_id = up ? storeFile_(up, 'AST-' + String(v.asset_no), 'maintenance') : '';
  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    saved = appendMaint_(ss, v, f, user, nowIso_());
  } catch (e) {
    trashFile_(f.gambar_file_id);
    throw e;
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'REPORT_MAINTENANCE', saved.maint_id, textVal_(v.serial_no) + ' ' + f.tahap + ': ' + f.masalah.slice(0, 100));
  var emel = false;
  if (!isAdmin_(user)) {
    try { emel = notifyMaintenance_(ss, v, saved, user); } catch (e2) { Logger.log('Emel maintenance gagal: ' + e2); }
  }
  return { rekod: maintPublic_(saved, user), emel_admin: emel };
}

/**
 * Admin: rekod baharu (terus mana-mana status) atau kemas kini.
 * payload: { maint_id? | kenderaan_no, status, jenis, tahap?, masalah, komponen?, odometer?, tarikh_lapor?, bengkel?, tarikh_hantar?,
 *            tarikh_siap?, kerja_dibuat?, kos?, no_invois?, invois?, quotation?, gambar? }
 * Medan yang tak dihantar semasa kemas kini kekal. Fail diganti: fail lama kekal dalam Drive.
 * Di bengkel: bengkel + tarikh hantar wajib. Siap: tarikh siap, kerja dibuat, kos wajib (invois digalakkan).
 */
function saveMaintenance_(ss, user, p) {
  needKenderaan_(ss);
  var sh0 = maintSheet_(ss);
  var id = String(p.maint_id || '').trim();
  var status = pick_(p.status, MAINT_OPEN.concat(['Siap']), 'Status');
  var cur0 = id ? findMaint_(readTable_(sh0).rows, id) : null;
  var v = cur0 ? null : mustVehicleNo_(ss, readVehicles_(ss), p.kenderaan_no);
  var ref = 'AST-' + String(cur0 ? cur0.kenderaan_no : v.asset_no);
  var ups = {
    gambar_file_id: optUpload_(p.gambar, 'Gambar'), invois_file_id: optUpload_(p.invois, 'Invois'), quotation_file_id: optUpload_(p.quotation, 'Quotation')
  };
  if (ups.gambar_file_id && ups.gambar_file_id.mime === 'application/pdf') throw httpError_(400, 'Gambar: hanya gambar dibenarkan');

  /** Semak semua medan terhadap rekod semasa (dipanggil sebelum simpan fail, dan sekali lagi dalam kunci). */
  var build = function (cur) {
    var val = function (k) { return p[k] !== undefined ? p[k] : cur ? cur[k] : ''; };
    var txt = function (k) { return p[k] !== undefined ? p[k] : cur ? textVal_(cur[k]) : ''; };
    var dt = function (k) { return p[k] !== undefined ? p[k] : cur ? dateStr_(cur[k]) : ''; };
    if (cur && String(cur.status) === 'Dibatal') throw httpError_(409, 'Rekod ini sudah dibatalkan');
    var siap = status === 'Siap', f = { status: status };
    f.jenis = pick_(val('jenis'), MAINT_JENIS, 'Jenis');
    f.tahap = siap ? String(val('tahap') || '') : pick_(val('tahap'), MAINT_TAHAP, 'Tahap');
    if (siap && f.tahap) pick_(f.tahap, MAINT_TAHAP, 'Tahap');
    f.masalah = cleanNote_(txt('masalah'), 'Masalah / sebab', !siap);
    f.komponen = cleanText_(txt('komponen'), 'Komponen', LIMITS.teks, false);
    f.odometer = cleanOdo_(val('odometer'));
    f.bengkel = cleanText_(txt('bengkel'), 'Bengkel', LIMITS.teks, status === 'Di bengkel');
    f.tarikh_hantar = status === 'Dilapor' ? '' : pastDate_(dt('tarikh_hantar'), 'Tarikh hantar', !siap);
    f.tarikh_siap = siap ? pastDate_(dt('tarikh_siap'), 'Tarikh siap', true) : '';
    f.tarikh_lapor = pastDate_(dt('tarikh_lapor'), 'Tarikh lapor', false) || f.tarikh_hantar || f.tarikh_siap || todayIso_();
    f.kerja_dibuat = cleanNote_(txt('kerja_dibuat'), 'Kerja dibuat', siap);
    f.kos = cleanKos_(val('kos'), siap);
    f.no_invois = cleanText_(txt('no_invois'), 'No. invois', LIMITS.teks, false);
    if (f.tarikh_hantar && f.tarikh_hantar < f.tarikh_lapor) throw httpError_(400, 'Tarikh hantar tak boleh sebelum tarikh lapor');
    if (f.tarikh_siap && f.tarikh_siap < (f.tarikh_hantar || f.tarikh_lapor)) throw httpError_(400, 'Tarikh siap tak boleh sebelum tarikh hantar / lapor');
    return f;
  };
  build(cur0);

  var stored = [], saved, plat;
  var lock = LockService.getScriptLock();
  try {
    Object.keys(ups).forEach(function (k) {
      if (ups[k]) { ups[k] = storeFile_(ups[k], ref, 'maintenance'); stored.push(ups[k]); }
    });
    lock.waitLock(10000);
    try {
      var t = readTable_(maintSheet_(ss));
      var cur = id ? findMaint_(t.rows, id) : null;
      var f = build(cur);
      var no = String(cur ? cur.kenderaan_no : v.asset_no);
      if (f.no_invois) {
        var dup = t.rows.filter(function (m) {
          return !isDeleted_(m) && String(m.status) !== 'Dibatal' && String(m.kenderaan_no) === no && String(m.maint_id) !== id &&
            textVal_(m.no_invois).trim().toUpperCase() === f.no_invois.toUpperCase();
        })[0];
        if (dup) throw httpError_(409, 'No. invois ' + f.no_invois + ' sudah direkod untuk kenderaan ini (' + dup.maint_id + ')');
      }
      Object.keys(ups).forEach(function (k) { if (ups[k]) f[k] = ups[k]; });
      var now = nowIso_();
      if (cur) {
        Object.assign(f, { updated_at: now, updated_by: user.email });
        updateRowObj_(maintSheet_(ss), t.header, cur._row, f);
        saved = Object.assign({}, cur, f);
      } else {
        saved = appendMaint_(ss, v, f, user, now);
      }
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    stored.forEach(trashFile_);
    throw e;
  }
  audit_(user.email, id ? 'UPDATE_MAINTENANCE' : 'CREATE_MAINTENANCE', saved.maint_id,
    String(saved.kenderaan_no) + ' ' + (cur0 && String(cur0.status) !== status ? cur0.status + ' -> ' : '') + status + (saved.kos !== '' && saved.kos !== undefined ? '; kos ' + saved.kos : '') +
    (cur0 && String(cur0.kos) !== String(saved.kos) ? ' (sebelum: ' + (cur0.kos === '' ? '-' : cur0.kos) + ')' : '') + (stored.length ? '; ' + stored.length + ' fail baharu' : ''));
  return maintPublic_(saved, user);
}

/** Admin: batalkan rekod tersalah. Baris dan fail kekal; tidak dikira dalam kos / keadaan. */
function cancelMaintenance_(ss, user, p) {
  var sebab = cleanText_(p.sebab, 'Sebab', LIMITS.sebab, true);
  if (sebab.length < 3) throw httpError_(400, 'Sebab wajib diisi (sekurang-kurangnya 3 aksara)');
  var sh = maintSheet_(ss);
  var m;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    m = findMaint_(t.rows, p.maint_id);
    if (String(m.status) === 'Dibatal') throw httpError_(409, 'Rekod ini sudah dibatalkan');
    updateRowObj_(sh, t.header, m._row, { status: 'Dibatal', sebab_batal: sebab, updated_at: nowIso_(), updated_by: user.email });
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'CANCEL_MAINTENANCE', String(m.maint_id), String(m.kenderaan_no) + ' (' + m.status + (m.kos !== '' ? ', kos ' + m.kos : '') + '): ' + sebab);
  return { maint_id: String(m.maint_id), status: 'Dibatal' };
}

/** Fail rekod: { maint_id, medan: gambar | invois | quotation }. Pulang ID fail; semak kebenaran. */
function maintFileId_(ss, user, p, deny) {
  var medan = String(p.medan || '');
  if (['gambar', 'invois', 'quotation'].indexOf(medan) < 0) throw httpError_(400, 'Jenis fail tak sah');
  var what = 'maintenance ' + medan + ' ' + String(p.maint_id || '');
  if (!canAudit_(user) && medan !== 'gambar') deny(what);
  var m = findMaint_(maintRows_(ss), p.maint_id);
  if (!canAudit_(user) && !isPic_(findVehicle_(ss, m.kenderaan_no), user)) deny(what);
  return String(m[medan + '_file_id'] || '');
}

// ---------------------------------------------------------------- import rekod lama (jalankan dari editor)

/**
 * importMaintenance: rekod repair lama dari tab IMPORT_MAINTENANCE. Lajur: no_plat, tarikh, kos (wajib);
 * jenis, komponen, kerja_dibuat, bengkel, no_invois, odometer, catatan (pilihan).
 * Setiap baris jadi rekod Siap. Selamat dijalankan semula: plat + tarikh + kos yang sudah direkod dilangkau.
 * Plat yang belum didaftar dalam tab Kenderaan dilangkau dengan amaran. Tab IMPORT_* boleh dipadam selepas semakan.
 */
function importMaintenance() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  assertEnvMatchesSpreadsheet_(ss);
  if (!ss.getSheetByName(MAINT_TAB)) throw new Error('Jalankan setupSystem() dahulu: tab Maintenance belum wujud.');
  var data = readImportTab_(ss, 'IMPORT_MAINTENANCE');
  var out = [], warn = [], skipped = 0, total = 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var plates = {}, have = {}, seen = {};
    liveVehicles_(readVehicles_(ss)).forEach(function (v) { plates[compactLoc_(textVal_(v.serial_no))] = v; });
    var sh = sheet_(ss, MAINT_TAB);
    var t = readTable_(sh);
    var keyOf = function (no, d, kos) { return no + '|' + d + '|' + Number(kos).toFixed(2); };
    t.rows.forEach(function (m) {
      if (isDeleted_(m) || String(m.status) !== 'Siap') return;
      var k = keyOf(m.kenderaan_no, dateStr_(m.tarikh_siap), m.kos);
      have[k] = (have[k] || 0) + 1;
    });
    var now = nowIso_(), by = currentUserEmail_(), today = todayIso_();
    data.forEach(function (o, i) {
      var plat = normPlate_(col_(o, ['no_plat'].concat(PLATE_HEADERS))), line = 'baris ' + (i + 2) + ' (' + (plat || 'tiada plat') + ')';
      var tRaw = col_(o, ['tarikh', 'tarikh_siap', 'date']), kRaw = col_(o, ['kos', 'repair cost', 'cost', 'amaun']);
      if (!plat && tRaw === '' && kRaw === '') return;
      var v = plates[compactLoc_(plat)];
      if (!v) { warn.push(line + ': plat belum didaftar dalam Kenderaan, dilangkau'); return; }
      var d = oldDate_(tRaw);
      if (!validDate_(d) || d > today) { warn.push(line + ': tarikh "' + tRaw + '" tak sah, dilangkau'); return; }
      var f;
      try {
        f = { kos: cleanKos_(kRaw, true), odometer: cleanOdo_(col_(o, ['odometer'])) };
      } catch (e) { warn.push(line + ': ' + e.message + ', dilangkau'); return; }
      var k = keyOf(v.asset_no, d, f.kos);
      seen[k] = (seen[k] || 0) + 1;
      if (seen[k] <= (have[k] || 0)) { skipped++; return; }
      var jenis = String(col_(o, ['jenis'])).trim();
      if (jenis && MAINT_JENIS.indexOf(jenis) < 0) { warn.push(line + ': jenis "' + jenis + '" ditukar ke Repair'); jenis = ''; }
      total += f.kos;
      out.push(Object.assign(f, {
        kenderaan_no: String(v.asset_no), pic_nama: textVal_(v.pic_nama), status: 'Siap', tarikh_lapor: d, tarikh_siap: d, jenis: jenis || 'Repair',
        komponen: String(col_(o, ['komponen'])).trim().slice(0, LIMITS.teks), masalah: String(col_(o, ['catatan', 'masalah'])).trim().slice(0, LIMITS.catatan),
        kerja_dibuat: String(col_(o, ['kerja_dibuat', 'kerja'])).trim().slice(0, LIMITS.catatan), bengkel: String(col_(o, ['bengkel'])).trim().slice(0, LIMITS.teks),
        no_invois: String(col_(o, ['no_invois', 'invois'])).trim().slice(0, LIMITS.teks), dilapor_nama: '(import)', dilapor_email: by,
        created_at: now, created_by: by, updated_at: now, updated_by: by, deleted: 'FALSE', deleted_reason: ''
      }));
    });
    var ids = reserveIds_(ss, 'MNT', out.length);
    out.forEach(function (m, i) { m.maint_id = ids[i]; });
    appendRowsObj_(sh, t.header, out);
  } finally {
    lock.releaseLock();
  }
  var msg = 'importMaintenance: ' + out.length + ' rekod ditambah, jumlah RM' + total.toFixed(2) + '; ' + skipped + ' dilangkau (sudah direkod).' + (warn.length ? ' Amaran: ' + warn.join(' | ') : '');
  audit_(currentUserEmail_(), 'IMPORT_MAINTENANCE', String(out.length), 'RM' + total.toFixed(2) + '; ' + skipped + ' dilangkau; ' + warn.length + ' amaran');
  Logger.log(msg);
  return { ditambah: out.length, jumlah: Math.round(total * 100) / 100, dilangkau: skipped, amaran: warn };
}
