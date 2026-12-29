/** Notify.gs - emel alert dan peringatan mingguan (F-99). Satu emel setiap checklist, bukan setiap medan. */

function senaraiEmel_(v) {
  return String(v || '').split(/[,;\s]+/).map(function (s) { return normEmail_(s); }).filter(function (s, i, a) { return s && a.indexOf(s) === i; });
}

function hantarEmel_(to, subject, body) {
  var list = senaraiEmel_(to);
  if (!list.length) return false;
  try {
    MailApp.sendEmail({ to: list.join(','), subject: subject, body: body + '\n\nEmel automatik Voltake Portal.', name: 'Voltake Checklist' });
    return true;
  } catch (e) {
    Logger.log('Emel gagal: ' + e);
    return false;
  }
}

function pautan_(s, hash) {
  var u = String(s.portal_url || '').replace(/\/+$/, '');
  return u ? '\n\nBuka: ' + u + '/checklist/#/' + hash : '';
}
function tarikhMs_(iso) { return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4); }

/** Emel ringkasan satu checklist. tanda = Flags beralert; isu = isu High baharu. */
function emelAlert_(s, plant, rec, tanda, isu) {
  var tarikh = tarikhMs_(dateStr_(rec.tarikh));
  var baris = [];
  if (tanda.length) baris.push('Perlu perhatian (' + tanda.length + '):\n' + tanda.map(function (t) {
    return '- ' + t.label + ': ' + t.nilai + (t.had ? ' (' + t.had + ')' : '') + '\n  Catatan: ' + (t.catatan || '-');
  }).join('\n'));
  if (isu.length) baris.push('Isu High baharu (' + isu.length + '):\n' + isu.map(function (i) { return '- ' + i.issue_id + ': ' + i.butiran; }).join('\n'));
  return hantarEmel_(plant.emel_alert, '[Checklist] ' + unsanitize_(plant.nama) + ' ' + tarikh + ' - ' + (tanda.length + isu.length) + ' perkara',
    'Plant    : ' + unsanitize_(plant.nama) + '\nTarikh   : ' + tarikh + ' (minggu ' + rec.minggu_iso + ')\nPIC      : ' + unsanitize_(rec.pic_nama) +
    '\nRekod    : ' + rec.checklist_id + '\n\n' + baris.join('\n\n') + pautan_(s, 'rekod/' + rec.checklist_id));
}

/** Plant aktif tanpa checklist lengkap (termasuk gambar) pada minggu yang mengandungi `tarikh`. */
function plantBelum_(ss, tarikh) {
  var w = mingguIso_(tarikh);
  var ada = {};
  barisHidup_(ss, 'Checklists').forEach(function (r) {
    if (String(r.status) !== 'Memuat naik' && Number(r.tahun_iso) === w.tahun && Number(r.minggu_iso) === w.minggu) ada[r.plant_code] = true;
  });
  return barisHidup_(ss, 'Plants').filter(function (p) {
    return String(p.status) === 'aktif' && !ada[p.plant_code] && dateStr_(p.tarikh_mula) <= tambahHari_(w.mula, 6);
  });
}

/** Trigger harian 09:00: Jumaat (Settings.hari_peringatan) = belum submit; Isnin = terlepas minggu lepas. */
function semakMinggu() {
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  return semakMingguPada_(ss, todayIso_());
}

function semakMingguPada_(ss, hari) {
  var s = settings_(ss);
  var dow = new Date(hari + 'T00:00:00Z').getUTCDay() || 7;
  var hantar = [];
  function satu(jenis, tarikh, tajuk, ayat) {
    var list = plantBelum_(ss, tarikh);
    if (!list.length) return;
    var w = mingguIso_(tarikh);
    var ok = hantarEmel_(s.emel_peringatan, '[Checklist] ' + tajuk + ' minggu ' + w.minggu + ' (' + list.length + ' plant)',
      ayat + ' minggu ' + w.minggu + ' (' + tarikhMs_(w.mula) + ' hingga ' + tarikhMs_(tambahHari_(w.mula, 6)) + '):\n\n' +
      list.map(function (p) { return '- ' + unsanitize_(p.nama); }).join('\n') + pautan_(s, ''));
    audit_('system', jenis, w.tahun + '-W' + w.minggu, { plant: list.map(function (p) { return p.plant_code; }), emel: ok });
    hantar.push(jenis);
  }
  if (dow === Number(s.hari_peringatan || 5)) satu('PERINGATAN', hari, 'Belum submit', 'Plant berikut belum ada checklist');
  if (dow === 1) satu('TERLEPAS', tambahHari_(hari, -7), 'Terlepas', 'Plant berikut tiada checklist untuk');
  return hantar;
}
