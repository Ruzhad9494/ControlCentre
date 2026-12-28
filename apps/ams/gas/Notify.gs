/**
 * Notify.gs - emel (MailApp) + kerja berjadual AMS (AFD 7: "Kalibrasi luput dalam 30 hari -> AMS admin, emel mingguan").
 * Sistem lama tiada emel; ini tambahan BSD. Emel ringkas: tiada emel staf dalam kandungan, hanya aset + pautan.
 * Kegagalan emel TIDAK membatalkan tindakan utama.
 */

function mail_(to, subject, body) {
  var list = String(to || '').split(',').map(function (s) { return normEmail_(s); }).filter(String);
  if (!list.length) return false;
  try {
    MailApp.sendEmail({ to: list.join(','), subject: subject, body: body, name: 'Voltake Portal' });
    return true;
  } catch (e) {
    Logger.log('Emel gagal: ' + e);
    return false;
  }
}

function portalLink_(settings, hash) {
  var base = String(settings.portal_url || '').replace(/\/+$/, '');
  return base ? base + '/ams/' + hash : 'Buka Voltake Portal > AMS';
}

var MAIL_FOOT = '\n\nEmel automatik Voltake AMS. Jangan balas emel ini.';

function assetLabel_(a) {
  return a ? textVal_(a.make) + ' ' + textVal_(a.model) + ' (SN ' + textVal_(a.serial_no) + ')' : '';
}

/** Satu emel untuk satu atau beberapa pemulangan (pulang pukal). */
function notifyAdminsReturn_(ss, list) {
  list = Array.isArray(list) ? list : [list];
  if (!list.length) return;
  var s = settingsMap_(ss);
  var at = readTable_(sheet_(ss, 'Assets'));
  var lines = list.map(function (m) { return '- ' + m.asset_no + ' ' + assetLabel_(findAsset_(at, m.asset_no)) + ': ' + m.keadaan_pulang; });
  var subject = list.length === 1
    ? '[Voltake AMS] Pemulangan aset ' + list[0].asset_no + ' menunggu pengesahan'
    : '[Voltake AMS] ' + list.length + ' aset dipulangkan, menunggu pengesahan';
  mail_(s.admin_notify_emails, subject,
    textVal_(list[0].peminjam_nama) + ' memulangkan ' + (list.length === 1 ? 'aset' : list.length + ' aset') + ':\n' + lines.join('\n') +
    '\n\nSemak fizikal dan sahkan di: ' + portalLink_(s, '#/mobiliti/sahkan') + MAIL_FOOT);
}

/**
 * Isnin 8:00 (BSD 6): kepada admin aset: kalibrasi luput / hampir luput, pemulangan menunggu, pinjaman lewat,
 * permohonan lanjut menunggu, tempahan minggu ini. Peringatan lewat kepada peminjam + admin: lateReminders_ (juga harian).
 * 21/12/2026: + kenderaan belum diaudit bulan ini, kenderaan tanpa emel PIC (admin); laporan roadtax kepada HR +
 * Strategic dan emel PIC (roadtaxReport_). Kenderaan tidak masuk bahagian kalibrasi. Tiada trigger baharu.
 */
function weeklyReport() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  var c = ctx_(ss);
  var assets = readTable_(sheet_(ss, 'Assets')).rows.filter(function (r) { return !isDeleted_(r) && String(r.asset_no) !== ''; });
  var byNo = {};
  assets.forEach(function (r) { byNo[String(r.asset_no)] = r; });
  var expired = [], soon = [];
  assets.forEach(function (r) {
    if (isVehicle_(r)) return;   // kenderaan: roadtax, bukan kalibrasi
    var st = calib_(r, c);
    var line = '- ' + r.asset_no + ' ' + assetLabel_(r) + ': ' + dateStr_(r.calib_expiry);
    if (st.status === 'Telah Luput') expired.push(line);
    else if (st.status === 'Lagi Seminggu' || st.status === 'Lagi Sebulan') soon.push(line + ' (' + st.hari + ' hari)');
  });
  var mt = readTable_(sheet_(ss, 'Movements'));
  var pending = [], late = [];
  var user = { email: '', roles: [] };
  mt.rows.forEach(function (m) {
    if (isDeleted_(m)) return;
    var pub = movementPublic_(m, user);
    if (pub.status === 'Menunggu pengesahan') pending.push('- ' + m.asset_no + ' ' + assetLabel_(byNo[pub.asset_no]) + ' dari ' + pub.peminjam_nama);
    if (pub.lewat) late.push('- ' + m.asset_no + ' ' + assetLabel_(byNo[pub.asset_no]) + ': ' + pub.peminjam_nama + ', jangka pulang ' + pub.tarikh_jangka_pulang + (pub.bil_lanjut ? ' (dilanjut ' + pub.bil_lanjut + 'x)' : ''));
  });
  var extWait = extSheetRows_(ss).filter(function (e) { return String(e.status) === 'Menunggu'; })
    .map(function (e) { return '- ' + e.asset_no + ' ' + assetLabel_(byNo[String(e.asset_no)]) + ': ' + textVal_(e.peminjam_nama) + ', ' + dmy_(e.tarikh_asal) + ' -> ' + dmy_(e.tarikh_mohon); });
  var weekEnd = addDaysIso_(c.today, 7);
  var resWeek = resSheetRows_(ss).filter(function (x) { return resLive_(x, c.today) && dateStr_(x.tarikh_mula) <= weekEnd; })
    .map(function (x) { return '- ' + x.asset_no + ' ' + assetLabel_(byNo[String(x.asset_no)]) + ': ' + textVal_(x.pemohon_nama) + ', ' + dmy_(x.tarikh_mula) + ' hingga ' + dmy_(x.tarikh_akhir); });
  var veh = liveVehicles_(readVehicles_(ss));
  var vline = function (v) { return '- ' + v.asset_no + ' ' + vehicleLabel_(v) + (textVal_(v.pic_nama) ? ', PIC ' + textVal_(v.pic_nama) : ''); };
  var belumAudit = veh.filter(function (v) { return !auditedThisMonth_(v, c.today); }).map(vline);
  var tiadaPic = veh.filter(function (v) { return !normEmail_(v.pic_email); }).map(vline);
  var n = expired.length + soon.length + pending.length + late.length + extWait.length + resWeek.length + belumAudit.length + tiadaPic.length;
  if (n) {
    var parts = [];
    if (expired.length) parts.push('Kalibrasi TELAH LUPUT (' + expired.length + '):\n' + expired.join('\n'));
    if (soon.length) parts.push('Kalibrasi luput dalam ' + c.warn + ' hari (' + soon.length + '):\n' + soon.join('\n'));
    if (pending.length) parts.push('Pemulangan menunggu pengesahan (' + pending.length + '):\n' + pending.join('\n'));
    if (late.length) parts.push('Pinjaman melebihi tempoh (' + late.length + '):\n' + late.join('\n'));
    if (extWait.length) parts.push('Permohonan lanjut menunggu kelulusan (' + extWait.length + '):\n' + extWait.join('\n'));
    if (resWeek.length) parts.push('Tempahan bermula dalam 7 hari (' + resWeek.length + '):\n' + resWeek.join('\n'));
    if (belumAudit.length) parts.push('Kenderaan belum diaudit bulan ini (' + belumAudit.length + '):\n' + belumAudit.join('\n'));
    if (tiadaPic.length) parts.push('Kenderaan tanpa emel PIC (' + tiadaPic.length + '): PIC tak dapat audit atau terima peringatan roadtax\n' + tiadaPic.join('\n'));
    mail_(c.settings.admin_notify_emails, '[Voltake AMS] Laporan mingguan aset ' + c.today, parts.join('\n\n') + '\n\nPortal: ' + portalLink_(c.settings, '#/') + MAIL_FOOT);
  }
  if (veh.length) roadtaxReport_(c, veh);
  lateReminders_(ss, c);
  return n;
}

/**
 * Isnin (21/12/2026): roadtax kenderaan -> roadtax_notify_emails (HR + Strategic Planning; kosong = admin_notify_emails):
 * TELAH TAMAT, tamat dalam 30 / 31-60 / 61-90 hari, tiada tarikh. PIC: satu emel untuk kenderaan jagaannya yang
 * sudah tamat atau tamat dalam 30 hari (setiap Isnin sehingga dikemas kini). Pulang bilangan emel dihantar.
 */
function roadtaxReport_(c, veh) {
  var b = { tamat: [], d30: [], d60: [], d90: [], tiada: [] };
  var byPic = {};
  veh.forEach(function (v) {
    var st = roadtaxStatus_(v.roadtax_expiry, c.today);
    var line = '- ' + vehicleLabel_(v) + (textVal_(v.pic_nama) ? ', PIC ' + textVal_(v.pic_nama) : '');
    if (st.hari === null) { b.tiada.push(line); return; }
    var when = dmy_(v.roadtax_expiry);
    if (st.hari < 0) b.tamat.push(line + ': tamat ' + when + ' (' + (-st.hari) + ' hari lalu)');
    else if (st.hari <= 30) b.d30.push(line + ': ' + when + ' (' + st.hari + ' hari lagi)');
    else if (st.hari <= 60) b.d60.push(line + ': ' + when);
    else if (st.hari <= 90) b.d90.push(line + ': ' + when);
    var pic = normEmail_(v.pic_email);
    if (pic && st.hari <= 30) {
      (byPic[pic] = byPic[pic] || []).push('- ' + vehicleLabel_(v) + ': ' + (st.hari < 0 ? 'TELAH TAMAT ' + when : 'tamat ' + when + ' (' + st.hari + ' hari lagi)'));
    }
  });
  var parts = [];
  if (b.tamat.length) parts.push('Roadtax TELAH TAMAT (' + b.tamat.length + '):\n' + b.tamat.join('\n'));
  if (b.d30.length) parts.push('Tamat dalam 30 hari (' + b.d30.length + '):\n' + b.d30.join('\n'));
  if (b.d60.length) parts.push('Tamat dalam 31 hingga 60 hari (' + b.d60.length + '):\n' + b.d60.join('\n'));
  if (b.d90.length) parts.push('Tamat dalam 61 hingga 90 hari (' + b.d90.length + '):\n' + b.d90.join('\n'));
  if (b.tiada.length) parts.push('Tiada tarikh roadtax dalam sistem (' + b.tiada.length + '):\n' + b.tiada.join('\n'));
  var sent = 0;
  var to = String(c.settings.roadtax_notify_emails || '').trim() || c.settings.admin_notify_emails;
  if (parts.length && mail_(to, '[Voltake AMS] Roadtax kenderaan ' + dmy_(c.today), parts.join('\n\n') +
    '\n\nKemas kini tarikh / dokumen roadtax di: ' + portalLink_(c.settings, '#/kenderaan') + MAIL_FOOT)) sent++;
  Object.keys(byPic).forEach(function (email) {
    if (mail_(email, '[Voltake AMS] Roadtax kenderaan jagaan anda',
      'Anda PIC kenderaan berikut. Roadtax telah tamat atau akan tamat dalam 30 hari:\n' + byPic[email].join('\n') +
      '\n\nSila maklumkan HR / Strategic Planning untuk pembaharuan. Butiran: ' + portalLink_(c.settings, '#/kenderaan') + MAIL_FOOT)) sent++;
  });
  return sent;
}

/** Audit kenderaan: barang Tiada / Rosak atau kenderaan Rosak -> admin aset (Strategic Planning). */
function notifyVehicleAudit_(ss, v, keadaan, catatan, masalah, user, auditId) {
  var s = settingsMap_(ss);
  var lines = masalah.map(function (x) { return '- ' + x.r.asset_no + ' ' + itemLabel_(x.r) + ': ' + x.status.toUpperCase() + (x.catatan ? ' (' + x.catatan + ')' : ''); });
  var what = [keadaan === 'Rosak' ? 'kenderaan rosak' : '', masalah.length ? masalah.length + ' barang Tiada / Rosak' : ''].filter(String).join(', ');
  return mail_(s.admin_notify_emails, '[Voltake AMS] Audit kenderaan ' + textVal_(v.serial_no) + ': ' + what,
    'Audit kenderaan ' + vehicleLabel_(v) + ' oleh ' + String(user.nama || '-') + ' pada ' + dmy_(todayIso_()) + ' (' + auditId + ').\n' +
    'Keadaan kenderaan: ' + keadaan + (catatan ? ' - ' + catatan : '') + '\n' +
    (lines.length ? '\nBarang Tiada / Rosak (' + lines.length + '):\n' + lines.join('\n') + '\n' : '') +
    '\nStatus aset dalam sistem TIDAK diubah automatik. Semak dan ambil tindakan di: ' + portalLink_(s, '#/kenderaan/' + v.asset_no) + MAIL_FOOT);
}

/** PIC lapor masalah kenderaan -> admin aset (28/12/2026). */
function notifyMaintenance_(ss, v, m, user) {
  var s = settingsMap_(ss);
  return mail_(s.admin_notify_emails, '[Voltake AMS] Masalah kenderaan ' + textVal_(v.serial_no) + ': ' + m.tahap,
    String(user.nama || '-') + ' melaporkan masalah pada kenderaan ' + vehicleLabel_(v) + ' pada ' + dmy_(m.tarikh_lapor) + ' (' + m.maint_id + ').\n\n' +
    'Tahap: ' + (m.tahap === 'Boleh guna' ? 'Masih boleh guna' : 'Perlu dibaiki') + '\n' + (m.komponen ? 'Komponen: ' + m.komponen + '\n' : '') + 'Masalah: ' + m.masalah + '\n' +
    (m.odometer !== '' ? 'Odometer: ' + m.odometer + ' km\n' : '') + (m.gambar_file_id ? 'Gambar dilampirkan dalam portal.\n' : '') +
    '\nRekod bengkel dan kos di: ' + portalLink_(s, '#/kenderaan/' + v.asset_no) + MAIL_FOOT);
}

/** Selang peringatan lewat (hari). Settings ulang_peringatan_lewat_hari, lalai 3, 1 hingga 30. */
function lateEvery_(s) {
  var n = Number(s.ulang_peringatan_lewat_hari);
  return isFinite(n) && n >= 1 && n <= 30 ? Math.floor(n) : 3;
}

/**
 * Peringatan pinjaman lewat (arahan pemilik 11/12/2026: setiap kali lewat, emel peminjam DAN admin).
 * Hari pertama lewat, kemudian setiap N hari (peringatan_at). Satu emel setiap peminjam (semua aset lewatnya),
 * satu emel ringkasan kepada admin untuk peringatan yang dihantar kali ini. Pulang bilangan pinjaman diingatkan.
 */
function lateReminders_(ss, c) {
  var every = lateEvery_(c.settings);
  var msh = sheet_(ss, 'Movements');
  var mt = readTable_(msh);
  var at = readTable_(sheet_(ss, 'Assets'));
  var pendingExt = {};
  extSheetRows_(ss).forEach(function (e) { if (String(e.status) === 'Menunggu') pendingExt[String(e.movement_id)] = e; });
  var user = { email: '', roles: [] };
  var byBorrower = {};
  mt.rows.forEach(function (m) {
    if (isDeleted_(m) || String(m.status) !== 'Dipinjam' || !String(m.peminjam_email)) return;
    var pub = movementPublic_(m, user);
    if (!pub.lewat) return;
    var last = isoStr_(m.peringatan_at).slice(0, 10);
    if (last && daysBetween_(last, c.today) < every) return;
    var k = String(m.peminjam_email);
    (byBorrower[k] = byBorrower[k] || []).push({ m: m, pub: pub, hari: daysBetween_(pub.tarikh_jangka_pulang, c.today), ext: pendingExt[String(m.movement_id)] });
  });
  var adminLines = [];
  var n = 0;
  Object.keys(byBorrower).forEach(function (email) {
    var list = byBorrower[email];
    var lines = list.map(function (x) {
      return '- ' + x.m.asset_no + ' ' + assetLabel_(findAsset_(at, x.m.asset_no)) + ' (' + x.pub.nama_projek + '): jangka pulang ' + dmy_(x.pub.tarikh_jangka_pulang) +
        ', lewat ' + x.hari + ' hari' + (x.ext ? ', permohonan lanjut hingga ' + dmy_(x.ext.tarikh_mohon) + ' menunggu admin' : '');
    });
    var subject = '[Voltake AMS] Peringatan: pulangkan aset ' + (list.length === 1 ? list[0].m.asset_no : '(' + list.length + ' aset)');
    var sent = mail_(email, subject,
      'Aset berikut yang anda pinjam sudah melepasi tarikh jangka pulang:\n' + lines.join('\n') +
      '\n\nPulangkan aset, atau jika projek masih berjalan tekan "Mohon lanjut" di: ' + portalLink_(c.settings, '#/mobiliti/saya') + MAIL_FOOT);
    if (!sent) return;
    var now = nowIso_();
    list.forEach(function (x) { updateRowObj_(msh, mt.header, x.m._row, { peringatan_at: now }); });
    n += list.length;
    adminLines.push(textVal_(list[0].m.peminjam_nama) + ':\n' + lines.join('\n'));
  });
  if (adminLines.length) {
    mail_(c.settings.admin_notify_emails, '[Voltake AMS] Pinjaman lewat: ' + n + ' aset (peminjam telah diingatkan)',
      'Peringatan lewat telah dihantar kepada peminjam berikut:\n\n' + adminLines.join('\n\n') +
      '\n\nTerima terus / lanjutkan bagi pihak peminjam di: ' + portalLink_(c.settings, '#/mobiliti/sahkan') + MAIL_FOOT);
  }
  return n;
}

/**
 * Harian 7:00 (11/12/2026):
 * 1. Esok tarikh jangka pulang -> emel peminjam (pulangkan atau mohon lanjut). Dilangkau jika ada permohonan menunggu.
 * 2. Pinjaman lewat -> peminjam + admin (lateReminders_).
 * 3. Tempahan: tamat tempoh -> Luput; mula esok -> ingatkan pemohon; aset masih dipinjam orang lain pada / selepas
 *    tarikh mula -> emel konflik kepada admin, pemohon dan peminjam semasa.
 */
function dailyReminders() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  var c = ctx_(ss);
  var tomorrow = addDaysIso_(c.today, 1);
  var at = readTable_(sheet_(ss, 'Assets'));
  var movs = movementsRows_(ss);
  var pendingExt = {};
  extSheetRows_(ss).forEach(function (e) { if (String(e.status) === 'Menunggu') pendingExt[String(e.movement_id)] = true; });
  var n = 0;
  // 1. esok kena pulang
  var dueSoon = {};
  movs.forEach(function (m) {
    if (String(m.status) !== 'Dipinjam' || !String(m.peminjam_email) || dueOf_(m) !== tomorrow || pendingExt[String(m.movement_id)]) return;
    (dueSoon[String(m.peminjam_email)] = dueSoon[String(m.peminjam_email)] || []).push(m);
  });
  Object.keys(dueSoon).forEach(function (email) {
    var list = dueSoon[email];
    var lines = list.map(function (m) { return '- ' + m.asset_no + ' ' + assetLabel_(findAsset_(at, m.asset_no)) + ' (' + textVal_(m.nama_projek) + ')'; });
    if (mail_(email, '[Voltake AMS] Esok tarikh pulang: ' + (list.length === 1 ? 'aset ' + list[0].asset_no : list.length + ' aset'),
      'Tarikh jangka pulang aset berikut ialah esok, ' + dmy_(tomorrow) + ':\n' + lines.join('\n') +
      '\n\nPulangkan aset, atau jika projek perlukan masa tambahan tekan "Mohon lanjut" sebelum tarikh itu:\n' + portalLink_(c.settings, '#/mobiliti/saya') + MAIL_FOOT)) n += list.length;
  });
  // 2. lewat
  n += lateReminders_(ss, c);
  // 3. tempahan
  var rsh = ss.getSheetByName('Reservations');
  if (rsh) {
    var rt = readTable_(rsh);
    var now = nowIso_();
    rt.rows.forEach(function (x) {
      if (isDeleted_(x) || String(x.status) !== 'Aktif') return;
      var mula = dateStr_(x.tarikh_mula);
      if (dateStr_(x.tarikh_akhir) < c.today) { updateRowObj_(rsh, rt.header, x._row, { status: 'Luput', updated_at: now, updated_by: 'system' }); return; }
      var a = findAsset_(at, x.asset_no);
      var label = x.asset_no + ' ' + assetLabel_(a);
      var cur = movs.filter(function (m) { return String(m.asset_no) === String(x.asset_no) && String(m.status) === 'Dipinjam' && String(m.peminjam_email) !== String(x.pemohon_email); })[0];
      var due = cur ? dueOf_(cur) : '';
      var clash = cur && (!due || due >= mula);
      if (clash && mula <= tomorrow) {
        var body = 'Tempahan ' + textVal_(x.pemohon_nama) + ' untuk aset ' + label + ' bermula ' + dmy_(mula) + ', tetapi aset masih dipinjam oleh ' +
          textVal_(cur.peminjam_nama) + ' (jangka pulang ' + dmy_(due) + ').\nPeminjam semasa: pulangkan aset sebelum ' + dmy_(mula) + '. Admin: semak dan selaraskan.';
        mail_([c.settings.admin_notify_emails, x.pemohon_email, cur.peminjam_email].join(','), '[Voltake AMS] Konflik tempahan aset ' + x.asset_no,
          body + '\n\nPortal: ' + portalLink_(c.settings, '#/mobiliti/lanjut') + MAIL_FOOT);
        n++;
      } else if (mula === tomorrow) {
        mail_(x.pemohon_email, '[Voltake AMS] Tempahan esok: aset ' + x.asset_no,
          'Tempahan anda untuk aset ' + label + ' bermula esok, ' + dmy_(mula) + ' hingga ' + dmy_(x.tarikh_akhir) + ' (' + textVal_(x.nama_projek) + ').\n' +
          'Ambil aset dan rekod pinjaman di: ' + portalLink_(c.settings, '#/mobiliti/pinjam') + MAIL_FOOT);
        n++;
      }
    });
  }
  return n;
}

/** Permohonan lanjut baharu -> admin aset (satu emel untuk satu kumpulan). */
function notifyExtRequest_(ss, list) {
  if (!list.length) return;
  var s = settingsMap_(ss);
  var at = readTable_(sheet_(ss, 'Assets'));
  var e0 = list[0];
  var lines = list.map(function (e) {
    return '- ' + e.asset_no + ' ' + assetLabel_(findAsset_(at, e.asset_no)) + ': ' + dmy_(e.tarikh_asal) + ' -> ' + dmy_(e.tarikh_mohon) +
      (e.amaran ? ' [AMARAN: ' + e.amaran + ']' : '');
  });
  mail_(s.admin_notify_emails, '[Voltake AMS] Permohonan lanjut pinjaman: ' + (list.length === 1 ? 'aset ' + e0.asset_no : list.length + ' aset') + ' (' + textVal_(e0.peminjam_nama) + ')',
    textVal_(e0.peminjam_nama) + ' memohon lanjut tarikh pulang' + (e0.lewat_semasa_mohon === 'TRUE' ? ' (pinjaman SUDAH LEWAT semasa mohon)' : '') + ':\n' + lines.join('\n') +
    '\n\nSebab: ' + textVal_(e0.sebab) + '\n\nLulus / tolak di: ' + portalLink_(s, '#/mobiliti/lanjut') + MAIL_FOOT);
}

/** Keputusan lanjut (lulus / tolak / admin lanjut terus) -> peminjam (satu emel setiap peminjam). */
function notifyExtDecision_(ss, list) {
  if (!list.length) return;
  var s = settingsMap_(ss);
  var at = readTable_(sheet_(ss, 'Assets'));
  var by = {};
  list.forEach(function (e) { (by[String(e.peminjam_email)] = by[String(e.peminjam_email)] || []).push(e); });
  Object.keys(by).forEach(function (email) {
    var l = by[email];
    var lulus = String(l[0].status) === 'Lulus';
    var lines = l.map(function (e) {
      return '- ' + e.asset_no + ' ' + assetLabel_(findAsset_(at, e.asset_no)) + ': ' + (lulus ? 'tarikh pulang baharu ' + dmy_(e.tarikh_lulus) +
        (dateStr_(e.tarikh_lulus) < dateStr_(e.tarikh_mohon) ? ' (dimohon ' + dmy_(e.tarikh_mohon) + ')' : '') : 'kekal ' + dmy_(e.tarikh_asal));
    });
    var head = truthy_(l[0].oleh_admin) ? 'Admin aset telah melanjutkan tarikh pulang pinjaman anda:' : lulus ? 'Permohonan lanjut anda DILULUSKAN:' : 'Permohonan lanjut anda DITOLAK:';
    mail_(email, '[Voltake AMS] Lanjut pinjaman ' + (lulus ? 'diluluskan' : 'ditolak') + ': ' + (l.length === 1 ? 'aset ' + l[0].asset_no : l.length + ' aset'),
      head + '\n' + lines.join('\n') + (l[0].catatan_admin ? '\n\nCatatan admin: ' + textVal_(l[0].catatan_admin) : '') +
      (lulus ? '' : '\n\nSila pulangkan aset mengikut tarikh asal.') + '\n\nPortal: ' + portalLink_(s, '#/mobiliti/saya') + MAIL_FOOT);
  });
}

/** Aset kembali Tersedia: beritahu pemohon tempahan terdekat (bermula dalam 14 hari atau sudah bermula). */
function notifyReservationReady_(ss, assetNo, lokasi) {
  var today = todayIso_();
  var next = resOverlap_(resSheetRows_(ss), assetNo, today, addDaysIso_(today, 14), today)[0];
  if (!next) return;
  var s = settingsMap_(ss);
  mail_(next.pemohon_email, '[Voltake AMS] Aset ' + assetNo + ' sudah tersedia untuk tempahan anda',
    'Aset ' + assetNo + ' telah dipulangkan dan disimpan di ' + lokasi + '.\nTempahan anda: ' + dmy_(next.tarikh_mula) + ' hingga ' + dmy_(next.tarikh_akhir) +
    ' (' + textVal_(next.nama_projek) + ').\nRekod pinjaman bila ambil aset: ' + portalLink_(s, '#/mobiliti/pinjam') + MAIL_FOOT);
}
