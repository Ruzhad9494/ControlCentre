/**
 * Access.gs - web app projek `access` (TRD 5.1, 5.2; BSD 3.1, 4.2; IPD 1.5, 1.10, 1.11).
 *
 * Dipanggil HANYA oleh Cloudflare Pages Functions dengan tandatangan HMAC (ACCESS_SECRET).
 * - Action system (getAccess, logLoginEvent): user.system === true, dari /auth/* sahaja.
 * - Action admin (S-04, S-05, S-06): role dikira semula dari Sheet, bukan dipercayai dari gateway.
 *
 * UserAccess format MATRIKS (keputusan pemilik 11/12/2026): satu baris = satu staf, satu lajur = satu modul
 * (`portal` = role Portal '*'). Sel = role dipisah koma. Lajur `skop` = "gwr=OMP,PSS; hr=PSS". Kod faham format
 * lama (satu baris setiap modul) sehingga setupSystem menukarnya, supaya tiada staf hilang akses semasa kemas kini.
 *
 * Role Portal `admin` (keputusan pemilik 09/12/2026, "Pilihan 3"): HR urus staf & akses tanpa jadi superadmin.
 *   Boleh: tambah staf, ubah maklumat staf, beri/tarik akses modul, reset akaun Google, lihat audit log.
 *   Tak boleh (protectedTarget_): ubah diri sendiri, ubah staf yang ada apa-apa role Portal (superadmin/admin/viewer),
 *   atau beri/tarik role Portal (baris module_id '*'). Role ni tak beri kuasa dalam modul lain (gateway tak hantar).
 */

var SYSTEM_ACTIONS = { getAccess: true, logLoginEvent: true, getPhoto: true, setPhoto: true };

var ACCESS_ACTION_ROLES = {
  listStaff:           ['superadmin', 'admin', 'hr_admin'],
  addStaff:            ['superadmin', 'admin'],
  updateStaff:         ['superadmin', 'admin', 'hr_admin'],   // hr_admin: status, tarikh_tamat, mfa_disahkan sahaja
  resetGoogleLink:     ['superadmin', 'admin'],
  revokeSessions:      ['superadmin', 'admin', 'hr_admin'],
  listAccess:          ['superadmin', 'admin'],
  setAccess:           ['superadmin', 'admin'],
  listLoginLog:        ['superadmin', 'admin'],
  listAccessChangeLog: ['superadmin', 'admin']
};

var LOGIN_RESULTS = ['ok', 'tiada_staf', 'tamat', 'sub_tak_padan', 'email_tak_sah', 'rate_limit'];
var STAFF_FIELDS_SUPERADMIN = ['email', 'jenis_emel', 'nama', 'department', 'designation', 'status', 'tarikh_mula', 'tarikh_tamat', 'mfa_disahkan'];
var STAFF_FIELDS_HR = ['status', 'tarikh_tamat', 'mfa_disahkan'];
var PORTAL_MODULE = { module_id: '*', nama: 'Portal (semua modul)', roles_sah: ['superadmin', 'admin', 'viewer'] };
var SETTINGS_PUBLIC = ['company_name', 'it_contact', 'privacy_notice_version'];

function doPost(e) {
  return handleRequest_(e, prop_('ACCESS_SECRET'), routeAccess_);
}

function doGet() {
  return jsonOut_({ ok: false, status: 405, error: 'Kaedah tidak dibenarkan' });
}

function routeAccess_(req) {
  if (SYSTEM_ACTIONS[req.action]) {
    if (!req.user || req.user.system !== true) throw httpError_(403, 'Tiada kebenaran');
    if (req.action === 'getPhoto') return getPhoto_(req.payload || {});
    if (req.action === 'setPhoto') return setPhoto_(req.payload || {});
    return req.action === 'getAccess' ? getAccess_(req.payload) : logLoginEvent_(req.payload);
  }
  var ss = openAccess_();
  var actor = actorFromSheet_(ss, req.user && req.user.email);
  authorize_(ACCESS_ACTION_ROLES, req.action, actor);
  var p = req.payload || {};
  switch (req.action) {
    case 'listStaff':           return listStaff_(ss, actor);
    case 'addStaff':            return addStaff_(ss, actor, p);
    case 'updateStaff':         return updateStaff_(ss, actor, p);
    case 'resetGoogleLink':     return resetGoogleLink_(ss, actor, p);
    case 'revokeSessions':      return revokeSessions_(ss, actor, p);
    case 'listAccess':          return listAccess_(ss, actor);
    case 'setAccess':           return setAccess_(ss, actor, p);
    case 'listLoginLog':        return listLog_(ss, 'LoginLog', p, 'email');
    case 'listAccessChangeLog': return listLog_(ss, 'AccessChangeLog', p, 'staff_email');
  }
  throw httpError_(400, 'Action tidak dikenali');
}

function openAccess_() {
  return SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
}

// ---------------------------------------------------------------- getAccess

/**
 * payload: { email, sub, purpose: 'login'|'refresh', ip_hash, user_agent }
 * Pulang { ok:false, reason } atau { ok:true, staff, status, token_version, roles, scope, modules, settings }.
 */
function getAccess_(p) {
  var login = p.purpose === 'login';
  var email = normEmail_(p.email);
  var ss = openAccess_();
  if (!email) {
    if (login) logLogin_(ss, '', 'email_tak_sah', p);
    return { ok: false, reason: 'email_tak_sah' };
  }

  var staffSh = sheet_(ss, 'Staff');
  var staffT = readTable_(staffSh);
  var st = findStaffByEmail_(staffT, email);
  if (!st) {
    if (login) logLogin_(ss, email, 'tiada_staf', p);
    return { ok: false, reason: 'tiada_staf' };
  }
  if (String(st.status) !== 'aktif') {
    if (login) logLogin_(ss, email, 'tamat', p);
    return { ok: false, reason: 'tamat' };
  }

  if (login) {
    var sub = String(p.sub || '');
    if (!sub || sub.length > 255) {
      logLogin_(ss, email, 'email_tak_sah', p);
      return { ok: false, reason: 'email_tak_sah' };
    }
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      // Baca semula dalam lock supaya dua login serentak tak ikat dua sub berbeza
      staffT = readTable_(staffSh);
      st = findStaffByEmail_(staffT, email);
      var bound = String(st.google_sub === null || st.google_sub === undefined ? '' : st.google_sub).trim();
      if (!bound) {
        writeText_(staffSh, staffT.header, st._row, 'google_sub', sub);
      } else if (bound !== sub) {
        logLogin_(ss, email, 'sub_tak_padan', p);
        return { ok: false, reason: 'sub_tak_padan' };
      }
      updateObj_(staffSh, staffT.header, st._row, { last_login_at: nowIso_() });
    } finally {
      lock.releaseLock();
    }
    logLogin_(ss, email, 'ok', p);
  }

  var acc = effectiveAccess_(ss, email);
  return {
    ok: true,
    staff: {
      staff_id: String(st.staff_id),
      email: email,
      nama: String(unsanitize_(st.nama)),
      department: String(st.department),
      designation: String(unsanitize_(st.designation)),
      jenis_emel: String(st.jenis_emel),
      // Gambar profil: versi = 8 aksara terakhir ID fail (tukar gambar = URL baru, cache pelayar tak basi)
      gambar_v: String(st.photo_file_id || '') ? String(st.photo_file_id).slice(-8) : ''
    },
    status: 'aktif',
    token_version: Number(st.token_version) || 1,
    roles: acc.roles,
    scope: acc.scope,
    modules: readModules_(ss),
    settings: readPublicSettings_(ss)
  };
}

function logLoginEvent_(p) {
  var hasil = String(p.hasil || '');
  if (['rate_limit', 'email_tak_sah'].indexOf(hasil) < 0) throw httpError_(400, 'hasil tak sah');
  logLogin_(openAccess_(), normEmail_(p.email), hasil, p);
  return true;
}

function logLogin_(ss, email, hasil, p) {
  if (LOGIN_RESULTS.indexOf(hasil) < 0) hasil = 'email_tak_sah';
  var sh = sheet_(ss, 'LoginLog');
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  appendObj_(sh, header, {
    ts: nowIso_(),
    email: email || '',
    hasil: hasil,
    ip_hash: /^[0-9a-f]{16,64}$/.test(String(p.ip_hash || '')) ? p.ip_hash : '',
    user_agent: String(p.user_agent || '').slice(0, 300)
  });
}

function findStaffByEmail_(t, email) {
  return t.rows.filter(function (r) { return !isDeleted_(r) && normEmail_(r.email) === email; })[0] || null;
}

function findStaffById_(t, staffId) {
  var id = String(staffId || '').trim();
  return t.rows.filter(function (r) { return !isDeleted_(r) && String(r.staff_id) === id; })[0] || null;
}

// ---------------------------------------------------------------- UserAccess (matriks)

/** Lajur bukan modul (fungsi, bukan var: susunan fail .gs dimuat tidak dijamin, AUDIT_FIELDS dalam Schema.gs). */
function uaNonModule_() { return ['email', 'nama', 'skop'].concat(AUDIT_FIELDS); }

/** Nama lajur bagi modul ('*' -> 'portal'). */
function uaCol_(mod) { return mod === '*' ? 'portal' : mod; }
function uaMod_(col) { return col === 'portal' ? '*' : col; }
function uaIsLegacy_(t) { return t.header.indexOf('module_id') >= 0; }

/** Sel skop "gwr=OMP,PSS; hr=PSS" -> { gwr: 'dept=OMP,PSS', hr: 'dept=PSS' } (bentuk yang modul faham). */
function parseSkopCell_(v) {
  var out = {};
  String(v === null || v === undefined ? '' : v).split(';').forEach(function (part) {
    var m = /^\s*([a-z*_]+)\s*[=:]\s*(?:dept\s*=\s*)?([A-Za-z,\s]+?)\s*$/i.exec(part);
    if (!m) return;
    var depts = m[2].split(',').map(function (d) { return d.trim().toUpperCase(); }).filter(String);
    if (depts.length) out[uaMod_(m[1].toLowerCase())] = 'dept=' + depts.join(',');
  });
  return out;
}

/** { gwr: 'dept=OMP,PSS' } -> "gwr=OMP,PSS" (susunan tetap). */
function skopCell_(map) {
  return Object.keys(map || {}).sort().map(function (k) { return uaCol_(k) + '=' + String(map[k]).replace(/^dept=/i, ''); }).join('; ');
}

/**
 * Baca SEMUA akses dalam satu bacaan: { sh, t, legacy, byEmail: { email: { roles:{mod:[]}, scope:{mod:'dept=..'}, rows:[_row] } } }.
 * Format lama: abaikan baris dipadam / tamat_pada lepas. Format matriks: lajur selain uaNonModule_() = modul.
 */
function readAccessAll_(ss) {
  var sh = sheet_(ss, 'UserAccess');
  var t = readTable_(sh);
  var out = {};
  if (uaIsLegacy_(t)) {
    var today = todayIso_();
    t.rows.forEach(function (r) {
      if (isDeleted_(r)) return;
      var until = dateStr_(r.tamat_pada);
      if (until && until < today) return;
      var list = splitCsv_(r.roles);
      var e = normEmail_(r.email);
      if (!list.length || !e) return;
      var o = out[e] = out[e] || { roles: {}, scope: {}, rows: [] };
      var mod = String(r.module_id).trim();
      o.roles[mod] = uniq_((o.roles[mod] || []).concat(list));
      if (String(r.skop || '').trim()) o.scope[mod] = String(r.skop).trim();
    });
    return { sh: sh, t: t, legacy: true, byEmail: out };
  }
  var non = uaNonModule_();
  var cols = t.header.filter(function (h) { return h && non.indexOf(h) < 0; });
  t.rows.forEach(function (r) {
    var e = normEmail_(r.email);
    if (isDeleted_(r) || !e) return;
    var o = out[e] = out[e] || { roles: {}, scope: {}, rows: [] };
    o.rows.push(r._row);
    cols.forEach(function (c) {
      var list = splitCsv_(r[c]);
      if (list.length) o.roles[uaMod_(c)] = uniq_((o.roles[uaMod_(c)] || []).concat(list));
    });
    var sc = parseSkopCell_(r.skop);
    Object.keys(sc).forEach(function (m) { o.scope[m] = sc[m]; });
  });
  // Skop hanya bermakna bagi modul yang ada role (sama seperti format lama)
  Object.keys(out).forEach(function (e) {
    Object.keys(out[e].scope).forEach(function (m) { if (!out[e].roles[m]) delete out[e].scope[m]; });
  });
  return { sh: sh, t: t, legacy: false, byEmail: out };
}

/** Peraturan role efektif (BSD 3.1): role dalam baris staf di UserAccess. Itu sahaja. */
function effectiveAccess_(ss, email, all) {
  var a = (all || readAccessAll_(ss)).byEmail[email];
  return a ? { roles: a.roles, scope: a.scope } : { roles: {}, scope: {} };
}

/** Tambah lajur modul yang belum ada (modul baru dalam tab Modules). Pulang header terkini. */
function ensureAccessColumns_(sh, header, cols) {
  var h = header.slice();
  while (h.length && h[h.length - 1] === '') h.pop();
  cols.forEach(function (c) {
    if (h.indexOf(c) >= 0) return;
    sh.getRange(1, h.length + 1, 1, 1).setValues([[c]]);
    h.push(c);
  });
  return h;
}

function readModules_(ss) {
  var t = readTable_(sheet_(ss, 'Modules'));
  return t.rows.filter(function (r) { return !isDeleted_(r) && String(r.module_id).trim(); })
    .map(function (r) {
      return {
        module_id: String(r.module_id).trim(),
        nama: String(unsanitize_(r.nama)),
        path: String(r.path),
        ikon: String(r.ikon),
        subtajuk: String(unsanitize_(r.subtajuk || '')),
        roles_sah: splitCsv_(r.roles_sah),
        susunan: Number(r.susunan) || 99,
        status: String(r.status)
      };
    })
    .sort(function (a, b) { return a.susunan - b.susunan; });
}

function readSettingsMap_(ss) {
  var sh = ss.getSheetByName('Settings');
  var out = {};
  if (!sh) return out;
  readTable_(sh).rows.forEach(function (r) { if (r.key !== '') out[String(r.key)] = String(unsanitize_(r.value)); });
  return out;
}

function readPublicSettings_(ss) {
  var all = readSettingsMap_(ss), out = {};
  SETTINGS_PUBLIC.forEach(function (k) { out[k] = all[k] || ''; });
  return out;
}

// ---------------------------------------------------------------- pelakon admin

/** Kira role admin dari Sheet (bukan dari gateway) supaya perubahan berkuat kuasa serta-merta. */
function actorFromSheet_(ss, emailRaw) {
  var email = normEmail_(emailRaw);
  var st = email ? findStaffByEmail_(readTable_(sheet_(ss, 'Staff')), email) : null;
  if (!st || String(st.status) !== 'aktif') throw httpError_(401, 'Sesi tidak sah');
  var acc = effectiveAccess_(ss, email);
  var roles = [];
  if ((acc.roles['*'] || []).indexOf('superadmin') >= 0) roles.push('superadmin');
  if ((acc.roles['*'] || []).indexOf('admin') >= 0) roles.push('admin');
  if ((acc.roles.hr || []).indexOf('hr_admin') >= 0) roles.push('hr_admin');
  var isSuper = roles.indexOf('superadmin') >= 0;
  return { email: email, nama: String(st.nama), roles: roles, isSuper: isSuper, isAdmin: isSuper || roles.indexOf('admin') >= 0 };
}

/** Emel staf yang ada apa-apa role Portal (lajur `portal` / baris '*'). */
function portalRoleEmails_(ss, all) {
  var out = {};
  var by = (all || readAccessAll_(ss)).byEmail;
  Object.keys(by).forEach(function (e) { if ((by[e].roles['*'] || []).length) out[e] = true; });
  return out;
}

/**
 * Sebab pelakon bukan superadmin tak boleh ubah staf ini ('' = boleh). Elak naik kuasa sendiri
 * (contoh beri diri `ketua` ClaimPro) dan ambil alih akaun berkuasa tinggi (tukar emel superadmin).
 */
function protectedTarget_(actor, targetEmail, portalEmails) {
  if (actor.isSuper) return '';
  if (normEmail_(targetEmail) === actor.email) return 'Anda tidak boleh ubah rekod atau akses diri sendiri. Minta superadmin.';
  if (portalEmails[normEmail_(targetEmail)]) return 'Staf ini ada role Portal (superadmin/admin/viewer). Hanya superadmin boleh ubah.';
  return '';
}

function assertCanTouch_(ss, actor, targetEmail, action) {
  var why = protectedTarget_(actor, targetEmail, actor.isSuper ? {} : portalRoleEmails_(ss));
  if (why) denied_(ss, actor, targetEmail, action, why);
}

/** Cubaan yang ditolak direkod dalam AccessChangeLog (modul `_ditolak`) supaya superadmin nampak di Audit log. */
function denied_(ss, actor, targetEmail, action, why) {
  try { changeLog_(ss, actor.email, normEmail_(targetEmail) || String(targetEmail || ''), '_ditolak', '', 'DITOLAK: ' + action, why); } catch (e) { /* abaikan */ }
  throw httpError_(403, why);
}

// ---------------------------------------------------------------- S-04 Staf

function staffPublic_(r) {
  return {
    staff_id: String(r.staff_id),
    email: normEmail_(r.email) || String(r.email),
    jenis_emel: String(r.jenis_emel),
    nama: String(unsanitize_(r.nama)),
    department: String(r.department),
    designation: String(unsanitize_(r.designation)),
    status: String(r.status),
    token_version: Number(r.token_version) || 1,
    tarikh_mula: dateStr_(r.tarikh_mula),
    tarikh_tamat: dateStr_(r.tarikh_tamat),
    mfa_disahkan: String(r.mfa_disahkan).toUpperCase() === 'TRUE',
    last_login_at: isoStr_(r.last_login_at),
    akaun_terikat: String(r.google_sub || '').trim() !== ''
  };
}

/** Dengan pelakon: setiap staf ada `dilindungi` (sebab pelakon tak boleh ubah, '' = boleh) untuk UI. */
function listStaff_(ss, actor, all) {
  var portalEmails = actor && !actor.isSuper ? portalRoleEmails_(ss, all) : {};
  return readTable_(sheet_(ss, 'Staff')).rows.filter(function (r) { return !isDeleted_(r) && String(r.staff_id); })
    .map(function (r) {
      var o = staffPublic_(r);
      if (actor) o.dilindungi = protectedTarget_(actor, o.email, portalEmails);
      return o;
    })
    .sort(function (a, b) { return a.nama.localeCompare(b.nama); });
}

function requireSebab_(p) {
  var s = String(p.sebab || '').trim();
  if (s.length < 3) throw httpError_(400, 'Sebab wajib diisi (minimum 3 aksara)');
  return s.slice(0, 300);
}

function validateStaffField_(field, value) {
  var v = value;
  switch (field) {
    case 'email':
      v = normEmail_(value);
      if (!v) throw httpError_(400, 'Format emel tak sah');
      return v;
    case 'jenis_emel':
      if (ENUMS.jenis_emel.indexOf(value) < 0) throw httpError_(400, 'jenis_emel tak sah');
      return value;
    case 'nama':
    case 'designation':
      v = String(value || '').trim();
      if (v.length < 2 || v.length > 100) throw httpError_(400, field + ' mesti 2-100 aksara');
      return v;
    case 'department':
      v = String(value || '').toUpperCase();
      if (ENUMS.department.indexOf(v) < 0) throw httpError_(400, 'Department tak sah');
      return v;
    case 'status':
      if (ENUMS.staff_status.indexOf(value) < 0) throw httpError_(400, 'Status tak sah');
      return value;
    case 'tarikh_mula':
    case 'tarikh_tamat':
      v = String(value || '');
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw httpError_(400, field + ' mesti YYYY-MM-DD');
      return v;
    case 'mfa_disahkan':
      return value === true || String(value).toUpperCase() === 'TRUE' ? 'TRUE' : 'FALSE';
  }
  throw httpError_(400, 'Medan tidak dikenali: ' + field);
}

function addStaff_(ss, actor, p) {
  var sh = sheet_(ss, 'Staff');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var staffId = String(p.staff_id || '').trim();
    if (!/^[A-Za-z0-9_-]{2,20}$/.test(staffId)) throw httpError_(400, 'Staff ID mesti 2-20 aksara (huruf, nombor, - atau _)');
    var email = validateStaffField_('email', p.email);
    if (t.rows.some(function (r) { return String(r.staff_id) === staffId; })) throw httpError_(409, 'Staff ID sudah wujud');
    if (t.rows.some(function (r) { return normEmail_(r.email) === email; })) throw httpError_(409, 'Emel sudah didaftar');
    var row = {
      staff_id: staffId,
      email: email,
      jenis_emel: p.jenis_emel ? validateStaffField_('jenis_emel', p.jenis_emel) : (/@voltake\.com$/.test(email) ? 'syarikat' : 'gmail'),
      google_sub: '',
      mfa_disahkan: validateStaffField_('mfa_disahkan', p.mfa_disahkan),
      nama: validateStaffField_('nama', p.nama),
      department: validateStaffField_('department', p.department),
      designation: validateStaffField_('designation', p.designation),
      status: 'aktif',
      token_version: 1,
      tarikh_mula: validateStaffField_('tarikh_mula', p.tarikh_mula),
      tarikh_tamat: '',
      created_at: nowIso_(), created_by: actor.email, updated_at: nowIso_(), updated_by: actor.email,
      deleted: 'FALSE', deleted_reason: ''
    };
    appendObj_(sh, t.header, row);
    changeLog_(ss, actor.email, email, '_staff', '', 'daftar: ' + row.department + ', ' + row.designation, String(p.sebab || 'Daftar staf baru').slice(0, 300));
    return staffPublic_(row);
  } finally {
    lock.releaseLock();
  }
}

function updateStaff_(ss, actor, p) {
  var sebab = requireSebab_(p);
  var fields = p.fields || {};
  var keys = Object.keys(fields);
  if (!keys.length) throw httpError_(400, 'Tiada perubahan');
  var allowedFields = actor.isAdmin ? STAFF_FIELDS_SUPERADMIN : STAFF_FIELDS_HR;
  keys.forEach(function (k) {
    if (STAFF_FIELDS_SUPERADMIN.indexOf(k) < 0) throw httpError_(400, 'Medan tidak dikenali: ' + k);
    if (allowedFields.indexOf(k) < 0) throw httpError_(403, 'Tiada kebenaran mengubah ' + k);
  });

  var sh = sheet_(ss, 'Staff');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var st = findStaffById_(t, p.staff_id);
    if (!st) throw httpError_(404, 'Staf tidak dijumpai');
    assertCanTouch_(ss, actor, st.email, 'updateStaff');

    var clean = {};
    keys.forEach(function (k) { clean[k] = validateStaffField_(k, fields[k]); });

    if (clean.email && clean.email !== normEmail_(st.email)) {
      if (t.rows.some(function (r) { return r._row !== st._row && normEmail_(r.email) === clean.email; })) throw httpError_(409, 'Emel sudah didaftar');
    }
    var newStatus = clean.status || String(st.status);
    var newTamat = Object.prototype.hasOwnProperty.call(clean, 'tarikh_tamat') ? clean.tarikh_tamat : dateStr_(st.tarikh_tamat);
    if (newStatus === 'tamat' && !newTamat) throw httpError_(400, 'Tarikh tamat wajib bila status "tamat"');
    if (newStatus !== 'aktif' && String(st.status) === 'aktif') assertNotLastSuperadmin_(ss, normEmail_(st.email));

    var before = [], after = [], updates = {};
    keys.forEach(function (k) {
      var old = k === 'mfa_disahkan' ? (String(st[k]).toUpperCase() === 'TRUE' ? 'TRUE' : 'FALSE')
        : (k === 'tarikh_mula' || k === 'tarikh_tamat') ? dateStr_(st[k]) : String(unsanitize_(st[k]));
      if (k === 'email') old = normEmail_(st.email);
      if (old !== String(clean[k])) {
        before.push(k + '=' + old);
        after.push(k + '=' + clean[k]);
        updates[k] = clean[k];
      }
    });
    if (!Object.keys(updates).length) return staffPublic_(st);

    var oldEmail = normEmail_(st.email);
    var bumpTv = (updates.status && updates.status !== 'aktif') || updates.email;
    if (updates.email) updates.google_sub = '';   // tukar emel: staf mesti login semula untuk ikat akaun baru
    if (bumpTv) updates.token_version = (Number(st.token_version) || 1) + 1;
    updates.updated_at = nowIso_();
    updates.updated_by = actor.email;
    var gsub = updates.google_sub;
    delete updates.google_sub;
    updateObj_(sh, t.header, st._row, updates);
    if (gsub !== undefined) writeText_(sh, t.header, st._row, 'google_sub', '');

    if (updates.email || updates.nama) syncAccessStaff_(ss, oldEmail, updates.email, updates.nama, actor.email);
    changeLog_(ss, actor.email, updates.email || oldEmail, '_staff', before.join('; '), after.join('; '), sebab);
    return staffPublic_(Object.assign({}, st, updates, { google_sub: gsub === undefined ? st.google_sub : '' }));
  } finally {
    lock.releaseLock();
  }
}

/** Emel / nama staf berubah: kemas kini baris UserAccess (akses kekal sama). */
function syncAccessStaff_(ss, oldEmail, newEmail, newNama, by) {
  var all = readAccessAll_(ss);
  var sh = all.sh, t = all.t;
  t.rows.forEach(function (r) {
    if (isDeleted_(r) || normEmail_(r.email) !== oldEmail) return;
    var f = { updated_at: nowIso_(), updated_by: by };
    if (newEmail) f.email = newEmail;
    if (newNama && !all.legacy) f.nama = newNama;
    updateRowObj_(sh, t.header, r._row, f);
  });
}

function resetGoogleLink_(ss, actor, p) {
  var sebab = requireSebab_(p);
  return bumpStaff_(ss, actor, p.staff_id, sebab, true);
}

function revokeSessions_(ss, actor, p) {
  var sebab = requireSebab_(p);
  return bumpStaff_(ss, actor, p.staff_id, sebab, false);
}

function bumpStaff_(ss, actor, staffId, sebab, clearSub) {
  var sh = sheet_(ss, 'Staff');
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var t = readTable_(sh);
    var st = findStaffById_(t, staffId);
    if (!st) throw httpError_(404, 'Staf tidak dijumpai');
    assertCanTouch_(ss, actor, st.email, clearSub ? 'resetGoogleLink' : 'revokeSessions');
    var oldTv = Number(st.token_version) || 1;
    updateObj_(sh, t.header, st._row, { token_version: oldTv + 1, updated_at: nowIso_(), updated_by: actor.email });
    if (clearSub) writeText_(sh, t.header, st._row, 'google_sub', '');
    changeLog_(ss, actor.email, normEmail_(st.email), '_staff',
      (clearSub ? 'akaun_google=terikat; ' : '') + 'token_version=' + oldTv,
      (clearSub ? 'akaun_google=reset; ' : '') + 'token_version=' + (oldTv + 1), sebab);
    return staffPublic_(Object.assign({}, st, { token_version: oldTv + 1, google_sub: clearSub ? '' : st.google_sub }));
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- S-05 Akses

function listAccess_(ss, actor) {
  var all = readAccessAll_(ss);   // satu bacaan UserAccess untuk staf + matriks
  var staff = listStaff_(ss, actor, all).map(function (s) {
    return { staff_id: s.staff_id, email: s.email, nama: s.nama, department: s.department, designation: s.designation, status: s.status, dilindungi: s.dilindungi };
  });
  var modules = [PORTAL_MODULE].concat(readModules_(ss).map(function (m) {
    return { module_id: m.module_id, nama: m.nama, roles_sah: m.roles_sah, status: m.status };
  }));
  var access = Object.keys(all.byEmail).map(function (e) {
    return { email: e, roles: all.byEmail[e].roles, skop: all.byEmail[e].scope };
  });
  // boleh_portal: hanya superadmin boleh beri/tarik role Portal
  return { staff: staff, modules: modules, access: access, format: all.legacy ? 'lama' : 'matriks', boleh_portal: actor.isSuper };
}

/**
 * payload: { email, sebab, changes: [{ module_id, roles: [], skop }] }
 * roles kosong = buang akses modul tu (sel dikosongkan). Semua perubahan ditulis pada SATU baris staf.
 */
function setAccess_(ss, actor, p) {
  var sebab = requireSebab_(p);
  var email = normEmail_(p.email);
  if (!email) throw httpError_(400, 'Emel tak sah');
  var changes = Array.isArray(p.changes) ? p.changes : [];
  if (!changes.length) throw httpError_(400, 'Tiada perubahan');
  if (changes.length > 20) throw httpError_(400, 'Terlalu banyak perubahan');

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var st = findStaffByEmail_(readTable_(sheet_(ss, 'Staff')), email);
    if (!st) throw httpError_(404, 'Staf tidak dijumpai');
    assertCanTouch_(ss, actor, email, 'setAccess');
    var all = readAccessAll_(ss);
    if (all.legacy) throw httpError_(409, 'Tab UserAccess masih format lama. Minta superadmin jalankan setupSystem (Apps Script access) dahulu.');
    var mods = {};
    mods['*'] = PORTAL_MODULE.roles_sah;
    readModules_(ss).forEach(function (m) { mods[m.module_id] = m.roles_sah; });

    var seen = {};
    var clean = changes.map(function (c) {
      var mod = String(c.module_id || '').trim();
      if (!mods[mod]) throw httpError_(400, 'Modul tak sah: ' + mod);
      if (seen[mod]) throw httpError_(400, 'Modul berulang: ' + mod);
      if (mod === '*' && !actor.isSuper) denied_(ss, actor, email, 'setAccess Portal', 'Hanya superadmin boleh beri atau tarik role Portal');
      seen[mod] = true;
      var roles = uniq_((Array.isArray(c.roles) ? c.roles : []).map(function (r) { return String(r).trim(); }).filter(String));
      roles.forEach(function (r) {
        if (mods[mod].indexOf(r) < 0) throw httpError_(400, 'Role "' + r + '" tak sah untuk ' + mod);
      });
      var skop = String(c.skop || '').trim().toUpperCase().replace(/^DEPT=/, 'dept=');
      if (skop && !/^dept=[A-Z]+(,[A-Z]+)*$/.test(skop)) throw httpError_(400, 'Skop mesti format dept=OMP atau dept=OMP,PSS');
      return { module_id: mod, roles: roles, skop: roles.length ? skop : '' };
    });

    var removesSuper = clean.some(function (c) { return c.module_id === '*' && c.roles.indexOf('superadmin') < 0; });
    if (removesSuper) assertNotLastSuperadmin_(ss, email, all);

    var sh = all.sh;
    var header = ensureAccessColumns_(sh, all.t.header, clean.map(function (c) { return uaCol_(c.module_id); }).concat(['nama', 'skop']));
    var cur = all.byEmail[email] || { roles: {}, scope: {}, rows: [] };
    var scope = Object.assign({}, cur.scope);
    var now = nowIso_();
    var fields = {};
    var changed = 0;
    clean.forEach(function (c) {
      var oldRoles = (cur.roles[c.module_id] || []).join(',');
      var oldSkop = cur.scope[c.module_id] || '';
      var newRoles = c.roles.join(',');
      if (oldRoles === newRoles && (!newRoles || oldSkop === c.skop)) return;
      fields[uaCol_(c.module_id)] = newRoles;
      if (newRoles && c.skop) scope[c.module_id] = c.skop; else delete scope[c.module_id];
      changeLog_(ss, actor.email, email, c.module_id, describeAccess_(oldRoles, oldSkop, ''), describeAccess_(newRoles, c.skop, ''), sebab);
      changed++;
    });
    if (changed) {
      fields.skop = skopCell_(scope);
      fields.nama = String(unsanitize_(st.nama));
      fields.updated_at = now;
      fields.updated_by = actor.email;
      if (cur.rows.length) {
        // Baris pendua (diedit manual): gabung ke baris pertama, yang lain ditanda dipadam
        if (cur.rows.length > 1) {
          Object.keys(cur.roles).forEach(function (m) { if (!Object.prototype.hasOwnProperty.call(fields, uaCol_(m))) fields[uaCol_(m)] = cur.roles[m].join(','); });
          cur.rows.slice(1).forEach(function (rn) { updateRowObj_(sh, header, rn, { deleted: 'TRUE', deleted_reason: 'Digabung ke baris ' + cur.rows[0], updated_at: now, updated_by: actor.email }); });
        }
        updateRowObj_(sh, header, cur.rows[0], fields);
      } else {
        appendObj_(sh, header, Object.assign({ email: email, created_at: now, created_by: actor.email, deleted: 'FALSE', deleted_reason: '' }, fields));
      }
    }
    return { changed: changed, access: effectiveAccess_(ss, email) };
  } finally {
    lock.releaseLock();
  }
}

function describeAccess_(roles, skop, until) {
  if (!roles) return '';
  return roles + (skop ? ' [' + skop + ']' : '') + (until ? ' hingga ' + until : '');
}

/** Halang sistem tanpa superadmin aktif (Admin terkunci di luar). */
function assertNotLastSuperadmin_(ss, targetEmail, all) {
  var active = {};
  readTable_(sheet_(ss, 'Staff')).rows.forEach(function (r) { if (!isDeleted_(r) && String(r.status) === 'aktif') active[normEmail_(r.email)] = true; });
  var by = (all || readAccessAll_(ss)).byEmail;
  var supers = Object.keys(by).filter(function (e) { return active[e] && (by[e].roles['*'] || []).indexOf('superadmin') >= 0; });
  if (supers.indexOf(targetEmail) >= 0 && supers.length <= 1) {
    throw httpError_(400, 'Tidak boleh buang superadmin terakhir. Lantik superadmin lain dahulu.');
  }
}

function changeLog_(ss, adminEmail, staffEmail, moduleId, lama, baru, sebab) {
  var sh = sheet_(ss, 'AccessChangeLog');
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  appendObj_(sh, header, {
    ts: nowIso_(), admin_email: adminEmail, staff_email: staffEmail, module_id: moduleId,
    roles_lama: lama, roles_baru: baru, sebab: sebab
  });
}

// ---------------------------------------------------------------- S-06 Log

var LOG_SCAN_ROWS = 5000;

/** payload: { cari, hasil, dari (YYYY-MM-DD), hingga, limit } - terbaru dahulu. */
function listLog_(ss, tab, p, emailField) {
  var sh = sheet_(ss, tab);
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 2) return [];
  var header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  var start = Math.max(2, lastRow - LOG_SCAN_ROWS + 1);
  var values = sh.getRange(start, 1, lastRow - start + 1, lastCol).getValues();
  var cari = String(p.cari || '').trim().toLowerCase();
  var hasil = String(p.hasil || '');
  var dari = String(p.dari || ''), hingga = String(p.hingga || '');
  var limit = Math.min(Math.max(parseInt(p.limit, 10) || 200, 1), 500);
  var out = [];
  for (var i = values.length - 1; i >= 0 && out.length < limit; i--) {
    var o = {};
    header.forEach(function (h, j) { o[h] = values[i][j] instanceof Date ? Utilities.formatDate(values[i][j], VP_TZ, "yyyy-MM-dd'T'HH:mm:ssXXX") : unsanitize_(values[i][j]); });
    var day = String(o.ts || '').slice(0, 10);
    if (dari && day < dari) continue;
    if (hingga && day > hingga) continue;
    if (hasil && String(o.hasil) !== hasil) continue;
    if (cari && JSON.stringify([o[emailField], o.admin_email || '', o.module_id || '', o.sebab || '']).toLowerCase().indexOf(cari) < 0) continue;
    out.push(o);
  }
  return out;
}

// ---------------------------------------------------------------- helper kecil

function splitCsv_(v) {
  return String(v === null || v === undefined ? '' : v).split(',').map(function (s) { return s.trim(); }).filter(String);
}

function uniq_(arr) {
  var seen = {};
  return arr.filter(function (x) { if (seen[x]) return false; seen[x] = true; return true; });
}

/** Tulis sebagai teks biasa (format '@') supaya ID panjang seperti google_sub tak jadi nombor saintifik. */
function writeText_(sh, header, rowNum, field, value) {
  var col = header.indexOf(field);
  if (col < 0) throw new Error('Lajur tiada: ' + field);
  sh.getRange(rowNum, col + 1, 1, 1).setNumberFormat('@').setValues([[String(value)]]);
}
