/**
 * Files.gs - fail GWR di Drive (BSD 5; TRD 6 "Drive").
 * - Folder VP-Files/GWR/<OMP|PSS>/<YYYY-MM>/<Lokasi>_<Klien>_<DDMMYYYY>/ (konsep sistem lama: satu folder setiap
 *   report, fail <folder>_Draft.pdf, _Final.pdf, _StaffSign, _ClientSign, _Image_<masa>_<n>), milik akaun sistem sahaja.
 *   Sistem lama: setiap gambar, tandatangan dan PDF dikongsi "ANYONE_WITH_LINK" -> TIDAK lagi.
 *   PDF final dihantar sebagai LAMPIRAN emel (BSD 5), bukan pautan Drive.
 * - Jenis fail disahkan dari ISI fail (magic bytes). ID fail tidak pernah diterima dari browser.
 */

var FILE_MAX_BYTES = 5 * 1024 * 1024;    // BSD 5: 5MB setiap gambar (pelayar kecilkan ke 1400px macam sistem lama)
var FILE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/webp': 'webp',
  'application/pdf': 'pdf'
};

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function byteAt_(bytes, i) { return (bytes[i] + 256) % 256; }

/** Kenal pasti jenis fail dari ISI. Pulang '' jika tak dikenali / tak dibenarkan. */
function sniffMime_(bytes) {
  if (bytes.length < 12) return '';
  var b = function (i) { return byteAt_(bytes, i); };
  if (b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF) return 'image/jpeg';
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47) return 'image/png';
  if (b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46) return 'application/pdf';
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return 'image/webp'; // RIFF....WEBP
  if (b(4) === 0x66 && b(5) === 0x74 && b(6) === 0x79 && b(7) === 0x70) { // 'ftyp'
    var brand = String.fromCharCode(b(8), b(9), b(10), b(11));
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].indexOf(brand) >= 0) return 'image/heic';
  }
  return '';
}

/**
 * Sahkan muat naik dari browser { nama, data(base64) }. Pulang { bytes, mime, ext }.
 * Tiada apa disimpan lagi. Buang httpError_(400) jika tak sah.
 */
function parseUpload_(up, label) {
  if (!up || typeof up.data !== 'string' || !up.data) throw httpError_(400, label + ': fail tiada');
  if (up.data.length > Math.ceil(FILE_MAX_BYTES * 4 / 3) + 16) throw httpError_(400, label + ': fail melebihi 5MB');
  var bytes;
  try { bytes = Utilities.base64Decode(up.data); } catch (e) { throw httpError_(400, label + ': fail rosak'); }
  if (bytes.length > FILE_MAX_BYTES) throw httpError_(400, label + ': fail melebihi 5MB');
  var mime = sniffMime_(bytes);
  if (!mime || !FILE_TYPES[mime]) throw httpError_(400, label + ': hanya JPG, PNG, HEIC, WEBP atau PDF dibenarkan');
  return { bytes: bytes, mime: mime, ext: FILE_TYPES[mime] };
}

/**
 * Nama folder report ikut sistem lama (gwrpss buildFolderName): <Lokasi>_<Klien>_<DDMMYYYY>.
 * Lokasi = bahagian sebelum koma pertama; huruf / nombor / _ sahaja.
 */
function reportFolderName_(r) {
  var loc = String(textVal_(r.location) || 'Location').split(',')[0].trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '') || 'Location';
  var cli = String(textVal_(r.client_company) || 'Client').trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_]/g, '') || 'Client';
  var d = dateStr_(r.tarikh);
  return loc + '_' + cli + '_' + (d ? d.slice(8, 10) + d.slice(5, 7) + d.slice(0, 4) : 'Date');
}

/**
 * Folder satu report: VP-Files/GWR/<DEPT>/<YYYY-MM tarikh kerja>/<Lokasi>_<Klien>_<DDMMYYYY>
 * (sistem lama: <Lokasi>_<Klien>_<DDMMYYYY> terus di bawah folder root, dikongsi awam; kini peribadi).
 */
function reportFolder_(r) {
  var root = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID'));
  var d = dateStr_(r.tarikh) || todayIso_();
  var month = childFolder_(childFolder_(childFolder_(root, 'GWR'), String(r.dept)), d.slice(0, 7));
  return childFolder_(month, reportFolderName_(r));
}

/**
 * Simpan fail report. kind: gambar | tandatangan (staf) | tandatangan_klien. Nama ikut sistem lama:
 *   <folder>_Image_<masa>_<n>.<ext>, <folder>_StaffSign.<ext>, <folder>_ClientSign.<ext>.
 * Report ID ditulis dalam keterangan fail Drive (mudah dijejak). Pulang fileId.
 */
function storeFile_(parsed, r, kind, n) {
  var base = reportFolderName_(r);
  var name = kind === 'gambar' ? base + '_Image_' + new Date().getTime() + '_' + (n || 0) + '.' + parsed.ext
    : base + (kind === 'tandatangan_klien' ? '_ClientSign.' : '_StaffSign.') + parsed.ext;
  var f = reportFolder_(r).createFile(Utilities.newBlob(parsed.bytes, parsed.mime, name));
  try { f.setDescription(String(r.report_id)); } catch (e) { /* tidak kritikal */ }
  return f.getId();
}

/** Simpan blob PDF yang dijana server (nama: <folder>_Draft.pdf / _Final.pdf). */
function storePdf_(blob, r) {
  var f = reportFolder_(r).createFile(blob);
  try { f.setDescription(String(r.report_id)); } catch (e) { /* tidak kritikal */ }
  return f.getId();
}

/** Muat naik pilihan: null jika tiada. */
function optUpload_(up, label) {
  return up ? parseUpload_(up, label) : null;
}

/** ID fail Drive dari URL lama (https://drive.google.com/file/d/<ID>/view, open?id=<ID>, uc?id=<ID>). */
function driveIdFromUrl_(v) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (!s) return '';
  var m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(s) || /[?&]id=([A-Za-z0-9_-]{20,})/.exec(s);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : '';
}

function trashFile_(fileId) {
  if (!fileId) return;
  try { DriveApp.getFileById(String(fileId)).setTrashed(true); } catch (e) { /* sudah tiada */ }
}

/** Baca fail untuk dihidang kepada pemilik/admin: { mime, nama, data(base64) }. */
/** data: URI untuk dibenam dalam HTML PDF. '' jika fail tiada. */
function dataUri_(fileId) {
  if (!fileId) return '';
  try {
    var f = DriveApp.getFileById(String(fileId));
    return 'data:' + f.getMimeType() + ';base64,' + Utilities.base64Encode(f.getBlob().getBytes());
  } catch (e) { return ''; }
}

function readFile_(fileId) {
  var file = DriveApp.getFileById(String(fileId));
  var blob = file.getBlob();
  return { mime: file.getMimeType(), nama: file.getName(), data: Utilities.base64Encode(blob.getBytes()) };
}
