/**
 * Actions.gs - web app Checklist Chargeman (F-90 hingga F-100; BSD modul 5).
 * Role: pic (isi, betulkan rekod sendiri <= 48 jam), manager (lihat, isu, eksport), admin (semua).
 * superadmin dibenarkan untuk semua action (VPAuth.gs). Emel staf tak pernah dipulangkan ke browser.
 */

var SEMUA_ROLE = ['pic', 'manager', 'admin'];
var ACTION_ROLES = {
  getHome:          SEMUA_ROLE,
  listChecklists:   SEMUA_ROLE,
  getChecklist:     SEMUA_ROLE,
  listIssues:       SEMUA_ROLE,
  getTrend:         SEMUA_ROLE,
  getFile:          SEMUA_ROLE,
  getOfflinePack:   ['pic', 'admin'],
  submitChecklist:  ['pic', 'admin'],
  addPhotos:        ['pic', 'admin'],
  finishChecklist:  ['pic', 'admin'],
  correctChecklist: ['pic', 'admin'],
  updateIssue:      ['manager', 'admin'],
  exportReadings:   ['manager', 'admin'],
  savePlant:        ['admin'],
  savePlantConfig:  ['admin'],
  getPlantConfig:   ['admin'],
  deleteChecklist:  ['admin'],
  getSettings:      ['admin'],
  saveSettings:     ['admin']
};

var DATA_MAX = 45000;          // had sel Sheets ~50,000 aksara
var CONFIG_MAX = 45000;
var FOTO_TAMBAHAN_MAX = 10;
var FOTO_ISU_MAX = 3;
var FOTO_SLOT_MAX = 5;
var FOTO_BATCH_MAX = 3;
var REQ_RE = /^[A-Za-z0-9-]{8,64}$/;

function doPost(e) {
  return handleRequest_(e, prop_('MODULE_SECRET'), routeChecklist_);
}

function doGet() {
  return jsonOut_({ ok: false, status: 405, error: 'Kaedah tidak dibenarkan' });
}

function routeChecklist_(req) {
  var user = req.user || {};
  authorize_(ACTION_ROLES, req.action, user);
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  var p = req.payload || {};
  switch (req.action) {
    case 'getHome':          return getHome_(ss, user);
    case 'getOfflinePack':   return getOfflinePack_(ss);
    case 'listChecklists':   return listChecklists_(ss, user, p);
    case 'getChecklist':     return getChecklist_(ss, user, p);
    case 'listIssues':       return listIssues_(ss, p);
    case 'getTrend':         return getTrend_(ss, p);
    case 'getFile':          return getFile_(ss, p);
    case 'exportReadings':   return exportReadings_(ss, user, p);
    case 'getPlantConfig':   return getPlantConfig_(ss, p);
    case 'getSettings':      return getSettings_(ss);
    case 'submitChecklist':  return dikunci_(function () { return submitChecklist_(ss, user, p); });
    case 'addPhotos':        return dikunci_(function () { return addPhotos_(ss, user, p); });
    case 'finishChecklist':  return finishChecklist_(ss, user, p);
    case 'correctChecklist': return dikunci_(function () { return correctChecklist_(ss, user, p); });
    case 'deleteChecklist':  return dikunci_(function () { return deleteChecklist_(ss, user, p); });
    case 'updateIssue':      return dikunci_(function () { return updateIssue_(ss, user, p); });
    case 'savePlant':        return dikunci_(function () { return savePlant_(ss, user, p); });
    case 'savePlantConfig':  return dikunci_(function () { return savePlantConfig_(ss, user, p); });
    case 'saveSettings':     return dikunci_(function () { return saveSettings_(ss, user, p); });
  }
  throw httpError_(400, 'Action tidak dikenali');
}

// ---------------------------------------------------------------- bantuan

function dikunci_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function barisHidup_(ss, tab) {
  return readTable_(sheet_(ss, tab)).rows.filter(function (r) { return !isDeleted_(r); });
}
function cari_(rows, k, v) { return rows.filter(function (r) { return String(r[k]) === String(v); })[0] || null; }
function teks_(v) { return String(unsanitize_(v === null || v === undefined ? '' : v)); }

/** Teks dari pengguna: trim, had panjang, wajib. */
function ambilTeks_(v, nama, maks, wajib) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (wajib && !s) throw httpError_(400, nama + ' wajib diisi');
  if (s.length > maks) throw httpError_(400, nama + ' maksimum ' + maks + ' aksara');
  return s;
}
function auditBaru_(user) {
  return { created_at: nowIso_(), created_by: user.email || '', updated_at: nowIso_(), updated_by: user.email || '', deleted: false, deleted_reason: '' };
}
function auditUbah_(user, f) { f.updated_at = nowIso_(); f.updated_by = user.email || ''; return f; }
/** Pelaku disimpan "Nama <emel>"; hanya nama dipulangkan ke browser. */
function pelaku_(user) { return String(user.nama || 'Staf').replace(/[<>]/g, '') + ' <' + (user.email || '') + '>'; }
function namaSahaja_(v) { return teks_(v).replace(/\s*<[^>]*>\s*$/, ''); }
function adaRole_(user, r) { return (user.roles || []).indexOf(r) >= 0; }
function pentadbir_(user) { return adaRole_(user, 'admin') || adaRole_(user, 'superadmin'); }

function settings_(ss) {
  var o = {};
  SETTINGS_SEED.forEach(function (x) { o[x[0]] = x[1]; });
  readTable_(sheet_(ss, 'Settings')).rows.forEach(function (r) { o[String(r.key)] = teks_(r.value); });
  return o;
}

function jsonSel_(v, lalai) {
  try { return JSON.parse(teks_(v)); } catch (e) { return lalai; }
}

function plant_(ss, code) {
  var p = cari_(barisHidup_(ss, 'Plants'), 'plant_code', code);
  if (!p) throw httpError_(404, 'Plant tidak dijumpai');
  return p;
}
function plantUmum_(p) {
  return { plant_code: String(p.plant_code), nama: teks_(p.nama), kapasiti: teks_(p.kapasiti), status: String(p.status), tarikh_mula: dateStr_(p.tarikh_mula) };
}

/** Config terkini setiap plant: { plant_code: baris }. */
function configTerkini_(rows) {
  var o = {};
  rows.forEach(function (r) { if (!o[r.plant_code] || Number(r.versi) > Number(o[r.plant_code].versi)) o[r.plant_code] = r; });
  return o;
}
function config_(ss, configId, plantCode) {
  var r = cari_(readTable_(sheet_(ss, 'PlantConfig')).rows, 'config_id', configId);
  if (!r || (plantCode && String(r.plant_code) !== String(plantCode))) throw httpError_(400, 'Versi config plant tidak dijumpai');
  return jsonSel_(r.config_json, null);
}

function rekod_(ss, id) {
  var t = readTable_(sheet_(ss, 'Checklists'));
  var r = cari_(t.rows.filter(function (x) { return !isDeleted_(x); }), 'checklist_id', id);
  if (!r) throw httpError_(404, 'Rekod tidak dijumpai');
  return { header: t.header, r: r };
}

/**
 * ChecklistData menyimpan JSON besar (~10 KB sebaris). Baca lajur data_id dahulu, kemudian baris yang
 * diperlukan sahaja, supaya masa tak bertambah bila rekod bertahun-tahun terkumpul.
 */
function indeksData_(ss) {
  var sh = sheet_(ss, 'ChecklistData'), last = sh.getLastRow(), o = { sh: sh, header: kepala_(sh), baris: {} };
  if (last < 2) return o;
  sh.getRange(2, o.header.indexOf('data_id') + 1, last - 1, 1).getValues().forEach(function (r, i) { if (r[0] !== '') o.baris[String(r[0])] = i + 2; });
  return o;
}
function dataVersi_(ix, id, versi) {
  var n = ix.baris[id + '-v' + versi];
  return n ? jsonSel_(ix.sh.getRange(n, ix.header.indexOf('data_json') + 1, 1, 1).getValues()[0][0], {}) : {};
}
/** Banyak rekod sekali gus: satu bacaan blok. kunci: [data_id]. Pulang { data_id: data }. */
function dataBanyak_(ix, kunci) {
  var o = {}, ada = kunci.filter(function (k) { return ix.baris[k]; });
  if (!ada.length) return o;
  var n = ada.map(function (k) { return ix.baris[k]; });
  var min = Math.min.apply(null, n), max = Math.max.apply(null, n);
  var v = ix.sh.getRange(min, ix.header.indexOf('data_json') + 1, max - min + 1, 1).getValues();
  ada.forEach(function (k) { o[k] = jsonSel_(v[ix.baris[k] - min][0], {}); });
  return o;
}
/** Senarai versi satu rekod (tanpa JSON). */
function versiRekod_(ix, id) {
  var out = [];
  for (var v = 1; ix.baris[id + '-v' + v]; v++) {
    var row = ix.sh.getRange(ix.baris[id + '-v' + v], 1, 1, ix.header.length).getValues()[0], o = {};
    ix.header.forEach(function (h, i) { if (h !== 'data_json') o[h] = row[i]; });
    out.push(o);
  }
  return out;
}
/** Nilai sahaja (tanpa catatan), untuk banding bacaan lepas. */
function nilaiSahaja_(d) {
  var v = {};
  Object.keys(d).forEach(function (k) { if (adaNilai_(d[k])) v[k] = { v: d[k].v }; });
  return v;
}

/** Tambah banyak baris dengan satu setValues. Panggil dalam kunci sahaja. */
function tambahBanyak_(sh, header, list) {
  if (!list.length) return;
  ensureSpareRows_(sh);
  var last = sh.getLastRow(), kurang = last + list.length - sh.getMaxRows();
  if (kurang > 0) sh.insertRowsAfter(sh.getMaxRows(), kurang);
  sh.getRange(last + 1, 1, list.length, header.length).setValues(list.map(function (o) {
    return header.map(function (h) { return Object.prototype.hasOwnProperty.call(o, h) ? sanitizeForSheet(o[h]) : ''; });
  }));
}

/** Checklist terdahulu plant itu: tarikh terakhir <= tarikh ini (bukan dirinya). */
function terdahulu_(rows, plantCode, tarikh, kecuali) {
  var best = null;
  rows.forEach(function (r) {
    if (String(r.plant_code) !== String(plantCode) || String(r.checklist_id) === String(kecuali || '')) return;
    var d = dateStr_(r.tarikh);
    // Rekod sedia ada: hanya yang dibuat sebelum dirinya dikira jika tarikh sama
    if (d > tarikh || (kecuali && d === tarikh && String(r.checklist_id) > String(kecuali))) return;
    if (!best || d > dateStr_(best.tarikh) || (d === dateStr_(best.tarikh) && String(r.checklist_id) > String(best.checklist_id))) best = r;
  });
  return best;
}

function bolehBetul_(ss, user, r) {
  if (pentadbir_(user)) return true;
  if (!adaRole_(user, 'pic') || normEmail_(r.pic_email) !== normEmail_(user.email)) return false;
  var jam = Number(settings_(ss).jam_betulkan) || 48;
  return Date.now() - Date.parse(isoStr_(r.diterima_pada)) <= jam * 3600000;
}

function ringkasRekod_(r) {
  return {
    checklist_id: String(r.checklist_id), plant_code: String(r.plant_code), tarikh: dateStr_(r.tarikh), tahun: Number(r.tahun_iso), minggu: Number(r.minggu_iso),
    pic: teks_(r.pic_nama), status: String(r.status), versi: Number(r.versi), bil_flag: Number(r.bil_flag) || 0, bil_gambar: Number(r.bil_gambar) || 0
  };
}
function ringkasIsu_(i) {
  return {
    issue_id: String(i.issue_id), plant_code: String(i.plant_code), checklist_id: String(i.checklist_id), key: teks_(i.key), butiran: teks_(i.butiran),
    criticality: String(i.criticality), status: String(i.status), tindakan: teks_(i.tindakan), dibuka: isoStr_(i.created_at),
    selesai_pada: isoStr_(i.selesai_pada), selesai_oleh: namaSahaja_(i.selesai_oleh)
  };
}

// ---------------------------------------------------------------- baca

/** Minggu sejak tarikh_mula (maksimum `had` terakhir) dengan status Dihantar / Belum / Lewat. */
function mingguPlant_(plant, rekod, had) {
  var kini = mingguIso_(todayIso_());
  var mula = mingguIso_(dateStr_(plant.tarikh_mula) || todayIso_()).mula;
  var out = [];
  for (var d = kini.mula, n = 0; d >= mula && n < had; d = tambahHari_(d, -7), n++) {
    var w = mingguIso_(d);
    var ada = rekod.filter(function (r) { return Number(r.tahun_iso) === w.tahun && Number(r.minggu_iso) === w.minggu; });
    var siap = ada.filter(function (r) { return String(r.status) !== 'Memuat naik'; });
    var akhir = siap.pop() || ada.pop() || null;
    out.push({ tahun: w.tahun, minggu: w.minggu, mula: d, status: akhir ? (String(akhir.status) === 'Memuat naik' ? 'Memuat naik' : 'Dihantar') : d === kini.mula ? 'Belum' : 'Lewat', checklist_id: akhir ? String(akhir.checklist_id) : '' });
  }
  return out;
}

function getHome_(ss, user) {
  var adm = pentadbir_(user);
  var ck = barisHidup_(ss, 'Checklists');
  var isu = barisHidup_(ss, 'Issues').filter(function (i) { return String(i.status) !== 'Selesai'; });
  return {
    minggu: mingguIso_(todayIso_()),
    plants: barisHidup_(ss, 'Plants').filter(function (p) { return adm || String(p.status) === 'aktif'; }).map(function (p) {
      var sendiri = ck.filter(function (r) { return String(r.plant_code) === String(p.plant_code); });
      var akhir = terdahulu_(sendiri, p.plant_code, '9999-12-31');
      var o = plantUmum_(p);
      o.minggu = String(p.status) === 'aktif' ? mingguPlant_(p, sendiri, 8) : [];
      o.akhir = akhir ? ringkasRekod_(akhir) : null;
      o.isu_terbuka = isu.filter(function (i) { return String(i.plant_code) === String(p.plant_code); }).length;
      if (adm) o.tiada_emel = !senaraiEmel_(p.emel_alert).length;
      return o;
    })
  };
}

/** Semua yang app perlukan untuk isi borang tanpa line (TRD modul 6.1). */
function getOfflinePack_(ss) {
  var cfg = configTerkini_(readTable_(sheet_(ss, 'PlantConfig')).rows);
  var ck = barisHidup_(ss, 'Checklists');
  var ix = indeksData_(ss);
  var isu = barisHidup_(ss, 'Issues').filter(function (i) { return String(i.status) !== 'Selesai'; });
  return {
    pada: nowIso_(),
    plants: barisHidup_(ss, 'Plants').filter(function (p) { return String(p.status) === 'aktif' && cfg[p.plant_code]; }).map(function (p) {
      var sendiri = ck.filter(function (r) { return String(r.plant_code) === String(p.plant_code); })
        .sort(function (a, b) { var x = dateStr_(a.tarikh) + a.checklist_id, y = dateStr_(b.tarikh) + b.checklist_id; return x < y ? 1 : -1; });
      return {
        plant: plantUmum_(p), config_id: String(cfg[p.plant_code].config_id), config: jsonSel_(cfg[p.plant_code].config_json, null),
        lepas: sendiri.slice(0, 4).map(function (r) {
          return { checklist_id: String(r.checklist_id), tarikh: dateStr_(r.tarikh), data: nilaiSahaja_(dataVersi_(ix, r.checklist_id, r.versi)) };
        }),
        rekod: sendiri.slice(0, 12).map(ringkasRekod_),
        isu: isu.filter(function (i) { return String(i.plant_code) === String(p.plant_code); }).map(ringkasIsu_)
      };
    })
  };
}

function listChecklists_(ss, user, p) {
  var rows = barisHidup_(ss, 'Checklists');
  var plants = barisHidup_(ss, 'Plants');
  if (p.plant_code) { rows = rows.filter(function (r) { return String(r.plant_code) === String(p.plant_code); }); plants = plants.filter(function (x) { return String(x.plant_code) === String(p.plant_code); }); }
  var semua = rows;
  if (tarikhSah_(p.dari)) rows = rows.filter(function (r) { return dateStr_(r.tarikh) >= p.dari; });
  if (tarikhSah_(p.hingga)) rows = rows.filter(function (r) { return dateStr_(r.tarikh) <= p.hingga; });
  var terlepas = [];
  plants.filter(function (x) { return String(x.status) === 'aktif'; }).forEach(function (x) {
    mingguPlant_(x, semua.filter(function (r) { return String(r.plant_code) === String(x.plant_code); }), 53).forEach(function (w) {
      if (w.checklist_id) return;
      var ahad = tambahHari_(w.mula, 6);
      if ((tarikhSah_(p.dari) && ahad < p.dari) || (tarikhSah_(p.hingga) && w.mula > p.hingga)) return;
      terlepas.push({ plant_code: String(x.plant_code), tahun: w.tahun, minggu: w.minggu, mula: w.mula, status: w.status });
    });
  });
  var list = rows.map(ringkasRekod_).sort(function (a, b) { return a.tarikh + a.checklist_id < b.tarikh + b.checklist_id ? 1 : -1; });
  return { rekod: list.slice(0, 600), jumlah: list.length, terlepas: terlepas, plants: plants.map(plantUmum_) };
}

function getChecklist_(ss, user, p) {
  var r = rekod_(ss, p.checklist_id).r;
  var id = String(r.checklist_id);
  var ix = indeksData_(ss);
  var versi = versiRekod_(ix, id);
  var v = p.versi ? Number(p.versi) : Number(r.versi);
  if (!versi.some(function (x) { return Number(x.versi) === v; })) throw httpError_(404, 'Versi rekod tidak dijumpai');
  var out = ringkasRekod_(r);
  out.plant = plantUmum_(cari_(readTable_(sheet_(ss, 'Plants')).rows, 'plant_code', r.plant_code) || { plant_code: r.plant_code });
  out.config_id = String(r.config_id);
  out.config = config_(ss, r.config_id);
  out.saksi = teks_(r.saksi);
  out.diisi_pada = isoStr_(r.diisi_pada);
  out.diterima_pada = isoStr_(r.diterima_pada);
  out.papar_versi = v;
  out.data = dataVersi_(ix, id, v);
  out.versi_list = versi.map(function (x) { return { versi: Number(x.versi), sebab: teks_(x.sebab), pada: isoStr_(x.disimpan_pada), oleh: namaSahaja_(x.disimpan_oleh) }; });
  out.tanda = readTable_(sheet_(ss, 'Flags')).rows.filter(function (f) { return String(f.checklist_id) === id && Number(f.versi) === v; })
    .map(function (f) { return { key: teks_(f.key), label: teks_(f.label), kod: String(f.kod), nilai: teks_(f.nilai), had: teks_(f.had), catatan: teks_(f.catatan) }; });
  out.foto = fotoRekod_(ss, id);
  out.isu = isuRekod_(ss, id);
  out.milik = normEmail_(r.pic_email) === normEmail_(user.email);
  out.boleh_betul = bolehBetul_(ss, user, r) && String(r.status) !== 'Memuat naik';
  var l = terdahulu_(barisHidup_(ss, 'Checklists'), r.plant_code, dateStr_(r.tarikh), id);
  out.lepas = l ? { checklist_id: String(l.checklist_id), tarikh: dateStr_(l.tarikh), data: nilaiSahaja_(dataVersi_(ix, l.checklist_id, l.versi)) } : null;
  return out;
}

function fotoUmum_(f) {
  return { photo_id: String(f.photo_id), jenis: String(f.jenis), slot: teks_(f.slot), issue_id: teks_(f.issue_id), kapsyen: teks_(f.kapsyen) };
}
function fotoRekod_(ss, id) {
  return barisHidup_(ss, 'Photos').filter(function (f) { return String(f.checklist_id) === String(id); }).map(fotoUmum_);
}

/** Isu seperti ketika checklist itu dibuat (IssueLog), supaya PDF lama tak berubah. */
function isuRekod_(ss, id) {
  var semua = {};
  readTable_(sheet_(ss, 'Issues')).rows.forEach(function (i) { semua[i.issue_id] = i; });
  return readTable_(sheet_(ss, 'IssueLog')).rows.filter(function (l) { return String(l.checklist_id) === String(id) && semua[l.issue_id]; }).map(function (l) {
    var i = semua[l.issue_id];
    return { issue_id: String(l.issue_id), butiran: teks_(i.butiran), criticality: String(i.criticality), key: teks_(i.key), status: String(l.status), catatan: teks_(l.catatan),
      jenis: String(i.checklist_id) === String(id) ? 'New' : 'Existing' };
  });
}

function listIssues_(ss, p) {
  var foto = barisHidup_(ss, 'Photos').filter(function (f) { return String(f.jenis) === 'isu'; });
  var log = readTable_(sheet_(ss, 'IssueLog')).rows;
  var rows = barisHidup_(ss, 'Issues').filter(function (i) {
    return (!p.plant_code || String(i.plant_code) === String(p.plant_code)) && (!p.terbuka || String(i.status) !== 'Selesai');
  });
  return {
    isu: rows.map(function (i) {
      var o = ringkasIsu_(i);
      o.foto = foto.filter(function (f) { return String(f.issue_id) === o.issue_id; }).map(fotoUmum_);
      o.log = log.filter(function (l) { return String(l.issue_id) === o.issue_id; }).map(function (l) {
        return { ts: isoStr_(l.ts), checklist_id: teks_(l.checklist_id), status: String(l.status), catatan: teks_(l.catatan), oleh: namaSahaja_(l.oleh) };
      });
      return o;
    }).sort(function (a, b) { return a.dibuka < b.dibuka ? 1 : -1; }),
    plants: barisHidup_(ss, 'Plants').map(plantUmum_)
  };
}

function getTrend_(ss, p) {
  var pl = plant_(ss, p.plant_code);
  var cfg = configTerkini_(readTable_(sheet_(ss, 'PlantConfig')).rows)[pl.plant_code];
  var rows = barisHidup_(ss, 'Checklists').filter(function (r) {
    var d = dateStr_(r.tarikh);
    return String(r.plant_code) === String(pl.plant_code) && (!tarikhSah_(p.dari) || d >= p.dari) && (!tarikhSah_(p.hingga) || d <= p.hingga);
  }).sort(function (a, b) { return dateStr_(a.tarikh) + a.checklist_id < dateStr_(b.tarikh) + b.checklist_id ? -1 : 1; });
  return {
    plant: plantUmum_(pl), config: cfg ? jsonSel_(cfg.config_json, null) : null,
    titik: rows.slice(-110).map(function (r) { return { checklist_id: String(r.checklist_id), tarikh: dateStr_(r.tarikh), minggu: Number(r.minggu_iso), nilai: jsonSel_(r.bacaan_json, {}) }; })
  };
}

function getFile_(ss, p) {
  var f = cari_(barisHidup_(ss, 'Photos'), 'photo_id', p.photo_id);
  if (!f) throw httpError_(404, 'Gambar tidak dijumpai');
  var file = DriveApp.getFileById(String(f.file_id));
  return { mime: 'image/jpeg', nama: file.getName(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
}

/** Data mentah satu plant untuk Excel; browser kembangkan kepada satu baris setiap bacaan. */
function exportReadings_(ss, user, p) {
  var pl = plant_(ss, p.plant_code);
  if (!tarikhSah_(p.dari) || !tarikhSah_(p.hingga) || p.dari > p.hingga) throw httpError_(400, 'Tarikh dari dan hingga tak sah');
  if ((Date.parse(p.hingga) - Date.parse(p.dari)) / 86400000 > 366) throw httpError_(400, 'Maksimum 12 bulan setiap eksport');
  var configs = {};
  var rows = barisHidup_(ss, 'Checklists').filter(function (r) {
    var d = dateStr_(r.tarikh);
    return String(r.plant_code) === String(pl.plant_code) && d >= p.dari && d <= p.hingga;
  }).sort(function (a, b) { return dateStr_(a.tarikh) < dateStr_(b.tarikh) ? -1 : 1; });
  var data = dataBanyak_(indeksData_(ss), rows.map(function (r) { return r.checklist_id + '-v' + r.versi; }));
  var rekod = rows.map(function (r) {
    if (!configs[r.config_id]) configs[r.config_id] = config_(ss, r.config_id);
    var o = ringkasRekod_(r);
    o.config_id = String(r.config_id);
    o.data = data[r.checklist_id + '-v' + r.versi] || {};
    return o;
  });
  audit_(user.email, 'EKSPORT', pl.plant_code, p.dari + ' hingga ' + p.hingga + ' (' + rekod.length + ')');
  return { plant: plantUmum_(pl), configs: configs, rekod: rekod };
}

// ---------------------------------------------------------------- hantar checklist

/** Buang medan kosong dan sifat asing; { v, c, x } sahaja disimpan. */
function kemasData_(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw httpError_(400, 'Data checklist tak sah');
  var o = {};
  Object.keys(data).forEach(function (k) {
    var d = data[k], n = {};
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw httpError_(400, 'Data checklist tak sah: ' + String(k).slice(0, 60));
    if (d.v !== undefined && d.v !== null && d.v !== '') n.v = d.v;
    if (d.c !== undefined && String(d.c).trim()) n.c = typeof d.c === 'string' ? d.c.trim() : d.c;
    if (d.x) n.x = d.x;
    if (Object.keys(n).length) o[k] = n;
  });
  return o;
}

/** Semakan penuh di server. 400 = data tak sah; 422 = belum lengkap / catatan baharu diperlukan. */
function semakServer_(cfg, data, lepas) {
  var kat = buatKatalog_(cfg);
  var h = semakBorang_(cfg, kat, data, lepas);
  var nama = {};
  kat.forEach(function (f) { nama[f.key] = labelPenuh_(f); });
  function senarai(keys) { return keys.slice(0, 5).map(function (k) { return nama[k]; }).join('; ') + (keys.length > 5 ? ' dan ' + (keys.length - 5) + ' lagi' : ''); }
  if (h.ralat.length) throw httpError_(400, h.ralat[0].label + ': ' + h.ralat[0].mesej);
  if (h.kosong.length) throw httpError_(422, h.kosong.length + ' medan belum diisi: ' + senarai(h.kosong));
  if (h.tiada_catatan.length) throw httpError_(422, h.tiada_catatan.length + ' perkara perlukan catatan: ' + senarai(h.tiada_catatan));
  h.bacaan = bacaanNombor_(kat, data);
  return h;
}

function simpanVersi_(ss, rec, versi, data, sebab, tanda, user) {
  var json = JSON.stringify(data);
  if (json.length > DATA_MAX) throw httpError_(413, 'Data checklist terlalu besar. Pendekkan catatan.');
  var id = String(rec.checklist_id);
  var sh = sheet_(ss, 'ChecklistData');
  appendObj_(sh, kepala_(sh), { data_id: id + '-v' + versi, checklist_id: id, versi: versi, data_json: json, sebab: sebab, disimpan_pada: nowIso_(), disimpan_oleh: pelaku_(user) });
  var fs = sheet_(ss, 'Flags');
  tambahBanyak_(fs, kepala_(fs), tanda.map(function (t, i) {
    return { flag_id: id + '-v' + versi + '-' + (i + 1), checklist_id: id, versi: versi, plant_code: rec.plant_code, tarikh: dateStr_(rec.tarikh),
      key: t.key, label: t.label, kod: t.kod, nilai: t.nilai, had: t.had, catatan: t.catatan };
  }));
}
function kepala_(sh) { return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String); }

function lepasUntuk_(ss, rows, plantCode, tarikh, kecuali) {
  var l = terdahulu_(rows, plantCode, tarikh, kecuali);
  return l ? dataVersi_(indeksData_(ss), l.checklist_id, l.versi) : null;
}

function submitChecklist_(ss, user, p) {
  var req = String(p.client_req_id || '');
  if (!REQ_RE.test(req)) throw httpError_(400, 'client_req_id tak sah');
  var sh = sheet_(ss, 'Checklists');
  var t = readTable_(sh);
  var ada = cari_(t.rows, 'client_req_id', req);
  if (ada) {
    // Diulang selepas sambungan putus: pulangkan rekod yang sama, jangan cipta lagi
    if (normEmail_(ada.pic_email) !== normEmail_(user.email)) throw httpError_(403, 'Rekod ini milik staf lain');
    if (isDeleted_(ada)) throw httpError_(410, 'Rekod ini telah dipadam oleh Admin');
    if (String(ada.status) === 'Memuat naik') simpanIsu_(ss, ada, semakIsuBaru_(config_(ss, ada.config_id), p.isu_baharu), semakLogIsu_(p.isu_log), user);
    return hasilSubmit_(ss, ada, true);
  }
  var pl = plant_(ss, p.plant_code);
  if (String(pl.status) !== 'aktif') throw httpError_(409, 'Plant ini tidak aktif');
  if (!tarikhSah_(p.tarikh)) throw httpError_(400, 'Tarikh tak sah');
  if (p.tarikh > todayIso_()) throw httpError_(400, 'Tarikh tak boleh masa depan');
  var cfg = config_(ss, p.config_id, pl.plant_code);
  var data = kemasData_(p.data);
  var hidup = t.rows.filter(function (r) { return !isDeleted_(r); });
  var h = semakServer_(cfg, data, lepasUntuk_(ss, hidup, pl.plant_code, p.tarikh, ''));
  var saksi = ambilTeks_(p.saksi, 'Witnessed By', 100, false);
  var isuBaru = semakIsuBaru_(cfg, p.isu_baharu);
  var logIsu = semakLogIsu_(p.isu_log);

  var w = mingguIso_(p.tarikh);
  var rec = gabung_({
    checklist_id: nextId_(ss, 'CHK-' + pl.plant_code, 5), client_req_id: req, plant_code: String(pl.plant_code), config_id: String(p.config_id), tarikh: p.tarikh,
    tahun_iso: w.tahun, minggu_iso: w.minggu, pic_email: normEmail_(user.email), pic_nama: ambilTeks_(user.nama, 'Nama PIC', 120, false) || 'Staf', saksi: saksi,
    status: 'Memuat naik', versi: 1, bacaan_json: JSON.stringify(h.bacaan), bil_flag: h.tanda.length, bil_gambar: 0, alert_pada: '',
    diisi_pada: masaPeranti_(p.diisi_pada), diterima_pada: nowIso_()
  }, auditBaru_(user));
  // Data dahulu, kemudian baris ringkas: jika terputus di tengah, tiada rekod separuh siap dalam senarai.
  // Isu selepas itu; bila app hantar semula, simpanIsu_ sambung yang belum ada sahaja.
  simpanVersi_(ss, rec, 1, data, '', h.tanda, user);
  appendObj_(sh, t.header, rec);
  simpanIsu_(ss, rec, isuBaru, logIsu, user);
  audit_(user.email, 'SUBMIT', rec.checklist_id, { tanda: h.tanda.length, isu: isuBaru.length });
  return hasilSubmit_(ss, rec, false, hidup);
}

function masaPeranti_(v) {
  var ms = Date.parse(String(v || ''));
  return isFinite(ms) ? Utilities.formatDate(new Date(ms), VP_TZ, "yyyy-MM-dd'T'HH:mm:ssXXX") : nowIso_();
}

function hasilSubmit_(ss, rec, ulang, hidup) {
  var isu = {};
  barisHidup_(ss, 'Issues').forEach(function (i) { if (String(i.checklist_id) === String(rec.checklist_id)) isu[i.client_req_id] = String(i.issue_id); });
  var pendua = (hidup || []).filter(function (r) {
    return String(r.plant_code) === String(rec.plant_code) && Number(r.tahun_iso) === Number(rec.tahun_iso) && Number(r.minggu_iso) === Number(rec.minggu_iso);
  }).map(ringkasRekod_);
  return { checklist_id: String(rec.checklist_id), status: String(rec.status), isu: isu, ulang: ulang, pendua: pendua };
}

function semakIsuBaru_(cfg, list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 20) throw httpError_(400, 'Senarai isu tak sah (maksimum 20)');
  var kenal = {}, seen = {};
  buatKatalog_(cfg).forEach(function (f) { kenal['_' + f.key] = true; });
  return list.map(function (i) {
    if (!i || !REQ_RE.test(String(i.client_req_id || '')) || seen[i.client_req_id]) throw httpError_(400, 'ID isu tak sah');
    seen[i.client_req_id] = true;
    if (CRITICALITY.indexOf(i.criticality) < 0) throw httpError_(400, 'Criticality isu wajib dipilih');
    if (i.key && !kenal['_' + i.key]) throw httpError_(400, 'Medan berkaitan isu tak sah');
    return { client_req_id: String(i.client_req_id), butiran: ambilTeks_(i.butiran, 'Butiran isu', 1000, true), criticality: i.criticality, key: i.key ? String(i.key) : '' };
  });
}
function semakLogIsu_(list) {
  var o = {};
  if (list === undefined || list === null) return o;
  if (!Array.isArray(list) || list.length > 200) throw httpError_(400, 'Log isu tak sah');
  list.forEach(function (l) { if (l && l.issue_id) o['_' + l.issue_id] = ambilTeks_(l.catatan, 'Catatan isu', 500, false); });
  return o;
}

/**
 * Isu baharu + satu log untuk setiap isu yang masih terbuka ketika checklist ini dibuat.
 * Isu yang dibuka oleh checklist bertarikh lebih lewat tak dikira. Selamat dipanggil semula.
 */
function simpanIsu_(ss, rec, baru, logIsu, user) {
  var sh = sheet_(ss, 'Issues'), lg = sheet_(ss, 'IssueLog');
  var t = readTable_(sh), id = String(rec.checklist_id), tarikh = dateStr_(rec.tarikh);
  var asal = {}, sudahLog = {}, sudahIsu = {}, log = [];
  readTable_(sheet_(ss, 'Checklists')).rows.forEach(function (r) { asal[r.checklist_id] = dateStr_(r.tarikh); });
  readTable_(lg).rows.forEach(function (l) { if (String(l.checklist_id) === id) sudahLog['_' + l.issue_id] = true; });
  function catat(issueId, status, catatan) {
    if (!sudahLog['_' + issueId]) log.push({ ts: nowIso_(), issue_id: String(issueId), checklist_id: id, status: status, catatan: catatan, oleh: pelaku_(user) });
  }
  t.rows.forEach(function (i) {
    if (String(i.checklist_id) === id) { sudahIsu['_' + i.client_req_id] = true; if (!isDeleted_(i)) catat(i.issue_id, 'Terbuka', ''); return; }
    if (isDeleted_(i) || String(i.plant_code) !== String(rec.plant_code) || String(i.status) === 'Selesai' || (asal[i.checklist_id] || '') > tarikh) return;
    catat(i.issue_id, String(i.status), logIsu['_' + i.issue_id] || '');
  });
  baru.forEach(function (i) {
    if (sudahIsu['_' + i.client_req_id]) return;
    var isuId = nextId_(ss, 'ISU-' + rec.plant_code, 5);
    appendObj_(sh, t.header, gabung_({ issue_id: isuId, client_req_id: i.client_req_id, plant_code: String(rec.plant_code), checklist_id: id, key: i.key, butiran: i.butiran,
      criticality: i.criticality, status: 'Terbuka', tindakan: '', selesai_pada: '', selesai_oleh: '' }, auditBaru_(user)));
    catat(isuId, 'Terbuka', '');
  });
  tambahBanyak_(lg, kepala_(lg), log);
}

function addPhotos_(ss, user, p) {
  var r = rekod_(ss, p.checklist_id).r;
  if (String(r.status) === 'Memuat naik') { if (normEmail_(r.pic_email) !== normEmail_(user.email)) throw httpError_(403, 'Rekod ini milik staf lain'); }
  else if (String(r.status) !== 'Dibetulkan') throw httpError_(409, 'Rekod ini sudah dikunci. Guna Betulkan.');
  else if (!bolehBetul_(ss, user, r)) throw httpError_(403, 'Anda tak boleh tambah gambar pada rekod ini');
  if (!REQ_RE.test(String(p.batch_id || ''))) throw httpError_(400, 'batch_id tak sah');
  if (!Array.isArray(p.foto) || !p.foto.length || p.foto.length > FOTO_BATCH_MAX) throw httpError_(400, 'Hantar 1 hingga ' + FOTO_BATCH_MAX + ' gambar sekali');

  var slot = slotFoto_(config_(ss, r.config_id));
  var sh = sheet_(ss, 'Photos');
  var t = readTable_(sh);
  var sedia = t.rows.filter(function (f) { return String(f.checklist_id) === String(r.checklist_id) && !isDeleted_(f); });
  var isu = {};
  barisHidup_(ss, 'Issues').forEach(function (i) { if (String(i.plant_code) === String(r.plant_code)) isu['_' + i.issue_id] = true; });

  // Semak semua dahulu, kemudian simpan. Gambar yang sudah sampai dilangkau (kumpulan diulang).
  var baru = p.foto.filter(function (f) { return !f || !cari_(sedia, 'client_photo_id', f.client_photo_id); }).map(function (f, i) {
    var label = 'Gambar ' + (i + 1);
    if (!f || !REQ_RE.test(String(f.client_photo_id || ''))) throw httpError_(400, label + ': ID tak sah');
    if (JENIS_FOTO.indexOf(f.jenis) < 0) throw httpError_(400, label + ': jenis tak sah');
    if (f.jenis === 'wajib' && !slot.some(function (w) { return w.id === f.slot; })) throw httpError_(400, label + ': perkara gambar tak sah');
    if (f.jenis === 'isu' && !isu['_' + f.issue_id]) throw httpError_(400, label + ': isu tak dijumpai');
    return { client_photo_id: String(f.client_photo_id), jenis: f.jenis, slot: f.jenis === 'wajib' ? f.slot : '', issue_id: f.jenis === 'isu' ? String(f.issue_id) : '',
      kapsyen: ambilTeks_(f.kapsyen, 'Kapsyen', 200, false), bytes: bacaFoto_(f.data, label) };
  });
  baru.forEach(function (f, i) {
    var sama = sedia.concat(baru.slice(0, i)).filter(function (x) { return String(x.jenis) === f.jenis && teks_(x.slot) === f.slot && teks_(x.issue_id) === f.issue_id; }).length;
    var had = f.jenis === 'tambahan' ? FOTO_TAMBAHAN_MAX : f.jenis === 'isu' ? FOTO_ISU_MAX : FOTO_SLOT_MAX;
    if (sama >= had) throw httpError_(400, 'Had gambar ' + f.jenis + ' ialah ' + had);
  });
  baru.forEach(function (f, i) {
    var pid = nextId_(ss, 'FOTO', 6);
    var nama = r.checklist_id + '_' + f.jenis + '_' + (f.slot || f.issue_id || (sedia.length + i + 1)) + '_' + pid.slice(-6) + '.jpg';
    appendObj_(sh, t.header, gabung_({ photo_id: pid, client_photo_id: f.client_photo_id, batch_id: String(p.batch_id), checklist_id: String(r.checklist_id), jenis: f.jenis, slot: f.slot,
      issue_id: f.issue_id, kapsyen: f.kapsyen, file_id: simpanFoto_(f.bytes, r, nama) }, auditBaru_(user)));
  });
  return { diterima: p.foto.map(function (f) { return String(f.client_photo_id); }) };
}

/** Tutup penghantaran: semua gambar wajib mesti ada. Alert dihantar SEKALI walaupun dipanggil semula. */
function finishChecklist_(ss, user, p) {
  var kerja = dikunci_(function () {
    var x = rekod_(ss, p.checklist_id), r = x.r;
    if (normEmail_(r.pic_email) !== normEmail_(user.email) && !(String(r.status) === 'Dibetulkan' && pentadbir_(user))) throw httpError_(403, 'Rekod ini milik staf lain');
    var foto = barisHidup_(ss, 'Photos').filter(function (f) { return String(f.checklist_id) === String(r.checklist_id); });
    // Ikut data versi 1: pembetulan tak boleh tiba-tiba menuntut gambar yang tak diperlukan semasa submit
    fotoPerlu_(config_(ss, r.config_id), dataVersi_(indeksData_(ss), r.checklist_id, 1)).forEach(function (w) {
      var n = foto.filter(function (f) { return String(f.jenis) === 'wajib' && teks_(f.slot) === w.id; }).length;
      if (n < w.min) throw httpError_(422, 'Gambar wajib belum lengkap: ' + w.label);
    });
    (Array.isArray(p.foto_ids) ? p.foto_ids : []).forEach(function (id) {
      if (!cari_(foto, 'client_photo_id', id)) throw httpError_(503, 'Sebahagian gambar belum sampai. Sistem akan cuba lagi.');
    });
    var ubah = { bil_gambar: foto.length };
    if (String(r.status) === 'Memuat naik') ubah.status = 'Dihantar';
    var alert = null;
    if (!isoStr_(r.alert_pada)) {
      var tanda = readTable_(sheet_(ss, 'Flags')).rows.filter(function (f) {
        return String(f.checklist_id) === String(r.checklist_id) && Number(f.versi) === Number(r.versi) && ['BERUBAH', 'TAK_DIAMBIL'].indexOf(String(f.kod)) < 0;
      }).map(function (f) { return { label: teks_(f.label), nilai: teks_(f.nilai), had: teks_(f.had), catatan: teks_(f.catatan) }; });
      var isu = barisHidup_(ss, 'Issues').filter(function (i) { return String(i.checklist_id) === String(r.checklist_id) && String(i.criticality) === 'High'; }).map(ringkasIsu_);
      if (tanda.length || isu.length) { alert = { tanda: tanda, isu: isu }; ubah.alert_pada = nowIso_(); }
    }
    updateRowObj_(sheet_(ss, 'Checklists'), x.header, r._row, auditUbah_(user, ubah));
    return { x: x, r: r, alert: alert, status: ubah.status || String(r.status) };
  });
  var emel = false;
  if (kerja.alert) {
    emel = emelAlert_(settings_(ss), plant_(ss, kerja.r.plant_code), kerja.r, kerja.alert.tanda, kerja.alert.isu);
    audit_('system', emel ? 'ALERT' : 'ALERT_GAGAL', kerja.r.checklist_id, { tanda: kerja.alert.tanda.length, isu: kerja.alert.isu.length });
  }
  return { checklist_id: String(kerja.r.checklist_id), status: kerja.status, alert: emel };
}

function correctChecklist_(ss, user, p) {
  var x = rekod_(ss, p.checklist_id), r = x.r;
  if (String(r.status) === 'Memuat naik') throw httpError_(409, 'Rekod ini belum habis dihantar');
  if (!bolehBetul_(ss, user, r)) throw httpError_(403, 'PIC hanya boleh betulkan rekod sendiri dalam ' + settings_(ss).jam_betulkan + ' jam. Minta Admin Checklist.');
  var sebab = ambilTeks_(p.sebab, 'Sebab pembetulan', 300, true);
  if (Number(p.versi) !== Number(r.versi)) throw httpError_(409, 'Rekod ini telah diubah oleh orang lain. Muat semula dan cuba lagi.');
  var data = kemasData_(p.data);
  var h = semakServer_(config_(ss, r.config_id), data, lepasUntuk_(ss, barisHidup_(ss, 'Checklists'), r.plant_code, dateStr_(r.tarikh), r.checklist_id));
  var saksi = p.saksi === undefined ? teks_(r.saksi) : ambilTeks_(p.saksi, 'Witnessed By', 100, false);
  var v = Number(r.versi) + 1;
  simpanVersi_(ss, r, v, data, sebab, h.tanda, user);
  updateRowObj_(sheet_(ss, 'Checklists'), x.header, r._row, auditUbah_(user, { status: 'Dibetulkan', versi: v, saksi: saksi, bacaan_json: JSON.stringify(h.bacaan), bil_flag: h.tanda.length }));
  audit_(user.email, 'BETULKAN', r.checklist_id, { versi: v, sebab: sebab });
  return { checklist_id: String(r.checklist_id), versi: v };
}

function deleteChecklist_(ss, user, p) {
  var x = rekod_(ss, p.checklist_id), r = x.r;
  var sebab = ambilTeks_(p.sebab, 'Sebab padam', 300, true);
  var f = { deleted: true, deleted_reason: sebab };
  updateRowObj_(sheet_(ss, 'Checklists'), x.header, r._row, auditUbah_(user, gabung_({}, f)));
  // Isu dan gambar yang dibuka oleh rekod ini ikut dipadam lembut
  ['Photos', 'Issues'].forEach(function (tab) {
    var sh = sheet_(ss, tab), t = readTable_(sh);
    t.rows.forEach(function (y) {
      if (String(y.checklist_id) === String(r.checklist_id) && !isDeleted_(y)) updateRowObj_(sh, t.header, y._row, auditUbah_(user, gabung_({}, f)));
    });
  });
  audit_(user.email, 'PADAM', r.checklist_id, sebab);
  return { checklist_id: String(r.checklist_id) };
}

function updateIssue_(ss, user, p) {
  var sh = sheet_(ss, 'Issues'), t = readTable_(sh);
  var i = cari_(t.rows.filter(function (x) { return !isDeleted_(x); }), 'issue_id', p.issue_id);
  if (!i) throw httpError_(404, 'Isu tidak dijumpai');
  if (STATUS_ISU.indexOf(p.status) < 0) throw httpError_(400, 'Status isu tak sah');
  var c = ambilTeks_(p.catatan, 'Catatan tindakan', 1000, p.status === 'Selesai');
  var f = { status: p.status };
  if (c) f.tindakan = c;
  if (p.criticality !== undefined) {
    if (CRITICALITY.indexOf(p.criticality) < 0) throw httpError_(400, 'Criticality tak sah');
    f.criticality = p.criticality;
  }
  if (p.status === 'Selesai') { f.selesai_pada = nowIso_(); f.selesai_oleh = pelaku_(user); }
  else { f.selesai_pada = ''; f.selesai_oleh = ''; }
  updateRowObj_(sh, t.header, i._row, auditUbah_(user, f));
  var lg = sheet_(ss, 'IssueLog');
  appendObj_(lg, kepala_(lg), { ts: nowIso_(), issue_id: i.issue_id, checklist_id: '', status: p.status, catatan: c, oleh: pelaku_(user) });
  audit_(user.email, 'ISU', i.issue_id, { status: p.status });
  return { issue_id: String(i.issue_id), status: p.status };
}

// ---------------------------------------------------------------- plant, config, settings

function getPlantConfig_(ss, p) {
  var pl = plant_(ss, p.plant_code);
  var rows = readTable_(sheet_(ss, 'PlantConfig')).rows.filter(function (r) { return String(r.plant_code) === String(pl.plant_code); });
  var kini = configTerkini_(rows)[pl.plant_code];
  var o = plantUmum_(pl);
  o.emel_alert = teks_(pl.emel_alert);
  return { plant: o, config_id: kini ? String(kini.config_id) : '', config: kini ? jsonSel_(kini.config_json, null) : null,
    versi_list: rows.map(function (r) { return { config_id: String(r.config_id), versi: Number(r.versi), pada: isoStr_(r.dibuat_pada), oleh: namaSahaja_(r.dibuat_oleh) }; }) };
}

/** Config yang disimpan tanpa plant_code / nama / kapasiti: maklumat itu milik tab Plants. */
function validateConfig_(cfg) {
  var e = semakConfig_(cfg);
  if (e.length) throw httpError_(400, 'Config tak sah: ' + e.slice(0, 4).join('; ') + (e.length > 4 ? ' (dan ' + (e.length - 4) + ' lagi)' : ''));
  var o = {};
  ['switchgear', 'charger', 'am', 'station', 'laluan_kabel', 'fap', 'had', 'foto_wajib'].forEach(function (k) { if (cfg[k] !== undefined) o[k] = cfg[k]; });
  if (JSON.stringify(o).length > CONFIG_MAX) throw httpError_(413, 'Config terlalu besar');
  return o;
}

function savePlant_(ss, user, p) {
  var code = String(p.plant_code || '').trim();
  if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(code)) throw httpError_(400, 'Kod plant: 2 hingga 20 huruf besar, nombor atau sengkang');
  if (STATUS_PLANT.indexOf(p.status) < 0) throw httpError_(400, 'Status plant tak sah');
  var emel = String(p.emel_alert || '').split(/[,;\s]+/).filter(String);
  emel.forEach(function (e) { if (!normEmail_(e)) throw httpError_(400, 'Emel alert tak sah: ' + e.slice(0, 80)); });
  if (!tarikhSah_(p.tarikh_mula)) throw httpError_(400, 'Tarikh mula tak sah');
  var sh = sheet_(ss, 'Plants'), t = readTable_(sh);
  var ada = cari_(t.rows, 'plant_code', code);
  if (p.baharu && ada) throw httpError_(409, 'Kod plant ini sudah digunakan');
  if (!p.baharu && !ada) throw httpError_(404, 'Plant tidak dijumpai');
  if (p.status === 'aktif') {
    var c = configTerkini_(readTable_(sheet_(ss, 'PlantConfig')).rows)[code];
    if (!c) throw httpError_(409, 'Plant perlu config sebelum diaktifkan');
    semakLabelFoto_(jsonSel_(c.config_json, {}));
  }
  var f = { nama: ambilTeks_(p.nama, 'Nama plant', 100, true), kapasiti: ambilTeks_(p.kapasiti, 'Kapasiti', 40, false), status: p.status, emel_alert: senaraiEmel_(p.emel_alert).join(', '), tarikh_mula: p.tarikh_mula };
  if (ada) updateRowObj_(sh, t.header, ada._row, auditUbah_(user, f));
  else appendObj_(sh, t.header, gabung_(gabung_({ plant_code: code }, f), auditBaru_(user)));
  audit_(user.email, ada ? 'PLANT_UBAH' : 'PLANT_BAHARU', code, { status: p.status });
  return { plant_code: code };
}

function semakLabelFoto_(cfg) {
  var k = fotoBelumDitetap_(cfg);
  if (k.length) throw httpError_(409, 'Tetapkan label gambar wajib dahulu: ' + k.map(function (w) { return w.id; }).join(', '));
}

function savePlantConfig_(ss, user, p) {
  var pl = plant_(ss, p.plant_code);
  var cfg = validateConfig_(p.config);
  if (String(pl.status) === 'aktif') semakLabelFoto_(cfg);
  var sh = sheet_(ss, 'PlantConfig'), t = readTable_(sh);
  var kini = configTerkini_(t.rows)[pl.plant_code];
  if (kini && p.versi !== undefined && Number(p.versi) !== Number(kini.versi)) throw httpError_(409, 'Config telah diubah oleh orang lain. Muat semula dan cuba lagi.');
  var json = JSON.stringify(cfg);
  if (kini && teks_(kini.config_json) === json) return { config_id: String(kini.config_id), versi: Number(kini.versi), sama: true };
  var v = kini ? Number(kini.versi) + 1 : 1;
  var id = pl.plant_code + '-v' + v;
  appendObj_(sh, t.header, { config_id: id, plant_code: String(pl.plant_code), versi: v, config_json: json, dibuat_pada: nowIso_(), dibuat_oleh: pelaku_(user) });
  audit_(user.email, 'CONFIG', id, '');
  return { config_id: id, versi: v };
}

function getSettings_(ss) {
  var s = settings_(ss), o = {};
  SETTINGS_SEED.forEach(function (x) { o[x[0]] = s[x[0]]; });
  return o;
}

function saveSettings_(ss, user, p) {
  var f = {};
  if (p.emel_peringatan !== undefined) {
    String(p.emel_peringatan).split(/[,;\s]+/).filter(String).forEach(function (e) { if (!normEmail_(e)) throw httpError_(400, 'Emel tak sah: ' + e.slice(0, 80)); });
    f.emel_peringatan = senaraiEmel_(p.emel_peringatan).join(', ');
  }
  if (p.portal_url !== undefined) {
    f.portal_url = String(p.portal_url).trim();
    if (f.portal_url && !/^https:\/\/[A-Za-z0-9.-]+\/?$/.test(f.portal_url)) throw httpError_(400, 'Alamat portal mesti https://...');
  }
  if (p.hari_peringatan !== undefined) { if (!bulat_(Number(p.hari_peringatan), 1, 7)) throw httpError_(400, 'Hari peringatan mesti 1 hingga 7'); f.hari_peringatan = String(p.hari_peringatan); }
  if (p.jam_betulkan !== undefined) { if (!bulat_(Number(p.jam_betulkan), 1, 720)) throw httpError_(400, 'Tempoh pembetulan mesti 1 hingga 720 jam'); f.jam_betulkan = String(p.jam_betulkan); }
  var sh = sheet_(ss, 'Settings'), t = readTable_(sh);
  Object.keys(f).forEach(function (k) {
    var r = cari_(t.rows, 'key', k);
    if (r) updateObj_(sh, t.header, r._row, { value: f[k] });
    else appendObj_(sh, t.header, { key: k, value: f[k], nota: '' });
  });
  audit_(user.email, 'SETTINGS', Object.keys(f).join(','), '');
  return getSettings_(ss);
}
