/**
 * Actions.gs - web app ClaimPro (F-50 hingga F-53; BSD 3.6, 4.1, 4.2, 4.3; IPD 2B).
 *
 * Role (BSD 4.1, dikemas kini pemilik 20/11/2026):
 *   `staff`  semua staf: buat tuntutan sendiri
 *   `admin`  Admin HR: lulus/tolak, laporan, senarai bayaran
 *   `ketua`  Head of HR: semua kuasa `admin` + BOLEH lulus tuntutan sendiri dan tuntutan staf HR
 * Asingan tugas:
 *   - `admin` TIDAK boleh lulus tuntutan sendiri; hanya `ketua` boleh
 *   - tuntutan staf department HR hanya boleh diluluskan `ketua` (Admin HR tak lulus tuntutan rakan sendiri)
 *   - HANYA staf pemilik boleh sahkan terima bayaran (Lulus -> Dibayar). Admin/ketua tak boleh tukar ke Dibayar
 *   - `superadmin` portal = pelulus ganti Head of HR (keputusan pemilik 08/12/2026, supaya tuntutan staf HR tak
 *     tersangkut bila Head of HR bercuti): boleh lulus semua tuntutan termasuk staf HR, KECUALI tuntutan sendiri
 *     (tuntutan superadmin diluluskan Head of HR / Admin HR)
 * Auto-sah (keputusan pemilik 08/12/2026): tuntutan Lulus yang syarikat dah bayar PENUH dan staf tak sahkan dalam
 *   Settings.auto_sah_hari (lalai 14) hari selepas bayaran direkod, ditukar ke Dibayar oleh kerja harian (Notify.gs).
 * Resit pendua: setiap resit disimpan bersama cap jari SHA-256 (lajur receipt_hashes). Fail yang sama tak boleh
 *   digunakan dalam dua tuntutan aktif. Tuntutan staf sama + tarikh + jenis + amaun sama ditanda "kemungkinan pendua".
 * Ubah/padam (ikut sistem lama, keputusan pemilik 20/11/2026): lihat editMode_.
 * Skop data: staf nampak tuntutan sendiri sahaja; admin/ketua nampak semua. Emel staf tak didedah (paparan nama + no. pekerja).
 */

var ACTION_ROLES = {
  listClaimTypes:  ['staff', 'admin', 'ketua'],
  saveClaimType:   ['admin', 'ketua'],
  listMyClaims:    ['staff', 'admin', 'ketua'],
  getClaim:        ['staff', 'admin', 'ketua'],
  saveClaim:       ['staff', 'admin', 'ketua'],
  deleteClaim:     ['staff', 'admin', 'ketua'],
  getFile:         ['staff', 'admin', 'ketua'],
  confirmReceived: ['staff', 'admin', 'ketua'],
  listPending:     ['admin', 'ketua'],
  decideClaim:     ['admin', 'ketua'],
  recordPayment:   ['admin', 'ketua'],
  listToPay:       ['admin', 'ketua'],
  claimReport:     ['admin', 'ketua'],
  listMealSessions: ['admin', 'ketua'],
  saveMealSession:  ['admin', 'ketua']
};

// Had input ikut sistem ClaimPro lama: MAX_CLAIM_AMOUNT 50000, pax 1-100 (validateClaimRules)
var LIMITS = { keterangan: 500, sebab: 300, amaun: 50000, pax: 100, jenis_min: 2, jenis_max: 40, laporan_baris: 2000, bayar_kelompok: 50,
  sesi_min: 2, sesi_max: 30, kadar_sesi: 1000, sesi_bil: 20 };
// Label sesi makan versi lama (sebelum tab MealSessions); hanya untuk paparan jika tab belum wujud
var SESI_LABEL = { siang: 'Siang', malam: 'Malam', 'siang+malam': 'Siang + Malam' };
// Status yang dikira dalam had tahunan (Draf dan Ditolak tidak dikira)
var COUNTED_STATUS = ['Dihantar', 'Lulus', 'Dibayar'];
var MIN_DATE = '2020-01-01';

function doPost(e) {
  return handleRequest_(e, prop_('MODULE_SECRET'), routeClaimPro_);
}

function doGet() {
  return jsonOut_({ ok: false, status: 405, error: 'Kaedah tidak dibenarkan' });
}

function routeClaimPro_(req) {
  var user = req.user || {};
  authorize_(ACTION_ROLES, req.action, user);
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  var p = req.payload || {};
  CP_AUTO_DAYS = autoSahDays_(ss);
  CP_SS = ss;
  CP_SESI = null;
  switch (req.action) {
    case 'listClaimTypes':  return listClaimTypes_(ss, user, p);
    case 'saveClaimType':   return saveClaimType_(ss, user, p);
    case 'listMyClaims':    return listMyClaims_(ss, user, p);
    case 'getClaim':        return getClaim_(ss, user, p);
    case 'saveClaim':       return saveClaim_(ss, user, p);
    case 'deleteClaim':     return deleteClaim_(ss, user, p);
    case 'getFile':         return getFile_(ss, user, p);
    case 'confirmReceived': return confirmReceived_(ss, user, p);
    case 'listPending':     return listPending_(ss, user);
    case 'decideClaim':     return decideClaim_(ss, user, p);
    case 'recordPayment':   return recordPayment_(ss, user, p);
    case 'listToPay':       return listToPay_(ss, user, p);
    case 'claimReport':     return claimReport_(ss, user, p);
    case 'listMealSessions': return listMealSessions_(ss, user);
    case 'saveMealSession':  return saveMealSession_(ss, user, p);
  }
  throw httpError_(400, 'Action tidak dikenali');
}

// ---------------------------------------------------------------- bantuan

function hasRoleCp_(user, role) { return (user.roles || []).indexOf(role) >= 0; }
function isKetua_(user) { return hasRoleCp_(user, 'ketua'); }
function isSuperCp_(user) { return hasRoleCp_(user, 'superadmin'); }
/** Pelulus ClaimPro: Admin HR, Head of HR, atau superadmin (pelulus ganti Head of HR). */
function hasAdmin_(user) { return hasRoleCp_(user, 'admin') || isKetua_(user) || isSuperCp_(user); }

/** Hari auto-sah (Settings.auto_sah_hari). 0 = dimatikan. Dibaca sekali setiap permintaan (routeClaimPro_). */
var CP_AUTO_DAYS = 14;
function autoSahDays_(ss) {
  var v = settingsMap_(ss).auto_sah_hari;
  var n = v === undefined || v === '' ? 14 : parseInt(v, 10);
  return isFinite(n) && n >= 0 ? n : 14;
}

/** Pelulus ClaimPro (`admin`, `ketua` atau `superadmin`). */
function requireAdmin_(user, action) {
  if (!hasAdmin_(user)) {
    audit_(user.email, 'FORBIDDEN', action, '');
    throw httpError_(403, 'Hanya Admin ClaimPro dibenarkan');
  }
}

function truthy_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function round2_(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function textVal_(v) { return String(unsanitize_(v === null || v === undefined ? '' : v)); }

function validDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function money_(v, label, max) {
  var x = Number(v);
  if (v === '' || v === null || v === undefined || !isFinite(x) || x <= 0 || x > max) {
    throw httpError_(400, label + ' mesti nombor lebih daripada 0 dan tidak melebihi ' + max);
  }
  return round2_(x);
}

function numOrNull_(v) {
  var x = v === '' || v === null || v === undefined ? NaN : Number(v);
  return isFinite(x) && x > 0 ? x : null;
}

function readTypes_(ss) {
  return readTable_(sheet_(ss, 'ClaimTypes')).rows.filter(function (r) { return !isDeleted_(r) && String(r.jenis).trim(); }).map(function (r) {
    return {
      jenis: String(unsanitize_(r.jenis)).trim(), had_rm: numOrNull_(r.had_rm), had_tahunan_rm: numOrNull_(r.had_tahunan_rm),
      guna_sesi_makan: truthy_(r.guna_sesi_makan), perlu_resit: truthy_(r.perlu_resit), aktif: truthy_(r.aktif), _row: r._row
    };
  });
}

// ---------------------------------------------------------------- sesi makan (tab MealSessions, 09/12/2026)

// Cache setiap permintaan (diset dalam routeClaimPro_). Kerja berjadual (Notify.gs) tiada CP_SS: label guna SESI_LABEL.
var CP_SS = null;
var CP_SESI = null;

/**
 * Semua sesi makan (termasuk tak aktif), ikut susunan. Jika tab MealSessions belum dicipta (setupSystem belum
 * dijalankan selepas kemas kini), guna kadar lama dari Settings supaya borang tak rosak.
 */
function readMealSessions_(ss) {
  var sh = ss.getSheetByName('MealSessions');
  if (!sh) {
    var s = settingsMap_(ss);
    var pick = function (k, d) { var x = Number(s[k]); return s[k] !== undefined && s[k] !== '' && isFinite(x) && x > 0 ? x : d; };
    return [
      { kod: 'siang', label: 'Siang', kadar_rm: pick('kadar_makan_siang', 10), aktif: true, susunan: 1 },
      { kod: 'malam', label: 'Malam', kadar_rm: pick('kadar_makan_malam', 15), aktif: true, susunan: 2 },
      { kod: 'siang+malam', label: 'Siang + Malam', kadar_rm: pick('kadar_makan_kedua', 25), aktif: true, susunan: 3 }
    ];
  }
  return readTable_(sh).rows.filter(function (r) { return !isDeleted_(r) && String(r.kod).trim(); }).map(function (r) {
    return {
      kod: String(r.kod).trim(), label: textVal_(r.label).trim() || String(r.kod).trim(),
      kadar_rm: numOrNull_(r.kadar_rm) || 0, aktif: truthy_(r.aktif), susunan: Number(r.susunan) || 0, _row: r._row
    };
  }).sort(function (a, b) { return a.susunan - b.susunan || a.label.localeCompare(b.label); });
}

function mealSessionsCached_() {
  if (!CP_SESI) CP_SESI = CP_SS ? readMealSessions_(CP_SS) : [];
  return CP_SESI;
}

function sesiPublic_(m) { return { kod: m.kod, label: m.label, kadar_rm: m.kadar_rm, aktif: m.aktif }; }

function sesiLabel_(kod) {
  if (!kod) return '';
  var m = mealSessionsCached_().filter(function (x) { return x.kod === kod; })[0];
  return m ? m.label : (SESI_LABEL[kod] || kod);
}

function listMealSessions_(ss, user) {
  requireAdmin_(user, 'listMealSessions');
  return readMealSessions_(ss).map(sesiPublic_);
}

/**
 * payload: { kod?, label, kadar_rm, aktif }. Tanpa kod = sesi baharu (kod dijana dari label, kekal selamanya).
 * Sesi tak dipadam: nyahaktif supaya tuntutan lama masih berlabel. Kadar baharu hanya untuk tuntutan yang disimpan selepas ini.
 */
function saveMealSession_(ss, user, p) {
  requireAdmin_(user, 'saveMealSession');
  var label = String(p.label || '').replace(/\s+/g, ' ').trim();
  if (label.length < LIMITS.sesi_min || label.length > LIMITS.sesi_max) throw httpError_(400, 'Nama sesi mesti ' + LIMITS.sesi_min + '-' + LIMITS.sesi_max + ' aksara');
  var kadar = money_(p.kadar_rm, 'Kadar setiap pax', LIMITS.kadar_sesi);
  var aktif = p.aktif !== false;
  var kod = String(p.kod || '').trim();
  var sh = ss.getSheetByName('MealSessions');
  if (!sh) throw httpError_(503, 'Sheet ClaimPro belum dikemas kini (tab MealSessions). Minta IT jalankan setupSystem().');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var rows = t.rows.filter(function (r) { return !isDeleted_(r) && String(r.kod).trim(); });
    var row = kod ? rows.filter(function (r) { return String(r.kod).trim() === kod; })[0] : null;
    if (kod && !row) throw httpError_(404, 'Sesi makan tidak dijumpai');
    var clash = rows.filter(function (r) { return r !== row && textVal_(r.label).trim().toLowerCase() === label.toLowerCase(); })[0];
    if (clash) throw httpError_(409, 'Sesi "' + label + '" sudah wujud');
    var fields = { label: label, kadar_rm: kadar, aktif: aktif ? 'TRUE' : 'FALSE', updated_at: nowIso_(), updated_by: user.email };
    var before = row ? textVal_(row.label) + ' RM' + row.kadar_rm + ' aktif=' + row.aktif + ' -> ' : '';
    if (row) {
      updateRowObj_(sh, t.header, row._row, fields);
    } else {
      if (rows.length >= LIMITS.sesi_bil) throw httpError_(400, 'Maksimum ' + LIMITS.sesi_bil + ' sesi makan');
      var base = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sesi';
      kod = base;
      var all = t.rows.map(function (r) { return String(r.kod).trim(); });
      for (var n = 2; all.indexOf(kod) >= 0; n++) kod = base + '-' + n;
      var susunan = rows.reduce(function (mx, r) { return Math.max(mx, Number(r.susunan) || 0); }, 0) + 1;
      appendObj_(sh, t.header, Object.assign({ kod: kod, susunan: susunan, created_at: nowIso_(), created_by: user.email, deleted: 'FALSE', deleted_reason: '' }, fields));
    }
    audit_(user.email, row ? 'UPDATE_MEAL_SESSION' : 'CREATE_MEAL_SESSION', kod, before + label + ' RM' + kadar + ' aktif=' + fields.aktif);
  } finally {
    lock.releaseLock();
  }
  CP_SESI = null;
  return readMealSessions_(ss).map(sesiPublic_);
}

/** Jumlah tuntutan staf bagi jenis & tahun (tarikh perbelanjaan) yang dah dihantar/lulus/dibayar. */
function annualUsed_(rows, email, jenis, year, excludeId) {
  return round2_(rows.reduce(function (sum, r) {
    if (isDeleted_(r) || String(r.staff_email) !== String(email) || textVal_(r.jenis) !== jenis) return sum;
    if (COUNTED_STATUS.indexOf(String(r.status)) < 0) return sum;
    if (excludeId && String(r.claim_id) === String(excludeId)) return sum;
    if (dateStr_(r.tarikh).slice(0, 4) !== String(year)) return sum;
    return sum + (Number(r.amaun_rm) || 0);
  }, 0));
}

/** Had tahunan (sistem lama: ANNUAL_MEDICAL_LIMIT RM350 untuk Perubatan). */
function checkAnnual_(rows, email, c, excludeId) {
  var cap = c.type.had_tahunan_rm;
  if (cap === null) return;
  var year = c.tarikh.slice(0, 4);
  var baki = round2_(cap - annualUsed_(rows, email, c.jenis, year, excludeId));
  if (c.amaun_rm > baki + 0.001) {
    throw httpError_(400, 'Melebihi had tahunan ' + c.jenis + ': baki ' + year + ' tinggal RM ' + Math.max(0, baki).toFixed(2));
  }
}

/** Sheet lama (disetup sebelum lajur baharu ditambah) -> mesej jelas, bukan ralat dalaman. */
function columnsReady_(t, cols) {
  var missing = cols.filter(function (c) { return t.header.indexOf(c) < 0; });
  if (missing.length) throw httpError_(503, 'Sheet ClaimPro belum dikemas kini (' + missing.join(', ') + '). Minta IT jalankan setupSystem().');
}

function findClaim_(t, id) {
  var key = String(id || '').trim();
  if (!key) throw httpError_(400, 'claim_id wajib');
  return t.rows.filter(function (r) { return !isDeleted_(r) && String(r.claim_id) === key; })[0] || null;
}

function addApproval_(ss, claimId, dari, ke, oleh, catatan) {
  var sh = sheet_(ss, 'Approvals');
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  appendObj_(sh, header, { id: nextId_(ss, 'APR', 6), claim_id: claimId, dari_status: dari, ke_status: ke, oleh_email: oleh, ts: nowIso_(), catatan: catatan || '' });
}

/**
 * Siapa boleh ubah/padam tuntutan (ikut sistem lama, keputusan pemilik 20/11/2026: "kadang staf tersilap"):
 *   'owner' staf pemilik: selagi belum diluluskan (Draf, Dihantar, Ditolak). Selepas Lulus dikunci.
 *   'admin' Admin HR / Head of HR: tuntutan staf LAIN pada apa-apa status, tertakluk peraturan pelulus
 *           (admin tak boleh untuk staf HR; ketua boleh). Wajib sebab; direkod dalam Approvals + AuditLog.
 *   ''      tiada kebenaran.
 * Tuntutan sendiri SENTIASA ikut peraturan pemilik (termasuk ketua), supaya tiada siapa ubah tuntutan sendiri selepas lulus.
 */
var OWNER_EDITABLE = ['Draf', 'Dihantar', 'Ditolak'];
function editMode_(r, user) {
  if (String(r.staff_email) === String(user.email)) return OWNER_EDITABLE.indexOf(String(r.status)) >= 0 ? 'owner' : '';
  if (hasAdmin_(user) && cannotApproveReason_(r, user) === '') return 'admin';
  return '';
}

function cleanReason_(v, label) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (s.length < 3) throw httpError_(400, label + ' wajib (sekurang-kurangnya 3 aksara)');
  if (s.length > LIMITS.sebab) throw httpError_(400, label + ' maksimum ' + LIMITS.sebab + ' aksara');
  return s;
}

/** Ringkasan perubahan untuk jejak audit (nilai lama -> baharu). */
function diffText_(before, c, fileCount) {
  var parts = [];
  var cmp = function (label, a, b) { if (String(a) !== String(b)) parts.push(label + ' ' + a + ' -> ' + b); };
  cmp('tarikh', dateStr_(before.tarikh), c.tarikh);
  cmp('jenis', textVal_(before.jenis), c.jenis);
  cmp('pax', before.pax === '' || before.pax === null || before.pax === undefined ? '' : Number(before.pax), c.pax);
  cmp('sesi', String(before.sesi_makan || ''), c.sesi_makan);
  cmp('amaun', round2_(before.amaun_rm).toFixed(2), c.amaun_rm.toFixed(2));
  if (textVal_(before.keterangan) !== c.keterangan) parts.push('keterangan diubah');
  cmp('resit', fileIds_(before.receipt_file_id).length, fileCount);
  return parts.join('; ') || 'tiada perubahan medan';
}

/** Bayaran syarikat PENUH direkod (bukti ada, jumlah >= amaun). */
function paidInFull_(r) {
  return String(r.paid_proof_file_id || '') !== '' && r.paid_amount_rm !== '' && r.paid_amount_rm !== null && r.paid_amount_rm !== undefined &&
    Number(r.paid_amount_rm) >= round2_(r.amaun_rm) - 0.001;
}

/** Tarikh (YYYY-MM-DD) tuntutan Lulus akan disahkan automatik, atau '' jika tak layak / dimatikan. */
function autoSahDate_(r, days) {
  if (!days || String(r.status) !== 'Lulus' || !paidInFull_(r)) return '';
  var base = Date.parse(isoStr_(r.paid_recorded_at) || (dateStr_(r.paid_date) ? dateStr_(r.paid_date) + 'T00:00:00+08:00' : ''));
  if (isNaN(base)) return '';
  return Utilities.formatDate(new Date(base + days * 864e5), VP_TZ, 'yyyy-MM-dd');
}

/** Bentuk awam. TIADA emel staf, TIADA ID fail Drive. */
function claimPublic_(r, user) {
  var mine = String(r.staff_email) === String(user.email);
  var status = String(r.status);
  var approvedAt = isoStr_(r.approved_at);
  var ap = Date.parse(approvedAt);
  return {
    claim_id: String(r.claim_id),
    staff_name: textVal_(r.staff_name),
    staff_id: String(r.staff_id || ''),
    department: String(r.department || ''),
    tarikh: dateStr_(r.tarikh),
    jenis: textVal_(r.jenis),
    pax: r.pax === '' || r.pax === null || r.pax === undefined ? null : Number(r.pax),
    keterangan: textVal_(r.keterangan),
    amaun_rm: Number(r.amaun_rm) || 0,
    status: status,
    submitted_at: isoStr_(r.submitted_at),
    approved_by_name: textVal_(r.approved_by_name),
    approved_at: approvedAt,
    sebab_tolak: textVal_(r.sebab_tolak),
    received_date: dateStr_(r.received_date),
    received_amount_rm: r.received_amount_rm === '' || r.received_amount_rm === null || r.received_amount_rm === undefined ? null : Number(r.received_amount_rm),
    beza_bayaran: truthy_(r.beza_bayaran),
    bil_resit: fileIds_(r.receipt_file_id).length,
    ada_resit: fileIds_(r.receipt_file_id).length > 0,
    sesi_makan: String(r.sesi_makan || ''),
    sesi_label: sesiLabel_(String(r.sesi_makan || '')),
    separa: r.paid_amount_rm !== '' && r.paid_amount_rm !== null && r.paid_amount_rm !== undefined && Number(r.paid_amount_rm) < round2_(r.amaun_rm) - 0.001,
    ada_bukti: String(r.received_proof_file_id || '') !== '',
    ada_bukti_bayar: String(r.paid_proof_file_id || '') !== '',
    bayar_tarikh: dateStr_(r.paid_date),
    bayar_jumlah_rm: r.paid_amount_rm === '' || r.paid_amount_rm === null || r.paid_amount_rm === undefined ? null : Number(r.paid_amount_rm),
    bayar_oleh_nama: textVal_(r.paid_by_name),
    boleh_rekod_bayar: status === 'Lulus' && hasAdmin_(user) && cannotApproveReason_(r, user) === '',
    milik_saya: mine,
    boleh_ubah: editMode_(r, user) !== '',
    boleh_padam: editMode_(r, user) !== '',
    ubah_sebagai_admin: editMode_(r, user) === 'admin',
    boleh_sahkan: mine && status === 'Lulus',
    hari_lulus: status === 'Lulus' && !isNaN(ap) ? Math.floor((Date.now() - ap) / 864e5) : null,
    sah_auto: truthy_(r.received_auto),
    auto_sah_pada: autoSahDate_(r, CP_AUTO_DAYS),
    dikemas_kini: isoStr_(r.updated_at)
  };
}

/** Terbaru dahulu. Cap masa sama (saat yang sama): ID lebih besar dahulu, supaya susunan stabil. */
function newestFirst_(a, b) {
  return isoStr_(b.updated_at).localeCompare(isoStr_(a.updated_at)) || String(b.claim_id).localeCompare(String(a.claim_id));
}

// ---------------------------------------------------------------- jenis tuntutan

function typePublic_(t) {
  return { jenis: t.jenis, had_rm: t.had_rm, had_tahunan_rm: t.had_tahunan_rm, guna_sesi_makan: t.guna_sesi_makan, perlu_resit: t.perlu_resit, aktif: t.aktif };
}

/**
 * payload: { tahun? } (lalai tahun semasa). Untuk jenis dengan had tahunan: digunakan_rm & baki_rm pemanggil
 * (sistem lama papar baki perubatan). Untuk jenis sesi makan: sesi_makan = [{kod, label, kadar_rm, aktif}]
 * (termasuk sesi tak aktif supaya borang boleh papar sesi tuntutan lama; staf hanya boleh pilih yang aktif).
 */
function listClaimTypes_(ss, user, p) {
  var all = readTypes_(ss);
  var list = hasAdmin_(user) ? all : all.filter(function (t) { return t.aktif; });
  var year = /^\d{4}$/.test(String((p && p.tahun) || '')) ? String(p.tahun) : todayIso_().slice(0, 4);
  var rows = list.some(function (t) { return t.had_tahunan_rm !== null; }) ? readTable_(sheet_(ss, 'Claims')).rows : [];
  var sessions = list.some(function (t) { return t.guna_sesi_makan; }) ? readMealSessions_(ss).map(sesiPublic_) : null;
  return list.map(function (t) {
    var o = typePublic_(t);
    if (t.had_tahunan_rm !== null) {
      var used = annualUsed_(rows, user.email, t.jenis, year, null);
      o.tahun = year;
      o.digunakan_rm = used;
      o.baki_rm = round2_(Math.max(0, t.had_tahunan_rm - used));
    }
    if (t.guna_sesi_makan) o.sesi_makan = sessions;
    return o;
  });
}

/** payload: { jenis, had_rm?, had_tahunan_rm?, guna_sesi_makan, perlu_resit, aktif }. Cipta/kemas kini (nama tak boleh ditukar). */
function saveClaimType_(ss, user, p) {
  requireAdmin_(user, 'saveClaimType');
  var jenis = String(p.jenis || '').trim();
  if (jenis.length < LIMITS.jenis_min || jenis.length > LIMITS.jenis_max) throw httpError_(400, 'Nama jenis mesti ' + LIMITS.jenis_min + '-' + LIMITS.jenis_max + ' aksara');
  var opt = function (v, label) { return v !== '' && v !== null && v !== undefined ? money_(v, label, LIMITS.amaun) : ''; };
  var had = opt(p.had_rm, 'Had setiap tuntutan');
  var hadTahunan = opt(p.had_tahunan_rm, 'Had tahunan');
  var sh = sheet_(ss, 'ClaimTypes');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    columnsReady_(t, ['had_tahunan_rm', 'guna_sesi_makan']);
    var row = t.rows.filter(function (r) { return !isDeleted_(r) && String(unsanitize_(r.jenis)).trim().toLowerCase() === jenis.toLowerCase(); })[0];
    var fields = {
      had_rm: had, had_tahunan_rm: hadTahunan, guna_sesi_makan: p.guna_sesi_makan === true ? 'TRUE' : 'FALSE',
      perlu_resit: p.perlu_resit === false ? 'FALSE' : 'TRUE', aktif: p.aktif === false ? 'FALSE' : 'TRUE', updated_at: nowIso_(), updated_by: user.email
    };
    if (row) {
      updateRowObj_(sh, t.header, row._row, fields);
    } else {
      appendObj_(sh, t.header, Object.assign({ jenis: jenis, created_at: nowIso_(), created_by: user.email, deleted: 'FALSE', deleted_reason: '' }, fields));
    }
    audit_(user.email, row ? 'UPDATE_TYPE' : 'CREATE_TYPE', jenis,
      'had=' + had + '; had_tahunan=' + hadTahunan + '; sesi_makan=' + fields.guna_sesi_makan + '; resit=' + fields.perlu_resit + '; aktif=' + fields.aktif);
  } finally {
    lock.releaseLock();
  }
  return listClaimTypes_(ss, user, {});
}

// ---------------------------------------------------------------- tuntutan saya (F-50)

function listMyClaims_(ss, user, p) {
  var status = String(p.status || '');
  var rows = readTable_(sheet_(ss, 'Claims')).rows.filter(function (r) {
    return !isDeleted_(r) && String(r.claim_id) && String(r.staff_email) === String(user.email) && (!status || String(r.status) === status);
  });
  rows.sort(newestFirst_);
  return rows.slice(0, 500).map(function (r) { return claimPublic_(r, user); });
}

function approvalsFor_(ss, claim) {
  return readTable_(sheet_(ss, 'Approvals')).rows.filter(function (a) { return String(a.claim_id) === String(claim.claim_id); })
    .sort(function (a, b) { return isoStr_(a.ts).localeCompare(isoStr_(b.ts)); })
    .map(function (a) {
      var who = String(a.oleh_email) === 'system' ? 'Sistem (automatik)' : String(a.oleh_email) === String(claim.staff_email) ? textVal_(claim.staff_name) : (String(a.oleh_email) === String(claim.approved_by) ? textVal_(claim.approved_by_name) : 'Admin');
      return { dari: String(a.dari_status), ke: String(a.ke_status), oleh: who, ts: isoStr_(a.ts), catatan: textVal_(a.catatan) };
    });
}

function getClaim_(ss, user, p) {
  var r = findClaim_(readTable_(sheet_(ss, 'Claims')), p.claim_id);
  if (!r) throw httpError_(404, 'Tuntutan tidak dijumpai');
  if (String(r.staff_email) !== String(user.email) && !hasAdmin_(user)) {
    audit_(user.email, 'FORBIDDEN', 'getClaim', String(p.claim_id));
    throw httpError_(403, 'Tiada kebenaran');
  }
  var out = claimPublic_(r, user);
  out.sejarah = approvalsFor_(ss, r);
  if (hasAdmin_(user)) out.pendua = possibleDupes_(dupIndex_(readTable_(sheet_(ss, 'Claims')).rows), r);
  return out;
}

/** Validasi ikut sistem lama (validateClaimRules) + had jenis. Had tahunan disemak dalam kunci (checkAnnual_). */
function cleanClaim_(p, types, sessions, currentJenis, currentSesi) {
  var jenis = String(p.jenis || '').trim();
  // Jenis tak aktif masih dibenarkan jika tuntutan memang jenis itu (ubah tuntutan lama)
  var type = types.filter(function (t) { return t.jenis === jenis && (t.aktif || t.jenis === currentJenis); })[0];
  if (!type) throw httpError_(400, 'Jenis tuntutan tak sah');
  var tarikh = String(p.tarikh || '').trim();
  if (!validDate_(tarikh)) throw httpError_(400, 'Tarikh perbelanjaan mesti tarikh sah (YYYY-MM-DD)');
  if (tarikh > todayIso_()) throw httpError_(400, 'Tarikh perbelanjaan tak boleh pada masa depan');
  if (tarikh < MIN_DATE) throw httpError_(400, 'Tarikh perbelanjaan terlalu lama');
  var keterangan = String(p.keterangan === null || p.keterangan === undefined ? '' : p.keterangan).trim();
  if (!keterangan) throw httpError_(400, 'Keterangan wajib diisi');
  if (keterangan.length > LIMITS.keterangan) throw httpError_(400, 'Keterangan maksimum ' + LIMITS.keterangan + ' aksara');
  var amaun = money_(p.amaun_rm, 'Amaun', LIMITS.amaun);
  var pax = Number(p.pax);
  if (p.pax === '' || p.pax === null || p.pax === undefined || !isFinite(pax) || Math.floor(pax) !== pax || pax < 1 || pax > LIMITS.pax) {
    throw httpError_(400, 'Pax mesti nombor bulat 1 hingga ' + LIMITS.pax);
  }
  if (type.had_rm !== null && amaun > type.had_rm) throw httpError_(400, 'Amaun melebihi had jenis "' + type.jenis + '" (RM ' + type.had_rm.toFixed(2) + ')');
  var sesi = '';
  if (type.guna_sesi_makan) {
    sesi = String(p.sesi_makan || '').trim();
    // Sesi tak aktif masih dibenarkan jika tuntutan memang sesi itu (ubah tuntutan lama)
    var ms = sessions.filter(function (m) { return m.kod === sesi && (m.aktif || m.kod === currentSesi); })[0];
    if (!ms) {
      var names = sessions.filter(function (m) { return m.aktif; }).map(function (m) { return m.label; });
      throw httpError_(400, names.length ? 'Sila pilih sesi makan (' + names.join(' / ') + ')' : 'Tiada sesi makan aktif. Hubungi Admin HR.');
    }
    var cap = round2_(ms.kadar_rm * pax);
    if (amaun > cap + 0.001) throw httpError_(400, 'Melebihi had makan RM ' + cap.toFixed(2) + ' (' + ms.label + ', ' + pax + ' pax)');
  }
  return { type: type, jenis: jenis, tarikh: tarikh, keterangan: keterangan, amaun_rm: amaun, pax: pax, sesi_makan: sesi };
}

/**
 * payload: { claim_id?, tarikh, jenis, pax, sesi_makan?, keterangan, amaun_rm,
 *            resit?: {data} | [{data}, ...] (ditambah ke resit sedia ada, maksimum 10 semua),
 *            buang_resit?: true (semua) | [indeks, ...], hantar?: bool,
 *            sebab_ubah?: string (WAJIB bila Admin/Head of HR ubah tuntutan staf lain) }
 * Identiti dari sesi, bukan input. Siapa boleh ubah: editMode_. Status selepas simpan:
 *   pemilik, tuntutan baharu/Draf/Ditolak: hantar ? Dihantar : Draf (Ditolak -> kelulusan lama dikosongkan)
 *   pemilik, Dihantar: kekal Dihantar (dibetulkan sebelum kelulusan)
 *   admin: status & identiti staf KEKAL; perubahan direkod dengan sebab dan staf diemel
 * Hantar perlukan sekurang-kurangnya satu resit (sistem lama: handleSubmitClaim).
 * Fail disimpan SEBELUM kunci; jika semakan akhir gagal, fail dibuang semula.
 */
function saveClaim_(ss, user, p) {
  var sh = sheet_(ss, 'Claims');
  var id = String(p.claim_id || '').trim();
  var pre = null;
  var mode = 'owner';
  if (id) {
    pre = findClaim_(readTable_(sh), id);
    if (!pre) throw httpError_(404, 'Tuntutan tidak dijumpai');
    mode = editMode_(pre, user);
    if (!mode) {
      if (String(pre.staff_email) === String(user.email)) throw httpError_(409, 'Tuntutan yang telah diluluskan tidak boleh diubah. Hubungi Admin HR jika ada kesilapan.');
      audit_(user.email, 'FORBIDDEN', 'saveClaim', id);
      throw httpError_(403, 'Tiada kebenaran');
    }
  }
  var c = cleanClaim_(p, readTypes_(ss), readMealSessions_(ss), pre ? textVal_(pre.jenis) : '', pre ? String(pre.sesi_makan || '') : '');
  var sebab = mode === 'admin' ? cleanReason_(p.sebab_ubah, 'Sebab perubahan') : '';
  var nextStatus = function (cur) {
    if (mode === 'admin') return String(cur.status);
    if (cur && String(cur.status) === 'Dihantar') return 'Dihantar';
    return p.hantar === true ? 'Dihantar' : 'Draf';
  };
  var status = nextStatus(pre);
  var uploads = parseUploads_(p.resit, 'Resit');
  var removeAll = p.buang_resit === true;
  var removeIdx = Array.isArray(p.buang_resit) ? p.buang_resit.map(Number) : [];
  var keep = function (ids) { return removeAll ? [] : ids.filter(function (_, i) { return removeIdx.indexOf(i) < 0; }); };
  var amountCheck = function (r) {
    // Admin tak boleh turunkan amaun di bawah jumlah yang syarikat dah bayar
    var paid = r.paid_amount_rm === '' || r.paid_amount_rm === null || r.paid_amount_rm === undefined ? null : Number(r.paid_amount_rm);
    if (paid !== null && c.amaun_rm < paid - 0.001) throw httpError_(400, 'Amaun tak boleh kurang daripada jumlah yang telah dibayar syarikat (RM ' + paid.toFixed(2) + ')');
  };

  var keptBefore = pre ? keep(fileIds_(pre.receipt_file_id)) : [];
  if (keptBefore.length + uploads.length > MAX_FILES_PER_CLAIM) throw httpError_(400, 'Maksimum ' + MAX_FILES_PER_CLAIM + ' fail satu tuntutan');
  if (status !== 'Draf' && c.type.perlu_resit && keptBefore.length + uploads.length === 0) throw httpError_(400, 'Sekurang-kurangnya satu resit diperlukan untuk jenis "' + c.jenis + '"');
  if (mode === 'admin') amountCheck(pre);
  var newHashes = uploads.map(fileHash_);
  var finalHashes = function (r) {
    var ids = r ? fileIds_(r.receipt_file_id) : [];
    var hs = hashList_(r && r.receipt_hashes);
    return keep(ids.map(function (_, i) { return hs[i] || ''; })).concat(newHashes);
  };
  // Semakan awal (sebelum simpan ke Drive); diulang dalam kunci
  checkDupReceipts_(readTable_(sh).rows, id, finalHashes(pre), user);
  if (!id) id = nextId_(ss, 'CLM', 5);

  var newIds = uploads.map(function (u) { return storeFile_(u, id, 'resit'); });
  var removed = [];
  var saved, from, diff = '';
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    columnsReady_(t, ['sesi_makan', 'receipt_hashes']);
    var cur = findClaim_(t, id);
    if (pre && (!cur || String(cur.status) !== String(pre.status) || editMode_(cur, user) !== mode)) {
      throw httpError_(409, 'Tuntutan telah berubah. Muat semula halaman.');
    }
    if (mode === 'admin') amountCheck(cur);
    from = cur ? String(cur.status) : '';
    var curIds = cur ? fileIds_(cur.receipt_file_id) : [];
    var kept = keep(curIds);
    if (kept.length + newIds.length > MAX_FILES_PER_CLAIM) throw httpError_(400, 'Maksimum ' + MAX_FILES_PER_CLAIM + ' fail satu tuntutan');
    checkAnnual_(t.rows, cur ? String(cur.staff_email) : user.email, c, id);
    removed = curIds.filter(function (f) { return kept.indexOf(f) < 0; });
    var ids = kept.concat(newIds);
    var hashes = finalHashes(cur);
    checkDupReceipts_(t.rows, id, hashes, user);
    if (cur) diff = diffText_(cur, c, ids.length);
    var now = nowIso_();
    var fields = {
      tarikh: c.tarikh, jenis: c.jenis, pax: c.pax, sesi_makan: c.sesi_makan, keterangan: c.keterangan, amaun_rm: c.amaun_rm,
      receipt_file_id: ids.join(','), receipt_hashes: hashes.join(','), updated_at: now, updated_by: user.email
    };
    if (mode === 'owner') {
      fields.staff_id = String(user.staff_id || '');
      fields.staff_name = String(user.nama || '');
      fields.department = String(user.department || '');
      fields.status = status;
      if (status === 'Dihantar' && from !== 'Dihantar') fields.submitted_at = now;
      if (from === 'Ditolak') { fields.approved_by = ''; fields.approved_by_name = ''; fields.approved_at = ''; fields.sebab_tolak = ''; }
    } else if (from === 'Dibayar') {
      fields.beza_bayaran = round2_(cur.received_amount_rm) !== c.amaun_rm ? 'TRUE' : 'FALSE';
    }
    if (cur) {
      updateRowObj_(sh, t.header, cur._row, fields);
      saved = Object.assign({}, cur, fields);
    } else {
      saved = Object.assign({ claim_id: id, staff_email: user.email, beza_bayaran: 'FALSE', created_at: now, created_by: user.email, deleted: 'FALSE', deleted_reason: '' }, fields);
      appendObj_(sh, t.header, saved);
    }
    if (mode === 'admin') {
      addApproval_(ss, id, from, from, user.email, 'Diubah oleh ' + (user.nama || 'Admin') + '. Sebab: ' + sebab + ' | ' + diff);
    } else if (status === 'Dihantar' && from !== 'Dihantar') {
      addApproval_(ss, id, from || 'Draf', 'Dihantar', user.email, from === 'Ditolak' ? 'Dihantar semula selepas dibetulkan' : '');
    } else if (from === 'Dihantar') {
      addApproval_(ss, id, 'Dihantar', 'Dihantar', user.email, 'Dibetulkan oleh staf sebelum kelulusan: ' + diff);
    } else if (from === 'Ditolak') {
      addApproval_(ss, id, 'Ditolak', 'Draf', user.email, 'Dibuka semula sebagai draf untuk dibetulkan');
    }
  } catch (e) {
    newIds.forEach(trashFile_);
    throw e;
  } finally {
    lock.releaseLock();
  }
  removed.forEach(trashFile_);
  var submitted = mode === 'owner' && status === 'Dihantar' && from !== 'Dihantar';
  var act = mode === 'admin' ? 'ADMIN_EDIT' : submitted ? (from === 'Ditolak' ? 'RESUBMIT' : 'SUBMIT') : from === 'Dihantar' ? 'EDIT_SUBMITTED' : 'SAVE_DRAFT';
  audit_(user.email, act, id, 'jenis=' + c.jenis + '; amaun=' + c.amaun_rm + '; resit=' + fileIds_(saved.receipt_file_id).length + (diff ? '; ' + diff : '') + (sebab ? '; sebab=' + sebab : ''));
  if (submitted) notifyAdminsSubmitted_(ss, saved);
  if (mode === 'admin') notifyStaffAdminChange_(ss, saved, user, 'diubah', sebab, diff);
  return claimPublic_(saved, user);
}

/**
 * payload: { claim_id, sebab? (WAJIB bila Admin/Head of HR padam tuntutan staf lain) }
 * Pemilik: Draf/Dihantar/Ditolak; resit dibuang ke Trash Drive.
 * Admin: apa-apa status (ikut sistem lama); padam lembut, fail DISIMPAN sebagai bukti, staf diemel.
 */
function deleteClaim_(ss, user, p) {
  var sh = sheet_(ss, 'Claims');
  var pre = findClaim_(readTable_(sh), p.claim_id);
  if (!pre) throw httpError_(404, 'Tuntutan tidak dijumpai');
  var mode = editMode_(pre, user);
  if (!mode) {
    if (String(pre.staff_email) === String(user.email)) throw httpError_(409, 'Tuntutan yang telah diluluskan tidak boleh dipadam. Hubungi Admin HR jika ada kesilapan.');
    audit_(user.email, 'FORBIDDEN', 'deleteClaim', String(p.claim_id));
    throw httpError_(403, 'Tiada kebenaran');
  }
  var sebab = mode === 'admin' ? cleanReason_(p.sebab, 'Sebab padam') : '';
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  var files = [];
  var r;
  try {
    var t = readTable_(sh);
    r = findClaim_(t, p.claim_id);
    if (!r || String(r.status) !== String(pre.status) || editMode_(r, user) !== mode) throw httpError_(409, 'Tuntutan telah berubah. Muat semula halaman.');
    var st = String(r.status);
    var fields = { deleted: 'TRUE', updated_at: nowIso_(), updated_by: user.email };
    if (mode === 'owner') {
      files = fileIds_(r.receipt_file_id);
      fields.receipt_file_id = '';
      fields.deleted_reason = st === 'Draf' ? 'Draf dipadam oleh staf' : 'Dipadam oleh staf (status ' + st + ')';
    } else {
      fields.deleted_reason = 'Dipadam oleh ' + (user.nama || 'Admin') + ': ' + sebab;
    }
    updateRowObj_(sh, t.header, r._row, fields);
    if (st !== 'Draf' || mode === 'admin') addApproval_(ss, String(r.claim_id), st, 'Dipadam', user.email, mode === 'admin' ? 'Sebab: ' + sebab : 'Dipadam oleh staf');
  } finally {
    lock.releaseLock();
  }
  files.forEach(trashFile_);
  var act = mode === 'admin' ? 'ADMIN_DELETE' : String(r.status) === 'Draf' ? 'DELETE_DRAFT' : 'DELETE_CLAIM';
  audit_(user.email, act, String(p.claim_id), sebab ? 'status=' + r.status + '; sebab=' + sebab : 'status=' + r.status);
  if (mode === 'admin') notifyStaffAdminChange_(ss, r, user, 'dipadam', sebab, '');
  return true;
}

// ---------------------------------------------------------------- fail

/** payload: { claim_id, jenis: 'resit'|'bukti'|'bayaran', index? }. Pemilik atau pelulus sahaja. Setiap bacaan direkod (PDPA). */
function getFile_(ss, user, p) {
  var r = findClaim_(readTable_(sheet_(ss, 'Claims')), p.claim_id);
  if (!r) throw httpError_(404, 'Tuntutan tidak dijumpai');
  if (String(r.staff_email) !== String(user.email) && !hasAdmin_(user)) {
    audit_(user.email, 'FORBIDDEN', 'getFile', String(p.claim_id));
    throw httpError_(403, 'Tiada kebenaran');
  }
  var kind = p.jenis === 'bukti' || p.jenis === 'bayaran' ? p.jenis : 'resit';
  var ids = kind === 'resit' ? fileIds_(r.receipt_file_id) : fileIds_(kind === 'bukti' ? r.received_proof_file_id : r.paid_proof_file_id);
  if (!ids.length) throw httpError_(404, kind === 'bukti' ? 'Tiada bukti terima staf' : kind === 'bayaran' ? 'Tiada bukti bayaran syarikat' : 'Tiada resit');
  var idx = parseInt(p.index, 10) || 0;
  if (idx < 0 || idx >= ids.length) throw httpError_(404, 'Fail tidak dijumpai');
  audit_(user.email, 'VIEW_FILE', String(r.claim_id), kind + (kind === 'resit' ? ' #' + (idx + 1) : ''));
  return readFile_(ids[idx]);
}

// ---------------------------------------------------------------- kelulusan (F-51)

/** Sebab admin ini tak boleh lulus tuntutan tu. '' = boleh. Digunakan oleh senarai DAN keputusan (satu sumber). */
function cannotApproveReason_(claim, user) {
  if (isKetua_(user)) return '';   // Head of HR: semua, termasuk tuntutan sendiri
  if (String(claim.staff_email) === String(user.email)) return 'Tuntutan sendiri hanya boleh diluluskan Head of HR';
  if (isSuperCp_(user)) return '';  // superadmin: pelulus ganti Head of HR (termasuk staf HR), bukan tuntutan sendiri
  if (String(claim.department) === 'HR') return 'Tuntutan staf HR hanya boleh diluluskan Head of HR atau superadmin';
  return '';
}

// ---------------------------------------------------------------- resit pendua

/** Cap jari SHA-256 (hex) isi fail. Fail sama = hash sama, walau nama fail berbeza. */
function fileHash_(parsed) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, parsed.bytes)
    .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}
function hashList_(v) { return String(v === null || v === undefined ? '' : v).split(',').map(function (x) { return x.trim(); }); }

/**
 * Halang resit yang SAMA (isi fail) digunakan dua kali: dalam tuntutan ini sendiri, atau dalam tuntutan lain yang
 * masih aktif (Dihantar/Lulus/Dibayar, mana-mana staf). Draf dan Ditolak tak dikira supaya staf boleh buat semula.
 * Tuntutan staf lain: ID tak didedahkan kepada staf (hanya kepada admin).
 */
function checkDupReceipts_(rows, selfId, hashes, user) {
  var list = hashes.filter(String);
  list.forEach(function (h, i) { if (list.indexOf(h) !== i) throw httpError_(400, 'Resit yang sama dimuat naik dua kali dalam tuntutan ini'); });
  if (!list.length) return;
  rows.forEach(function (r) {
    if (isDeleted_(r) || !String(r.claim_id) || String(r.claim_id) === String(selfId || '')) return;
    if (COUNTED_STATUS.indexOf(String(r.status)) < 0) return;
    var hit = hashList_(r.receipt_hashes).filter(function (h) { return h && list.indexOf(h) >= 0; });
    if (!hit.length) return;
    var own = String(r.staff_email) === String(user.email);
    audit_(user.email, 'DUPLICATE_RECEIPT', String(selfId || 'baru'), 'resit sama dengan ' + r.claim_id);
    throw httpError_(409, own
      ? 'Resit ini telah digunakan dalam tuntutan anda ' + r.claim_id + ' (' + String(r.status) + '). Satu resit hanya untuk satu tuntutan.'
      : hasAdmin_(user)
        ? 'Resit ini telah digunakan dalam tuntutan ' + r.claim_id + ' (' + textVal_(r.staff_name) + ').'
        : 'Resit ini telah digunakan dalam tuntutan lain. Hubungi HR jika ini kesilapan.');
  });
}

/** Kunci "kemungkinan pendua": staf + tarikh + jenis + amaun sama. */
function dupKey_(r) {
  return [String(r.staff_email), dateStr_(r.tarikh), textVal_(r.jenis).toLowerCase(), round2_(r.amaun_rm).toFixed(2)].join('|');
}
/** Indeks kunci -> [claim_id] bagi tuntutan aktif (bukan Draf/Ditolak/dipadam). */
function dupIndex_(rows) {
  var idx = {};
  rows.forEach(function (r) {
    if (isDeleted_(r) || !String(r.claim_id) || COUNTED_STATUS.indexOf(String(r.status)) < 0) return;
    var k = dupKey_(r);
    (idx[k] = idx[k] || []).push(String(r.claim_id));
  });
  return idx;
}
function possibleDupes_(idx, r) {
  return (idx[dupKey_(r)] || []).filter(function (x) { return x !== String(r.claim_id); });
}

function listPending_(ss, user) {
  requireAdmin_(user, 'listPending');
  var all = readTable_(sheet_(ss, 'Claims')).rows;
  var idx = dupIndex_(all);
  var rows = all.filter(function (r) { return !isDeleted_(r) && String(r.claim_id) && String(r.status) === 'Dihantar'; });
  rows.sort(function (a, b) { return isoStr_(a.submitted_at).localeCompare(isoStr_(b.submitted_at)); });
  return rows.slice(0, 500).map(function (r) {
    var out = claimPublic_(r, user);
    out.sebab_tak_boleh = cannotApproveReason_(r, user);
    out.boleh_lulus = out.sebab_tak_boleh === '';
    out.pendua = possibleDupes_(idx, r);
    return out;
  });
}

function paidColumnsReady_(t) {
  columnsReady_(t, ['paid_proof_file_id', 'paid_by', 'paid_by_name', 'paid_date', 'paid_amount_rm', 'paid_recorded_at']);
}

/** Tarikh & jumlah bayaran syarikat. Lalai: hari ini, jumlah diluluskan. minDate (YYYY-MM-DD) pilihan. */
function cleanPaid_(p, claim, minDate) {
  var d = String(p.tarikh_bayar || todayIso_()).trim();
  if (!validDate_(d)) throw httpError_(400, 'Tarikh bayaran mesti tarikh sah (YYYY-MM-DD)');
  if (d > todayIso_()) throw httpError_(400, 'Tarikh bayaran tak boleh pada masa depan');
  if (minDate && d < minDate) throw httpError_(400, 'Tarikh bayaran tak boleh sebelum ' + minDate.split('-').reverse().join('/'));
  var raw = p.jumlah_dibayar_rm;
  var jumlah = (raw === '' || raw === null || raw === undefined) ? round2_(claim.amaun_rm) : money_(raw, 'Jumlah dibayar', LIMITS.amaun);
  // Sistem lama (handleUpdatePayment): bayaran tak boleh melebihi jumlah tuntutan; kurang = separa
  if (jumlah > round2_(claim.amaun_rm) + 0.001) throw httpError_(400, 'Jumlah dibayar ' + String(claim.claim_id) + ' melebihi jumlah tuntutan RM ' + round2_(claim.amaun_rm).toFixed(2));
  return { tarikh: d, jumlah: jumlah };
}

function paidFields_(fileId, user, c) {
  return { paid_proof_file_id: fileId, paid_by: user.email, paid_by_name: String(user.nama || ''), paid_date: c.tarikh, paid_amount_rm: c.jumlah, paid_recorded_at: nowIso_() };
}

/**
 * payload: { claim_id, keputusan: 'Lulus'|'Ditolak', sebab? (wajib bila Ditolak), catatan?,
 *            bayar?: { bukti: {data}, tarikh_bayar?, jumlah_dibayar_rm? } }
 * `bayar` (pilihan, hanya bila Lulus): rekod bukti bayaran syarikat serentak dengan kelulusan.
 */
function decideClaim_(ss, user, p) {
  requireAdmin_(user, 'decideClaim');
  var keputusan = String(p.keputusan || '');
  if (keputusan !== 'Lulus' && keputusan !== 'Ditolak') throw httpError_(400, 'Keputusan mesti Lulus atau Ditolak');
  var sebab = String(p.sebab || '').trim();
  if (keputusan === 'Ditolak' && sebab.length < 3) throw httpError_(400, 'Sebab wajib diisi bila menolak (minimum 3 aksara)');
  if (sebab.length > LIMITS.sebab) throw httpError_(400, 'Sebab maksimum ' + LIMITS.sebab + ' aksara');
  var bayar = p.bayar && typeof p.bayar === 'object' ? p.bayar : null;
  if (bayar && keputusan !== 'Lulus') throw httpError_(400, 'Bukti bayaran hanya untuk tuntutan yang diluluskan');
  var sh = sheet_(ss, 'Claims');

  var paid = null, paidFileId = '';
  if (bayar) {
    var pt = readTable_(sh);
    paidColumnsReady_(pt);
    var pre = findClaim_(pt, p.claim_id);
    if (!pre) throw httpError_(404, 'Tuntutan tidak dijumpai');
    var preWhy = cannotApproveReason_(pre, user);
    if (preWhy) { audit_(user.email, 'FORBIDDEN', 'decideClaim', String(pre.claim_id) + ': ' + preWhy); throw httpError_(403, preWhy); }
    paid = cleanPaid_(bayar, pre, isoStr_(pre.submitted_at).slice(0, 10));
    paidFileId = storeFile_(parseUpload_(bayar.bukti, 'Bukti bayaran'), String(pre.claim_id), 'bayaran');
  }

  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var r = findClaim_(t, p.claim_id);
    if (!r) throw httpError_(404, 'Tuntutan tidak dijumpai');
    var why = cannotApproveReason_(r, user);
    if (why) {
      audit_(user.email, 'FORBIDDEN', 'decideClaim', String(r.claim_id) + ': ' + why);
      throw httpError_(403, why);
    }
    if (String(r.status) !== 'Dihantar') throw httpError_(409, 'Tuntutan ini sudah diputuskan atau belum dihantar');
    var now = nowIso_();
    var fields = {
      status: keputusan, approved_by: user.email, approved_by_name: String(user.nama || ''), approved_at: now,
      sebab_tolak: keputusan === 'Ditolak' ? sebab : '', updated_at: now, updated_by: user.email
    };
    if (paid) Object.assign(fields, paidFields_(paidFileId, user, paid));
    updateRowObj_(sh, t.header, r._row, fields);
    addApproval_(ss, String(r.claim_id), 'Dihantar', keputusan, user.email,
      String(p.catatan || sebab || (paid ? 'Lulus dengan bukti bayaran syarikat RM ' + paid.jumlah.toFixed(2) : '')).slice(0, LIMITS.sebab));
    saved = Object.assign({}, r, fields);
  } catch (e) {
    trashFile_(paidFileId);
    throw e;
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'DECIDE', String(saved.claim_id), keputusan + (paid ? '; bukti bayaran RM ' + paid.jumlah : ''));
  notifyStaffDecision_(ss, saved);
  return claimPublic_(saved, user);
}

/**
 * payload: { claims: [{ claim_id, jumlah_dibayar_rm? }, ...], bukti: {data}, tarikh_bayar? }
 *      atau { claim_id, jumlah_dibayar_rm?, bukti, tarikh_bayar? } untuk satu tuntutan.
 * Ikut sistem lama (handleUpdatePayment): SATU bukti pindahan untuk beberapa tuntutan seorang staf; setiap tuntutan
 * boleh dibayar kurang (separa) tapi tak boleh melebihi jumlahnya. Bukti WAJIB.
 * Bezanya dengan sistem lama: status TIDAK ditukar ke Dibayar; staf masih sahkan terima (asingan tugas).
 * Peraturan pelulus terpakai (admin tak boleh untuk tuntutan sendiri / staf HR; ketua boleh).
 */
function recordPayment_(ss, user, p) {
  requireAdmin_(user, 'recordPayment');
  var items = Array.isArray(p.claims) ? p.claims : (p.claim_id ? [{ claim_id: p.claim_id, jumlah_dibayar_rm: p.jumlah_dibayar_rm }] : []);
  if (!items.length) throw httpError_(400, 'Pilih sekurang-kurangnya satu tuntutan');
  if (items.length > LIMITS.bayar_kelompok) throw httpError_(400, 'Maksimum ' + LIMITS.bayar_kelompok + ' tuntutan satu bukti bayaran');
  if (!p.bukti) throw httpError_(400, 'Bukti bayaran wajib dimuat naik');
  var sh = sheet_(ss, 'Claims');
  var t0 = readTable_(sh);
  paidColumnsReady_(t0);

  var seen = {}, staffEmail = null, minDate = '';
  var plan = items.map(function (it) {
    var id = String((it && it.claim_id) || '').trim();
    if (!id) throw httpError_(400, 'claim_id wajib');
    if (seen[id]) throw httpError_(400, 'Tuntutan berulang: ' + id);
    seen[id] = true;
    var r = findClaim_(t0, id);
    if (!r) throw httpError_(404, 'Tuntutan tidak dijumpai: ' + id);
    var why = cannotApproveReason_(r, user);
    if (why) {
      audit_(user.email, 'FORBIDDEN', 'recordPayment', id + ': ' + why);
      throw httpError_(403, id + ': ' + why);
    }
    if (String(r.status) !== 'Lulus') throw httpError_(409, id + ': bukti bayaran hanya untuk tuntutan berstatus Lulus');
    if (staffEmail === null) staffEmail = String(r.staff_email);
    else if (String(r.staff_email) !== staffEmail) throw httpError_(400, 'Satu bukti bayaran hanya untuk tuntutan staf yang sama');
    var ad = isoStr_(r.approved_at).slice(0, 10);
    if (ad > minDate) minDate = ad;
    return { id: id, raw: it.jumlah_dibayar_rm, row: r };
  });
  var tarikh = cleanPaid_({ tarikh_bayar: p.tarikh_bayar }, plan[0].row, minDate).tarikh;
  plan.forEach(function (x) { x.jumlah = cleanPaid_({ tarikh_bayar: tarikh, jumlah_dibayar_rm: x.raw }, x.row, '').jumlah; });
  var fileId = storeFile_(parseUpload_(p.bukti, 'Bukti bayaran'), plan[0].id, 'bayaran');

  var saved = [], oldIds = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var rows = plan.map(function (x) {
      var r = findClaim_(t, x.id);
      if (!r || String(r.status) !== 'Lulus' || cannotApproveReason_(r, user)) throw httpError_(409, 'Tuntutan ' + x.id + ' telah berubah. Muat semula halaman.');
      return r;
    });
    plan.forEach(function (x, i) {
      var r = rows[i];
      var old = String(r.paid_proof_file_id || '');
      if (old) oldIds.push(old);
      var fields = Object.assign(paidFields_(fileId, user, { tarikh: tarikh, jumlah: x.jumlah }), { updated_at: nowIso_(), updated_by: user.email });
      updateRowObj_(sh, t.header, r._row, fields);
      var separa = x.jumlah < round2_(r.amaun_rm) - 0.001;
      addApproval_(ss, x.id, 'Lulus', 'Lulus', user.email,
        (old ? 'Bukti bayaran syarikat diganti' : 'Bukti bayaran syarikat dimuat naik') + ': RM ' + x.jumlah.toFixed(2) + ' pada ' + tarikh + (separa ? ' (separa)' : ''));
      saved.push(Object.assign({}, r, fields));
    });
    // Buang bukti lama hanya jika tiada tuntutan lain masih merujuknya (bukti boleh dikongsi beberapa tuntutan)
    var used = {};
    readTable_(sh).rows.forEach(function (r) { fileIds_(r.paid_proof_file_id).forEach(function (f) { used[f] = true; }); });
    oldIds = oldIds.filter(function (f, i) { return !used[f] && oldIds.indexOf(f) === i; });
  } catch (e) {
    trashFile_(fileId);
    throw e;
  } finally {
    lock.releaseLock();
  }
  oldIds.forEach(trashFile_);
  var total = round2_(plan.reduce(function (a, x) { return a + x.jumlah; }, 0));
  audit_(user.email, 'RECORD_PAYMENT', plan.map(function (x) { return x.id; }).join(','), 'RM ' + total + ' pada ' + tarikh);
  notifyStaffPaid_(ss, saved);
  return { jumlah_rm: total, tuntutan: saved.map(function (r) { return claimPublic_(r, user); }) };
}

// ---------------------------------------------------------------- sahkan terima bayaran (F-52, S-53)

/**
 * payload: { claim_id, received_date (YYYY-MM-DD), received_amount_rm, bukti?: {data} }
 * Hanya staf PEMILIK, hanya bila status Lulus. Jumlah berbeza -> beza_bayaran = TRUE dan emel Admin.
 */
function confirmReceived_(ss, user, p) {
  var sh = sheet_(ss, 'Claims');
  var pre = findClaim_(readTable_(sh), p.claim_id);
  if (!pre) throw httpError_(404, 'Tuntutan tidak dijumpai');
  if (String(pre.staff_email) !== String(user.email)) {
    audit_(user.email, 'FORBIDDEN', 'confirmReceived', String(p.claim_id));
    throw httpError_(403, 'Hanya pemilik tuntutan boleh mengesahkan terima bayaran');
  }
  if (String(pre.status) !== 'Lulus') throw httpError_(409, 'Hanya tuntutan berstatus Lulus boleh disahkan');
  var date = String(p.received_date || '').trim();
  if (!validDate_(date)) throw httpError_(400, 'Tarikh terima mesti tarikh sah (YYYY-MM-DD)');
  if (date > todayIso_()) throw httpError_(400, 'Tarikh terima tak boleh pada masa depan');
  if (date < isoStr_(pre.approved_at).slice(0, 10)) throw httpError_(400, 'Tarikh terima tak boleh sebelum tarikh kelulusan');
  var amount = money_(p.received_amount_rm, 'Jumlah diterima', LIMITS.amaun);
  var proof = p.bukti ? parseUpload_(p.bukti, 'Bukti') : null;
  var proofId = proof ? storeFile_(proof, String(pre.claim_id), 'bukti') : '';

  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var r = findClaim_(t, p.claim_id);
    if (!r || String(r.staff_email) !== String(user.email) || String(r.status) !== 'Lulus') throw httpError_(409, 'Tuntutan telah berubah. Muat semula halaman.');
    var beza = round2_(amount) !== round2_(r.amaun_rm);
    var fields = {
      status: 'Dibayar', received_date: date, received_amount_rm: amount, received_proof_file_id: proofId,
      beza_bayaran: beza ? 'TRUE' : 'FALSE', updated_at: nowIso_(), updated_by: user.email
    };
    updateRowObj_(sh, t.header, r._row, fields);
    addApproval_(ss, String(r.claim_id), 'Lulus', 'Dibayar', user.email, 'Staf sahkan terima RM ' + amount.toFixed(2));
    saved = Object.assign({}, r, fields);
  } catch (e) {
    trashFile_(proofId);
    throw e;
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'CONFIRM_RECEIVED', String(saved.claim_id), 'diterima=' + amount + '; beza=' + saved.beza_bayaran);
  if (truthy_(saved.beza_bayaran)) notifyBeza_(ss, saved);
  return claimPublic_(saved, user);
}

// ---------------------------------------------------------------- senarai bayaran & laporan (F-52, F-53)

/**
 * "Lulus, belum dibayar/disahkan": untuk HR buat pindahan wang di luar sistem, dan semak yang tersangkut.
 * payload pilihan: { semua: true (termasuk Dibayar, untuk tab Selesai/Semua), dari?, hingga? (tarikh perbelanjaan) }
 */
function listToPay_(ss, user, p) {
  requireAdmin_(user, 'listToPay');
  p = p || {};
  var dari = String(p.dari || ''), hingga = String(p.hingga || '');
  if ((dari && !validDate_(dari)) || (hingga && !validDate_(hingga))) throw httpError_(400, 'Tarikh penapis mesti format YYYY-MM-DD');
  var want = p.semua === true ? ['Lulus', 'Dibayar'] : ['Lulus'];
  var rows = readTable_(sheet_(ss, 'Claims')).rows.filter(function (r) {
    if (isDeleted_(r) || !String(r.claim_id) || want.indexOf(String(r.status)) < 0) return false;
    if (dari && dateStr_(r.tarikh) < dari) return false;
    if (hingga && dateStr_(r.tarikh) > hingga) return false;
    return true;
  });
  rows.sort(function (a, b) { return isoStr_(a.approved_at).localeCompare(isoStr_(b.approved_at)); });
  var list = rows.slice(0, 3000).map(function (r) { return claimPublic_(r, user); });
  var lulus = list.filter(function (c) { return c.status === 'Lulus'; });
  return {
    jumlah_rm: round2_(lulus.reduce(function (a, c) { return a + c.amaun_rm; }, 0)),
    tanpa_bukti_bayar: lulus.filter(function (c) { return !c.ada_bukti_bayar; }).length,
    tuntutan: list
  };
}

/** payload: { bulan?: 'YYYY-MM', dari?: 'YYYY-MM-DD', hingga?: 'YYYY-MM-DD' (ikut tarikh perbelanjaan), jenis?, status?, department? } */
function claimReport_(ss, user, p) {
  requireAdmin_(user, 'claimReport');
  var bulan = String(p.bulan || '');
  if (bulan && !/^\d{4}-\d{2}$/.test(bulan)) throw httpError_(400, 'Bulan mesti format YYYY-MM');
  var jenis = String(p.jenis || ''), status = String(p.status || ''), dept = String(p.department || '');
  var dari = String(p.dari || ''), hingga = String(p.hingga || '');
  if ((dari && !validDate_(dari)) || (hingga && !validDate_(hingga))) throw httpError_(400, 'Tarikh penapis mesti format YYYY-MM-DD');
  if (dari && hingga && dari > hingga) throw httpError_(400, 'Tarikh "dari" mesti sebelum "hingga"');
  var rows = readTable_(sheet_(ss, 'Claims')).rows.filter(function (r) {
    if (isDeleted_(r) || !String(r.claim_id) || String(r.status) === 'Draf') return false;
    if (bulan && dateStr_(r.tarikh).slice(0, 7) !== bulan) return false;
    if (dari && dateStr_(r.tarikh) < dari) return false;
    if (hingga && dateStr_(r.tarikh) > hingga) return false;
    if (jenis && textVal_(r.jenis) !== jenis) return false;
    if (status && String(r.status) !== status) return false;
    if (dept && String(r.department) !== dept) return false;
    return true;
  });
  rows.sort(function (a, b) { return dateStr_(b.tarikh).localeCompare(dateStr_(a.tarikh)); });
  var limited = rows.slice(0, LIMITS.laporan_baris);
  var list = limited.map(function (r) { return claimPublic_(r, user); });
  var byStatus = {}, byJenis = {}, total = 0, beza = 0;
  list.forEach(function (c) {
    total += c.amaun_rm;
    if (c.beza_bayaran) beza++;
    byStatus[c.status] = byStatus[c.status] || { bilangan: 0, jumlah_rm: 0 };
    byStatus[c.status].bilangan++; byStatus[c.status].jumlah_rm = round2_(byStatus[c.status].jumlah_rm + c.amaun_rm);
    byJenis[c.jenis] = byJenis[c.jenis] || { bilangan: 0, jumlah_rm: 0 };
    byJenis[c.jenis].bilangan++; byJenis[c.jenis].jumlah_rm = round2_(byJenis[c.jenis].jumlah_rm + c.amaun_rm);
  });
  return {
    bilangan: list.length, terpotong: rows.length > list.length, jumlah_rm: round2_(total), beza_bayaran: beza,
    ikut_status: byStatus, ikut_jenis: byJenis, tuntutan: list
  };
}
