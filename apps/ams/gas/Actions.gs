/**
 * Actions.gs - web app AMS (F-40 hingga F-43; BSD 3.5, 4.1, 4.2, 4.3; IPD 2C).
 *
 * Role ikut sistem AMS lama (applyAccessControl, designation Admin / Auditor / lain-lain):
 *   `admin`    tambah/ubah/lupus aset, kalibrasi semula, audit, sahkan pemulangan, lihat semua pinjaman
 *   `auditor`  audit bulanan (tak boleh tambah aset / kalibrasi)
 *   `staff`    lihat senarai aset & sijil, pinjam aset (troli), pulangkan aset sendiri
 * Semua role boleh pinjam (sistem lama: tab Mobiliti untuk semua). Hanya peminjam boleh pulangkan pinjaman sendiri;
 * hanya `admin` sahkan pemulangan (aset kembali "Tersedia").
 * Beza dengan sistem lama (disengajakan): identiti dari sesi Google (bukan nama yang ditaip / ID PASSWORD); fail Drive
 * tidak lagi awam; aset yang kalibrasinya dah luput BOLEH dipinjam selepas peminjam
 * buat pengakuan (akui_luput, keputusan pemilik 25/12/2026); barang bertanda tak_perlu_kalibrasi tiada amaran.
 * Emel staf tak didedah ke browser: paparan nama sahaja.
 * 21/12/2026 kenderaan (dipindah dari Compliance; Kenderaan.gs):
 *   `roadtax`  HR: lihat kenderaan + kemas kini tarikh/dokumen roadtax SAHAJA (tak nampak peralatan)
 *   admin (Strategic Planning) urus kenderaan sepenuhnya; PIC kenderaan (staf) audit kenderaan sendiri;
 *   staf lain nampak paparan minimum kenderaan (plat, jenis, lokasi, nama PIC).
 * 28/12/2026 maintenance kenderaan (Maintenance.gs): PIC lapor masalah kenderaan sendiri; admin urus rekod; kos untuk admin + auditor.
 */

var ACTION_ROLES = {
  listAssets:    ['admin', 'auditor', 'staff', 'roadtax'],
  getAsset:      ['admin', 'auditor', 'staff', 'roadtax'],
  getFile:       ['admin', 'auditor', 'staff', 'roadtax'],
  saveAsset:     ['admin'],
  disposeAsset:  ['admin'],
  recalibrate:   ['admin'],
  setTakPerluKalibrasi: ['admin'],
  recordAudit:   ['admin', 'auditor'],
  checkout:      ['admin', 'auditor', 'staff'],
  returnAsset:   ['admin', 'auditor', 'staff'],
  returnAssets:  ['admin', 'auditor', 'staff'],
  listMovements: ['admin', 'auditor', 'staff'],
  approveReturn: ['admin'],
  // 11/12/2026: lanjut tarikh pulang (peminjam mohon, admin lulus) + tempahan awal
  requestExtension:  ['admin', 'auditor', 'staff'],
  cancelExtension:   ['admin', 'auditor', 'staff'],
  listExtensions:    ['admin', 'auditor', 'staff'],
  decideExtension:   ['admin'],
  adminExtend:       ['admin'],
  reserve:           ['admin', 'auditor', 'staff'],
  cancelReservation: ['admin', 'auditor', 'staff'],
  listReservations:  ['admin', 'auditor', 'staff'],
  // 21/12/2026: kenderaan. Audit kenderaan: semakan server = admin / auditor / PIC kenderaan itu.
  updateRoadtax:      ['admin', 'roadtax'],
  vehicleChecklist:   ['admin', 'auditor', 'staff', 'roadtax'],
  recordVehicleAudit: ['admin', 'auditor', 'staff', 'roadtax'],
  // 28/12/2026: maintenance kenderaan. reportMaintenance: semakan server = admin / PIC kenderaan itu.
  reportMaintenance:  ['admin', 'auditor', 'staff', 'roadtax'],
  listMaintenance:    ['admin', 'auditor'],
  saveMaintenance:    ['admin'],
  cancelMaintenance:  ['admin']
};

var LIMITS = { teks: 100, catatan: 500, sebab: 300, troli: 30, tempoh_max: 365, mundur_hari: 30, tempah_depan: 180, rak: 20, alias: 10, kandungan: 200 };
var NA_VALUES = ['', '-', 'N/A', 'NA', 'TIADA'];
var MIN_DATE = '2000-01-01';

function doPost(e) {
  return handleRequest_(e, prop_('MODULE_SECRET'), routeAms_);
}

function doGet() {
  return jsonOut_({ ok: false, status: 405, error: 'Kaedah tidak dibenarkan' });
}

function routeAms_(req) {
  var user = req.user || {};
  authorize_(ACTION_ROLES, req.action, user);
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  var p = req.payload || {};
  switch (req.action) {
    case 'listAssets':    return listAssets_(ss, user);
    case 'getAsset':      return getAsset_(ss, user, p);
    case 'getFile':       return getFile_(ss, user, p);
    case 'saveAsset':     return saveAsset_(ss, user, p);
    case 'disposeAsset':  return disposeAsset_(ss, user, p);
    case 'recalibrate':   return recalibrate_(ss, user, p);
    case 'setTakPerluKalibrasi': return setTakPerluKalibrasi_(ss, user, p);
    case 'recordAudit':   return recordAudit_(ss, user, p);
    case 'checkout':      return checkout_(ss, user, p);
    case 'returnAsset':   return returnAsset_(ss, user, p);
    case 'returnAssets':  return returnAssets_(ss, user, p);
    case 'listMovements': return listMovements_(ss, user, p);
    case 'approveReturn': return approveReturn_(ss, user, p);
    case 'requestExtension':  return requestExtension_(ss, user, p);
    case 'cancelExtension':   return cancelExtension_(ss, user, p);
    case 'listExtensions':    return listExtensions_(ss, user, p);
    case 'decideExtension':   return decideExtension_(ss, user, p);
    case 'adminExtend':       return adminExtend_(ss, user, p);
    case 'reserve':           return reserve_(ss, user, p);
    case 'cancelReservation': return cancelReservation_(ss, user, p);
    case 'listReservations':  return listReservations_(ss, user, p);
    case 'updateRoadtax':      return updateRoadtax_(ss, user, p);
    case 'vehicleChecklist':   return vehicleChecklist_(ss, user, p);
    case 'recordVehicleAudit': return recordVehicleAudit_(ss, user, p);
    case 'reportMaintenance':  return reportMaintenance_(ss, user, p);
    case 'listMaintenance':    return listMaintenance_(ss, user);
    case 'saveMaintenance':    return saveMaintenance_(ss, user, p);
    case 'cancelMaintenance':  return cancelMaintenance_(ss, user, p);
  }
  throw httpError_(400, 'Action tidak dikenali');
}

// ---------------------------------------------------------------- bantuan

function hasRoleAms_(user, role) { return (user.roles || []).indexOf(role) >= 0; }
// `superadmin` portal = admin aset (tiada isu asingan tugas dalam AMS; authorize_ kongsi dah benarkan superadmin)
function isAdmin_(user) { return hasRoleAms_(user, 'admin') || hasRoleAms_(user, 'superadmin'); }
function canAudit_(user) { return isAdmin_(user) || hasRoleAms_(user, 'auditor'); }
function textVal_(v) { return String(unsanitize_(v === null || v === undefined ? '' : v)); }
function truthy_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

function validDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return false;
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

function cleanText_(v, label, max, required) {
  var s = String(v === null || v === undefined ? '' : v).trim().replace(/\s+/g, ' ');
  if (required && !s) throw httpError_(400, label + ' wajib diisi');
  if (s.length > max) throw httpError_(400, label + ' maksimum ' + max + ' aksara');
  return s;
}

function cleanNote_(v, label, required) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (required && s.length < 3) throw httpError_(400, label + ' wajib diisi (sekurang-kurangnya 3 aksara)');
  if (s.length > LIMITS.catatan) throw httpError_(400, label + ' maksimum ' + LIMITS.catatan + ' aksara');
  return s;
}

function cleanDate_(v, label, required) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (!s && !required) return '';
  if (!validDate_(s)) throw httpError_(400, label + ' mesti tarikh sah (YYYY-MM-DD)');
  if (s < MIN_DATE) throw httpError_(400, label + ' terlalu lama');
  return s;
}

function pick_(v, list, label) {
  var s = String(v === null || v === undefined ? '' : v);
  if (list.indexOf(s) < 0) throw httpError_(400, label + ' tak sah');
  return s;
}

function isNA_(v) { return NA_VALUES.indexOf(String(v === null || v === undefined ? '' : v).trim().toUpperCase()) >= 0; }

/** Sistem lama: normalizeLocation (huruf besar, buang (...) dan tarikh di hujung). Untuk kumpulan lokasi sahaja. */
function normLoc_(raw) {
  return String(raw === null || raw === undefined ? '' : raw)
    .replace(/\([^)]*\)/g, '')
    .replace(/\s*-\s*\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s*$/, '')
    .replace(/\s+/g, ' ').trim().toUpperCase();
}

function addDaysIso_(iso, n) {
  var d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) + n * 864e5);
  return d.toISOString().slice(0, 10);
}

function daysBetween_(fromIso, toIso) {
  var a = Date.UTC(Number(fromIso.slice(0, 4)), Number(fromIso.slice(5, 7)) - 1, Number(fromIso.slice(8, 10)));
  var b = Date.UTC(Number(toIso.slice(0, 4)), Number(toIso.slice(5, 7)) - 1, Number(toIso.slice(8, 10)));
  return Math.round((b - a) / 864e5);
}

/** Status kalibrasi ikut sistem lama (processData): Telah Luput / Lagi Seminggu / Lagi Sebulan / Masih Aktif / Tiada Data. */
function calibStatus_(expiry, today, warnDays) {
  var d = dateStr_(expiry);
  if (!validDate_(d)) return { status: 'Tiada Data', hari: null };
  var n = daysBetween_(today, d);
  if (n < 0) return { status: 'Telah Luput', hari: n };
  if (n <= 7) return { status: 'Lagi Seminggu', hari: n };
  if (n <= warnDays) return { status: 'Lagi Sebulan', hari: n };
  return { status: 'Masih Aktif', hari: n };
}

/** Status kalibrasi satu aset. Bertanda tak_perlu_kalibrasi = 'Tiada Data' (tidak dikira luput di mana-mana). */
function calib_(r, c) { return truthy_(r.tak_perlu_kalibrasi) ? { status: 'Tiada Data', hari: null } : calibStatus_(r.calib_expiry, c.today, c.warn); }
/** Tarikh luput untuk amaran: '' jika tiada tarikh atau tak perlu kalibrasi. */
function calExp_(r) { var d = r && !truthy_(r.tak_perlu_kalibrasi) ? dateStr_(r.calib_expiry) : ''; return validDate_(d) ? d : ''; }

/**
 * Kalibrasi luput tidak menyekat (25/12/2026), tetapi peminjam mesti mengaku: p.akui_luput === true.
 * list: [{ asset_no, label, exp }] yang sudah luput hari ini.
 */
function needAkuiLuput_(p, list) {
  if (!list.length || p.akui_luput === true) return;
  throw httpError_(409, 'Kalibrasi dah luput: ' + list.map(function (x) { return x.label + ' (' + dmy_(x.exp) + ')'; }).join(', ') +
    '. Tandakan pengakuan sebelum teruskan (muat semula halaman jika kotak pengakuan tiada).');
}
function akuiText_(list) {
  return list.length ? '; mengaku kalibrasi luput: ' + list.map(function (x) { return x.asset_no + ' ' + x.exp; }).join(', ') : '';
}

function settingsMap_(ss) {
  var out = {};
  var sh = ss.getSheetByName('Settings');
  if (!sh) return out;
  readTable_(sh).rows.forEach(function (r) { if (r.key !== '') out[String(r.key)] = String(unsanitize_(r.value)); });
  return out;
}

function warnDays_(s) {
  var n = Number(s.amaran_kalibrasi_hari);
  return isFinite(n) && n >= 7 && n <= 365 ? Math.floor(n) : 30;
}

function findAsset_(t, no) {
  var key = String(no === null || no === undefined ? '' : no).trim();
  if (!key) throw httpError_(400, 'asset_no wajib');
  return t.rows.filter(function (r) { return !isDeleted_(r) && String(r.asset_no) === key; })[0] || null;
}

function mustAsset_(t, no) {
  var r = findAsset_(t, no);
  if (!r) throw httpError_(404, 'Aset tidak dijumpai');
  return r;
}

function statusPinjaman_(r) {
  var s = String(r.status_pinjaman || '').trim();
  return STATUS_PINJAMAN.indexOf(s) >= 0 ? s : 'Tersedia';
}

function auditedThisMonth_(r, today) {
  return dateStr_(r.last_audit_date).slice(0, 7) === today.slice(0, 7);
}

/** Bentuk awam aset. TIADA emel pemegang, TIADA ID fail Drive. Kenderaan: vehiclePublic_ (Kenderaan.gs). */
function assetPublic_(r, user, ctx) {
  if (isVehicle_(r)) return vehiclePublic_(r, user, ctx);
  var cal = calib_(r, ctx);
  var status = statusPinjaman_(r);
  return {
    asset_no: String(r.asset_no),
    kategori: textVal_(r.kategori),
    make: textVal_(r.make),
    model: textVal_(r.model),
    serial_no: textVal_(r.serial_no),
    lokasi_asal: textVal_(r.lokasi_asal),
    lokasi_semasa: textVal_(r.lokasi_semasa),
    lokasi: normLoc_(r.lokasi_semasa) || normLoc_(r.lokasi_asal),
    pemegang_nama: status === 'Tersedia' ? '' : textVal_(r.pemegang_nama),
    pemegang_saya: status !== 'Tersedia' && String(r.pemegang_email) !== '' && String(r.pemegang_email) === String(user.email),
    status_pinjaman: status,
    calib_date: dateStr_(r.calib_date),
    calib_expiry: dateStr_(r.calib_expiry),
    calib_by: textVal_(r.calib_by),
    calib_status: cal.status,
    calib_hari: cal.hari,
    tak_perlu_kalibrasi: truthy_(r.tak_perlu_kalibrasi),
    ada_sijil: String(r.cert_file_id || '') !== '',
    ada_gambar: String(r.photo_file_id || '') !== '',
    last_audit_date: dateStr_(r.last_audit_date),
    audit_status: String(r.audit_status || ''),
    audit_remark: textVal_(r.audit_remark),
    ada_gambar_audit: String(r.audit_photo_file_id || '') !== '',
    diaudit_bulan_ini: auditedThisMonth_(r, ctx.today),
    catatan: textVal_(r.catatan),
    boleh_pinjam: status === 'Tersedia' && !resNow_(ctx, r.asset_no, user),
    // Tempahan aktif (terdekat dahulu). Nama pemohon sahaja, tiada emel.
    tempahan: ((ctx.resMap || {})[String(r.asset_no)] || []).slice(0, 3).map(function (x) {
      return { tarikh_mula: dateStr_(x.tarikh_mula), tarikh_akhir: dateStr_(x.tarikh_akhir), nama: textVal_(x.pemohon_nama), saya: String(x.pemohon_email) === String(user.email) };
    }),
    // 21/12/2026: tempat simpan tetap + kenderaan tempat aset berada (lokasi semasa dipadankan ke plat / nama lokasi kenderaan)
    jenis_aset: 'Peralatan',
    rak: textVal_(r.rak).trim(),
    level: textVal_(r.level).trim(),
    kenderaan_no: ctx.vIndex ? matchVehicle_(ctx.vIndex, textVal_(r.lokasi_semasa).trim() || textVal_(r.lokasi_asal)) : '',
    dikemas_kini: isoStr_(r.updated_at)
  };
}

function ctx_(ss) {
  var s = settingsMap_(ss);
  return { today: todayIso_(), warn: warnDays_(s), settings: s };
}

/** Tarikh mula pinjaman (YYYY-MM-DD) dan tarikh jangka pulang semasa (selepas lanjutan). '' jika tiada. */
function startOf_(m) { return dateStr_(m.tarikh_mula) || isoStr_(m.tarikh_pinjam).slice(0, 10); }
function dueOf_(m) {
  var pinjam = startOf_(m);
  var tempoh = Number(m.tempoh_hari) || 0;
  return dateStr_(m.tarikh_jangka_pulang) || (pinjam && tempoh ? addDaysIso_(pinjam, tempoh) : '');
}
/** YYYY-MM-DD -> DD/MM/YYYY (emel & mesej ralat). */
function dmy_(iso) { var d = dateStr_(iso); return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '-'; }

function movementPublic_(m, user) {
  var st = String(m.status);
  var mine = String(m.peminjam_email) === String(user.email);
  var pinjam = startOf_(m);
  var tempoh = Number(m.tempoh_hari) || 0;
  var due = dueOf_(m);
  return {
    movement_id: String(m.movement_id),
    kumpulan: String(m.kumpulan || ''),
    asset_no: String(m.asset_no),
    peminjam_nama: textVal_(m.peminjam_nama),
    nama_projek: textVal_(m.nama_projek),
    lokasi: textVal_(m.lokasi),
    tarikh_pinjam: isoStr_(m.tarikh_pinjam),
    tarikh_mula: pinjam,
    tempoh_hari: String(m.tempoh_hari) === '' ? null : tempoh,
    tarikh_jangka_pulang: due,
    kalibrasi_diakui: dateStr_(m.kalibrasi_luput),
    lewat: st === 'Dipinjam' && due !== '' && due < todayIso_(),
    keadaan_pinjam: String(m.keadaan_pinjam || ''),
    catatan_pinjam: textVal_(m.catatan_pinjam),
    tarikh_pulang: dateStr_(m.tarikh_pulang),
    keadaan_pulang: String(m.keadaan_pulang || ''),
    catatan_pulang: textVal_(m.catatan_pulang),
    ada_gambar_pulang: String(m.return_photo_file_id || '') !== '',
    status: st,
    approved_by_name: textVal_(m.approved_by_name),
    approved_at: isoStr_(m.approved_at),
    keadaan_akhir: String(m.keadaan_akhir || ''),
    lokasi_akhir: textVal_(m.lokasi_akhir),
    tarikh_jangka_asal: dateStr_(m.tarikh_jangka_asal),
    bil_lanjut: Number(m.bil_lanjut) || 0,
    milik_saya: mine,
    boleh_pulang: mine && st === 'Dipinjam',
    boleh_lanjut: mine && st === 'Dipinjam',
    boleh_sahkan: isAdmin_(user) && (st === 'Menunggu pengesahan' || st === 'Dipinjam')
  };
}

function movementsRows_(ss) {
  return readTable_(sheet_(ss, 'Movements')).rows.filter(function (m) { return !isDeleted_(m) && String(m.movement_id); });
}

function newestFirst_(a, b) {
  return isoStr_(b.created_at).localeCompare(isoStr_(a.created_at)) || String(b.movement_id).localeCompare(String(a.movement_id));
}

/** Nombor aset seterusnya: ikut sistem lama (No terakhir + 1), bukan bilangan baris. */
function nextAssetNo_(t) {
  var max = 0;
  t.rows.forEach(function (r) { var n = parseInt(String(r.asset_no), 10); if (isFinite(n) && String(n) === String(r.asset_no).trim() && n > max) max = n; });
  return String(max + 1);
}

// ---------------------------------------------------------------- S-40 senarai aset & papan pemuka

function listAssets_(ss, user) {
  var c = ctx_(ss);
  c.resMap = resMap_(ss, c.today);
  var t = readTable_(sheet_(ss, 'Assets'));
  var ciri = ciri_(ss, t.header);
  var rows = liveEquipment_(t.rows);
  var vrows = ciri.kenderaan ? liveVehicles_(readVehicles_(ss)) : [];
  if (ciri.kenderaan) {
    c.vIndex = vehicleIndex_(vrows);
    c.kandungan = contentsCount_(rows, c.vIndex);
    if (ciri.maintenance) c.maint = maintMap_(ss);
  }
  // role roadtax sahaja (HR): kenderaan sahaja, tiada peralatan / lokasi peralatan
  var onlyV = vehiclesOnly_(user);
  var shown = onlyV ? vrows : rows.concat(vrows);
  var list = shown.map(function (r) { return assetPublic_(r, user, c); });
  list.sort(assetOrder_);
  var seen = {}, lokasi = [];
  var addLoc = function (v) { var s = normLoc_(textVal_(v)); if (!s || isNA_(s) || seen[s]) return; seen[s] = true; lokasi.push(s); };
  if (!onlyV) {
    // Kenderaan baharu terus muncul dalam pilihan lokasi (no. plat)
    vrows.forEach(function (r) { addLoc(r.serial_no); });
    rows.forEach(function (r) { addLoc(r.lokasi_asal); addLoc(r.lokasi_semasa); });
    movementsRows_(ss).forEach(function (m) { addLoc(m.lokasi); addLoc(m.lokasi_akhir); });
    lokasi.sort(function (a, b) { return a.localeCompare(b); });
  }
  // `ciri`: frontend tunjuk ciri baharu hanya bila Apps Script + setupSystem() sudah dikemas kini (frontend tahan GAS lama)
  return { hari_ini: c.today, amaran_hari: c.warn, aset: list, lokasi_list: lokasi, ciri: ciri };
}

/** Peralatan dahulu (No nombor), kemudian kenderaan (K1, K2, ...). */
function assetOrder_(a, b) {
  var va = a.jenis_aset === 'Kenderaan' ? 1 : 0, vb = b.jenis_aset === 'Kenderaan' ? 1 : 0;
  if (va !== vb) return va - vb;
  var na = parseInt(String(a.asset_no).replace(/^K/i, ''), 10) || 0, nb = parseInt(String(b.asset_no).replace(/^K/i, ''), 10) || 0;
  return na - nb || a.asset_no.localeCompare(b.asset_no);
}

/** Butiran: aset + sejarah kalibrasi (semua) + audit (admin/auditor) + pinjaman (admin/auditor semua; staf milik sendiri). */
function getAsset_(ss, user, p) {
  var c = ctx_(ss);
  c.resMap = resMap_(ss, c.today);
  var t = readTable_(sheet_(ss, 'Assets'));
  var vrows = ciri_(ss, t.header).kenderaan ? liveVehicles_(readVehicles_(ss)) : [];
  var v = findAsset_({ rows: vrows }, p.asset_no);
  if (v) return vehicleDetail_(ss, user, v, liveEquipment_(t.rows), vrows, c);
  var r = findAsset_(t, p.asset_no);
  if (!r || isVehicle_(r)) throw httpError_(404, 'Aset tidak dijumpai');
  if (vehiclesOnly_(user)) { audit_(user.email, 'FORBIDDEN', 'getAsset', String(r.asset_no)); throw httpError_(403, 'Tiada kebenaran'); }
  if (vrows.length) c.vIndex = vehicleIndex_(vrows);
  var no = String(r.asset_no);
  var out = assetPublic_(r, user, c);
  if (out.kenderaan_no) {
    // Plat dihantar terus supaya butiran tidak bergantung pada cache senarai aset di pelayar
    var vk = vrows.filter(function (x) { return String(x.asset_no) === out.kenderaan_no; })[0];
    out.kenderaan_plat = vk ? textVal_(vk.serial_no) : '';
  }
  out.kalibrasi = readTable_(sheet_(ss, 'CalibrationLog')).rows
    .filter(function (l) { return !isDeleted_(l) && String(l.asset_no) === no; })
    .map(function (l) {
      return { log_id: String(l.log_id), tarikh_kalibrasi: dateStr_(l.tarikh_kalibrasi), tarikh_luput: dateStr_(l.tarikh_luput), calib_by: textVal_(l.calib_by), catatan: textVal_(l.catatan), ada_sijil: String(l.cert_file_id || '') !== '' };
    })
    .sort(function (a, b) { return b.tarikh_kalibrasi.localeCompare(a.tarikh_kalibrasi); });
  out.audit = canAudit_(user) ? readTable_(sheet_(ss, 'Audits')).rows
    .filter(function (a) { return !isDeleted_(a) && String(a.asset_no) === no; })
    .map(function (a) {
      return { audit_id: String(a.audit_id), tarikh: dateStr_(a.tarikh), keadaan: String(a.keadaan), lokasi_ditemui: textVal_(a.lokasi_ditemui), catatan: textVal_(a.catatan), auditor_nama: textVal_(a.auditor_nama), ada_gambar: String(a.photo_file_id || '') !== '' };
    })
    .sort(function (a, b) { return b.tarikh.localeCompare(a.tarikh) || b.audit_id.localeCompare(a.audit_id); }) : null;
  var seeAll = canAudit_(user);
  out.pinjaman = movementsRows_(ss)
    .filter(function (m) { return String(m.asset_no) === no && (seeAll || String(m.peminjam_email) === String(user.email)); })
    .sort(newestFirst_)
    .map(function (m) { return movementPublic_(m, user); });
  attachExt_(ss, out.pinjaman);
  return out;
}

// ---------------------------------------------------------------- fail

/**
 * payload: { asset_no, jenis: 'sijil'|'gambar'|'audit'|'pulang'|'sijil_log', log_id?, audit_id?, movement_id? }
 * sijil/gambar/sijil_log: semua role (sistem lama: sijil dibuka semua). audit: admin/auditor. pulang: admin atau peminjam.
 */
function getFile_(ss, user, p) {
  var jenis = String(p.jenis || '');
  var fileId = '';
  var onlyV = vehiclesOnly_(user);
  var deny = function (what) { audit_(user.email, 'FORBIDDEN', 'getFile', what); throw httpError_(403, 'Tiada kebenaran'); };
  if (jenis === 'sijil' || jenis === 'gambar' || jenis === 'audit' || jenis === 'roadtax') {
    var vf = findVehicle_(ss, p.asset_no);
    var r = vf || mustAsset_(readTable_(sheet_(ss, 'Assets')), p.asset_no);
    var veh = Boolean(vf);
    // role roadtax sahaja: fail kenderaan sahaja. Dokumen roadtax: admin + roadtax. Gambar audit kenderaan: + PIC.
    if (onlyV && !veh) deny(jenis + ' ' + r.asset_no);
    if (jenis === 'roadtax' && (!veh || !canRoadtax_(user))) deny('roadtax ' + r.asset_no);
    if (jenis === 'audit' && !canAudit_(user) && !(veh && isPic_(r, user))) deny('audit ' + r.asset_no);
    if (jenis === 'roadtax') {
      fileId = String(r.roadtax_file_id || '');
    } else if (jenis === 'audit' && p.audit_id) {
      var a = veh
        ? readTable_(sheet_(ss, VEHICLE_AUDIT_TAB)).rows.filter(function (x) { return !isDeleted_(x) && String(x.audit_id) === String(p.audit_id) && String(x.kenderaan_no) === String(r.asset_no); })[0]
        : readTable_(sheet_(ss, 'Audits')).rows.filter(function (x) { return !isDeleted_(x) && String(x.audit_id) === String(p.audit_id) && String(x.asset_no) === String(r.asset_no); })[0];
      fileId = a ? String(a.photo_file_id || '') : '';
    } else {
      fileId = String((jenis === 'sijil' ? r.cert_file_id : jenis === 'gambar' ? r.photo_file_id : r.audit_photo_file_id) || '');
    }
  } else if (jenis === 'roadtax_log') {
    if (!canRoadtax_(user)) deny('roadtax_log ' + String(p.log_id || ''));
    var rl = readTable_(sheet_(ss, 'RoadtaxLog')).rows.filter(function (x) { return !isDeleted_(x) && String(x.log_id) === String(p.log_id || ''); })[0];
    fileId = rl ? String(rl.file_id || '') : '';
  } else if (jenis === 'sijil_log') {
    if (onlyV) deny('sijil_log ' + String(p.log_id || ''));
    var l = readTable_(sheet_(ss, 'CalibrationLog')).rows.filter(function (x) { return !isDeleted_(x) && String(x.log_id) === String(p.log_id || ''); })[0];
    fileId = l ? String(l.cert_file_id || '') : '';
  } else if (jenis === 'pulang') {
    var m = movementsRows_(ss).filter(function (x) { return String(x.movement_id) === String(p.movement_id || ''); })[0];
    if (!m) throw httpError_(404, 'Rekod pinjaman tidak dijumpai');
    if (!isAdmin_(user) && String(m.peminjam_email) !== String(user.email)) { audit_(user.email, 'FORBIDDEN', 'getFile', 'pulang ' + m.movement_id); throw httpError_(403, 'Tiada kebenaran'); }
    fileId = String(m.return_photo_file_id || '');
  } else if (jenis === 'maintenance') {
    fileId = maintFileId_(ss, user, p, deny);
  } else {
    throw httpError_(400, 'Jenis fail tak sah');
  }
  if (!fileId) throw httpError_(404, 'Tiada fail');
  var f;
  try { f = readFile_(fileId); } catch (e) { throw httpError_(404, 'Fail tidak dapat dibuka (mungkin dipadam atau tiada akses dari sistem lama)'); }
  audit_(user.email, 'VIEW_FILE', String(p.asset_no || p.movement_id || p.log_id || p.maint_id || ''), jenis + (jenis === 'maintenance' ? ' ' + p.medan : ''));
  return f;
}

// ---------------------------------------------------------------- S-41 tambah / ubah / lupus aset (admin)

/**
 * payload: { asset_no? (ubah), kategori, make, model, serial_no, lokasi_asal, lokasi_semasa?, calib_expiry?, calib_by?,
 *            catatan?, tak_perlu_kalibrasi?: bool, sijil?: {data}, gambar?: {data} }
 * Sistem lama (add/edit): Category, Location, Make, Model, Serial No wajib; Expired Date, sijil PDF, gambar.
 * Tarikh luput boleh kosong untuk aset tanpa kalibrasi (data lama ada "N/A").
 */
function saveAsset_(ss, user, p) {
  var jenisReq = String(p.jenis_aset || '').trim();
  if (jenisReq && JENIS_ASET.indexOf(jenisReq) < 0) throw httpError_(400, 'Jenis aset tak sah');
  var editNo0 = String(p.asset_no || '').trim();
  var veh0 = editNo0 ? findVehicle_(ss, editNo0) : null;
  var cur0 = veh0 || (editNo0 ? findAsset_(readTable_(sheet_(ss, 'Assets')), editNo0) : null);
  if (cur0 && jenisReq && (jenisReq === 'Kenderaan') !== Boolean(veh0)) throw httpError_(400, 'Jenis aset tak boleh ditukar');
  if (cur0 ? Boolean(veh0) : jenisReq === 'Kenderaan') return saveVehicle_(ss, user, p);
  var f = {
    kategori: cleanText_(p.kategori, 'Kategori', LIMITS.teks, true),
    make: cleanText_(p.make, 'Make', LIMITS.teks, true),
    model: cleanText_(p.model, 'Model', LIMITS.teks, true),
    serial_no: cleanText_(p.serial_no, 'No. siri', LIMITS.teks, true),
    lokasi_asal: cleanText_(p.lokasi_asal, 'Lokasi asal', LIMITS.teks, true),
    calib_expiry: cleanDate_(p.calib_expiry, 'Tarikh luput kalibrasi', false),
    calib_by: cleanText_(p.calib_by, 'Dikalibrasi oleh', LIMITS.teks, false),
    catatan: cleanNote_(p.catatan, 'Catatan', false)
  };
  var lokasiSemasa = p.lokasi_semasa === undefined ? null : cleanText_(p.lokasi_semasa, 'Lokasi semasa', LIMITS.teks, false);
  // 21/12/2026 Rak/Level: hanya dihantar oleh frontend baharu (ciri.rak). undefined = tidak diubah.
  var rak = p.rak === undefined ? null : cleanText_(p.rak, 'Rak', LIMITS.rak, false);
  var level = p.level === undefined ? null : cleanText_(p.level, 'Level', LIMITS.rak, false);
  // 25/12/2026: undefined = tidak diubah
  var takPerlu = p.tak_perlu_kalibrasi === undefined ? null : truthy_(p.tak_perlu_kalibrasi);
  var sijil = optUpload_(p.sijil, 'Sijil');
  var gambar = optUpload_(p.gambar, 'Gambar');
  var sh = sheet_(ss, 'Assets');
  var editNo = String(p.asset_no || '').trim();
  var newCert = '', newPhoto = '', oldPhoto = '';
  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var cur = editNo ? mustAsset_(t, editNo) : null;
    if (!isNA_(f.serial_no)) {
      var dup = t.rows.filter(function (r) {
        return !isDeleted_(r) && textVal_(r.serial_no).trim().toUpperCase() === f.serial_no.toUpperCase() && (!cur || r._row !== cur._row);
      })[0];
      if (dup) throw httpError_(409, 'No. siri ' + f.serial_no + ' sudah didaftar (aset ' + dup.asset_no + ')');
    }
    var no = cur ? String(cur.asset_no) : nextAssetNo_(t);
    if (sijil) newCert = storeFile_(sijil, 'AST-' + no, 'sijil');
    if (gambar) newPhoto = storeFile_(gambar, 'AST-' + no, 'gambar');
    var now = nowIso_();
    var fields = Object.assign({}, f, { updated_at: now, updated_by: user.email });
    if (rak !== null) fields.rak = rak;
    if (level !== null) fields.level = level;
    if (takPerlu !== null && t.header.indexOf('tak_perlu_kalibrasi') >= 0) fields.tak_perlu_kalibrasi = takPerlu ? 'TRUE' : '';
    if (newCert) fields.cert_file_id = newCert;
    if (newPhoto) { fields.photo_file_id = newPhoto; oldPhoto = cur ? String(cur.photo_file_id || '') : ''; }
    if (cur) {
      if (lokasiSemasa !== null) {
        if (statusPinjaman_(cur) !== 'Tersedia' && lokasiSemasa !== textVal_(cur.lokasi_semasa)) throw httpError_(409, 'Lokasi semasa aset yang sedang dipinjam ditukar melalui pemulangan');
        fields.lokasi_semasa = lokasiSemasa;
      }
      updateRowObj_(sh, t.header, cur._row, fields);
      saved = Object.assign({}, cur, fields);
    } else {
      saved = Object.assign({
        asset_no: no, jenis_aset: 'Peralatan', lokasi_semasa: lokasiSemasa || f.lokasi_asal, pemegang_email: '', pemegang_nama: '', status_pinjaman: 'Tersedia',
        calib_date: '', cert_file_id: '', photo_file_id: '', last_audit_date: '', audit_status: '', audit_remark: '', audit_photo_file_id: '',
        created_at: now, created_by: user.email, deleted: 'FALSE', deleted_reason: ''
      }, fields);
      appendObj_(sh, t.header, saved);
    }
  } catch (e) {
    trashFile_(newCert); trashFile_(newPhoto);
    throw e;
  } finally {
    lock.releaseLock();
  }
  trashReplacedPhoto_(oldPhoto); // gambar lama diganti (bukan gambar audit / fail sistem lama). Sijil lama TIDAK dibuang (rekod kalibrasi)
  audit_(user.email, cur ? 'UPDATE_ASSET' : 'CREATE_ASSET', String(saved.asset_no), f.make + ' ' + f.model + ' SN ' + f.serial_no + (newCert ? '; sijil baharu' : '') + (newPhoto ? '; gambar baharu' : ''));
  return assetPublic_(saved, user, ctx_(ss));
}

/** payload: { asset_no, sebab }. Lupus/padam (lembut). Hanya aset yang tidak dipinjam. Fail disimpan sebagai rekod. */
function disposeAsset_(ss, user, p) {
  var sebab = cleanNote_(p.sebab, 'Sebab', true);
  if (sebab.length > LIMITS.sebab) throw httpError_(400, 'Sebab maksimum ' + LIMITS.sebab + ' aksara');
  var sh = sheet_(ss, 'Assets');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  var r;
  try {
    var vt = readVehicles_(ss);
    var v = findAsset_(vt, p.asset_no);
    var lupus = { deleted: 'TRUE', deleted_reason: 'Dilupus: ' + sebab, updated_at: nowIso_(), updated_by: user.email };
    if (v) {
      writeVehicle_(vt, v._row, lupus);
      r = v;
    } else {
      var t = readTable_(sh);
      r = mustAsset_(t, p.asset_no);
      if (statusPinjaman_(r) !== 'Tersedia') throw httpError_(409, 'Aset sedang dipinjam. Sahkan pemulangan dahulu.');
      updateRowObj_(sh, t.header, r._row, lupus);
    }
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'DISPOSE_ASSET', String(r.asset_no), sebab);
  return true;
}

// ---------------------------------------------------------------- tak perlu kalibrasi ikut kategori (admin, 25/12/2026)

/**
 * payload: { kategori: [{ nama, tak_perlu: bool }] }. Tanda / buang tanda SEMUA peralatan dalam kategori itu.
 * Tarikh luput dan sejarah kalibrasi tidak dipadam. Pulang { diubah: bilangan aset }.
 */
function setTakPerluKalibrasi_(ss, user, p) {
  var key = function (v) { return textVal_(v).trim().toUpperCase(); };
  var want = {}, names = [];
  (Array.isArray(p.kategori) ? p.kategori : []).forEach(function (k) {
    var nama = cleanText_(k && k.nama, 'Kategori', LIMITS.teks, true);
    if (typeof k.tak_perlu !== 'boolean') throw httpError_(400, 'Pilihan kategori ' + nama + ' tak sah');
    want[nama.toUpperCase()] = k.tak_perlu;
    names.push(nama + ' = ' + (k.tak_perlu ? 'tak perlu' : 'perlu'));
  });
  if (!names.length) throw httpError_(400, 'Pilih sekurang-kurangnya satu kategori');
  var sh = sheet_(ss, 'Assets');
  var n = 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var col = t.header.indexOf('tak_perlu_kalibrasi') + 1;
    if (!col) throw httpError_(409, 'Lajur tak_perlu_kalibrasi belum ada. Admin sistem perlu jalankan setupSystem() dalam Apps Script AMS.');
    var rows = liveEquipment_(t.rows).filter(function (r) {
      var w = want[key(r.kategori).replace(/\s+/g, ' ')];
      return w !== undefined && w !== truthy_(r.tak_perlu_kalibrasi);
    });
    n = rows.length;
    if (n) {
      // Satu lajur sekali tulis: cepat walaupun ratusan aset
      var rg = sh.getRange(2, col, sh.getLastRow() - 1, 1);
      var vals = rg.getValues();
      rows.forEach(function (r) { vals[r._row - 2][0] = want[key(r.kategori).replace(/\s+/g, ' ')] ? 'TRUE' : ''; });
      rg.setValues(vals);
    }
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'SET_TAK_PERLU_KALIBRASI', n + ' aset', names.join('; '));
  return { diubah: n };
}

// ---------------------------------------------------------------- F-41 kalibrasi semula (admin)

/**
 * payload: { asset_no, tarikh_kalibrasi, tarikh_luput, calib_by, sijil: {data} (wajib, sistem lama: rec-input-cert required), catatan? }
 * Kemas kini Assets (tarikh luput, oleh, sijil terkini) + tambah baris CalibrationLog (sistem lama: action recalibrate).
 */
function recalibrate_(ss, user, p) {
  var tk = cleanDate_(p.tarikh_kalibrasi, 'Tarikh kalibrasi', true);
  if (tk > todayIso_()) throw httpError_(400, 'Tarikh kalibrasi tak boleh pada masa depan');
  var tl = cleanDate_(p.tarikh_luput, 'Tarikh luput', true);
  if (tl <= tk) throw httpError_(400, 'Tarikh luput mesti selepas tarikh kalibrasi');
  var by = cleanText_(p.calib_by, 'Dikalibrasi oleh', LIMITS.teks, true);
  var catatan = cleanNote_(p.catatan, 'Catatan', false);
  if (!p.sijil) throw httpError_(400, 'Sijil kalibrasi wajib dimuat naik');
  var parsed = parseUpload_(p.sijil, 'Sijil');
  var sh = sheet_(ss, 'Assets');
  if (findVehicle_(ss, p.asset_no)) throw httpError_(400, 'Kenderaan tiada kalibrasi. Guna kemas kini roadtax.');
  mustAsset_(readTable_(sh), p.asset_no);
  var fileId = storeFile_(parsed, 'AST-' + String(p.asset_no).trim(), 'sijil');
  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var r = mustAsset_(t, p.asset_no);
    var now = nowIso_();
    var fields = { calib_date: tk, calib_expiry: tl, calib_by: by, cert_file_id: fileId, updated_at: now, updated_by: user.email };
    if (truthy_(r.tak_perlu_kalibrasi)) fields.tak_perlu_kalibrasi = '';   // ada kalibrasi baharu = aset ini memang dikalibrasi
    updateRowObj_(sh, t.header, r._row, fields);
    var lsh = sheet_(ss, 'CalibrationLog');
    var lh = lsh.getRange(1, 1, 1, lsh.getLastColumn()).getValues()[0].map(String);
    appendObj_(lsh, lh, { log_id: nextId_(ss, 'CAL', 5), asset_no: String(r.asset_no), tarikh_kalibrasi: tk, tarikh_luput: tl, calib_by: by, cert_file_id: fileId, catatan: catatan, created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: '' });
    saved = Object.assign({}, r, fields);
  } catch (e) {
    trashFile_(fileId);
    throw e;
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'RECALIBRATE', String(saved.asset_no), tk + ' -> ' + tl + ' oleh ' + by);
  return assetPublic_(saved, user, ctx_(ss));
}

// ---------------------------------------------------------------- S-42 audit bulanan (admin, auditor)

/**
 * payload: { asset_no, keadaan: Baik|Rosak|Hilang, catatan? (WAJIB bila Rosak/Hilang), gambar (WAJIB kecuali Hilang), lokasi_ditemui? }
 * Arahan pemilik 08/12/2026: setiap audit wajib gambar terkini (Baik atau Rosak); Hilang tiada gambar.
 * Gambar audit baharu menjadi gambar utama aset (ganti paparan gambar lama). Fail lama TIDAK dipadam dari Drive:
 * ia bukti audit bulan sebelumnya (sejarah audit) dan mungkin fail sistem lama.
 * Setiap audit disimpan dalam Audits (sistem lama hanya timpa lajur MASTERLIST), dan Assets simpan audit terkini.
 */
function recordAudit_(ss, user, p) {
  var keadaan = pick_(p.keadaan, AUDIT_KEADAAN, 'Keadaan');
  var catatan = cleanNote_(p.catatan, 'Catatan', keadaan !== 'Baik');
  var lokasi = cleanText_(p.lokasi_ditemui, 'Lokasi ditemui', LIMITS.teks, false);
  if (keadaan !== 'Hilang' && !p.gambar) throw httpError_(400, 'Gambar audit wajib (kecuali aset Hilang)');
  var gambar = keadaan === 'Hilang' ? null : parseUpload_(p.gambar, 'Gambar audit');
  if (gambar && gambar.mime.indexOf('image/') !== 0) throw httpError_(400, 'Gambar audit mesti gambar (JPG, PNG, HEIC, WEBP)');
  var sh = sheet_(ss, 'Assets');
  if (findVehicle_(ss, p.asset_no)) throw httpError_(400, 'Kenderaan diaudit melalui audit kenderaan (semakan kandungan)');
  mustAsset_(readTable_(sh), p.asset_no);
  var fileId = gambar ? storeFile_(gambar, 'AST-' + String(p.asset_no).trim(), 'audit') : '';
  var saved;
  var today = todayIso_();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var r = mustAsset_(t, p.asset_no);
    var now = nowIso_();
    var fields = { last_audit_date: today, audit_status: keadaan, audit_remark: catatan, audit_photo_file_id: fileId, updated_at: now, updated_by: user.email };
    if (fileId) fields.photo_file_id = fileId;   // gambar terkini aset = gambar audit terbaru
    updateRowObj_(sh, t.header, r._row, fields);
    var ash = sheet_(ss, 'Audits');
    var ah = ash.getRange(1, 1, 1, ash.getLastColumn()).getValues()[0].map(String);
    appendObj_(ash, ah, { audit_id: nextId_(ss, 'AUD', 5), asset_no: String(r.asset_no), tarikh: today, keadaan: keadaan, lokasi_ditemui: lokasi, photo_file_id: fileId, catatan: catatan, auditor_email: user.email, auditor_nama: String(user.nama || ''), created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: '' });
    saved = Object.assign({}, r, fields);
  } catch (e) {
    trashFile_(fileId);
    throw e;
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'AUDIT_ASSET', String(saved.asset_no), keadaan + (catatan ? ': ' + catatan : ''));
  return assetPublic_(saved, user, ctx_(ss));
}

// ---------------------------------------------------------------- S-43 mobiliti (pinjam, pulang, sahkan)

/**
 * Troli pinjaman. Satu baris Movements setiap aset, dikumpul dengan `kumpulan`.
 * payload (08/12/2026): { items: [{ asset_no, keadaan_pinjam: Baik|Ada kerosakan sedikit, catatan? }], nama_projek, lokasi,
 *                         tarikh_mula, tarikh_jangka_pulang, akui_luput?: true (wajib jika ada aset luput kalibrasi) }   - keadaan & catatan SETIAP aset (bukan satu untuk semua)
 * payload lama (masih diterima): { assets: [asset_no, ...], keadaan_pinjam, catatan?, tempoh_hari, nama_projek, lokasi }
 * Semua aset mesti Tersedia. Kalibrasi luput: peminjam mesti mengaku (needAkuiLuput_), direkod dalam kalibrasi_luput. Identiti peminjam dari sesi.
 */
function checkout_(ss, user, p) {
  var items = Array.isArray(p.items)
    ? p.items.map(function (it) { it = it || {}; return { no: String(it.asset_no === undefined || it.asset_no === null ? '' : it.asset_no).trim(), keadaan: it.keadaan_pinjam, catatan: it.catatan }; })
    : (Array.isArray(p.assets) ? p.assets : []).map(function (x) { return { no: String(x).trim(), keadaan: p.keadaan_pinjam, catatan: p.catatan }; });
  items = items.filter(function (it) { return it.no; });
  if (!items.length) throw httpError_(400, 'Pilih sekurang-kurangnya satu aset');
  if (items.length > LIMITS.troli) throw httpError_(400, 'Maksimum ' + LIMITS.troli + ' aset satu pinjaman');
  var nos = items.map(function (it) { return it.no; });
  if (nos.some(function (x, i) { return nos.indexOf(x) !== i; })) throw httpError_(400, 'Aset berulang dalam troli');
  var projek = cleanText_(p.nama_projek, 'Nama projek', LIMITS.teks, true);
  var lokasi = cleanText_(p.lokasi, 'Lokasi', LIMITS.teks, true);
  items.forEach(function (it) {
    it.keadaan = pick_(it.keadaan, KEADAAN_PINJAM, 'Keadaan semasa pinjam');
    it.catatan = cleanNote_(it.catatan, 'Catatan kerosakan aset ' + it.no, it.keadaan !== 'Baik');
  });
  var today = todayIso_();
  var mula, jangka, tempoh;
  if (p.tarikh_mula !== undefined || p.tarikh_jangka_pulang !== undefined) {
    mula = cleanDate_(p.tarikh_mula, 'Tarikh pinjam', true);
    jangka = cleanDate_(p.tarikh_jangka_pulang, 'Tarikh jangka pulang', true);
    if (mula > today) throw httpError_(400, 'Tarikh pinjam tak boleh pada masa depan');
    if (daysBetween_(mula, today) > LIMITS.mundur_hari) throw httpError_(400, 'Tarikh pinjam paling awal ' + LIMITS.mundur_hari + ' hari lalu');
    if (jangka < mula) throw httpError_(400, 'Tarikh pulang mesti sama atau selepas tarikh pinjam');
    if (jangka < today) throw httpError_(400, 'Tarikh jangka pulang tak boleh sebelum hari ini');
    tempoh = daysBetween_(mula, jangka);
    if (tempoh > LIMITS.tempoh_max) throw httpError_(400, 'Tempoh maksimum ' + LIMITS.tempoh_max + ' hari');
  } else {
    tempoh = Number(p.tempoh_hari);
    if (!isFinite(tempoh) || Math.floor(tempoh) !== tempoh || tempoh < 1 || tempoh > LIMITS.tempoh_max) throw httpError_(400, 'Tempoh mesti 1 hingga ' + LIMITS.tempoh_max + ' hari');
    mula = today;
    jangka = addDaysIso_(today, tempoh);
  }
  var c = ctx_(ss);
  var sh = sheet_(ss, 'Assets');
  var msh = sheet_(ss, 'Movements');
  var out = [], akui = '';
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var rsh = ss.getSheetByName('Reservations');
    var rt = rsh ? readTable_(rsh) : null;
    var ownRes = [], luput = [];
    var vmap = vehicleMap_(ss);
    var rows = items.map(function (it) {
      if (vmap[String(it.no).trim()]) throw httpError_(409, 'Kenderaan ' + vmap[String(it.no).trim()] + ' tidak dipinjam melalui AMS');
      var r = mustAsset_(t, it.no);
      var label = r.asset_no + ' (' + textVal_(r.make) + ' ' + textVal_(r.model) + ')';
      if (isVehicle_(r)) throw httpError_(409, 'Kenderaan ' + textVal_(r.serial_no) + ' tidak dipinjam melalui AMS');
      if (statusPinjaman_(r) !== 'Tersedia') throw httpError_(409, label + ' sedang dipinjam');
      if (calib_(r, c).status === 'Telah Luput') luput.push({ asset_no: String(r.asset_no), label: label, exp: calExp_(r) });
      if (rt) {
        // Tempahan orang lain yang bertindih dengan tarikh pinjaman ini -> tolak. Tempahan sendiri -> ditanda Diambil.
        var clash = resOverlap_(rt.rows, r.asset_no, mula, jangka, c.today).filter(function (x) { return String(x.pemohon_email) !== String(user.email); })[0];
        if (clash) {
          throw httpError_(409, label + ' ditempah oleh ' + textVal_(clash.pemohon_nama) + ' dari ' + dmy_(clash.tarikh_mula) + ' hingga ' + dmy_(clash.tarikh_akhir) +
            (dateStr_(clash.tarikh_mula) > mula ? '. Pilih tarikh pulang sebelum ' + dmy_(clash.tarikh_mula) + ' atau aset lain.' : '. Pilih aset lain.'));
        }
        resOverlap_(rt.rows, r.asset_no, mula, jangka, c.today).forEach(function (x) { ownRes.push({ row: x, asset_no: String(r.asset_no) }); });
      }
      return r;
    });
    needAkuiLuput_(p, luput);
    akui = akuiText_(luput);
    var mh = msh.getRange(1, 1, 1, msh.getLastColumn()).getValues()[0].map(String);
    var now = nowIso_();
    var kumpulan = '';
    rows.forEach(function (r, i) {
      var id = nextId_(ss, 'MOV', 5);
      if (!kumpulan) kumpulan = id;
      var m = {
        movement_id: id, kumpulan: kumpulan, asset_no: String(r.asset_no), peminjam_email: user.email, peminjam_nama: String(user.nama || ''),
        nama_projek: projek, lokasi: lokasi, tarikh_pinjam: now, tempoh_hari: tempoh, tarikh_mula: mula, tarikh_jangka_pulang: jangka,
        keadaan_pinjam: items[i].keadaan, catatan_pinjam: items[i].catatan,
        kalibrasi_luput: calib_(r, c).status === 'Telah Luput' ? calExp_(r) : '',
        status: 'Dipinjam', created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: ''
      };
      appendObj_(msh, mh, m);
      updateRowObj_(sh, t.header, r._row, { lokasi_semasa: lokasi, pemegang_email: user.email, pemegang_nama: String(user.nama || ''), status_pinjaman: 'Dipinjam', updated_at: now, updated_by: user.email });
      ownRes.filter(function (x) { return x.asset_no === String(r.asset_no); }).forEach(function (x) {
        updateRowObj_(rsh, rt.header, x.row._row, { status: 'Diambil', movement_id: id, updated_at: now, updated_by: user.email });
      });
      out.push(m);
    });
  } finally {
    lock.releaseLock();
  }
  var rosak = items.filter(function (it) { return it.keadaan !== 'Baik'; }).map(function (it) { return it.no; });
  audit_(user.email, 'CHECKOUT', nos.join(','), projek + ' @ ' + lokasi + ', ' + mula + ' hingga ' + jangka + (rosak.length ? '; ada kerosakan: ' + rosak.join(',') : '') + akui);
  return out.map(function (m) { return movementPublic_(m, user); });
}

function findMovement_(rows, p) {
  var id = String(p.movement_id || '').trim();
  if (!id) throw httpError_(400, 'movement_id wajib');
  var m = rows.filter(function (x) { return !isDeleted_(x) && String(x.movement_id) === id; })[0];
  if (!m) throw httpError_(404, 'Rekod pinjaman tidak dijumpai');
  return m;
}

/** Satu pemulangan (skrin lama / API lama). Sama seperti returnAssets_ dengan satu item. */
function returnAsset_(ss, user, p) {
  return returnAssets_(ss, user, { tarikh_pulang: p.tarikh_pulang, items: [{ movement_id: p.movement_id, keadaan_pulang: p.keadaan_pulang, catatan: p.catatan, gambar: p.gambar }] })[0];
}

/**
 * Pulang PUKAL (arahan pemilik 08/12/2026). payload: { tarikh_pulang, items: [{ movement_id, keadaan_pulang: Baik|Rosak, catatan?, gambar? }] }
 * Sistem lama (return): Rosak -> catatan DAN gambar wajib. Hanya PEMINJAM sendiri. Status -> Menunggu pengesahan.
 * Semua atau tiada: satu item gagal semakan = tiada yang disimpan. Satu emel kepada admin untuk semua item.
 */
function returnAssets_(ss, user, p) {
  var raw = Array.isArray(p.items) ? p.items : [];
  if (!raw.length) throw httpError_(400, 'Pilih sekurang-kurangnya satu pinjaman');
  if (raw.length > LIMITS.troli) throw httpError_(400, 'Maksimum ' + LIMITS.troli + ' aset satu pemulangan');
  var tarikh = cleanDate_(p.tarikh_pulang, 'Tarikh pulang', true);
  if (tarikh > todayIso_()) throw httpError_(400, 'Tarikh pulang tak boleh pada masa depan');
  var msh = sheet_(ss, 'Movements');
  var rows0 = readTable_(msh).rows;
  var seen = {};
  var items = raw.map(function (it) {
    it = it || {};
    var keadaan = pick_(it.keadaan_pulang, KEADAAN_PULANG, 'Keadaan semasa pulang');
    var catatan = cleanNote_(it.catatan, 'Catatan', keadaan === 'Rosak');
    if (keadaan === 'Rosak' && !it.gambar) throw httpError_(400, 'Gambar bukti wajib bila aset rosak / hilang komponen');
    var gambar = optUpload_(it.gambar, 'Gambar bukti');
    var pre = findMovement_(rows0, it);
    var id = String(pre.movement_id);
    if (seen[id]) throw httpError_(400, 'Pinjaman berulang dalam senarai');
    seen[id] = true;
    if (String(pre.peminjam_email) !== String(user.email)) {
      audit_(user.email, 'FORBIDDEN', 'returnAsset', id);
      throw httpError_(403, 'Hanya peminjam boleh memulangkan aset ini');
    }
    if (String(pre.status) !== 'Dipinjam') throw httpError_(409, 'Pinjaman ' + pre.asset_no + ' bukan berstatus Dipinjam');
    var start = dateStr_(pre.tarikh_mula) || isoStr_(pre.tarikh_pinjam).slice(0, 10);
    if (start && tarikh < start) throw httpError_(400, 'Tarikh pulang tak boleh sebelum tarikh pinjam');
    return { id: id, keadaan: keadaan, catatan: catatan, gambar: gambar, fileId: '' };
  });
  var saved = [];
  try {
    items.forEach(function (it) { if (it.gambar) it.fileId = storeFile_(it.gambar, it.id, 'pulang'); });
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var mt = readTable_(msh);
      var ash = sheet_(ss, 'Assets');
      var at = readTable_(ash);
      var now = nowIso_();
      var cur = items.map(function (it) {
        var m = findMovement_(mt.rows, { movement_id: it.id });
        if (String(m.peminjam_email) !== String(user.email) || String(m.status) !== 'Dipinjam') throw httpError_(409, 'Rekod telah berubah. Muat semula halaman.');
        return m;
      });
      cur.forEach(function (m, i) {
        var it = items[i];
        var fields = { tarikh_pulang: tarikh, keadaan_pulang: it.keadaan, catatan_pulang: it.catatan, return_photo_file_id: it.fileId, status: 'Menunggu pengesahan', updated_at: now, updated_by: user.email };
        updateRowObj_(msh, mt.header, m._row, fields);
        var a = findAsset_(at, m.asset_no);
        if (a) updateRowObj_(ash, at.header, a._row, { status_pinjaman: 'Menunggu pengesahan', updated_at: now, updated_by: user.email });
        saved.push(Object.assign({}, m, fields));
      });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    items.forEach(function (it) { trashFile_(it.fileId); });
    throw e;
  }
  saved.forEach(function (m) { audit_(user.email, 'RETURN_ASSET', String(m.asset_no), m.movement_id + '; ' + m.keadaan_pulang); });
  notifyAdminsReturn_(ss, saved);
  return saved.map(function (m) { return movementPublic_(m, user); });
}

/**
 * payload: { movement_id } atau { asset_no } (pinjaman dari sistem lama tanpa rekod Movements),
 *          keadaan_akhir: Baik|Rosak|Hilang komponen, lokasi_akhir }
 * Sistem lama (approve_return): admin semak fizikal, tetapkan kondisi akhir + lokasi; aset kembali Tersedia.
 * Admin juga boleh terima terus aset yang masih "Dipinjam" (staf pulang tangan ke tangan / rekod lama).
 */
function approveReturn_(ss, user, p) {
  var keadaan = pick_(p.keadaan_akhir, KEADAAN_AKHIR, 'Keadaan akhir');
  var lokasi = cleanText_(p.lokasi_akhir, 'Lokasi', LIMITS.teks, true);
  var catatan = cleanNote_(p.catatan, 'Catatan', false);
  // 21/12/2026: admin boleh betulkan Rak/Level semasa sahkan (undefined = tidak diubah)
  var rak = p.rak === undefined ? null : cleanText_(p.rak, 'Rak', LIMITS.rak, false);
  var level = p.level === undefined ? null : cleanText_(p.level, 'Level', LIMITS.rak, false);
  var msh = sheet_(ss, 'Movements');
  var ash = sheet_(ss, 'Assets');
  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var mt = readTable_(msh);
    var at = readTable_(ash);
    var m;
    if (p.movement_id) {
      m = findMovement_(mt.rows, p);
      if (['Dipinjam', 'Menunggu pengesahan'].indexOf(String(m.status)) < 0) throw httpError_(409, 'Pinjaman ini sudah selesai');
    } else {
      var a0 = mustAsset_(at, p.asset_no);
      m = mt.rows.filter(function (x) { return !isDeleted_(x) && String(x.asset_no) === String(a0.asset_no) && ['Dipinjam', 'Menunggu pengesahan'].indexOf(String(x.status)) >= 0; })[0] || null;
      if (!m) {
        if (statusPinjaman_(a0) === 'Tersedia') throw httpError_(409, 'Aset ini tidak dipinjam');
        // Pinjaman dari sistem lama: cipta rekod penutup supaya sejarah lengkap
        var mh = msh.getRange(1, 1, 1, msh.getLastColumn()).getValues()[0].map(String);
        var n0 = nowIso_();
        m = {
          movement_id: nextId_(ss, 'MOV', 5), kumpulan: '', asset_no: String(a0.asset_no), peminjam_email: String(a0.pemegang_email || ''), peminjam_nama: textVal_(a0.pemegang_nama),
          nama_projek: '(rekod sistem lama)', lokasi: textVal_(a0.lokasi_semasa), tarikh_pinjam: '', tempoh_hari: '', keadaan_pinjam: '', catatan_pinjam: '',
          status: 'Dipinjam', created_at: n0, created_by: user.email, updated_at: n0, updated_by: user.email, deleted: 'FALSE', deleted_reason: ''
        };
        appendObj_(msh, mh, m);
        mt = readTable_(msh);
        m = findMovement_(mt.rows, m);
      }
    }
    var now = nowIso_();
    var dari = String(m.status);
    var fields = {
      status: 'Selesai', approved_by: user.email, approved_by_name: String(user.nama || ''), approved_at: now, keadaan_akhir: keadaan, lokasi_akhir: lokasi,
      updated_at: now, updated_by: user.email
    };
    if (dari === 'Dipinjam') { fields.tarikh_pulang = todayIso_(); fields.catatan_pulang = catatan || 'Diterima terus oleh admin'; }
    else if (catatan) fields.catatan_pulang = (textVal_(m.catatan_pulang) ? textVal_(m.catatan_pulang) + ' | ' : '') + 'Admin: ' + catatan;
    updateRowObj_(msh, mt.header, m._row, fields);
    var a = findAsset_(at, m.asset_no);
    // Sistem lama: lokasi HQ -> pemegang dikosongkan
    var af = { lokasi_semasa: lokasi, pemegang_email: '', pemegang_nama: '', status_pinjaman: 'Tersedia', updated_at: now, updated_by: user.email };
    if (rak !== null) af.rak = rak;
    if (level !== null) af.level = level;
    if (a) updateRowObj_(ash, at.header, a._row, af);
    saved = Object.assign({}, m, fields);
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'APPROVE_RETURN', String(saved.asset_no), saved.movement_id + '; ' + keadaan + ' @ ' + lokasi + (rak !== null || level !== null ? ' (rak ' + (rak || '-') + ', level ' + (level || '-') + ')' : ''));
  try { notifyReservationReady_(ss, String(saved.asset_no), lokasi); } catch (e) { Logger.log('Emel tempahan gagal: ' + e); }
  return movementPublic_(saved, user);
}

/** payload: { skop: 'saya' | 'semua' | 'menunggu' | 'aktif' }. Selain 'saya': admin sahaja. */
function listMovements_(ss, user, p) {
  var skop = String(p.skop || 'saya');
  if (['saya', 'semua', 'menunggu', 'aktif'].indexOf(skop) < 0) throw httpError_(400, 'Skop tak sah');
  if (skop !== 'saya' && !isAdmin_(user)) { audit_(user.email, 'FORBIDDEN', 'listMovements', skop); throw httpError_(403, 'Hanya admin aset'); }
  var rows = movementsRows_(ss).filter(function (m) {
    if (skop === 'saya') return String(m.peminjam_email) === String(user.email);
    if (skop === 'menunggu') return String(m.status) === 'Menunggu pengesahan';
    if (skop === 'aktif') return String(m.status) !== 'Selesai';
    return true;
  });
  rows.sort(newestFirst_);
  var assets = {};
  readTable_(sheet_(ss, 'Assets')).rows.forEach(function (r) { assets[String(r.asset_no)] = r; });
  var out = rows.slice(0, 1000).map(function (m) {
    var o = movementPublic_(m, user);
    var a = assets[o.asset_no];
    o.aset = a ? { make: textVal_(a.make), model: textVal_(a.model), serial_no: textVal_(a.serial_no), kategori: textVal_(a.kategori), lokasi_asal: textVal_(a.lokasi_asal), calib_expiry: calExp_(a), rak: textVal_(a.rak).trim(), level: textVal_(a.level).trim() } : null;
    return o;
  });
  attachExt_(ss, out);
  return out;
}

// ---------------------------------------------------------------- 11/12/2026: lanjut tarikh pulang + tempahan
//
// Lanjut (pilihan B pemilik): peminjam mohon tarikh baharu + sebab (boleh walaupun dah lewat, ditanda), admin lulus
// (boleh tarikh lebih awal) atau tolak (sebab wajib). Admin boleh lanjut terus bagi pihak peminjam. Per aset: satu
// troli boleh lanjut sebahagian sahaja. Sejarah disimpan dalam tab Extensions; tarikh asal disimpan sekali di Movements.
// Tempahan: tempah aset untuk tarikh akan datang. Pinjaman / lanjutan yang bertindih dengan tempahan orang lain ditolak
// (lanjutan: admin boleh "teruskan juga" dengan sedar).

function extSheetRows_(ss) {
  var sh = ss.getSheetByName('Extensions');
  return sh ? readTable_(sh).rows.filter(function (e) { return !isDeleted_(e) && String(e.ext_id); }) : [];
}

function resSheetRows_(ss) {
  var sh = ss.getSheetByName('Reservations');
  return sh ? readTable_(sh).rows.filter(function (x) { return !isDeleted_(x) && String(x.res_id); }) : [];
}

/** Tempahan berkesan: Aktif dan belum melepasi tarikh akhir. */
function resLive_(x, today) {
  return String(x.status) === 'Aktif' && dateStr_(x.tarikh_akhir) >= today;
}

/** Tempahan berkesan bagi aset yang bertindih dengan [dari, hingga]. */
function resOverlap_(rows, assetNo, dari, hingga, today) {
  return rows.filter(function (x) {
    return !isDeleted_(x) && String(x.asset_no) === String(assetNo) && resLive_(x, today) &&
      dateStr_(x.tarikh_mula) <= hingga && dateStr_(x.tarikh_akhir) >= dari;
  }).sort(function (a, b) { return dateStr_(a.tarikh_mula).localeCompare(dateStr_(b.tarikh_mula)); });
}

/** asset_no -> tempahan berkesan (terdekat dahulu). */
function resMap_(ss, today) {
  var map = {};
  resSheetRows_(ss).filter(function (x) { return resLive_(x, today); })
    .sort(function (a, b) { return dateStr_(a.tarikh_mula).localeCompare(dateStr_(b.tarikh_mula)); })
    .forEach(function (x) { (map[String(x.asset_no)] = map[String(x.asset_no)] || []).push(x); });
  return map;
}

/** Aset ditempah orang lain untuk HARI INI (tak boleh dipinjam sekarang). */
function resNow_(ctx, assetNo, user) {
  var list = (ctx.resMap || {})[String(assetNo)] || [];
  return list.some(function (x) { return dateStr_(x.tarikh_mula) <= ctx.today && String(x.pemohon_email) !== String(user.email); });
}

function extPublic_(e) {
  return {
    ext_id: String(e.ext_id), kumpulan: String(e.kumpulan || ''), movement_id: String(e.movement_id), asset_no: String(e.asset_no),
    peminjam_nama: textVal_(e.peminjam_nama), tarikh_asal: dateStr_(e.tarikh_asal), tarikh_mohon: dateStr_(e.tarikh_mohon),
    tarikh_lulus: dateStr_(e.tarikh_lulus), sebab: textVal_(e.sebab), status: String(e.status), lewat_semasa_mohon: truthy_(e.lewat_semasa_mohon),
    oleh_admin: truthy_(e.oleh_admin), amaran: textVal_(e.amaran), catatan_admin: textVal_(e.catatan_admin),
    decided_by_name: textVal_(e.decided_by_name), decided_at: isoStr_(e.decided_at), dimohon_at: isoStr_(e.created_at)
  };
}

/** Tambah lanjut_menunggu + sejarah_lanjut pada senarai pinjaman awam. */
function attachExt_(ss, list) {
  if (!list || !list.length) return list;
  var by = {};
  extSheetRows_(ss).forEach(function (e) { (by[String(e.movement_id)] = by[String(e.movement_id)] || []).push(e); });
  list.forEach(function (o) {
    var ex = (by[o.movement_id] || []).sort(function (a, b) { return isoStr_(a.created_at).localeCompare(isoStr_(b.created_at)) || String(a.ext_id).localeCompare(String(b.ext_id)); });
    var pending = ex.filter(function (e) { return String(e.status) === 'Menunggu'; })[0];
    o.lanjut_menunggu = pending ? extPublic_(pending) : null;
    o.sejarah_lanjut = ex.map(extPublic_);
    if (pending) o.boleh_lanjut = false;
  });
  return list;
}

/** Tarikh pulang baharu mesti selepas tarikh semasa, bukan sebelum hari ini, jumlah tempoh <= 365 hari. */
function checkNewDue_(m, baru, today) {
  var due = dueOf_(m);
  var start = startOf_(m);
  if (due && baru <= due) throw httpError_(400, 'Aset ' + m.asset_no + ': tarikh baharu mesti selepas tarikh jangka pulang semasa (' + dmy_(due) + ')');
  if (baru < today) throw httpError_(400, 'Tarikh baharu tak boleh sebelum hari ini');
  if (start && daysBetween_(start, baru) > LIMITS.tempoh_max) throw httpError_(400, 'Jumlah tempoh pinjaman maksimum ' + LIMITS.tempoh_max + ' hari');
}

/** Amaran untuk admin: kalibrasi luput sebelum tarikh baharu, tempahan orang lain bertindih. */
function extWarnings_(m, asset, baru, resRows, today) {
  var w = [];
  var exp = calExp_(asset);
  if (exp && exp < baru) w.push('Kalibrasi luput ' + dmy_(exp));
  extClashes_(m, baru, resRows, today).forEach(function (x) {
    w.push('Ditempah ' + textVal_(x.pemohon_nama) + ' ' + dmy_(x.tarikh_mula) + '-' + dmy_(x.tarikh_akhir));
  });
  return w;
}

function extClashes_(m, baru, resRows, today) {
  var due = dueOf_(m);
  var dari = due && due >= today ? addDaysIso_(due, 1) : today;
  return resOverlap_(resRows, m.asset_no, dari, baru, today).filter(function (x) { return String(x.pemohon_email) !== String(m.peminjam_email); });
}

function idList_(p, key, label) {
  var raw = Array.isArray(p[key]) ? p[key] : (p[key.replace(/s$/, '')] ? [p[key.replace(/s$/, '')]] : []);
  var ids = raw.map(function (x) { return String(x === null || x === undefined ? '' : x).trim(); }).filter(String);
  if (!ids.length) throw httpError_(400, 'Pilih sekurang-kurangnya satu ' + label);
  if (ids.length > LIMITS.troli) throw httpError_(400, 'Maksimum ' + LIMITS.troli + ' ' + label + ' sekali');
  if (ids.some(function (x, i) { return ids.indexOf(x) !== i; })) throw httpError_(400, label + ' berulang');
  return ids;
}

/** Kemas kini pinjaman bila lanjutan diluluskan. Tarikh asal disimpan sekali sahaja. */
function applyExtension_(msh, header, m, tarikh, user, now) {
  var start = startOf_(m);
  var f = {
    tarikh_jangka_pulang: tarikh, bil_lanjut: (Number(m.bil_lanjut) || 0) + 1, peringatan_at: '',
    updated_at: now, updated_by: user.email
  };
  if (start) f.tempoh_hari = daysBetween_(start, tarikh);
  if (!dateStr_(m.tarikh_jangka_asal)) f.tarikh_jangka_asal = dueOf_(m);
  updateRowObj_(msh, header, m._row, f);
  return Object.assign({}, m, f);
}

/**
 * Peminjam mohon lanjut. payload: { movement_ids: [...], tarikh_baru, sebab, akui_luput? }.
 * Hanya peminjam sendiri, status Dipinjam, tiada permohonan lain yang menunggu. Dibenarkan walaupun sudah lewat
 * (ditanda lewat_semasa_mohon). Kalibrasi yang dah luput: peminjam mesti mengaku (needAkuiLuput_).
 */
function requestExtension_(ss, user, p) {
  var ids = idList_(p, 'movement_ids', 'pinjaman');
  var baru = cleanDate_(p.tarikh_baru, 'Tarikh pulang baharu', true);
  var sebab = cleanNote_(p.sebab, 'Sebab lanjut', true);
  var c = ctx_(ss);
  var esh = sheet_(ss, 'Extensions');
  var saved = [], luput = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var mt = readTable_(sheet_(ss, 'Movements'));
    var at = readTable_(sheet_(ss, 'Assets'));
    var et = readTable_(esh);
    var res = resSheetRows_(ss);
    var plan = ids.map(function (id) {
      var m = findMovement_(mt.rows, { movement_id: id });
      if (String(m.peminjam_email) !== String(user.email)) { audit_(user.email, 'FORBIDDEN', 'requestExtension', id); throw httpError_(403, 'Hanya peminjam boleh mohon lanjut'); }
      if (String(m.status) !== 'Dipinjam') throw httpError_(409, 'Aset ' + m.asset_no + ' bukan berstatus Dipinjam');
      if (et.rows.some(function (e) { return !isDeleted_(e) && String(e.movement_id) === id && String(e.status) === 'Menunggu'; })) {
        throw httpError_(409, 'Aset ' + m.asset_no + ': permohonan lanjut sebelum ini masih menunggu kelulusan');
      }
      var a = findAsset_(at, m.asset_no);
      if (a && calib_(a, c).status === 'Telah Luput') luput.push({ asset_no: String(m.asset_no), label: 'aset ' + m.asset_no + ' ' + assetLabel_(a), exp: calExp_(a), m: m });
      checkNewDue_(m, baru, c.today);
      return { m: m, amaran: extWarnings_(m, a, baru, res, c.today) };
    });
    needAkuiLuput_(p, luput);
    if (mt.header.indexOf('kalibrasi_luput') >= 0) {
      luput.forEach(function (x) { updateRowObj_(sheet_(ss, 'Movements'), mt.header, x.m._row, { kalibrasi_luput: x.exp }); });
    }
    var eh = et.header;
    var now = nowIso_();
    var kumpulan = '';
    plan.forEach(function (x) {
      var id = nextId_(ss, 'EXT', 5);
      if (!kumpulan) kumpulan = id;
      var due = dueOf_(x.m);
      var e = Object.assign({
        ext_id: id, kumpulan: kumpulan, movement_id: String(x.m.movement_id), asset_no: String(x.m.asset_no), peminjam_email: user.email,
        peminjam_nama: String(user.nama || ''), tarikh_asal: due, tarikh_mohon: baru, tarikh_lulus: '', sebab: sebab, status: 'Menunggu',
        lewat_semasa_mohon: due !== '' && due < c.today ? 'TRUE' : 'FALSE', oleh_admin: 'FALSE', amaran: x.amaran.join('; '),
        catatan_admin: '', decided_by: '', decided_by_name: '', decided_at: ''
      }, { created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: '' });
      appendObj_(esh, eh, e);
      saved.push(e);
    });
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'REQUEST_EXTENSION', saved.map(function (e) { return e.asset_no; }).join(','), 'hingga ' + baru + (saved[0].lewat_semasa_mohon === 'TRUE' ? ' (lewat)' : '') + '; ' + sebab + akuiText_(luput));
  try { notifyExtRequest_(ss, saved); } catch (e) { Logger.log('Emel lanjut gagal: ' + e); }
  return saved.map(extPublic_);
}

/** Peminjam (atau admin) batal permohonan yang masih menunggu. payload: { ext_id } */
function cancelExtension_(ss, user, p) {
  var esh = sheet_(ss, 'Extensions');
  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var et = readTable_(esh);
    var e = et.rows.filter(function (x) { return !isDeleted_(x) && String(x.ext_id) === String(p.ext_id || ''); })[0];
    if (!e) throw httpError_(404, 'Permohonan tidak dijumpai');
    if (String(e.peminjam_email) !== String(user.email) && !isAdmin_(user)) { audit_(user.email, 'FORBIDDEN', 'cancelExtension', String(e.ext_id)); throw httpError_(403, 'Tiada kebenaran'); }
    if (String(e.status) !== 'Menunggu') throw httpError_(409, 'Permohonan ini sudah ' + e.status);
    var f = { status: 'Dibatal', updated_at: nowIso_(), updated_by: user.email };
    updateRowObj_(esh, et.header, e._row, f);
    saved = Object.assign({}, e, f);
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'CANCEL_EXTENSION', String(saved.asset_no), String(saved.ext_id));
  return extPublic_(saved);
}

/** payload: { skop: 'saya' | 'menunggu' | 'semua' }. Selain 'saya': admin sahaja. */
function listExtensions_(ss, user, p) {
  var skop = String(p.skop || 'saya');
  if (['saya', 'menunggu', 'semua'].indexOf(skop) < 0) throw httpError_(400, 'Skop tak sah');
  if (skop !== 'saya' && !isAdmin_(user)) { audit_(user.email, 'FORBIDDEN', 'listExtensions', skop); throw httpError_(403, 'Hanya admin aset'); }
  var c = ctx_(ss);
  var rows = extSheetRows_(ss).filter(function (e) {
    if (skop === 'saya') return String(e.peminjam_email) === String(user.email);
    if (skop === 'menunggu') return String(e.status) === 'Menunggu';
    return true;
  });
  rows.sort(function (a, b) { return isoStr_(b.created_at).localeCompare(isoStr_(a.created_at)) || String(b.ext_id).localeCompare(String(a.ext_id)); });
  var at = readTable_(sheet_(ss, 'Assets'));
  var movs = {};
  movementsRows_(ss).forEach(function (m) { movs[String(m.movement_id)] = m; });
  var res = resSheetRows_(ss);
  return rows.slice(0, 500).map(function (e) {
    var o = extPublic_(e);
    var a = findAsset_(at, e.asset_no);
    var m = movs[o.movement_id];
    o.aset = a ? { make: textVal_(a.make), model: textVal_(a.model), serial_no: textVal_(a.serial_no), calib_expiry: calExp_(a) } : null;
    o.pinjaman = m ? { nama_projek: textVal_(m.nama_projek), lokasi: textVal_(m.lokasi), tarikh_mula: startOf_(m), tarikh_jangka_pulang: dueOf_(m), status: String(m.status), bil_lanjut: Number(m.bil_lanjut) || 0 } : null;
    if (o.status === 'Menunggu' && m) {
      // Amaran dikira semula (tempahan / kalibrasi mungkin berubah sejak dimohon)
      o.amaran = extWarnings_(m, a, o.tarikh_mohon, res, c.today).join('; ');
      o.bertindih = extClashes_(m, o.tarikh_mohon, res, c.today).length > 0;
    }
    return o;
  });
}

/**
 * Admin lulus / tolak. payload: { ext_ids: [...], keputusan: 'Lulus' | 'Tolak', tarikh_lulus?, catatan?, paksa? }
 * Lulus: tarikh_lulus <= tarikh dimohon (kosong = ikut mohon). Bertindih tempahan orang lain -> 409 kecuali paksa.
 * Tolak: catatan wajib. Pinjaman yang sudah dipulangkan tidak boleh dilanjutkan.
 */
function decideExtension_(ss, user, p) {
  var ids = idList_(p, 'ext_ids', 'permohonan');
  var keputusan = pick_(p.keputusan, ['Lulus', 'Tolak'], 'Keputusan');
  var catatan = cleanNote_(p.catatan, 'Sebab tolak', keputusan === 'Tolak');
  var tarikhAdmin = p.tarikh_lulus ? cleanDate_(p.tarikh_lulus, 'Tarikh lulus', true) : '';
  var c = ctx_(ss);
  var esh = sheet_(ss, 'Extensions');
  var msh = sheet_(ss, 'Movements');
  var saved = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var et = readTable_(esh);
    var mt = readTable_(msh);
    var res = resSheetRows_(ss);
    var plan = ids.map(function (id) {
      var e = et.rows.filter(function (x) { return !isDeleted_(x) && String(x.ext_id) === id; })[0];
      if (!e) throw httpError_(404, 'Permohonan ' + id + ' tidak dijumpai');
      if (String(e.status) !== 'Menunggu') throw httpError_(409, 'Permohonan aset ' + e.asset_no + ' sudah ' + e.status);
      var m = findMovement_(mt.rows, { movement_id: e.movement_id });
      var tarikh = '';
      if (keputusan === 'Lulus') {
        if (String(m.status) !== 'Dipinjam') throw httpError_(409, 'Aset ' + e.asset_no + ' sudah dipulangkan. Tolak permohonan ini.');
        tarikh = tarikhAdmin || dateStr_(e.tarikh_mohon);
        if (tarikh > dateStr_(e.tarikh_mohon)) throw httpError_(400, 'Tarikh lulus tak boleh melebihi tarikh dimohon (' + dmy_(e.tarikh_mohon) + ')');
        checkNewDue_(m, tarikh, c.today);
        var clash = extClashes_(m, tarikh, res, c.today)[0];
        if (clash && !truthy_(p.paksa)) {
          throw httpError_(409, 'Aset ' + e.asset_no + ' ditempah oleh ' + textVal_(clash.pemohon_nama) + ' mulai ' + dmy_(clash.tarikh_mula) +
            '. Lulus hingga ' + dmy_(addDaysIso_(dateStr_(clash.tarikh_mula), -1)) + ', tolak, atau pilih "Teruskan juga".');
        }
      }
      return { e: e, m: m, tarikh: tarikh };
    });
    var now = nowIso_();
    plan.forEach(function (x) {
      var f = { status: keputusan === 'Lulus' ? 'Lulus' : 'Ditolak', tarikh_lulus: x.tarikh, catatan_admin: catatan, decided_by: user.email, decided_by_name: String(user.nama || ''), decided_at: now, updated_at: now, updated_by: user.email };
      if (keputusan === 'Lulus') {
        var cur = findMovement_(mt.rows, { movement_id: x.m.movement_id });
        var after = applyExtension_(msh, mt.header, cur, x.tarikh, user, now);
        Object.assign(cur, after);   // permohonan kedua untuk pinjaman sama dalam satu panggilan: tidak mungkin (satu menunggu sahaja)
      }
      updateRowObj_(esh, et.header, x.e._row, f);
      saved.push(Object.assign({}, x.e, f));
    });
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, keputusan === 'Lulus' ? 'APPROVE_EXTENSION' : 'REJECT_EXTENSION', saved.map(function (e) { return e.asset_no; }).join(','),
    (keputusan === 'Lulus' ? 'hingga ' + saved.map(function (e) { return e.tarikh_lulus; }).join(',') : '') + (catatan ? '; ' + catatan : '') + (truthy_(p.paksa) ? '; teruskan walaupun ditempah' : ''));
  try { notifyExtDecision_(ss, saved); } catch (e) { Logger.log('Emel keputusan lanjut gagal: ' + e); }
  return saved.map(extPublic_);
}

/**
 * Admin lanjut terus bagi pihak peminjam (contoh peminjam telefon). payload: { movement_ids, tarikh_baru, sebab, paksa? }
 * Direkod dalam Extensions sebagai Lulus + oleh_admin. Permohonan yang masih menunggu untuk pinjaman sama: guna Lulus.
 */
function adminExtend_(ss, user, p) {
  var ids = idList_(p, 'movement_ids', 'pinjaman');
  var baru = cleanDate_(p.tarikh_baru, 'Tarikh pulang baharu', true);
  var sebab = cleanNote_(p.sebab, 'Sebab lanjut', true);
  var c = ctx_(ss);
  var esh = sheet_(ss, 'Extensions');
  var msh = sheet_(ss, 'Movements');
  var saved = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var mt = readTable_(msh);
    var et = readTable_(esh);
    var at = readTable_(sheet_(ss, 'Assets'));
    var res = resSheetRows_(ss);
    var plan = ids.map(function (id) {
      var m = findMovement_(mt.rows, { movement_id: id });
      if (String(m.status) !== 'Dipinjam') throw httpError_(409, 'Aset ' + m.asset_no + ' bukan berstatus Dipinjam');
      if (et.rows.some(function (e) { return !isDeleted_(e) && String(e.movement_id) === id && String(e.status) === 'Menunggu'; })) {
        throw httpError_(409, 'Aset ' + m.asset_no + ' ada permohonan lanjut menunggu. Guna Lulus pada permohonan itu.');
      }
      checkNewDue_(m, baru, c.today);
      var clash = extClashes_(m, baru, res, c.today)[0];
      if (clash && !truthy_(p.paksa)) {
        throw httpError_(409, 'Aset ' + m.asset_no + ' ditempah oleh ' + textVal_(clash.pemohon_nama) + ' mulai ' + dmy_(clash.tarikh_mula) + '. Pilih tarikh lebih awal atau "Teruskan juga".');
      }
      return { m: m, amaran: extWarnings_(m, findAsset_(at, m.asset_no), baru, res, c.today) };
    });
    var now = nowIso_();
    var kumpulan = '';
    plan.forEach(function (x) {
      var id = nextId_(ss, 'EXT', 5);
      if (!kumpulan) kumpulan = id;
      var due = dueOf_(x.m);
      var e = {
        ext_id: id, kumpulan: kumpulan, movement_id: String(x.m.movement_id), asset_no: String(x.m.asset_no), peminjam_email: String(x.m.peminjam_email),
        peminjam_nama: textVal_(x.m.peminjam_nama), tarikh_asal: due, tarikh_mohon: baru, tarikh_lulus: baru, sebab: sebab, status: 'Lulus',
        lewat_semasa_mohon: due !== '' && due < c.today ? 'TRUE' : 'FALSE', oleh_admin: 'TRUE', amaran: x.amaran.join('; '), catatan_admin: '',
        decided_by: user.email, decided_by_name: String(user.nama || ''), decided_at: now,
        created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: ''
      };
      applyExtension_(msh, mt.header, x.m, baru, user, now);
      appendObj_(esh, et.header, e);
      saved.push(e);
    });
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'ADMIN_EXTEND', saved.map(function (e) { return e.asset_no; }).join(','), 'hingga ' + baru + '; ' + sebab + (truthy_(p.paksa) ? '; teruskan walaupun ditempah' : ''));
  try { notifyExtDecision_(ss, saved); } catch (e) { Logger.log('Emel lanjut admin gagal: ' + e); }
  return saved.map(extPublic_);
}

function resPublic_(x, user, today) {
  var st = String(x.status);
  if (st === 'Aktif' && dateStr_(x.tarikh_akhir) < today) st = 'Luput';
  var mine = String(x.pemohon_email) === String(user.email);
  return {
    res_id: String(x.res_id), kumpulan: String(x.kumpulan || ''), asset_no: String(x.asset_no), pemohon_nama: textVal_(x.pemohon_nama),
    nama_projek: textVal_(x.nama_projek), lokasi: textVal_(x.lokasi), tarikh_mula: dateStr_(x.tarikh_mula), tarikh_akhir: dateStr_(x.tarikh_akhir),
    status: st, movement_id: String(x.movement_id || ''), catatan: textVal_(x.catatan), sebab_batal: textVal_(x.sebab_batal),
    dibuat_at: isoStr_(x.created_at), milik_saya: mine, boleh_batal: st === 'Aktif' && (mine || isAdmin_(user))
  };
}

/**
 * Tempah aset untuk tarikh akan datang. payload: { items: [asset_no...], nama_projek, lokasi, tarikh_mula, tarikh_akhir, catatan? }
 * Tolak jika bertindih dengan tempahan lain, atau aset dijangka masih dipinjam (tarikh jangka pulang >= tarikh mula).
 * Amaran (tidak menyekat): kalibrasi luput sebelum tarikh akhir; permohonan lanjut yang menunggu.
 */
function reserve_(ss, user, p) {
  var nos = idList_(p, 'items', 'aset');
  var projek = cleanText_(p.nama_projek, 'Nama projek', LIMITS.teks, true);
  var lokasi = cleanText_(p.lokasi, 'Lokasi', LIMITS.teks, true);
  var catatan = cleanNote_(p.catatan, 'Catatan', false);
  var mula = cleanDate_(p.tarikh_mula, 'Tarikh mula', true);
  var akhir = cleanDate_(p.tarikh_akhir, 'Tarikh akhir', true);
  var c = ctx_(ss);
  if (mula < c.today) throw httpError_(400, 'Tarikh mula tempahan tak boleh sebelum hari ini');
  if (akhir < mula) throw httpError_(400, 'Tarikh akhir mesti sama atau selepas tarikh mula');
  if (daysBetween_(c.today, mula) > LIMITS.tempah_depan) throw httpError_(400, 'Tempahan paling awal ' + LIMITS.tempah_depan + ' hari ke hadapan');
  if (daysBetween_(mula, akhir) > LIMITS.tempoh_max) throw httpError_(400, 'Tempoh maksimum ' + LIMITS.tempoh_max + ' hari');
  var rsh = sheet_(ss, 'Reservations');
  var saved = [], amaran = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var at = readTable_(sheet_(ss, 'Assets'));
    var rt = readTable_(rsh);
    var movs = movementsRows_(ss);
    var ext = extSheetRows_(ss);
    var vmap = vehicleMap_(ss);
    nos.forEach(function (no) {
      if (vmap[String(no).trim()]) throw httpError_(409, 'Kenderaan ' + vmap[String(no).trim()] + ' tidak ditempah melalui AMS');
      var a = mustAsset_(at, no);
      var label = a.asset_no + ' (' + textVal_(a.make) + ' ' + textVal_(a.model) + ')';
      if (isVehicle_(a)) throw httpError_(409, 'Kenderaan ' + textVal_(a.serial_no) + ' tidak ditempah melalui AMS');
      var clash = resOverlap_(rt.rows, a.asset_no, mula, akhir, c.today)[0];
      if (clash) throw httpError_(409, label + ' sudah ditempah ' + (String(clash.pemohon_email) === String(user.email) ? 'oleh anda' : 'oleh ' + textVal_(clash.pemohon_nama)) + ' dari ' + dmy_(clash.tarikh_mula) + ' hingga ' + dmy_(clash.tarikh_akhir));
      var cur = movs.filter(function (m) { return String(m.asset_no) === String(a.asset_no) && String(m.status) === 'Dipinjam'; })[0];
      if (cur) {
        if (String(cur.peminjam_email) === String(user.email)) throw httpError_(409, label + ' sedang anda pinjam. Guna "Mohon lanjut" untuk tambah tempoh.');
        var due = dueOf_(cur);
        if (!due || due >= mula) throw httpError_(409, label + ' dijangka dipulangkan ' + (due ? dmy_(due) : '(tiada tarikh)') + '. Pilih tarikh mula selepas itu.');
        var pend = ext.filter(function (e) { return String(e.movement_id) === String(cur.movement_id) && String(e.status) === 'Menunggu'; })[0];
        if (pend && dateStr_(pend.tarikh_mohon) >= mula) amaran.push(label + ': peminjam semasa mohon lanjut hingga ' + dmy_(pend.tarikh_mohon) + ' (menunggu admin)');
        if (due < c.today) amaran.push(label + ': pinjaman semasa sudah lewat');
      }
      var exp = calExp_(a);
      if (exp && exp < akhir) amaran.push(label + ': kalibrasi luput ' + dmy_(exp));
    });
    var now = nowIso_();
    var kumpulan = '';
    nos.forEach(function (no) {
      var id = nextId_(ss, 'RES', 5);
      if (!kumpulan) kumpulan = id;
      var x = {
        res_id: id, kumpulan: kumpulan, asset_no: String(mustAsset_(at, no).asset_no), pemohon_email: user.email, pemohon_nama: String(user.nama || ''),
        nama_projek: projek, lokasi: lokasi, tarikh_mula: mula, tarikh_akhir: akhir, status: 'Aktif', movement_id: '', catatan: catatan, dibatal_oleh: '', sebab_batal: '',
        created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: ''
      };
      appendObj_(rsh, rt.header, x);
      saved.push(x);
    });
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'RESERVE', nos.join(','), projek + ' @ ' + lokasi + ', ' + mula + ' hingga ' + akhir);
  return { tempahan: saved.map(function (x) { return resPublic_(x, user, c.today); }), amaran: amaran };
}

/** Batal tempahan. payload: { res_id, sebab? }. Pemohon atau admin (admin batal tempahan orang lain: sebab wajib + emel). */
function cancelReservation_(ss, user, p) {
  var rsh = sheet_(ss, 'Reservations');
  var saved, other = false;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var rt = readTable_(rsh);
    var x = rt.rows.filter(function (r) { return !isDeleted_(r) && String(r.res_id) === String(p.res_id || ''); })[0];
    if (!x) throw httpError_(404, 'Tempahan tidak dijumpai');
    var mine = String(x.pemohon_email) === String(user.email);
    if (!mine && !isAdmin_(user)) { audit_(user.email, 'FORBIDDEN', 'cancelReservation', String(x.res_id)); throw httpError_(403, 'Tiada kebenaran'); }
    if (String(x.status) !== 'Aktif') throw httpError_(409, 'Tempahan ini sudah ' + x.status);
    other = !mine;
    var sebab = cleanNote_(p.sebab, 'Sebab batal', other);
    var f = { status: 'Dibatal', dibatal_oleh: user.email, sebab_batal: sebab, updated_at: nowIso_(), updated_by: user.email };
    updateRowObj_(rsh, rt.header, x._row, f);
    saved = Object.assign({}, x, f);
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'CANCEL_RESERVATION', String(saved.asset_no), String(saved.res_id) + (saved.sebab_batal ? '; ' + saved.sebab_batal : ''));
  if (other) {
    var s = settingsMap_(ss);
    mail_(saved.pemohon_email, '[Voltake AMS] Tempahan aset ' + saved.asset_no + ' dibatalkan admin',
      'Tempahan anda untuk aset ' + saved.asset_no + ' (' + dmy_(saved.tarikh_mula) + ' hingga ' + dmy_(saved.tarikh_akhir) + ', ' + textVal_(saved.nama_projek) + ') dibatalkan oleh admin aset.\nSebab: ' +
      saved.sebab_batal + '\n\nSemak aset lain di: ' + portalLink_(s, '#/mobiliti/tempah') + MAIL_FOOT);
  }
  return resPublic_(saved, user, todayIso_());
}

/** payload: { skop: 'saya' | 'aktif' | 'semua' }. aktif/semua: admin sahaja. */
function listReservations_(ss, user, p) {
  var skop = String(p.skop || 'saya');
  if (['saya', 'aktif', 'semua'].indexOf(skop) < 0) throw httpError_(400, 'Skop tak sah');
  if (skop !== 'saya' && !isAdmin_(user)) { audit_(user.email, 'FORBIDDEN', 'listReservations', skop); throw httpError_(403, 'Hanya admin aset'); }
  var today = todayIso_();
  var rows = resSheetRows_(ss).filter(function (x) {
    if (skop === 'saya') return String(x.pemohon_email) === String(user.email);
    if (skop === 'aktif') return resLive_(x, today);
    return true;
  });
  rows.sort(function (a, b) { return dateStr_(a.tarikh_mula).localeCompare(dateStr_(b.tarikh_mula)) || String(a.res_id).localeCompare(String(b.res_id)); });
  var at = readTable_(sheet_(ss, 'Assets'));
  var movs = movementsRows_(ss);
  return rows.slice(0, 500).map(function (x) {
    var o = resPublic_(x, user, today);
    var a = findAsset_(at, x.asset_no);
    o.aset = a ? { make: textVal_(a.make), model: textVal_(a.model), serial_no: textVal_(a.serial_no), kategori: textVal_(a.kategori), status_pinjaman: statusPinjaman_(a) } : null;
    if (o.status === 'Aktif') {
      // Aset masih dipinjam orang lain melepasi tarikh mula tempahan -> konflik untuk tindakan admin
      var cur = movs.filter(function (m) { return String(m.asset_no) === o.asset_no && String(m.status) === 'Dipinjam' && String(m.peminjam_email) !== String(x.pemohon_email); })[0];
      var due = cur ? dueOf_(cur) : '';
      o.konflik = cur && (!due || due >= o.tarikh_mula) ? 'Masih dipinjam ' + textVal_(cur.peminjam_nama) + ' (jangka pulang ' + dmy_(due) + ')' : '';
    }
    return o;
  });
}
