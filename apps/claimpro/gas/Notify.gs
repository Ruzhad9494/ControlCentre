/**
 * Notify.gs - emel (MailApp) + kerja berjadual ClaimPro (AFD 7).
 * Emel sengaja ringkas: tiada resit, tiada butiran perubatan, hanya ID, jenis, amaun dan pautan.
 * Kegagalan emel TIDAK boleh membatalkan tindakan utama.
 */

function settingsMap_(ss) {
  var out = {};
  var sh = ss.getSheetByName('Settings');
  if (!sh) return out;
  readTable_(sh).rows.forEach(function (r) { if (r.key !== '') out[String(r.key)] = String(unsanitize_(r.value)); });
  return out;
}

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
  return base ? base + '/claimpro/' + hash : 'Buka Voltake Portal > ClaimPro';
}

var MAIL_FOOT = '\n\nEmel automatik Voltake ClaimPro. Jangan balas emel ini.';

function notifyAdminsSubmitted_(ss, claim) {
  var s = settingsMap_(ss);
  mail_(s.admin_notify_emails,
    '[Voltake ClaimPro] Tuntutan ' + claim.claim_id + ' menunggu kelulusan',
    claim.staff_name + ' (' + claim.department + ') menghantar tuntutan ' + claim.jenis + ' RM ' + Number(claim.amaun_rm).toFixed(2) + '.\n\nSemak di: ' + portalLink_(s, '#/lulus') + MAIL_FOOT);
}

function notifyStaffDecision_(ss, claim) {
  var s = settingsMap_(ss);
  var ok = claim.status === 'Lulus';
  mail_(claim.staff_email,
    '[Voltake ClaimPro] Tuntutan ' + claim.claim_id + (ok ? ' diluluskan' : ' ditolak'),
    'Tuntutan ' + claim.jenis + ' RM ' + Number(claim.amaun_rm).toFixed(2) + ' anda ' + (ok ? 'telah diluluskan.' + paidLine_(claim) + '\n\nSelepas anda terima bayaran, sila sahkan di: ' : 'ditolak.\nSebab: ' + claim.sebab_tolak + '\n\nLihat di: ') +
    portalLink_(s, '#/c/' + encodeURIComponent(claim.claim_id)) + MAIL_FOOT);
}

function paidLine_(claim) {
  return String(claim.paid_proof_file_id || '') && claim.paid_date
    ? '\nSyarikat telah merekod bayaran RM ' + Number(claim.paid_amount_rm).toFixed(2) + ' pada ' + dateStr_(claim.paid_date) + '.'
    : '';
}

/** Bukti bayaran syarikat direkod (satu bukti boleh untuk beberapa tuntutan staf yang sama): minta staf sahkan. */
function notifyStaffPaid_(ss, claims) {
  var list = Array.isArray(claims) ? claims : [claims];
  if (!list.length) return;
  var s = settingsMap_(ss);
  var lines = list.map(function (c) {
    var separa = Number(c.paid_amount_rm) < Number(c.amaun_rm) - 0.001;
    return '- ' + c.claim_id + ' (' + c.jenis + '): RM ' + Number(c.paid_amount_rm).toFixed(2) + (separa ? ' daripada RM ' + Number(c.amaun_rm).toFixed(2) + ' (separa)' : '');
  });
  mail_(list[0].staff_email,
    '[Voltake ClaimPro] Bayaran tuntutan telah direkod',
    'Syarikat merekod bayaran pada ' + dateStr_(list[0].paid_date) + ':\n' + lines.join('\n') +
    '\n\nSila semak akaun bank anda. Jika dah terima, sahkan setiap tuntutan di: ' + portalLink_(s, '#/') + MAIL_FOOT);
}

/** Admin/Head of HR ubah atau padam tuntutan staf (sistem lama benarkan; sistem baharu wajib sebab + maklum staf). */
function notifyStaffAdminChange_(ss, claim, by, apa, sebab, diff) {
  var s = settingsMap_(ss);
  mail_(claim.staff_email,
    '[Voltake ClaimPro] Tuntutan ' + claim.claim_id + ' ' + apa + ' oleh HR',
    'Tuntutan ' + textVal_(claim.jenis) + ' RM ' + Number(claim.amaun_rm).toFixed(2) + ' anda telah ' + apa + ' oleh ' + (by.nama || 'Admin HR') + '.\nSebab: ' + sebab +
    (diff ? '\nPerubahan: ' + diff : '') + '\n\n' + (apa === 'dipadam' ? 'Hubungi HR jika ada pertanyaan.' : 'Lihat di: ' + portalLink_(s, '#/c/' + encodeURIComponent(claim.claim_id))) + MAIL_FOOT);
}

function notifyBeza_(ss, claim) {
  var s = settingsMap_(ss);
  mail_(s.admin_notify_emails,
    '[Voltake ClaimPro] Beza bayaran ' + claim.claim_id,
    claim.staff_name + ' mengesahkan terima RM ' + Number(claim.received_amount_rm).toFixed(2) + ' bagi tuntutan lulus RM ' + Number(claim.amaun_rm).toFixed(2) + '. Jumlah berbeza, sila semak.\n\n' + portalLink_(s, '#/laporan') + MAIL_FOOT);
}

// ---------------------------------------------------------------- kerja berjadual

/**
 * Auto-sah (keputusan pemilik 08/12/2026): tuntutan Lulus yang syarikat dah rekod bayaran PENUH (bukti ada) dan staf
 * tak sahkan dalam Settings.auto_sah_hari hari (lalai 14) selepas bayaran direkod -> Dibayar.
 * Jumlah & tarikh diterima = jumlah & tarikh bayaran syarikat; received_auto = TRUE; direkod dalam Approvals,
 * AuditLog dan staf diemel. Bayaran SEPARA atau tanpa bukti bayaran TIDAK disahkan automatik (masih ada baki).
 * Dipanggil oleh dailyReminders (tiada trigger baharu). Pulang bilangan tuntutan disahkan.
 */
function autoConfirmPaid_(ss) {
  var s = settingsMap_(ss);
  var days = s.auto_sah_hari === undefined || s.auto_sah_hari === '' ? 14 : parseInt(s.auto_sah_hari, 10);
  if (!isFinite(days) || days <= 0) return 0;
  var sh = sheet_(ss, 'Claims');
  var today = todayIso_();
  var done = [];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = readTable_(sh);
    if (t.header.indexOf('received_auto') < 0) { Logger.log('autoConfirmPaid_: lajur received_auto tiada, jalankan setupSystem()'); return 0; }
    t.rows.forEach(function (r) {
      if (isDeleted_(r) || !String(r.claim_id)) return;
      var due = autoSahDate_(r, days);
      if (!due || due > today) return;
      var amount = round2_(r.paid_amount_rm);
      var fields = {
        status: 'Dibayar', received_date: dateStr_(r.paid_date) || today, received_amount_rm: amount, received_proof_file_id: '',
        beza_bayaran: amount !== round2_(r.amaun_rm) ? 'TRUE' : 'FALSE', received_auto: 'TRUE', updated_at: nowIso_(), updated_by: 'system'
      };
      updateRowObj_(sh, t.header, r._row, fields);
      addApproval_(ss, String(r.claim_id), 'Lulus', 'Dibayar', 'system',
        'Disahkan automatik: staf tidak sahkan dalam ' + days + ' hari selepas bayaran syarikat RM ' + amount.toFixed(2) + ' direkod');
      done.push(Object.assign({}, r, fields));
    });
  } finally {
    lock.releaseLock();
  }
  done.forEach(function (c) {
    audit_('system', 'AUTO_CONFIRM', String(c.claim_id), 'diterima=' + c.received_amount_rm + '; selepas ' + days + ' hari');
    mail_(c.staff_email, '[Voltake ClaimPro] Tuntutan ' + c.claim_id + ' disahkan automatik',
      'Tuntutan ' + textVal_(c.jenis) + ' RM ' + Number(c.amaun_rm).toFixed(2) + ' anda telah ditanda Dibayar secara automatik kerana syarikat merekod bayaran RM ' +
      Number(c.received_amount_rm).toFixed(2) + ' pada ' + dateStr_(c.paid_date) + ' dan tiada pengesahan dalam ' + days + ' hari.\n\n' +
      'Jika anda BELUM terima bayaran ini, hubungi HR segera.\nLihat di: ' + portalLink_(s, '#/c/' + encodeURIComponent(String(c.claim_id))) + MAIL_FOOT);
  });
  Logger.log('autoConfirmPaid_: ' + done.length + ' tuntutan disahkan automatik');
  return done.length;
}

/** Harian 9:00: auto-sah dahulu, kemudian peringatan kepada staf bila claim Lulus belum disahkan selepas N hari (F-52). Ulang setiap 7 hari. */
function dailyReminders() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  try { autoConfirmPaid_(ss); } catch (e) { Logger.log('autoConfirmPaid_ gagal: ' + e); }
  var s = settingsMap_(ss);
  var days = parseInt(s.reminder_hari, 10) || 14;
  var sh = sheet_(ss, 'Claims');
  var t = readTable_(sh);
  var now = Date.now();
  var sent = 0;
  t.rows.forEach(function (r) {
    if (isDeleted_(r) || String(r.status) !== 'Lulus') return;
    var approved = Date.parse(isoStr_(r.approved_at));
    if (isNaN(approved) || now - approved < days * 864e5) return;
    var last = Date.parse(isoStr_(r.peringatan_at));
    if (!isNaN(last) && now - last < 7 * 864e5) return;
    if (mail_(r.staff_email, '[Voltake ClaimPro] Peringatan: sahkan terima bayaran ' + r.claim_id,
      'Tuntutan ' + r.jenis + ' RM ' + Number(r.amaun_rm).toFixed(2) + ' anda telah diluluskan lebih ' + days + ' hari lalu. Jika dah terima bayaran, sila sahkan di: ' +
      portalLink_(s, '#/c/' + encodeURIComponent(String(r.claim_id))) + MAIL_FOOT)) {
      updateRowObj_(sh, t.header, r._row, { peringatan_at: nowIso_() });
      sent++;
    }
  });
  Logger.log('dailyReminders: ' + sent + ' peringatan dihantar');
  return sent;
}

/** Bulanan (1hb 8:00): laporan beza bayaran bulan lepas kepada Settings.head_report_email (Head of HR). */
function monthlyBezaReport() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  var s = settingsMap_(ss);
  var d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  var prev = Utilities.formatDate(d, VP_TZ, 'yyyy-MM');
  var rows = readTable_(sheet_(ss, 'Claims')).rows.filter(function (r) {
    return !isDeleted_(r) && String(r.status) === 'Dibayar' && String(r.beza_bayaran).toUpperCase() === 'TRUE' && dateStr_(r.received_date).slice(0, 7) === prev;
  });
  if (!rows.length || !s.head_report_email) { Logger.log('monthlyBezaReport: ' + rows.length + ' kes, tiada emel dihantar'); return rows.length; }
  var lines = rows.map(function (r) {
    return r.claim_id + ' | ' + r.staff_name + ' | lulus RM ' + Number(r.amaun_rm).toFixed(2) + ' | diterima RM ' + Number(r.received_amount_rm).toFixed(2);
  });
  mail_(s.head_report_email, '[Voltake ClaimPro] Laporan beza bayaran ' + prev, rows.length + ' tuntutan dengan jumlah diterima berbeza:\n\n' + lines.join('\n') + MAIL_FOOT);
  return rows.length;
}

/**
 * Harian 2:00: pindahkan tuntutan Dibayar > ARCHIVE_AFTER_MONTHS bulan ke tab Archive_<tahun tarikh> (BSD 8).
 * Simpan 7 tahun (sahkan keperluan LHDN). Padam dari tab Claims hanya selepas salinan berjaya.
 * 11/12/2026: 24 -> 12 bulan (tab Claims kekal kecil = semua action lebih laju). Had ARCHIVE_MAX_PER_RUN
 * baris satu larian (elak had 6 minit pada larian pertama); baki dipindah malam berikutnya.
 * Nilai teks disanitize semula semasa salin (teks "=..." tak jadi formula dalam tab Archive).
 */
var ARCHIVE_AFTER_MONTHS = 12;
var ARCHIVE_MAX_PER_RUN = 300;

function dailyArchive() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  var sh = sheet_(ss, 'Claims');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = readTable_(sh);
    var cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - ARCHIVE_AFTER_MONTHS);
    var cut = Utilities.formatDate(cutoff, VP_TZ, 'yyyy-MM-dd');
    var old = t.rows.filter(function (r) {
      return !isDeleted_(r) && String(r.status) === 'Dibayar' && dateStr_(r.received_date) && dateStr_(r.received_date) < cut;
    });
    var moved = 0;
    // dari bawah supaya nombor baris kekal sah
    old.sort(function (a, b) { return b._row - a._row; }).slice(0, ARCHIVE_MAX_PER_RUN).forEach(function (r) {
      var year = dateStr_(r.tarikh).slice(0, 4) || 'tanpa-tarikh';
      var arch = ss.getSheetByName('Archive_' + year) || ss.insertSheet('Archive_' + year);
      if (!arch.getLastColumn()) { arch.getRange(1, 1, 1, t.header.length).setValues([t.header]); arch.setFrozenRows(1); }
      var line = t.header.map(function (h) { return r[h] === undefined ? '' : sanitizeForSheet(r[h]); });
      arch.getRange(arch.getLastRow() + 1, 1, 1, t.header.length).setValues([line]);
      sh.deleteRow(r._row);
      moved++;
    });
    Logger.log('dailyArchive: ' + moved + ' tuntutan diarkib' + (old.length > moved ? ', baki ' + (old.length - moved) + ' esok' : ''));
    return moved;
  } finally {
    lock.releaseLock();
  }
}
