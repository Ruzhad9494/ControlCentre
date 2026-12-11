/**
 * Setup.gs - setupSystem() untuk VP-Access (BSD 6, IPD task 0.6).
 *
 * Jalankan SEKALI dari editor Apps Script sebagai systems@voltake.com.
 * Idempotent: cipta tab/header yang belum wujud, tambah lajur yang hilang di
 * hujung, seed hanya tab yang masih kosong. TIDAK padam atau ubah data sedia ada.
 */

var HEADER_BG = '#F3F6FA';
var INACTIVE_REPORT_HANDLER = 'monthlyInactiveReport';

function setupSystem() {
  checkConfig();
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  assertEnvMatchesSpreadsheet_(ss);

  var ctx = { now: nowIso_(), by: currentUserEmail_() };
  var report = [];
  // 11/12/2026: UserAccess format lama (satu baris setiap modul) -> matriks. Mesti sebelum semakan header di bawah.
  var mig = migrateUserAccess_(ss, ctx);
  if (mig) report.push(mig);

  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    var created = false;
    if (!sh) { sh = ss.insertSheet(name); created = true; }

    var want = SCHEMA[name];
    var lastCol = sh.getLastColumn();
    var have = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    // Buang sel kosong di hujung header (lajur kosong) supaya tambah lajur bermula selepas header sebenar
    while (have.length && have[have.length - 1] === '') have.pop();

    var missing = want.filter(function (h) { return have.indexOf(h) < 0; });
    if (missing.length) {
      sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground(HEADER_BG);

    var seeded = 0;
    if (sh.getLastRow() <= 1) {
      var rows = buildSeed_(name, ctx);
      if (rows && rows.length) {
        // Seed ikut susunan header SEBENAR dalam Sheet (mungkin berbeza jika lajur ditambah manual)
        var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
        var aligned = rows.map(function (r) {
          return header.map(function (h) {
            var i = want.indexOf(h);
            return i >= 0 ? r[i] : '';
          });
        });
        sh.getRange(2, 1, aligned.length, header.length).setValues(aligned);
        seeded = aligned.length;
      }
    }
    report.push(name + (created ? ' (baru)' : '') + (missing.length && !created ? ' +' + missing.join(',') : '') + (seeded ? ' seed=' + seeded : ''));
  });

  var extraCols = ensureAccessModuleColumns_(ss);
  if (extraCols.length) report.push('UserAccess +' + extraCols.join(','));
  var renamed = refreshAccessNames_(ss);
  if (renamed) report.push('UserAccess nama dikemas kini: ' + renamed);
  var addedKeys = ensureSettingsKeys_(ss);
  if (addedKeys.length) report.push('Settings +' + addedKeys.join(','));
  formatTextColumns_(ss);
  ensureCounters_(ss);
  ensureFolders_();
  ensureTriggers_();
  applyValidation_(ss);

  if (!superadminSeed_()) {
    Logger.log('AMARAN: SEED_SUPERADMIN_EMAIL kosong. Staff/UserAccess tidak di-seed. Isi Script Properties dan jalankan semula.');
  } else {
    Logger.log('Seed superadmin selesai. Padam Script Properties SEED_SUPERADMIN_* sekarang.');
  }
  Logger.log('setupSystem selesai: ' + ss.getName() + ' | ' + report.join(' | '));
  return report;
}

/** google_sub ialah nombor panjang; format teks supaya Sheets tak tukar ke 1.2E+20. */
function formatTextColumns_(ss) {
  var sh = ss.getSheetByName('Staff');
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  ['google_sub', 'staff_id'].forEach(function (f) {
    var col = header.indexOf(f) + 1;
    if (col) sh.getRange(2, col, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
  });
}

/** access belum guna ID berjujukan; tab _Counters disediakan untuk konsistensi corak. */
function ensureCounters_(ss) {
  return ss.getSheetByName('_Counters');
}

/** Pastikan ROOT_FOLDER_ID wujud dan boleh dicapai oleh akaun sistem. */
function ensureFolders_() {
  var folder = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID'));
  return folder.getName();
}

/** Trigger bulanan: laporan staf aktif tak login > N hari (BSD 6). Tiada pendua. */
function ensureTriggers_() {
  var exists = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === INACTIVE_REPORT_HANDLER;
  });
  if (!exists) {
    ScriptApp.newTrigger(INACTIVE_REPORT_HANDLER).timeBased().onMonthDay(1).atHour(8).create();
  }
  ensureBackupTrigger_();   // Backup.gs: Ahad 2:00 pagi (BSD 8)
}

/** Tambah kunci Settings baru (versi kod lebih baru) tanpa sentuh nilai sedia ada. */
function ensureSettingsKeys_(ss) {
  var sh = ss.getSheetByName('Settings');
  if (!sh || sh.getLastRow() < 1) return [];
  var t = readTable_(sh);
  var have = t.rows.map(function (r) { return String(r.key); });
  var added = [];
  SETTINGS_SEED.forEach(function (row) {
    if (have.indexOf(row[0]) >= 0) return;
    appendObj_(sh, t.header, { key: row[0], value: row[1], nota: row[2] });
    added.push(row[0]);
  });
  return added;
}

function applyValidation_(ss) {
  VALIDATIONS.forEach(function (v) {
    var sh = ss.getSheetByName(v[0]);
    if (!sh) return;
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var col = header.indexOf(v[1]) + 1;
    if (!col) return;
    var rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(v[2], true)
      .setAllowInvalid(false)
      .build();
    var rows = Math.max(sh.getMaxRows() - 1, 1);
    sh.getRange(2, col, rows, 1).setDataValidation(rule);
  });
}

function currentUserEmail_() {
  try {
    return Session.getEffectiveUser().getEmail() || 'system';
  } catch (e) {
    return 'system';
  }
}

/**
 * Tukar UserAccess format lama (email, module_id, roles, skop, tamat_pada: satu baris setiap modul) kepada
 * matriks (satu baris setiap staf). Tab lama dinamakan semula `UserAccess_lama` sebagai salinan (tidak dipadam).
 * Baris dipadam / tamat_pada lepas tidak dibawa (sama seperti peraturan akses efektif). Idempotent.
 */
function migrateUserAccess_(ss, ctx) {
  var sh = ss.getSheetByName('UserAccess');
  if (!sh || sh.getLastColumn() < 1) return '';
  var all = readAccessAll_(ss);
  if (!all.legacy) return '';
  var names = {};
  var staffSh = ss.getSheetByName('Staff');
  if (staffSh) readTable_(staffSh).rows.forEach(function (r) { if (!isDeleted_(r)) names[normEmail_(r.email)] = String(unsanitize_(r.nama)); });
  var header = SCHEMA.UserAccess.slice();
  Object.keys(all.byEmail).forEach(function (e) {
    Object.keys(all.byEmail[e].roles).forEach(function (m) {
      var c = uaCol_(m);
      if (header.indexOf(c) < 0) header.splice(header.indexOf('skop'), 0, c);
    });
  });
  var rows = Object.keys(all.byEmail).map(function (e) {
    var a = all.byEmail[e];
    var o = { email: e, nama: names[e] || '', skop: skopCell_(a.scope), created_at: ctx.now, created_by: ctx.by, updated_at: ctx.now, updated_by: ctx.by, deleted: 'FALSE', deleted_reason: '' };
    Object.keys(a.roles).forEach(function (m) { o[uaCol_(m)] = a.roles[m].join(','); });
    return header.map(function (h) { return Object.prototype.hasOwnProperty.call(o, h) ? sanitizeForSheet(o[h]) : ''; });
  });
  var backup = 'UserAccess_lama';
  if (ss.getSheetByName(backup)) backup += '_' + Utilities.formatDate(new Date(), VP_TZ, 'yyyyMMdd_HHmm');
  var idx = sh.getIndex();
  sh.setName(backup);
  // Tab baharu (bukan kosongkan tab lama): validasi dropdown lama ikut nombor lajur tidak terbawa ke lajur modul
  var nsh = ss.insertSheet('UserAccess', Math.max(idx - 1, 0));
  nsh.getRange(1, 1, 1, header.length).setValues([header]);
  if (rows.length) nsh.getRange(2, 1, rows.length, header.length).setValues(rows);
  Logger.log('UserAccess ditukar ke matriks: ' + all.t.rows.length + ' baris lama -> ' + rows.length + ' staf. Salinan lama: ' + backup);
  return 'UserAccess matriks (' + all.t.rows.length + ' baris lama -> ' + rows.length + ' staf, salinan ' + backup + ')';
}

/** Lajur bagi modul dalam tab Modules yang belum ada dalam UserAccess (modul ditambah kemudian). */
function ensureAccessModuleColumns_(ss) {
  var sh = ss.getSheetByName('UserAccess');
  var mods = ss.getSheetByName('Modules');
  if (!sh || !mods || sh.getLastColumn() < 1) return [];
  var t = readTable_(sh);
  if (uaIsLegacy_(t)) return [];
  var before = t.header.filter(String).length;
  var cols = readModules_(ss).map(function (m) { return uaCol_(m.module_id); });
  var h = ensureAccessColumns_(sh, t.header, cols);
  return h.slice(before);
}

/** Lajur `nama` dalam UserAccess ikut tab Staff (untuk dibaca manusia sahaja; sistem guna emel). */
function refreshAccessNames_(ss) {
  var sh = ss.getSheetByName('UserAccess');
  var staffSh = ss.getSheetByName('Staff');
  if (!sh || !staffSh || sh.getLastRow() < 2) return 0;
  var t = readTable_(sh);
  var col = t.header.indexOf('nama');
  if (uaIsLegacy_(t) || col < 0) return 0;
  var names = {};
  readTable_(staffSh).rows.forEach(function (r) { if (!isDeleted_(r)) names[normEmail_(r.email)] = String(unsanitize_(r.nama)); });
  var n = sh.getLastRow() - 1;
  var range = sh.getRange(2, col + 1, n, 1);
  var vals = range.getValues();
  var emails = sh.getRange(2, t.header.indexOf('email') + 1, n, 1).getValues();
  var changed = 0;
  var out = vals.map(function (v, i) {
    var want = names[normEmail_(emails[i][0])];
    if (want === undefined || String(v[0]) === want) return [v[0]];
    changed++;
    return [sanitizeForSheet(want)];
  });
  if (changed) range.setValues(out);
  return changed;
}
