/** Setup.gs - setupSystem() untuk VP-Checklist (BSD modul 7). Selamat dijalankan semula. */

function setupSystem() {
  checkConfig();
  var ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  assertEnvMatchesSpreadsheet_(ss);
  var report = [];
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    var baru = !sh;
    if (baru) sh = ss.insertSheet(name);
    var lastCol = sh.getLastColumn();
    var have = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    var kurang = SCHEMA[name].filter(function (h) { return have.indexOf(h) < 0; });
    if (kurang.length) sh.getRange(1, have.length + 1, 1, kurang.length).setValues([kurang]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#F3F6FA');
    var header = have.concat(kurang);
    (TEXT_COLUMNS[name] || []).forEach(function (f) {
      sh.getRange(2, header.indexOf(f) + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    });
    report.push(name + (baru ? ' (baru)' : kurang.length ? ' +' + kurang.join(',') : ''));
  });
  VALIDATIONS.forEach(function (v) {
    var sh = ss.getSheetByName(v[0]);
    var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(v[2], true).setAllowInvalid(false).build();
    sh.getRange(2, header.indexOf(v[1]) + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setDataValidation(rule);
  });
  var set = sheet_(ss, 'Settings');
  var t = readTable_(set);
  var ada = t.rows.map(function (r) { return String(r.key); });
  SETTINGS_SEED.forEach(function (row) { if (ada.indexOf(row[0]) < 0) appendObj_(set, t.header, { key: row[0], value: row[1], nota: row[2] }); });
  childFolder_(DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')), 'Checklist');
  var trig = ScriptApp.getProjectTriggers().map(function (x) { return x.getHandlerFunction(); });
  if (trig.indexOf('semakMinggu') < 0) ScriptApp.newTrigger('semakMinggu').timeBased().everyDays(1).atHour(9).create();
  Logger.log('setupSystem selesai: ' + report.join(' | '));
  Logger.log('Seterusnya: isi Settings (portal_url, emel_peringatan), kemudian import config plant dalam portal > Checklist > Plant.');
  return report;
}
