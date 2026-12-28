/**
 * Kenderaan.gs - kenderaan dalam AMS (21/12/2026; dipindah dari Compliance Track).
 *
 * Keputusan pemilik:
 * - Kenderaan dalam tab sendiri `Kenderaan` (21/12/2026; asalnya baris jenis_aset = Kenderaan dalam Assets). No K1, K2, ...
 *   (asing dari nombor peralatan supaya tak bertembung dengan nombor sistem AMS lama). Audit kenderaan dalam `AuditKenderaan`.
 * - Dalam kod, baris kenderaan ditukar ke bentuk baris aset (asset_no, serial_no = no. plat, kategori = jenis, lokasi_asal)
 *   supaya API ke web kekal sama. Penukaran hanya di readVehicles_ / vehicleFields_.
 * - Kenderaan TIDAK dipinjam / ditempah / dikalibrasi melalui AMS.
 * - Roadtax diurus HR (role `roadtax`: tarikh + dokumen sahaja) dan Strategic Planning (admin).
 * - Setiap kenderaan ada PIC (nama + emel ditaip; AMS tiada senarai staf).
 * - Peralatan yang lokasinya kenderaan: lokasi dipadankan ke no. plat atau "nama lokasi" kenderaan
 *   (abaikan huruf besar/kecil, ruang, tanda kurung, sengkang dan tarikh di hujung). Ejaan lain: admin padankan sendiri.
 * - Audit kenderaan bulanan: PIC / auditor / admin tanda setiap barang Ada / Tiada / Rosak, keadaan kenderaan
 *   Baik / Rosak + satu gambar kenderaan. Tiada / Rosak -> emel admin. Status aset TIDAK diubah automatik.
 */

var PLATE_RE = /^[A-Z0-9 -]{2,15}$/;
var PLATE_HEADERS = ['plate_no', 'plate no.', 'plate no', 'no. plat', 'no plat', 'plat', 'no. pendaftaran', 'no pendaftaran'];

// ---------------------------------------------------------------- simpanan (tab Kenderaan)

var VEHICLE_TAB = 'Kenderaan';
var VEHICLE_AUDIT_TAB = 'AuditKenderaan';
// lajur tab Kenderaan <-> nama dalaman (bentuk baris aset)
var V_IN = { kenderaan_no: 'asset_no', no_plat: 'serial_no', jenis: 'kategori', lokasi: 'lokasi_asal' };
var V_OUT = { asset_no: 'kenderaan_no', serial_no: 'no_plat', kategori: 'jenis', lokasi_asal: 'lokasi' };

function vehicleRow_(r) {
  var o = {};
  Object.keys(r).forEach(function (k) { o[V_IN[k] || k] = r[k]; });
  o.lokasi_semasa = o.lokasi_asal;   // kenderaan tiada pinjaman: satu lokasi
  o.jenis_aset = 'Kenderaan';
  return o;
}

/** { sh, header, rows } (rows dalam bentuk dalaman, termasuk yang dilupus). Tab belum wujud: rows kosong. */
function readVehicles_(ss) {
  var sh = ss.getSheetByName(VEHICLE_TAB);
  if (!sh) return { sh: null, header: [], rows: [] };
  var t = readTable_(sh);
  return { sh: sh, header: t.header, rows: t.rows.map(vehicleRow_) };
}

/** Medan dalaman -> lajur tab Kenderaan (medan yang tiada lajur diabaikan). */
function vehicleFields_(header, fields) {
  var out = {};
  Object.keys(fields).forEach(function (k) { var h = V_OUT[k] || k; if (header.indexOf(h) >= 0) out[h] = fields[k]; });
  return out;
}

function writeVehicle_(vt, row, fields) { updateRowObj_(vt.sh, vt.header, row, vehicleFields_(vt.header, fields)); }
function liveVehicles_(vt) { return vt.rows.filter(function (r) { return !isDeleted_(r) && String(r.asset_no) !== ''; }); }
/** Kenderaan aktif ikut no (K1); null jika bukan kenderaan. */
function findVehicle_(ss, no) { return findAsset_(readVehicles_(ss), no); }
/** { no K: no. plat } kenderaan aktif (sekat pinjam / tempah). */
function vehicleMap_(ss) {
  var m = {};
  liveVehicles_(readVehicles_(ss)).forEach(function (r) { m[String(r.asset_no)] = textVal_(r.serial_no); });
  return m;
}
/** Peralatan aktif dalam Assets (baris kenderaan lama sebelum dipindah diabaikan). */
function liveEquipment_(rows) { return rows.filter(function (r) { return !isDeleted_(r) && String(r.asset_no) !== '' && !isVehicle_(r); }); }

// ---------------------------------------------------------------- bantuan

function isVehicle_(r) { return !!r && String(r.jenis_aset || '').trim() === 'Kenderaan'; }
function canRoadtax_(user) { return isAdmin_(user) || hasRoleAms_(user, 'roadtax'); }
/** Role roadtax SAHAJA (HR): nampak kenderaan sahaja, tiada peralatan. */
function vehiclesOnly_(user) { return hasRoleAms_(user, 'roadtax') && !canAudit_(user) && !hasRoleAms_(user, 'staff'); }
function isPic_(r, user) { var e = normEmail_(r && r.pic_email); return !!e && e === normEmail_(user && user.email); }
function normPlate_(v) { return String(v === null || v === undefined ? '' : v).trim().toUpperCase().replace(/\s+/g, ' '); }

/** Kunci padanan lokasi: huruf besar, buang tarikh di hujung, kemudian buang semua selain huruf & nombor. */
function compactLoc_(raw) {
  return String(raw === null || raw === undefined ? '' : raw).toUpperCase()
    .replace(/\s*-\s*\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s*$/, '')
    .replace(/[^A-Z0-9]/g, '');
}

/** No. plat muncul sebagai perkataan dalam teks lokasi ("HILUX (VBA 1234)" mengandungi VBA1234; "WA12" tidak dalam "WA123"). */
function plateInText_(plate, text) {
  var c = String(plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length < 2) return false;
  return new RegExp('(^|[^A-Z0-9])' + c.split('').join('[\\s.\\-]*') + '($|[^A-Z0-9])').test(String(text || '').toUpperCase());
}

function aliasList_(r) {
  return textVal_(r && r.nama_lokasi).split('|').map(function (s) { return s.trim(); }).filter(String);
}

/** Kunci padanan satu kenderaan: no. plat + nama lokasi. */
function vehicleKeySet_(v) {
  var set = {};
  [textVal_(v.serial_no)].concat(aliasList_(v)).forEach(function (s) { var k = compactLoc_(s); if (k) set[k] = true; });
  return set;
}

/** kunci -> asset_no kenderaan (kenderaan aktif sahaja). */
function vehicleIndex_(rows) {
  var idx = {};
  rows.forEach(function (r) {
    if (isDeleted_(r) || !isVehicle_(r)) return;
    Object.keys(vehicleKeySet_(r)).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(idx, k)) idx[k] = String(r.asset_no); });
  });
  return idx;
}

function matchVehicle_(idx, raw) {
  var k = compactLoc_(raw);
  return k && Object.prototype.hasOwnProperty.call(idx, k) ? idx[k] : '';
}

/** Lokasi semasa peralatan (lokasi asal jika kosong). */
function nowLoc_(r) { return textVal_(r.lokasi_semasa).trim() || textVal_(r.lokasi_asal); }

/** Bilangan barang (tidak dipinjam) dalam setiap kenderaan: { asset_no kenderaan: n }. */
function contentsCount_(rows, idx) {
  var n = {};
  rows.forEach(function (r) {
    if (isDeleted_(r) || isVehicle_(r) || statusPinjaman_(r) !== 'Tersedia') return;
    var v = matchVehicle_(idx, nowLoc_(r));
    if (v) n[v] = (n[v] || 0) + 1;
  });
  return n;
}

/**
 * Kandungan kenderaan. dijangka = peralatan yang lokasinya kenderaan ini dan tidak dipinjam (disemak semasa audit).
 * di_luar = lokasi asal kenderaan ini tetapi sekarang di tempat lain / sedang dipinjam (maklumat sahaja).
 */
function vehicleContents_(rows, v) {
  var keys = vehicleKeySet_(v);
  var has = function (raw) { var k = compactLoc_(raw); return !!k && keys[k] === true; };
  var dijangka = [], diLuar = [];
  rows.forEach(function (r) {
    if (isDeleted_(r) || isVehicle_(r) || String(r.asset_no) === '') return;
    var dalam = has(nowLoc_(r));
    if (dalam && statusPinjaman_(r) === 'Tersedia') dijangka.push(r);
    else if (dalam || has(r.lokasi_asal)) diLuar.push(r);
  });
  var ord = function (a, b) { return (parseInt(a.asset_no, 10) || 0) - (parseInt(b.asset_no, 10) || 0) || String(a.asset_no).localeCompare(String(b.asset_no)); };
  return { dijangka: dijangka.sort(ord), di_luar: diLuar.sort(ord) };
}

/** Status roadtax: Tamat (< hari ini) / Hampir tamat (<= 30 hari) / Aktif / Tiada tarikh. */
function roadtaxStatus_(expiry, today) {
  var d = dateStr_(expiry);
  if (!validDate_(d)) return { status: 'Tiada tarikh', hari: null };
  var n = daysBetween_(today, d);
  if (n < 0) return { status: 'Tamat', hari: n };
  if (n <= 30) return { status: 'Hampir tamat', hari: n };
  return { status: 'Aktif', hari: n };
}

/** No kenderaan seterusnya: K + (nombor K terbesar + 1). Termasuk kenderaan dilupus (nombor tak diguna semula). */
function nextVehicleNo_(t) {
  var max = 0;
  t.rows.forEach(function (r) { var m = /^K(\d+)$/i.exec(String(r.asset_no).trim()); if (m && Number(m[1]) > max) max = Number(m[1]); });
  return 'K' + (max + 1);
}

/** Ciri yang sudah aktif (lajur & tab wujud selepas setupSystem). Frontend sorok ciri yang belum aktif. header = Assets. */
function ciri_(ss, header) {
  var has = function (k) { return header.indexOf(k) >= 0; };
  var kenderaan = [VEHICLE_TAB, VEHICLE_AUDIT_TAB, 'RoadtaxLog', 'AuditKandungan'].every(function (n) { return !!ss.getSheetByName(n); });
  return { kenderaan: kenderaan, rak: has('rak') && has('level'), audit_kenderaan: kenderaan, tak_perlu_kalibrasi: has('tak_perlu_kalibrasi'),
    maintenance: kenderaan && !!ss.getSheetByName(MAINT_TAB) };
}

function needKenderaan_(ss) {
  if (!ciri_(ss, []).kenderaan) throw httpError_(409, 'Ciri kenderaan belum diaktifkan. Admin sistem perlu jalankan setupSystem() dalam Apps Script AMS.');
}

function vehicleLabel_(v) {
  var desc = [textVal_(v.kategori), textVal_(v.make), textVal_(v.model)].filter(String).join(' ');
  return textVal_(v.serial_no) + (desc ? ' (' + desc + ')' : '');
}

function itemLabel_(r) {
  var name = [textVal_(r.make), textVal_(r.model)].filter(String).join(' ') || textVal_(r.kategori);
  return name + (textVal_(r.serial_no) && !isNA_(r.serial_no) ? ' (SN ' + textVal_(r.serial_no) + ')' : '');
}

/**
 * Bentuk awam kenderaan.
 * Staf biasa: paparan minimum (plat, jenis, lokasi, nama PIC). Admin / roadtax / auditor / PIC: + roadtax, audit, nama lokasi.
 * Emel PIC + dokumen roadtax: admin + roadtax sahaja. Medan peralatan diberi nilai neutral (kod paparan lama tak pecah).
 */
function vehiclePublic_(r, user, ctx) {
  var mine = isPic_(r, user);
  var full = canRoadtax_(user) || canAudit_(user) || mine;
  var o = {
    asset_no: String(r.asset_no),
    jenis_aset: 'Kenderaan',
    kategori: textVal_(r.kategori),
    make: textVal_(r.make),
    model: textVal_(r.model),
    serial_no: textVal_(r.serial_no),
    lokasi_asal: textVal_(r.lokasi_asal),
    lokasi_semasa: textVal_(r.lokasi_semasa),
    lokasi: normLoc_(r.lokasi_semasa) || normLoc_(r.lokasi_asal),
    pic_nama: textVal_(r.pic_nama),
    pic_saya: mine,
    ada_gambar: String(r.photo_file_id || '') !== '',
    pemegang_nama: '', pemegang_saya: false, status_pinjaman: 'Tersedia', boleh_pinjam: false, tempahan: [],
    calib_date: '', calib_expiry: '', calib_by: '', calib_status: 'Tiada Data', calib_hari: null, ada_sijil: false,
    last_audit_date: '', audit_status: '', audit_remark: '', ada_gambar_audit: false, diaudit_bulan_ini: false,
    catatan: '', rak: '', level: '', kenderaan_no: '',
    dikemas_kini: isoStr_(r.updated_at)
  };
  if (full) {
    var rt = roadtaxStatus_(r.roadtax_expiry, ctx.today);
    o.roadtax_expiry = dateStr_(r.roadtax_expiry);
    o.roadtax_status = rt.status;
    o.roadtax_hari = rt.hari;
    o.last_audit_date = dateStr_(r.last_audit_date);
    o.audit_status = String(r.audit_status || '');
    o.audit_remark = textVal_(r.audit_remark);
    o.ada_gambar_audit = String(r.audit_photo_file_id || '') !== '';
    o.diaudit_bulan_ini = auditedThisMonth_(r, ctx.today);
    o.catatan = textVal_(r.catatan);
    o.nama_lokasi = aliasList_(r);
    o.bil_kandungan = ctx.kandungan ? (ctx.kandungan[String(r.asset_no)] || 0) : null;
    o.boleh_audit = canAudit_(user) || mine;
  }
  // Keadaan dari rekod maintenance (28/12/2026): admin, auditor dan PIC sahaja
  if (ctx.maint && canSeeMaint_(r, user)) o.maint = ctx.maint[String(r.asset_no)] || maintState_([]);
  if (canRoadtax_(user)) {
    o.pic_email = normEmail_(r.pic_email);
    o.ada_roadtax = String(r.roadtax_file_id || '') !== '';
  }
  return o;
}

/** Barang dalam kenderaan (untuk senarai semak). */
function itemPublic_(r) {
  var st = statusPinjaman_(r);
  return {
    asset_no: String(r.asset_no), kategori: textVal_(r.kategori), make: textVal_(r.make), model: textVal_(r.model), serial_no: textVal_(r.serial_no),
    rak: textVal_(r.rak).trim(), level: textVal_(r.level).trim(), lokasi_asal: textVal_(r.lokasi_asal), lokasi_semasa: textVal_(r.lokasi_semasa),
    status_pinjaman: st, pemegang_nama: st === 'Tersedia' ? '' : textVal_(r.pemegang_nama), ada_gambar: String(r.photo_file_id || '') !== ''
  };
}

/** Butiran kenderaan: sejarah roadtax (admin/roadtax), kandungan + sejarah audit (admin/auditor/PIC). eq = peralatan aktif. */
function vehicleDetail_(ss, user, r, eq, vrows, c) {
  var live = eq;
  c.kandungan = contentsCount_(live, vehicleIndex_(vrows));
  var out = assetPublic_(r, user, c);
  var no = String(r.asset_no);
  out.kalibrasi = [];
  out.pinjaman = [];
  out.audit = null;
  out.kandungan = null;
  out.roadtax_log = null;
  if (canRoadtax_(user)) {
    var rsh = ss.getSheetByName('RoadtaxLog');
    out.roadtax_log = rsh ? readTable_(rsh).rows
      .filter(function (l) { return !isDeleted_(l) && String(l.asset_no) === no; })
      .map(function (l) {
        return { log_id: String(l.log_id), tarikh_tamat: dateStr_(l.tarikh_tamat), catatan: textVal_(l.catatan), oleh_nama: textVal_(l.oleh_nama), dikemas_kini: isoStr_(l.created_at), ada_dokumen: String(l.file_id || '') !== '' };
      })
      .sort(function (a, b) { return b.dikemas_kini.localeCompare(a.dikemas_kini) || b.log_id.localeCompare(a.log_id); }) : [];
  }
  if (canAudit_(user) || isPic_(r, user)) {
    var k = vehicleContents_(live, r);
    out.kandungan = { dijangka: k.dijangka.map(itemPublic_), di_luar: k.di_luar.map(itemPublic_) };
    out.audit = vehicleAudits_(ss, no, live);
  }
  var mt = vehicleMaint_(ss, r, user);
  out.maintenance = mt ? mt.rekod : null;
  if (mt) out.maint = mt.state;
  return out;
}

/** Sejarah audit kenderaan + ringkasan semakan kandungan (barang Tiada / Rosak disenaraikan). */
function vehicleAudits_(ss, no, allRows) {
  var byNo = {};
  allRows.forEach(function (r) { byNo[String(r.asset_no)] = r; });
  var kand = {};
  var ksh = ss.getSheetByName('AuditKandungan');
  if (ksh) {
    readTable_(ksh).rows.forEach(function (k) {
      if (isDeleted_(k) || String(k.kenderaan_no) !== no) return;
      (kand[String(k.audit_id)] = kand[String(k.audit_id)] || []).push(k);
    });
  }
  var ash = ss.getSheetByName(VEHICLE_AUDIT_TAB);
  return (ash ? readTable_(ash).rows : [])
    .filter(function (a) { return !isDeleted_(a) && String(a.kenderaan_no) === no; })
    .map(function (a) {
      var list = kand[String(a.audit_id)] || [];
      var bil = { Ada: 0, Tiada: 0, Rosak: 0 };
      list.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(bil, String(k.status))) bil[String(k.status)]++; });
      return {
        audit_id: String(a.audit_id), tarikh: dateStr_(a.tarikh), keadaan: String(a.keadaan), catatan: textVal_(a.catatan),
        auditor_nama: textVal_(a.auditor_nama), ada_gambar: String(a.photo_file_id || '') !== '',
        kandungan: { ada: bil.Ada, tiada: bil.Tiada, rosak: bil.Rosak },
        masalah: list.filter(function (k) { return String(k.status) !== 'Ada'; }).map(function (k) {
          var x = byNo[String(k.asset_no)];
          return { asset_no: String(k.asset_no), label: x ? itemLabel_(x) : '', status: String(k.status), catatan: textVal_(k.catatan) };
        })
      };
    })
    .sort(function (a, b) { return b.tarikh.localeCompare(a.tarikh) || b.audit_id.localeCompare(a.audit_id); });
}

// ---------------------------------------------------------------- daftar / ubah kenderaan (admin)

/** Senarai nama lokasi: tiada pendua (ikut kunci padanan), tiada sama dengan plat, maksimum 10. */
function cleanAliases_(raw, plat) {
  var list = Array.isArray(raw) ? raw : String(raw === null || raw === undefined ? '' : raw).split('|');
  if (list.length > 50) throw httpError_(400, 'Maksimum ' + LIMITS.alias + ' nama lokasi setiap kenderaan');
  var pk = compactLoc_(plat);
  var out = [], seen = {};
  list.forEach(function (x) {
    var s = cleanText_(x, 'Nama lokasi', LIMITS.teks, false).replace(/\|/g, '/');
    var k = compactLoc_(s);
    if (!k || k === pk || seen[k]) return;
    seen[k] = true;
    out.push(s);
  });
  if (out.length > LIMITS.alias) throw httpError_(400, 'Maksimum ' + LIMITS.alias + ' nama lokasi setiap kenderaan');
  return out;
}

/** Satu nama lokasi hanya untuk satu kenderaan (jika tidak, barang tak tahu kenderaan mana). */
function checkAliasClash_(rows, cur, plat, aliases) {
  var mine = {};
  [plat].concat(aliases).forEach(function (s) { var k = compactLoc_(s); if (k) mine[k] = s; });
  rows.forEach(function (r) {
    if (isDeleted_(r) || !isVehicle_(r) || (cur && r._row === cur._row)) return;
    var theirs = vehicleKeySet_(r);
    Object.keys(mine).forEach(function (k) {
      if (theirs[k]) throw httpError_(409, 'Nama lokasi "' + mine[k] + '" sudah dipadankan ke kenderaan ' + textVal_(r.serial_no) + ' (' + r.asset_no + ')');
    });
  });
}

/**
 * Daftar / ubah kenderaan (dipanggil dari saveAsset_). payload:
 * { asset_no? (ubah), jenis_aset: 'Kenderaan', serial_no (no. plat), kategori (jenis kenderaan), make?, model?, lokasi_asal,
 *   pic_nama?, pic_email?, nama_lokasi?: [..], catatan?, gambar?: {data},
 *   roadtax_expiry?, dokumen_roadtax?: {data}  (semasa daftar sahaja; selepas itu guna updateRoadtax) }
 */
function saveVehicle_(ss, user, p) {
  var plat = normPlate_(p.serial_no);
  if (!plat) throw httpError_(400, 'No. plat wajib diisi');
  if (!PLATE_RE.test(plat)) throw httpError_(400, 'No. plat tak sah (huruf, nombor, ruang atau -, 2 hingga 15 aksara)');
  var editNo = String(p.asset_no || '').trim();
  var f = {
    kategori: cleanText_(p.kategori, 'Jenis kenderaan', LIMITS.teks, true),
    make: cleanText_(p.make, 'Jenama', LIMITS.teks, false),
    model: cleanText_(p.model, 'Model', LIMITS.teks, false),
    serial_no: plat,
    lokasi_asal: cleanText_(p.lokasi_asal, 'Lokasi', LIMITS.teks, true),
    catatan: cleanNote_(p.catatan, 'Catatan', false)
  };
  f.lokasi_semasa = f.lokasi_asal;   // kenderaan tiada pinjaman: satu lokasi
  var picNama = cleanText_(p.pic_nama, 'Nama PIC', LIMITS.teks, false);
  var picRaw = String(p.pic_email === null || p.pic_email === undefined ? '' : p.pic_email).trim();
  var picEmail = picRaw ? normEmail_(picRaw) : '';
  if (picRaw && (!picEmail || picEmail.length > LIMITS.teks)) throw httpError_(400, 'Emel PIC tak sah');
  if (picEmail && !picNama) throw httpError_(400, 'Nama PIC wajib bila emel PIC diisi');
  f.pic_nama = picNama;
  f.pic_email = picEmail;
  var aliases = p.nama_lokasi === undefined ? null : cleanAliases_(p.nama_lokasi, plat);
  var roadtax = editNo ? '' : cleanDate_(p.roadtax_expiry, 'Tarikh tamat roadtax', false);
  var dok = editNo ? null : optUpload_(p.dokumen_roadtax, 'Dokumen roadtax');
  var gambar = optUpload_(p.gambar, 'Gambar');
  if (gambar && gambar.mime.indexOf('image/') !== 0) throw httpError_(400, 'Gambar kenderaan mesti gambar (JPG, PNG, HEIC, WEBP)');
  needKenderaan_(ss);
  var newPhoto = '', newDoc = '', oldPhoto = '', saved, cur;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readVehicles_(ss);
    cur = editNo ? mustAsset_(t, editNo) : null;
    var pk = compactLoc_(plat);
    var dup = t.rows.filter(function (r) { return !isDeleted_(r) && compactLoc_(textVal_(r.serial_no)) === pk && (!cur || r._row !== cur._row); })[0];
    if (dup) throw httpError_(409, 'No. plat ' + plat + ' sudah didaftar (' + dup.asset_no + ')');
    checkAliasClash_(t.rows, cur, plat, aliases === null ? aliasList_(cur || {}) : aliases);
    var no = cur ? String(cur.asset_no) : nextVehicleNo_(t);
    if (gambar) newPhoto = storeFile_(gambar, 'AST-' + no, 'gambar');
    if (dok) newDoc = storeFile_(dok, 'AST-' + no, 'roadtax');
    var now = nowIso_();
    var fields = Object.assign({}, f, { updated_at: now, updated_by: user.email });
    if (aliases !== null) fields.nama_lokasi = aliases.join(' | ');
    if (newPhoto) { fields.photo_file_id = newPhoto; oldPhoto = cur ? String(cur.photo_file_id || '') : ''; }
    if (cur) {
      writeVehicle_(t, cur._row, fields);
      saved = Object.assign({}, cur, fields);
    } else {
      saved = Object.assign({
        asset_no: no, jenis_aset: 'Kenderaan', photo_file_id: '',
        last_audit_date: '', audit_status: '', audit_remark: '', audit_photo_file_id: '',
        roadtax_expiry: roadtax, roadtax_file_id: newDoc, nama_lokasi: '',
        created_at: now, created_by: user.email, deleted: 'FALSE', deleted_reason: ''
      }, fields);
      appendObj_(t.sh, t.header, vehicleFields_(t.header, saved));
      if (roadtax || newDoc) logRoadtax_(ss, no, roadtax, newDoc, 'Didaftar bersama kenderaan', user, now);
    }
  } catch (e) {
    trashFile_(newPhoto);
    trashFile_(newDoc);
    throw e;
  } finally {
    lock.releaseLock();
  }
  trashReplacedPhoto_(oldPhoto);
  audit_(user.email, cur ? 'UPDATE_VEHICLE' : 'CREATE_VEHICLE', String(saved.asset_no),
    plat + ' ' + f.kategori + (picNama ? '; PIC ' + picNama : '; tiada PIC') + (aliases && aliases.length ? '; lokasi ' + aliases.join(' | ') : '') + (newPhoto ? '; gambar baharu' : ''));
  return assetPublic_(saved, user, ctx_(ss));
}

function logRoadtax_(ss, no, tarikh, fileId, catatan, user, now) {
  var sh = sheet_(ss, 'RoadtaxLog');
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  appendObj_(sh, h, {
    log_id: nextId_(ss, 'RTX', 5), asset_no: String(no), tarikh_tamat: tarikh, file_id: fileId, catatan: catatan, oleh_nama: String(user.nama || ''),
    created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: ''
  });
}

// ---------------------------------------------------------------- roadtax (admin + HR)

/**
 * payload: { asset_no, tarikh_tamat (wajib), dokumen?: {data} (PDF / gambar), catatan? }
 * Kemas kini tarikh tamat + dokumen terkini dalam Assets, dan tambah baris RoadtaxLog. Dokumen lama TIDAK dipadam.
 * Tarikh lebih awal dibenarkan (pembetulan).
 */
function updateRoadtax_(ss, user, p) {
  var tarikh = cleanDate_(p.tarikh_tamat, 'Tarikh tamat roadtax', true);
  var catatan = cleanNote_(p.catatan, 'Catatan', false);
  var dok = optUpload_(p.dokumen, 'Dokumen roadtax');
  needKenderaan_(ss);
  var v0 = mustVehicleNo_(ss, readVehicles_(ss), p.asset_no);
  var fileId = dok ? storeFile_(dok, 'AST-' + String(v0.asset_no), 'roadtax') : '';
  var saved;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readVehicles_(ss);
    var v = mustAsset_(t, p.asset_no);
    var now = nowIso_();
    var fields = { roadtax_expiry: tarikh, updated_at: now, updated_by: user.email };
    if (fileId) fields.roadtax_file_id = fileId;
    writeVehicle_(t, v._row, fields);
    logRoadtax_(ss, String(v.asset_no), tarikh, fileId, catatan, user, now);
    saved = Object.assign({}, v, fields);
  } catch (e) {
    trashFile_(fileId);
    throw e;
  } finally {
    lock.releaseLock();
  }
  audit_(user.email, 'UPDATE_ROADTAX', String(saved.asset_no), textVal_(saved.serial_no) + ' tamat ' + tarikh + (fileId ? '; dokumen baharu' : '') + (catatan ? '; ' + catatan : ''));
  return assetPublic_(saved, user, ctx_(ss));
}

// ---------------------------------------------------------------- audit kenderaan (admin, auditor, PIC)

/** Kenderaan ikut no; peralatan -> 400, tiada -> 404. */
function mustVehicleNo_(ss, vt, no) {
  var v = findAsset_(vt, no);
  if (v) return v;
  if (findAsset_(readTable_(sheet_(ss, 'Assets')), no)) throw httpError_(400, 'Aset ini bukan kenderaan');
  throw httpError_(404, 'Kenderaan tidak dijumpai');
}

function mustVehicleAuditor_(v, user) {
  if (!isVehicle_(v)) throw httpError_(400, 'Aset ini bukan kenderaan');
  if (!canAudit_(user) && !isPic_(v, user)) {
    audit_(user.email, 'FORBIDDEN', 'auditKenderaan', String(v.asset_no));
    throw httpError_(403, 'Hanya PIC kenderaan ini, auditor atau admin aset boleh audit kenderaan ini');
  }
}

/** Status setiap barang dalam audit terakhir kenderaan ini: { tarikh, status: { asset_no: Ada|Tiada|Rosak } }. */
function lastItemStatus_(ss, no) {
  var ash = ss.getSheetByName(VEHICLE_AUDIT_TAB), ksh = ss.getSheetByName('AuditKandungan');
  var out = { tarikh: '', status: {} };
  if (!ash || !ksh) return out;
  var last = readTable_(ash).rows
    .filter(function (a) { return !isDeleted_(a) && String(a.kenderaan_no) === no; })
    .sort(function (a, b) { return dateStr_(b.tarikh).localeCompare(dateStr_(a.tarikh)) || String(b.audit_id).localeCompare(String(a.audit_id)); })[0];
  if (!last) return out;
  out.tarikh = dateStr_(last.tarikh);
  readTable_(ksh).rows.forEach(function (k) { if (!isDeleted_(k) && String(k.audit_id) === String(last.audit_id)) out.status[String(k.asset_no)] = String(k.status); });
  return out;
}

/** payload: { asset_no }. Senarai semak: barang dijangka dalam kenderaan + status audit lepas. */
function vehicleChecklist_(ss, user, p) {
  needKenderaan_(ss);
  var vt = readVehicles_(ss);
  var v = mustVehicleNo_(ss, vt, p.asset_no);
  mustVehicleAuditor_(v, user);
  var live = liveEquipment_(readTable_(sheet_(ss, 'Assets')).rows);
  var c = ctx_(ss);
  c.kandungan = contentsCount_(live, vehicleIndex_(liveVehicles_(vt)));
  var k = vehicleContents_(live, v);
  var lepas = lastItemStatus_(ss, String(v.asset_no));
  return {
    kenderaan: assetPublic_(v, user, c),
    dijangka: k.dijangka.map(function (r) { var o = itemPublic_(r); o.status_lepas = lepas.status[o.asset_no] || ''; return o; }),
    di_luar: k.di_luar.map(itemPublic_),
    audit_lepas: lepas.tarikh
  };
}

/**
 * payload: { asset_no, keadaan: Baik|Rosak, catatan? (WAJIB bila Rosak), gambar (WAJIB, gambar kenderaan),
 *            items: [{ asset_no, status: Ada|Tiada|Rosak, catatan? }] }  - SETIAP barang dijangka mesti ada status
 * Rekod: baris AuditKenderaan, audit terkini + gambar dalam tab Kenderaan, satu baris AuditKandungan setiap barang.
 * Barang Tiada / Rosak atau kenderaan Rosak -> emel admin. Status barang dalam Assets TIDAK diubah (admin semak dahulu).
 */
function recordVehicleAudit_(ss, user, p) {
  var keadaan = pick_(p.keadaan, KEADAAN_KENDERAAN, 'Keadaan kenderaan');
  var catatan = cleanNote_(p.catatan, 'Catatan kenderaan', keadaan === 'Rosak');
  if (!p.gambar) throw httpError_(400, 'Gambar kenderaan wajib');
  var gambar = parseUpload_(p.gambar, 'Gambar kenderaan');
  if (gambar.mime.indexOf('image/') !== 0) throw httpError_(400, 'Gambar kenderaan mesti gambar (JPG, PNG, HEIC, WEBP)');
  var raw = Array.isArray(p.items) ? p.items : [];
  if (raw.length > LIMITS.kandungan) throw httpError_(400, 'Maksimum ' + LIMITS.kandungan + ' barang satu audit');
  var items = {};
  raw.forEach(function (it) {
    it = it || {};
    var no = String(it.asset_no === null || it.asset_no === undefined ? '' : it.asset_no).trim();
    if (!no) throw httpError_(400, 'asset_no barang wajib');
    if (Object.prototype.hasOwnProperty.call(items, no)) throw httpError_(400, 'Barang berulang: ' + no);
    items[no] = { status: pick_(it.status, STATUS_KANDUNGAN, 'Status barang ' + no), catatan: cleanNote_(it.catatan, 'Catatan barang ' + no, false) };
  });
  needKenderaan_(ss);
  var v0 = mustVehicleNo_(ss, readVehicles_(ss), p.asset_no);
  mustVehicleAuditor_(v0, user);
  var fileId = storeFile_(gambar, 'AST-' + String(v0.asset_no), 'audit');
  var saved, expected, auditId;
  var today = todayIso_();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readVehicles_(ss);
    var v = mustAsset_(t, p.asset_no);
    mustVehicleAuditor_(v, user);
    expected = vehicleContents_(liveEquipment_(readTable_(sheet_(ss, 'Assets')).rows), v).dijangka;
    var expNos = expected.map(function (r) { return String(r.asset_no); });
    var sent = Object.keys(items);
    var berubah = expNos.some(function (n) { return !items[n]; }) || sent.some(function (n) { return expNos.indexOf(n) < 0; });
    if (berubah) throw httpError_(409, 'Senarai barang dalam kenderaan telah berubah. Muat semula dan semak semula.');
    var now = nowIso_();
    var fields = { last_audit_date: today, audit_status: keadaan, audit_remark: catatan, audit_photo_file_id: fileId, photo_file_id: fileId, updated_at: now, updated_by: user.email };
    writeVehicle_(t, v._row, fields);
    var ash = sheet_(ss, VEHICLE_AUDIT_TAB);
    var ah = ash.getRange(1, 1, 1, ash.getLastColumn()).getValues()[0].map(String);
    auditId = nextId_(ss, 'AUD', 5);
    var base = { created_at: now, created_by: user.email, updated_at: now, updated_by: user.email, deleted: 'FALSE', deleted_reason: '' };
    appendObj_(ash, ah, Object.assign({
      audit_id: auditId, kenderaan_no: String(v.asset_no), tarikh: today, keadaan: keadaan, photo_file_id: fileId,
      catatan: catatan, auditor_email: user.email, auditor_nama: String(user.nama || '')
    }, base));
    var ksh = sheet_(ss, 'AuditKandungan');
    var kh = ksh.getRange(1, 1, 1, ksh.getLastColumn()).getValues()[0].map(String);
    appendRowsObj_(ksh, kh, expNos.map(function (n) {
      return Object.assign({ audit_id: auditId, kenderaan_no: String(v.asset_no), asset_no: n, status: items[n].status, catatan: items[n].catatan }, base);
    }));
    saved = Object.assign({}, v, fields);
  } catch (e) {
    trashFile_(fileId);
    throw e;
  } finally {
    lock.releaseLock();
  }
  var bil = { ada: 0, tiada: 0, rosak: 0 };
  var masalah = [];
  expected.forEach(function (r) {
    var it = items[String(r.asset_no)];
    bil[it.status.toLowerCase()]++;
    if (it.status !== 'Ada') masalah.push({ r: r, status: it.status, catatan: it.catatan });
  });
  audit_(user.email, 'AUDIT_VEHICLE', String(saved.asset_no), keadaan + '; ada ' + bil.ada + ', tiada ' + bil.tiada + ', rosak ' + bil.rosak + (catatan ? '; ' + catatan : ''));
  var emel = false;
  if (masalah.length || keadaan === 'Rosak') {
    try { emel = notifyVehicleAudit_(ss, saved, keadaan, catatan, masalah, user, auditId); } catch (e) { Logger.log('Emel audit kenderaan gagal: ' + e); }
  }
  return { kenderaan: assetPublic_(saved, user, ctx_(ss)), audit_id: auditId, ringkasan: bil, emel_admin: emel };
}

// ---------------------------------------------------------------- tulis pukal

/** Tambah banyak baris dengan satu setValues (cepat untuk senarai semak / import). Nilai disanitize. */
function appendRowsObj_(sh, header, objs) {
  if (!objs.length) return;
  var vals = objs.map(function (o) {
    return header.map(function (h) { return Object.prototype.hasOwnProperty.call(o, h) ? sanitizeForSheet(o[h]) : ''; });
  });
  var start = sh.getLastRow() + 1;
  var max = sh.getMaxRows();
  var need = start + vals.length - 1 + SPARE_ROWS_MIN_;
  if (max < need) {
    sh.insertRowsAfter(max, need - max + SPARE_ROWS_ADD_);
    var cols = sh.getMaxColumns();
    if (max >= 2) sh.getRange(2, 1, 1, cols).copyFormatToRange(sh, 1, cols, max + 1, sh.getMaxRows());
  }
  sh.getRange(start, 1, vals.length, header.length).setValues(vals);
}

// ---------------------------------------------------------------- import dari Compliance Track (jalankan dari editor)

/** Baca tab kenderaan: baris header dikesan dalam 5 baris pertama (lajur no. plat). */
function readVehicleTab_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return { headerRow: 1, rows: [] };
  var values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var hi = -1;
  for (var i = 0; i < Math.min(5, values.length) && hi < 0; i++) {
    if (values[i].some(function (h) { return PLATE_HEADERS.indexOf(String(h).trim().toLowerCase()) >= 0; })) hi = i;
  }
  if (hi < 0) throw new Error('Tab "' + name + '": baris header (lajur plate_no / No. Plat) tidak dijumpai dalam 5 baris pertama.');
  var header = values[hi].map(function (h) { return String(h).trim().toLowerCase(); });
  return {
    headerRow: hi + 1,
    rows: values.slice(hi + 1).map(function (row) {
      var o = {};
      header.forEach(function (h, j) { if (h && !Object.prototype.hasOwnProperty.call(o, h)) o[h] = row[j]; });
      return o;
    })
  };
}

/**
 * importKenderaan: pindah kenderaan dari Compliance Track ke AMS. Selamat dijalankan semula (plat sedia ada dilangkau).
 * Cara: dalam VP-Compliance buka tab Vehicles, Ctrl+A, Ctrl+C. Dalam VP-AMS cipta tab baharu IMPORT_KENDERAAN, klik A1,
 * Edit > Paste special > Values only. Kemudian Run importKenderaan. (Data UniTrack lama: tab IMPORT_KERETA / IMPORT_MOTOSIKAL.)
 * - Baris deleted = TRUE dilangkau. Tarikh roadtax + dokumen dibawa (ID fail Drive kekal; fail kekal dalam folder Compliance).
 * - Keadaan + catatan Compliance disimpan dalam catatan. PIC kosong: isi di skrin Kenderaan (penapis "Tiada PIC").
 * - Nama lokasi peralatan yang mengandungi no. plat (contoh "HILUX (VBA 1234)") dipadankan automatik ke kenderaan itu.
 * Tab IMPORT_* boleh dipadam selepas semakan.
 */
function importKenderaan() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  assertEnvMatchesSpreadsheet_(ss);
  var tabs = [['IMPORT_KENDERAAN', ''], ['IMPORT_KERETA', 'Kereta'], ['IMPORT_MOTOSIKAL', 'Motosikal']].filter(function (x) { return ss.getSheetByName(x[0]); });
  if (!tabs.length) throw new Error('Tab IMPORT_KENDERAAN tiada. Salin tab Vehicles dari VP-Compliance (Paste special > Values only) ke tab baharu IMPORT_KENDERAAN dahulu.');
  if (!ciri_(ss, []).kenderaan) throw new Error('Jalankan setupSystem() dahulu: tab kenderaan belum wujud.');
  var out = [], logs = [], skipped = 0, linked = 0, picAuto = 0, warn = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = readVehicles_(ss);
    var havePlate = {}, taken = {}, locs = {};
    liveVehicles_(t).forEach(function (r) {
      var k = compactLoc_(textVal_(r.serial_no));
      if (k) havePlate[k] = String(r.asset_no);
      Object.keys(vehicleKeySet_(r)).forEach(function (x) { taken[x] = true; });
    });
    liveEquipment_(readTable_(sheet_(ss, 'Assets')).rows).forEach(function (r) {
      [r.lokasi_asal, r.lokasi_semasa].forEach(function (v) { var s = textVal_(v).trim(); if (s && !isNA_(s)) locs[s] = true; });
    });
    var now = nowIso_(), by = currentUserEmail_(), today = todayIso_();
    var numbering = { rows: t.rows.slice() };
    tabs.forEach(function (tab) {
      var data = readVehicleTab_(ss, tab[0]);
      data.rows.forEach(function (o, i) {
        var line = tab[0] + ' baris ' + (data.headerRow + i + 1);
        if (truthy_(col_(o, ['deleted']))) return;
        var platRaw = String(col_(o, PLATE_HEADERS)).trim();
        if (!platRaw) return;   // baris kosong
        var plat = normPlate_(platRaw);
        if (!PLATE_RE.test(plat)) { warn.push(line + ': no. plat "' + platRaw + '" tak sah, dilangkau'); return; }
        var pk = compactLoc_(plat);
        if (havePlate[pk]) { skipped++; return; }
        var jenis = String(col_(o, ['jenis', 'type', 'jenis kenderaan', 'kategori', 'category'])).trim() || tab[1];
        if (!jenis) { jenis = 'Kenderaan'; warn.push(line + ' (' + plat + '): jenis kosong, ditetapkan "Kenderaan"'); }
        var lokasi = String(col_(o, ['lokasi', 'location', 'lokasi kenderaan'])).trim();
        if (!lokasi) warn.push(line + ' (' + plat + '): lokasi kosong, isi di skrin Kenderaan');
        var picNama = String(col_(o, ['pic', 'pic_nama', 'nama pic'])).trim();
        var pp = picNama ? null : picDariLokasi_(lokasi);
        if (pp) { picNama = pp.pic; lokasi = pp.lokasi; picAuto++; }
        var expRaw = col_(o, ['roadtax_expiry', 'roadtax expiry', 'expired date', 'expiry date', 'tarikh tamat', 'tarikh luput', 'roadtax']);
        var exp = oldDate_(expRaw);
        if (expRaw !== '' && !exp) warn.push(line + ' (' + plat + '): tarikh roadtax "' + expRaw + '" tak difahami, dibiarkan kosong');
        var docRaw = col_(o, ['doc_file_id', 'document', 'dokumen', 'doc']);
        var doc = driveIdFromUrl_(docRaw);
        if (String(docRaw).trim() && !doc) warn.push(line + ' (' + plat + '): pautan dokumen tak dikenali, dibiarkan kosong');
        var keadaan = String(col_(o, ['keadaan', 'condition'])).trim();
        var nota = String(col_(o, ['catatan', 'remark', 'remarks', 'nota'])).trim();
        var vid = String(col_(o, ['vehicle_id'])).trim();
        var catatan = [keadaan ? 'Keadaan (Compliance): ' + keadaan : '', nota, 'Diimport dari Compliance ' + today + (vid ? ' (' + vid + ')' : '')].filter(String).join('. ');
        var aliases = Object.keys(locs).filter(function (s) { var k = compactLoc_(s); return k && k !== pk && !taken[k] && plateInText_(plat, s); }).slice(0, LIMITS.alias);
        aliases.forEach(function (s) { taken[compactLoc_(s)] = true; });
        taken[pk] = true;
        var no = nextVehicleNo_(numbering);
        numbering.rows.push({ asset_no: no });
        havePlate[pk] = no;
        if (aliases.length) linked++;
        out.push(vehicleFields_(t.header, {
          asset_no: no, kategori: jenis.slice(0, LIMITS.teks), make: '', model: '', serial_no: plat,
          lokasi_asal: lokasi.slice(0, LIMITS.teks), pic_nama: picNama.slice(0, LIMITS.teks), pic_email: '',
          roadtax_expiry: exp, roadtax_file_id: doc, nama_lokasi: aliases.join(' | '), catatan: catatan.slice(0, LIMITS.catatan),
          created_at: now, created_by: by, updated_at: now, updated_by: by, deleted: 'FALSE', deleted_reason: ''
        }));
        if (exp || doc) {
          logs.push({ asset_no: no, tarikh_tamat: exp, file_id: doc, catatan: 'Diimport dari Compliance', oleh_nama: '(import)', created_at: now, created_by: by, updated_at: now, updated_by: by, deleted: 'FALSE', deleted_reason: '' });
        }
      });
    });
    appendRowsObj_(t.sh, t.header, out);
    if (logs.length) {
      var lsh = sheet_(ss, 'RoadtaxLog');
      var lh = lsh.getRange(1, 1, 1, lsh.getLastColumn()).getValues()[0].map(String);
      var ids = reserveIds_(ss, 'RTX', logs.length);
      logs.forEach(function (l, i) { l.log_id = ids[i]; });
      appendRowsObj_(lsh, lh, logs);
    }
  } finally {
    lock.releaseLock();
  }
  var msg = 'importKenderaan: ' + out.length + ' kenderaan ditambah (' + out.map(function (x) { return x.kenderaan_no + ' ' + x.no_plat; }).join(', ') + '), ' +
    skipped + ' dilangkau (plat sudah wujud), ' + linked + ' dipadankan automatik ke lokasi peralatan, ' + picAuto + ' PIC diisi dari lokasi (emel PIC perlu diisi).' +
    (warn.length ? ' Amaran: ' + warn.join(' | ') : '');
  audit_(currentUserEmail_(), 'IMPORT_KENDERAAN', String(out.length), skipped + ' dilangkau; ' + linked + ' dipadankan; ' + warn.length + ' amaran');
  Logger.log(msg);
  return { ditambah: out.length, dilangkau: skipped, dipadankan: linked, pic_auto: picAuto, amaran: warn };
}

/**
 * PIC dalam teks lokasi (data Compliance lama): "HQ -PIC (HAIRYIZAD)" -> { lokasi: 'HQ', pic: 'Hairyizad' }.
 * null jika tiada corak PIC atau nama tak munasabah.
 */
function picDariLokasi_(raw) {
  var s = textVal_(raw).trim();
  var m = /^(.*?)[\s,\-\u2013]*\bPIC\b\s*[:\-\u2013]?\s*\(?\s*([^()]+?)\s*\)?\s*$/i.exec(s);
  if (!m) return null;
  var nama = m[2].replace(/\s+/g, ' ').trim();
  if (nama.length < 2 || nama.length > 60 || /[0-9@]/.test(nama)) return null;
  nama = nama.toLowerCase().replace(/(^|[\s'.\-\/])([a-z])/g, function (x, a, b) { return a + b.toUpperCase(); });
  return { lokasi: m[1].trim() || s, pic: nama };
}

// ---------------------------------------------------------------- pindah dari Assets (dipanggil setupSystem)

var LEGACY_VEHICLE_COLS = ['jenis_aset', 'pic_nama', 'pic_email', 'roadtax_expiry', 'roadtax_file_id', 'nama_lokasi'];

/**
 * 21/12/2026: kenderaan dahulu disimpan dalam Assets (jenis_aset = Kenderaan). Pindah ke tab Kenderaan (no K kekal),
 * audit kenderaan dari Audits ke AuditKenderaan, buang baris itu dari Assets, kemudian buang lajur kenderaan dalam
 * Assets yang kosong. PIC kosong diisi dari teks lokasi ("HQ -PIC (NAMA)"). Idempotent. Pulang teks laporan ('' = tiada).
 */
function pindahKenderaan_(ss) {
  var ash = sheet_(ss, 'Assets');
  var at = readTable_(ash);
  var legacy = at.rows.filter(function (r) { return isVehicle_(r) && String(r.asset_no).trim() !== ''; });
  var dropped = dropLegacyVehicleCols_(ss, legacy.length);
  if (!legacy.length) return dropped ? 'Assets -' + dropped : '';
  var vt = readVehicles_(ss);
  var have = {};
  vt.rows.forEach(function (r) { have[String(r.asset_no)] = true; });
  var out = [], nos = {}, pic = 0;
  legacy.forEach(function (r) {
    var no = String(r.asset_no).trim();
    nos[no] = true;
    if (have[no]) return;
    have[no] = true;
    var o = Object.assign({}, r);
    var pp = textVal_(o.pic_nama).trim() ? null : picDariLokasi_(o.lokasi_asal);
    if (pp) { o.pic_nama = pp.pic; o.lokasi_asal = pp.lokasi; pic++; }
    out.push(vehicleFields_(vt.header, o));
  });
  appendRowsObj_(vt.sh, vt.header, out);
  // audit kenderaan: Audits -> AuditKenderaan
  var aush = sheet_(ss, 'Audits');
  var aut = readTable_(aush);
  var ksh = sheet_(ss, VEHICLE_AUDIT_TAB);
  var kt = readTable_(ksh);
  var haveA = {};
  kt.rows.forEach(function (a) { haveA[String(a.audit_id)] = true; });
  var aRows = aut.rows.filter(function (a) { return nos[String(a.asset_no)]; });
  appendRowsObj_(ksh, kt.header, aRows.filter(function (a) { return !haveA[String(a.audit_id)]; })
    .map(function (a) { return Object.assign({}, a, { kenderaan_no: String(a.asset_no) }); }));
  deleteRowsDesc_(aush, aRows.map(function (a) { return a._row; }));
  deleteRowsDesc_(ash, legacy.map(function (r) { return r._row; }));
  dropped = dropLegacyVehicleCols_(ss, 0);
  var msg = 'Kenderaan: ' + out.length + ' dipindah dari Assets (' + legacy.map(function (r) { return r.asset_no; }).join(',') + '), ' +
    aRows.length + ' audit dipindah, ' + pic + ' PIC diisi dari lokasi' + (dropped ? '; Assets -' + dropped : '');
  audit_(currentUserEmail_(), 'PINDAH_KENDERAAN', String(out.length), msg);
  return msg;
}

function deleteRowsDesc_(sh, rows) {
  rows.slice().sort(function (a, b) { return b - a; }).forEach(function (n) { sh.deleteRow(n); });
}

/** Buang lajur kenderaan lama dalam Assets jika semua kosong (jenis_aset "Peralatan" dikira kosong). Pulang nama lajur. */
function dropLegacyVehicleCols_(ss, pending) {
  if (pending) return '';
  var sh = sheet_(ss, 'Assets');
  var t = readTable_(sh);
  var gone = [];
  LEGACY_VEHICLE_COLS.map(function (h) { return { h: h, i: t.header.indexOf(h) }; })
    .filter(function (c) { return c.i >= 0; })
    .sort(function (a, b) { return b.i - a.i; })
    .forEach(function (c) {
      var used = t.rows.some(function (r) { var v = textVal_(r[c.h]).trim(); return v !== '' && !(c.h === 'jenis_aset' && v === 'Peralatan'); });
      if (used) return;
      sh.deleteColumn(c.i + 1);
      gone.push(c.h);
    });
  return gone.reverse().join(',');
}
