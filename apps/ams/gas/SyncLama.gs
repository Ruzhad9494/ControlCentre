/**
 * SyncLama.gs - sync PERALATAN dari database AMS lama yang masih dikemas kini oleh pengguna lama (21/12/2026).
 * Jalankan dari editor Apps Script (atau trigger harian). Tidak dipanggil dari web app.
 *
 * Sumber (pilih satu):
 *   A. Script Property AMS_LAMA_SPREADSHEET_ID = ID spreadsheet AMS lama (kongsi spreadsheet itu kepada akaun sistem
 *      sebagai Viewer). Tab: Script Property AMS_LAMA_TAB (lalai MASTERLIST). Boleh dijadualkan harian (pasangSyncHarian).
 *   B. Tiada property: salin MASTERLIST lama ke tab IMPORT_MASTERLIST dalam VP-AMS (Paste special > Values only).
 * Langkah: semakSyncLama() (TIADA perubahan; laporan dalam tab SYNC_LAMA_LAPORAN) -> semak laporan -> syncLama().
 *
 * Padanan baris lama ke aset AMS (ikut turutan):
 *   1. no_lama = No lama (sudah dipaut oleh sync sebelum ini)
 *   2. asset_no = No lama, belum dipaut, no. siri serasi (aset dari importMasterlist)
 *   3. no. siri sama dengan SATU aset peralatan yang belum dipaut (aset yang didaftar manual dalam AMS)
 *   4. tiada padanan: aset baharu (asset_no = No lama jika belum diguna, jika tidak nombor baharu), no_lama = No lama
 * Gabungan 3 hala (asas = salinan sync terakhir, tab _SyncLama):
 *   - Kali pertama (tiada asas): nilai lama yang tidak kosong dan berbeza diguna (sistem lama = sumber terkini).
 *   - Lama berubah, AMS tidak berubah -> nilai lama diguna. Kedua-dua berubah -> AMS dikekalkan + KONFLIK (dilapor sekali).
 *   - Kalibrasi: tarikh luput lebih lewat menang (+ baris CalibrationLog). Audit: tarikh audit lebih lewat menang (+ baris Audits).
 *   - Pinjaman (status, pemegang, lokasi semasa): dilangkau jika ada pinjaman aktif dalam AMS.
 * TIDAK disentuh: kenderaan, Rak/Level, PIC, roadtax, catatan. Aset yang dilupus dalam AMS tidak dihidupkan semula.
 * Aset AMS yang hilang dari sistem lama: dilaporkan sahaja (tidak dilupus automatik).
 * Kawalan: jika lebih 50% aset yang dipaut akan berubah medan utama (kategori, make, model, no. siri, lokasi asal),
 * sync dibatalkan (kemungkinan tab / lajur salah). Jika memang betul: syncLamaPaksa().
 */

var SYNC_REPORT_TAB = 'SYNC_LAMA_LAPORAN';
var SYNC_MASTER = ['kategori', 'make', 'model', 'serial_no', 'lokasi_asal'];
var SYNC_LOAN = ['status_pinjaman', 'pemegang_nama', 'lokasi_semasa'];
var SYNC_FIELDS = SYNC_MASTER.concat(['photo_file_id', 'calib_expiry', 'calib_by', 'cert_file_id',
  'last_audit_date', 'audit_status', 'audit_remark', 'audit_photo_file_id'], SYNC_LOAN);
var SYNC_DATES = ['calib_expiry', 'last_audit_date'];
var SYNC_BY = 'sync-lama';

/** Semakan sahaja: tiada perubahan pada Assets. Laporan dalam tab SYNC_LAMA_LAPORAN. */
function semakSyncLama() { return runSyncLama_({ apply: false }); }
/** Sync sebenar. Selamat dijalankan berulang kali. */
function syncLama() { return runSyncLama_({ apply: true }); }
/** Sync walaupun lebih 50% aset berubah (selepas anda semak laporan semakSyncLama dan pasti betul). */
function syncLamaPaksa() { return runSyncLama_({ apply: true, force: true }); }

/** Trigger harian (pasangSyncHarian). Emel admin hanya bila ada konflik / perlu semak / dibatalkan / gagal. */
function syncLamaHarian() {
  var s;
  try {
    var r = runSyncLama_({ apply: true });
    if (r.konflik || r.semak || r.dibatal) {
      s = settingsMap_(SpreadsheetApp.openById(prop_('SPREADSHEET_ID')));
      mail_(s.admin_notify_emails, '[Voltake AMS] Sync sistem lama: ' + (r.dibatal ? 'DIBATALKAN' : (r.konflik + r.semak) + ' perkara perlu disemak'),
        r.ringkasan + '\n\nButiran dalam tab ' + SYNC_REPORT_TAB + ' (spreadsheet VP-AMS).' + MAIL_FOOT);
    }
    return r;
  } catch (e) {
    try {
      s = settingsMap_(SpreadsheetApp.openById(prop_('SPREADSHEET_ID')));
      mail_(s.admin_notify_emails, '[Voltake AMS] Sync sistem lama GAGAL', 'Ralat: ' + (e && e.message ? e.message : e) + MAIL_FOOT);
    } catch (e2) { Logger.log('Emel ralat sync gagal: ' + e2); }
    throw e;
  }
}

/** Pasang sync harian 6:00 pagi (perlukan Script Property AMS_LAMA_SPREADSHEET_ID). Tiada pendua. */
function pasangSyncHarian() {
  if (!optProp_('AMS_LAMA_SPREADSHEET_ID', '')) throw new Error('Isi Script Property AMS_LAMA_SPREADSHEET_ID dahulu: sync harian perlukan akses terus ke spreadsheet AMS lama.');
  var have = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'syncLamaHarian'; });
  if (!have) ScriptApp.newTrigger('syncLamaHarian').timeBased().everyDays(1).atHour(6).create();
  Logger.log(have ? 'Sync harian sudah dipasang.' : 'Sync harian dipasang: setiap hari 6:00 pagi.');
  return !have;
}

/** Hentikan sync harian (contoh selepas semua pengguna lama berpindah ke sistem baharu). */
function hentikanSyncHarian() {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncLamaHarian') { ScriptApp.deleteTrigger(t); n++; }
  });
  Logger.log(n ? 'Sync harian dihentikan.' : 'Tiada sync harian untuk dihentikan.');
  return n;
}

// ---------------------------------------------------------------- baca sumber lama

function readOldMaster_(ss) {
  var id = optProp_('AMS_LAMA_SPREADSHEET_ID', '');
  var sh, src;
  if (id) {
    var tab = optProp_('AMS_LAMA_TAB', 'MASTERLIST');
    var old;
    try { old = SpreadsheetApp.openById(id); } catch (e) {
      throw new Error('Tak dapat buka spreadsheet AMS lama. Pastikan ia dikongsi kepada akaun sistem (Viewer) dan AMS_LAMA_SPREADSHEET_ID betul.');
    }
    sh = old.getSheetByName(tab);
    if (!sh) throw new Error('Tab "' + tab + '" tiada dalam spreadsheet AMS lama. Tetapkan Script Property AMS_LAMA_TAB.');
    src = 'spreadsheet AMS lama, tab ' + tab;
  } else {
    sh = ss.getSheetByName('IMPORT_MASTERLIST');
    if (!sh) throw new Error('Tiada sumber: isi Script Property AMS_LAMA_SPREADSHEET_ID, atau salin MASTERLIST lama ke tab IMPORT_MASTERLIST.');
    src = 'tab IMPORT_MASTERLIST';
  }
  if (sh.getLastRow() < 2) throw new Error('Sumber kosong: ' + src);
  var values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var hi = -1;
  for (var i = 0; i < Math.min(5, values.length) && hi < 0; i++) {
    var cells = values[i].map(function (h) { return String(h).trim().toLowerCase(); });
    var hasNo = cells.indexOf('no') >= 0 || cells.indexOf('no.') >= 0;
    var others = ['make', 'model', 'serial no', 'serial no.', 'serial'].filter(function (c) { return cells.indexOf(c) >= 0; }).length;
    if (hasNo && others >= 2) hi = i;
  }
  if (hi < 0) throw new Error('Header tak dikenali dalam ' + src + ': perlu lajur "No" dan sekurang-kurangnya dua daripada Make / Model / Serial No.');
  var header = values[hi].map(function (h) { return String(h).trim().toLowerCase(); });
  var rows = values.slice(hi + 1).map(function (row, j) {
    var o = { _line: hi + 2 + j };
    header.forEach(function (h, k) { if (h && !Object.prototype.hasOwnProperty.call(o, h)) o[h] = row[k]; });
    return o;
  });
  return { src: src, rows: rows };
}

/** Baris lama -> medan AMS. Pemetaan SAMA dengan importMasterlist (supaya tiada beza palsu). */
function mapOld_(o) {
  var sp = String(col_(o, ['status pinjaman'])).trim().toLowerCase();
  var status = sp === 'dipinjam' ? 'Dipinjam' : sp.indexOf('menunggu') === 0 ? 'Menunggu pengesahan' : 'Tersedia';
  var asal = String(col_(o, ['location origin', 'location', 'lokasi'])).trim();
  var holder = String(col_(o, ['current holder'])).trim();
  var auditStat = String(col_(o, ['audit status'])).trim();
  return {
    no: String(col_(o, ['no', 'no.'])).trim(),
    kategori: String(col_(o, ['category', 'kategori'])).trim(),
    make: String(col_(o, ['make'])).trim(),
    model: String(col_(o, ['model'])).trim(),
    serial_no: String(col_(o, ['serial no', 'serial no.', 'serial'])).trim(),
    lokasi_asal: asal,
    photo_file_id: driveIdFromUrl_(col_(o, ['test set picture', 'picture', 'gambar'])),
    calib_expiry: oldDate_(col_(o, ['expired date', 'expiry date', 'tarikh luput'])),
    calib_by: String(col_(o, ['calibration by', 'calib by'])).trim(),
    cert_file_id: driveIdFromUrl_(col_(o, ['cert', 'certificate', 'sijil'])),
    last_audit_date: oldDate_(col_(o, ['last audit date', 'last audit'])),
    audit_status: AUDIT_KEADAAN.indexOf(auditStat) >= 0 ? auditStat : '',
    audit_remark: String(col_(o, ['remark'])).trim(),
    audit_photo_file_id: driveIdFromUrl_(col_(o, ['audit picture', 'audit image', 'audit img'])),
    status_pinjaman: status,
    pemegang_nama: status === 'Tersedia' || holder === '-' ? '' : holder,
    lokasi_semasa: String(col_(o, ['current location'])).trim() || asal
  };
}

// ---------------------------------------------------------------- bandingan

function serialKey_(v) { return String(v === null || v === undefined ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, ''); }

/** No. siri serasi: salah satu kosong / N/A, atau sama (abaikan huruf besar, ruang, tanda). */
function serialOk_(a, b) {
  var x = textVal_(a).trim(), y = String(b || '').trim();
  if (!x || !y || isNA_(x) || isNA_(y)) return true;
  return serialKey_(x) === serialKey_(y);
}

function syncNorm_(f, v) {
  var s = String(v === null || v === undefined ? '' : v).trim().replace(/\s+/g, ' ');
  return f === 'serial_no' ? s.toUpperCase() : s;
}
function syncSame_(f, a, b) { return syncNorm_(f, a) === syncNorm_(f, b); }

function amsVal_(r, f) {
  if (SYNC_DATES.indexOf(f) >= 0) return dateStr_(r[f]);
  if (f === 'status_pinjaman') return statusPinjaman_(r);
  return textVal_(r[f]).trim();
}

function baseVal_(base, f) { return base && base[f] !== undefined && base[f] !== null ? String(base[f]) : ''; }

/**
 * Rancang perubahan untuk satu aset. Pulang { ch: {medan: nilai}, konflik: [..], nota: [..], calLog, auditRow }.
 * base = null pada sync pertama aset ini.
 */
function mergePlan_(r, rec, base, activeLoan) {
  var ch = {}, konflik = [], nota = [];
  var merge3 = function (f) {
    var o = rec[f], a = amsVal_(r, f);
    if (syncSame_(f, o, a)) return;
    if (!base) {
      if (o === '') return;
      if (f === 'photo_file_id' && a) return;   // sync pertama: gambar AMS (mungkin gambar audit baharu) kekal
      ch[f] = o;
      return;
    }
    var b = baseVal_(base, f);
    if (syncSame_(f, o, b)) return;            // lama tak berubah sejak sync lepas: perubahan AMS kekal
    if (syncSame_(f, a, b)) {                  // AMS tak berubah: guna nilai lama
      if (o === '' && SYNC_MASTER.indexOf(f) >= 0) { nota.push(f + ' dikosongkan dalam sistem lama: nilai AMS dikekalkan'); return; }
      ch[f] = o;
      return;
    }
    konflik.push(f + ': AMS "' + a + '", lama "' + o + '"');
  };
  SYNC_MASTER.concat(['photo_file_id']).forEach(merge3);
  // kalibrasi: tarikh luput lebih lewat menang
  var calLog = false;
  var oE = rec.calib_expiry, aE = amsVal_(r, 'calib_expiry');
  if (oE && (!aE || oE > aE)) {
    ch.calib_expiry = oE;
    if (rec.calib_by) ch.calib_by = rec.calib_by;
    if (rec.cert_file_id) ch.cert_file_id = rec.cert_file_id;
    calLog = true;
  } else if (oE && oE === aE) {
    ['calib_by', 'cert_file_id'].forEach(merge3);
  }
  // audit: tarikh audit lebih lewat menang
  var auditRow = false;
  var oA = rec.last_audit_date, aA = amsVal_(r, 'last_audit_date');
  if (oA && (!aA || oA > aA)) {
    ch.last_audit_date = oA;
    ch.audit_status = rec.audit_status;
    ch.audit_remark = rec.audit_remark;
    if (rec.audit_photo_file_id) ch.audit_photo_file_id = rec.audit_photo_file_id;
    auditRow = true;
  } else if (oA && oA === aA) {
    ['audit_status', 'audit_remark', 'audit_photo_file_id'].forEach(merge3);
  }
  // pinjaman: satu unit (status + pemegang + lokasi semasa)
  var loanDiff = SYNC_LOAN.some(function (f) { return !syncSame_(f, rec[f], amsVal_(r, f)); });
  if (loanDiff) {
    if (activeLoan) {
      nota.push('pinjaman aktif dalam AMS: status pinjaman sistem lama (' + rec.status_pinjaman + ') diabaikan');
    } else {
      var oldChanged = !base || SYNC_LOAN.some(function (f) { return !syncSame_(f, rec[f], baseVal_(base, f)); });
      var amsChanged = !!base && SYNC_LOAN.some(function (f) { return !syncSame_(f, amsVal_(r, f), baseVal_(base, f)); });
      if (oldChanged && !amsChanged) {
        SYNC_LOAN.forEach(function (f) { ch[f] = rec[f]; });
        ch.pemegang_email = '';
      } else if (oldChanged && amsChanged) {
        konflik.push('pinjaman: AMS "' + amsVal_(r, 'status_pinjaman') + ' @ ' + amsVal_(r, 'lokasi_semasa') + '", lama "' + rec.status_pinjaman + ' @ ' + rec.lokasi_semasa + '"');
      }
    }
  }
  return { ch: ch, konflik: konflik, nota: nota, calLog: calLog, auditRow: auditRow };
}

function describeCh_(r, ch) {
  return Object.keys(ch).filter(function (f) { return f !== 'pemegang_email'; }).map(function (f) {
    return f + ': "' + amsVal_(r, f) + '" -> "' + ch[f] + '"';
  }).join('; ');
}

/** Tempah n ID berjujukan sekali gus (satu tulisan _Counters). Pemanggil MESTI memegang kunci skrip. */
function reserveIds_(ss, prefix, n) {
  if (!n) return [];
  var sh = sheet_(ss, '_Counters');
  var key = prefix + '-' + Utilities.formatDate(new Date(), VP_TZ, 'yyyy');
  var t = readTable_(sh);
  var hit = t.rows.filter(function (r) { return r.key === key; })[0];
  var start = hit ? (parseInt(hit.value, 10) || 0) : 0;
  if (hit) updateObj_(sh, t.header, hit._row, { value: start + n });
  else appendObj_(sh, t.header, { key: key, value: start + n });
  var out = [];
  for (var i = 1; i <= n; i++) {
    var num = String(start + i);
    while (num.length < 5) num = '0' + num;
    out.push(key + '-' + num);
  }
  return out;
}

// ---------------------------------------------------------------- jalankan

function runSyncLama_(opt) {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  assertEnvMatchesSpreadsheet_(ss);
  var old = readOldMaster_(ss);
  var res;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    res = syncPlanApply_(ss, old, opt);
  } finally {
    lock.releaseLock();
  }
  writeSyncReport_(ss, res);
  if (opt.apply && !res.dibatal && (res.baru || res.kemaskini)) {
    audit_(currentUserEmail_(), 'SYNC_LAMA', String(res.baru + res.kemaskini), res.ringkasan);
  }
  Logger.log(res.ringkasan + ' Butiran: tab ' + SYNC_REPORT_TAB + '.');
  return res;
}

function syncPlanApply_(ss, old, opt) {
  var sh = sheet_(ss, 'Assets');
  var t = readTable_(sh);
  if (t.header.indexOf('no_lama') < 0) throw new Error('Jalankan setupSystem() dahulu: lajur no_lama belum wujud.');
  var snapSh = sheet_(ss, '_SyncLama');
  var snap = {};
  readTable_(snapSh).rows.forEach(function (x) {
    var k = String(x.no_lama).trim();
    if (!k) return;
    try { snap[k] = { asset_no: String(x.asset_no), data: JSON.parse(String(x.data || '{}')) }; } catch (e) { /* rosak: dianggap tiada asas */ }
  });
  var active = {};
  movementsRows_(ss).forEach(function (m) { if (['Dipinjam', 'Menunggu pengesahan'].indexOf(String(m.status)) >= 0) active[String(m.asset_no)] = true; });

  var byNoLama = {}, byAssetNo = {}, bySerial = {};
  var maxNum = 0;
  var noteNum = function (v) { var s = String(v).trim(), n = parseInt(s, 10); if (isFinite(n) && String(n) === s && n > maxNum) maxNum = n; };
  t.rows.forEach(function (r) {
    var no = String(r.asset_no);
    if (!no) return;
    noteNum(no);
    if (!byAssetNo[no] || isDeleted_(byAssetNo[no])) byAssetNo[no] = r;
    if (isVehicle_(r)) return;
    var nl = textVal_(r.no_lama).trim();
    if (nl) { if (!byNoLama[nl] || isDeleted_(byNoLama[nl])) byNoLama[nl] = r; return; }
    if (isDeleted_(r)) return;
    var sk = serialKey_(r.serial_no);
    if (sk && !isNA_(r.serial_no)) (bySerial[sk] = bySerial[sk] || []).push(r);
  });
  old.rows.forEach(function (o) { noteNum(col_(o, ['no', 'no.'])); });

  var report = [];
  var add = function (jenis, noLama, assetNo, butiran) { report.push([jenis, noLama, assetNo, butiran]); };
  var claimed = {}, seenNo = {}, usedNo = {};
  var plans = [], creates = [];
  old.rows.forEach(function (o) {
    var rec = mapOld_(o);
    if (!rec.make && !rec.model && !rec.serial_no) return;   // baris kosong
    if (!rec.no) { add('AMARAN', '', '', 'Baris ' + o._line + ': tiada No, dilangkau (' + [rec.make, rec.model, rec.serial_no].join(' ') + ')'); return; }
    if (seenNo[rec.no]) { add('AMARAN', rec.no, '', 'No berulang dalam sistem lama (baris ' + o._line + '), dilangkau'); return; }
    seenNo[rec.no] = true;
    var r = byNoLama[rec.no] || null, how = 'no_lama';
    if (r && !isDeleted_(r) && !serialOk_(r.serial_no, rec.serial_no)) {
      claimed[r._row] = true;
      add('SEMAK', rec.no, r.asset_no, 'No. siri berbeza: AMS "' + textVal_(r.serial_no) + '", lama "' + rec.serial_no + '". Jika aset sama, betulkan no. siri dalam AMS. Dilangkau.');
      return;
    }
    if (!r) {
      var c2 = byAssetNo[rec.no];
      if (c2 && !isVehicle_(c2) && !textVal_(c2.no_lama).trim() && !claimed[c2._row] && serialOk_(c2.serial_no, rec.serial_no)) { r = c2; how = 'asset_no'; }
    }
    if (!r && rec.serial_no && !isNA_(rec.serial_no)) {
      var cands = (bySerial[serialKey_(rec.serial_no)] || []).filter(function (x) { return !claimed[x._row]; });
      if (cands.length > 1) {
        add('AMARAN', rec.no, cands.map(function (x) { return x.asset_no; }).join(','), 'No. siri ' + rec.serial_no + ' berulang dalam AMS: tak dapat dipadankan. Lupus / betulkan pendua dahulu. Dilangkau.');
        return;
      }
      if (cands.length === 1) { r = cands[0]; how = 'serial'; }
    }
    if (r) {
      claimed[r._row] = true;
      if (isDeleted_(r)) { add('DILUPUS', rec.no, r.asset_no, 'Aset dilupus dalam AMS (' + textVal_(r.deleted_reason) + ') tetapi masih ada dalam sistem lama. Tidak dihidupkan semula.'); return; }
      var base = snap[rec.no] && snap[rec.no].asset_no === String(r.asset_no) ? snap[rec.no].data : null;
      var pl = mergePlan_(r, rec, base, !!active[String(r.asset_no)]);
      var link = !textVal_(r.no_lama).trim();
      plans.push({ r: r, rec: rec, pl: pl, link: link });
      if (Object.keys(pl.ch).length) add('KEMAS KINI', rec.no, r.asset_no, describeCh_(r, pl.ch));
      if (link && how !== 'asset_no') add('PAUT', rec.no, r.asset_no, 'Dipadankan ikut ' + (how === 'serial' ? 'no. siri ' + rec.serial_no : how));
      pl.konflik.forEach(function (k) { add('KONFLIK', rec.no, r.asset_no, k + ' (AMS dikekalkan)'); });
      pl.nota.forEach(function (k) { add('NOTA', rec.no, r.asset_no, k); });
      return;
    }
    var no = rec.no;
    if (byAssetNo[no] || usedNo[no] || /^K\d+$/i.test(no)) no = String(++maxNum);
    usedNo[no] = true;
    creates.push({ rec: rec, asset_no: no });
    add('BARU', rec.no, no, [rec.kategori, rec.make, rec.model].filter(String).join(' ') + ' SN ' + (rec.serial_no || '-') + ' @ ' + (rec.lokasi_asal || '-') + (no !== rec.no ? ' (No ' + rec.no + ' sudah diguna dalam AMS)' : ''));
  });

  // aset AMS yang tiada lagi dalam sistem lama: lapor sahaja
  t.rows.forEach(function (r) {
    if (isDeleted_(r) || isVehicle_(r) || !String(r.asset_no) || claimed[r._row]) return;
    var nl = textVal_(r.no_lama).trim();
    var dariLama = nl || textVal_(r.catatan).indexOf('Diimport dari sistem AMS lama') === 0;
    if (dariLama && !(nl && seenNo[nl])) add('TIADA DALAM LAMA', nl, r.asset_no, 'Aset ada dalam AMS tetapi tiada dalam sistem lama (mungkin dipadam di sana). Tidak dilupus automatik.');
  });

  var masterChanged = plans.filter(function (x) { return SYNC_MASTER.some(function (f) { return Object.prototype.hasOwnProperty.call(x.pl.ch, f); }); }).length;
  var dibatal = !opt.force && plans.length >= 10 && masterChanged / plans.length > 0.5;
  var kemaskini = plans.filter(function (x) { return Object.keys(x.pl.ch).length; }).length;
  var count = function (j) { return report.filter(function (x) { return x[0] === j; }).length; };
  var res = {
    sumber: old.src, mod: !opt.apply ? 'SEMAKAN (tiada perubahan)' : dibatal ? 'DIBATALKAN' : 'DIJALANKAN',
    dipaut: plans.length, baru: creates.length, kemaskini: kemaskini, konflik: count('KONFLIK'), semak: count('SEMAK'),
    dilupus: count('DILUPUS'), tiada_dalam_lama: count('TIADA DALAM LAMA'), amaran: count('AMARAN'), dibatal: !!(opt.apply && dibatal),
    report: report
  };
  if (dibatal) {
    report.unshift(['DIBATAL', '', '', masterChanged + ' daripada ' + plans.length + ' aset akan berubah medan utama (lebih 50%). Kemungkinan tab / lajur salah. ' +
      'Semak laporan ini; jika memang betul jalankan syncLamaPaksa().']);
  }
  res.ringkasan = 'Sync sistem lama (' + res.mod + ', ' + old.src + '): ' + res.dipaut + ' dipadankan, ' + res.baru + ' baharu, ' + res.kemaskini +
    ' dikemas kini, ' + res.konflik + ' konflik, ' + res.semak + ' perlu semak, ' + res.dilupus + ' dilupus dalam AMS, ' + res.tiada_dalam_lama +
    ' tiada dalam sistem lama, ' + res.amaran + ' amaran.';
  if (!opt.apply || dibatal) return res;

  // ---- tulis
  var now = nowIso_(), today = todayIso_();
  plans.forEach(function (x) {
    var f = Object.assign({}, x.pl.ch);
    if (Object.keys(f).length) { f.updated_at = now; f.updated_by = SYNC_BY; }
    if (x.link) f.no_lama = x.rec.no;      // paut sahaja: updated_at tidak diubah
    if (Object.keys(f).length) updateRowObj_(sh, t.header, x.r._row, f);
  });
  appendRowsObj_(sh, t.header, creates.map(function (c) {
    var rec = c.rec;
    return {
      asset_no: c.asset_no, jenis_aset: 'Peralatan', kategori: rec.kategori, make: rec.make, model: rec.model, serial_no: rec.serial_no,
      lokasi_asal: rec.lokasi_asal, lokasi_semasa: rec.lokasi_semasa, pemegang_email: '', pemegang_nama: rec.pemegang_nama, status_pinjaman: rec.status_pinjaman,
      calib_date: '', calib_expiry: rec.calib_expiry, calib_by: rec.calib_by, cert_file_id: rec.cert_file_id, photo_file_id: rec.photo_file_id,
      last_audit_date: rec.last_audit_date, audit_status: rec.audit_status, audit_remark: rec.audit_remark, audit_photo_file_id: rec.audit_photo_file_id,
      catatan: 'Diimport dari sistem AMS lama (sync) ' + today, no_lama: rec.no,
      created_at: now, created_by: SYNC_BY, updated_at: now, updated_by: SYNC_BY, deleted: 'FALSE', deleted_reason: ''
    };
  }));
  var meta = { created_at: now, created_by: SYNC_BY, updated_at: now, updated_by: SYNC_BY, deleted: 'FALSE', deleted_reason: '' };
  var cal = plans.filter(function (x) { return x.pl.calLog; });
  if (cal.length) {
    var calIds = reserveIds_(ss, 'CAL', cal.length);
    var lsh = sheet_(ss, 'CalibrationLog');
    appendRowsObj_(lsh, lsh.getRange(1, 1, 1, lsh.getLastColumn()).getValues()[0].map(String), cal.map(function (x, i) {
      return Object.assign({ log_id: calIds[i], asset_no: String(x.r.asset_no), tarikh_kalibrasi: '', tarikh_luput: x.pl.ch.calib_expiry, calib_by: x.pl.ch.calib_by || textVal_(x.r.calib_by), cert_file_id: x.pl.ch.cert_file_id || '', catatan: 'Sync dari sistem AMS lama' }, meta);
    }));
  }
  var aud = plans.filter(function (x) { return x.pl.auditRow && AUDIT_KEADAAN.indexOf(x.pl.ch.audit_status) >= 0; });
  if (aud.length) {
    var audIds = reserveIds_(ss, 'AUD', aud.length);
    var ash = sheet_(ss, 'Audits');
    appendRowsObj_(ash, ash.getRange(1, 1, 1, ash.getLastColumn()).getValues()[0].map(String), aud.map(function (x, i) {
      return Object.assign({ audit_id: audIds[i], asset_no: String(x.r.asset_no), tarikh: x.pl.ch.last_audit_date, keadaan: x.pl.ch.audit_status, lokasi_ditemui: '', photo_file_id: x.pl.ch.audit_photo_file_id || '', catatan: x.pl.ch.audit_remark, auditor_email: '', auditor_nama: '(sistem lama)' }, meta);
    }));
  }
  // salinan asas untuk sync seterusnya: SEMUA baris yang diproses (termasuk konflik: dilapor sekali sahaja)
  var snapOf = function (rec) { var d = {}; SYNC_FIELDS.forEach(function (f) { d[f] = rec[f]; }); return d; };
  plans.forEach(function (x) { snap[x.rec.no] = { asset_no: String(x.r.asset_no), data: snapOf(x.rec) }; });
  creates.forEach(function (c) { snap[c.rec.no] = { asset_no: c.asset_no, data: snapOf(c.rec) }; });
  var vals = [['no_lama', 'asset_no', 'data', 'synced_at']].concat(Object.keys(snap).map(function (k) {
    return [sanitizeForSheet(k), sanitizeForSheet(snap[k].asset_no), JSON.stringify(snap[k].data), now];
  }));
  snapSh.clearContents();
  if (snapSh.getMaxRows() < vals.length + 1) snapSh.insertRowsAfter(snapSh.getMaxRows(), vals.length + 1 - snapSh.getMaxRows() + 100);
  snapSh.getRange(1, 1, vals.length, 4).setNumberFormat('@');
  snapSh.getRange(1, 1, vals.length, 4).setValues(vals);
  return res;
}

/** Tulis laporan (tab SYNC_LAMA_LAPORAN ditulis semula setiap kali). */
function writeSyncReport_(ss, res) {
  var sh = ss.getSheetByName(SYNC_REPORT_TAB) || ss.insertSheet(SYNC_REPORT_TAB);
  var masa = nowIso_();
  var vals = [['masa', 'jenis', 'no_lama', 'asset_no', 'butiran'], [masa, 'RINGKASAN', '', '', res.ringkasan]]
    .concat(res.report.map(function (x) { return [masa, x[0], x[1], x[2], x[3]]; }))
    .map(function (line) { return line.map(sanitizeForSheet); });
  sh.clearContents();
  if (sh.getMaxRows() < vals.length) sh.insertRowsAfter(sh.getMaxRows(), vals.length - sh.getMaxRows() + 100);
  sh.getRange(1, 1, vals.length, 5).setNumberFormat('@');
  sh.getRange(1, 1, vals.length, 5).setValues(vals);
  sh.setFrozenRows(1);
}
