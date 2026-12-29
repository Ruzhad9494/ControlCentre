/**
 * Files.gs - gambar checklist di Drive (BSD modul 6).
 * VP-Files/Checklist/<plant_code>/<YYYY>/<checklist_id>/. Private; dihidang melalui getFile dengan photo_id sahaja.
 */

var FOTO_MAX_BYTES = 5 * 1024 * 1024;

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function byteAt_(bytes, i) { return (bytes[i] + 256) % 256; }

/**
 * Sahkan gambar dari ISI fail. Hanya JPEG yang telah dikod semula oleh app: fail yang masih ada
 * blok EXIF (boleh mengandungi lokasi GPS) ditolak (TRD modul 7 #7).
 */
function bacaFoto_(data, label) {
  if (typeof data !== 'string' || !data) throw httpError_(400, label + ': gambar tiada');
  if (data.length > Math.ceil(FOTO_MAX_BYTES * 4 / 3) + 16) throw httpError_(400, label + ': gambar melebihi 5MB');
  var b;
  try { b = Utilities.base64Decode(data); } catch (e) { throw httpError_(400, label + ': gambar rosak'); }
  if (b.length < 12 || byteAt_(b, 0) !== 0xFF || byteAt_(b, 1) !== 0xD8 || byteAt_(b, 2) !== 0xFF) throw httpError_(400, label + ': hanya gambar JPEG dibenarkan');
  if (adaExif_(b)) throw httpError_(400, label + ': gambar masih ada maklumat lokasi. Ambil semula melalui app');
  return b;
}

/** Jalan melalui segmen JPEG sebelum data imej; cari APP1 (EXIF / XMP). */
function adaExif_(b) {
  var i = 2;
  while (i + 4 < b.length && byteAt_(b, i) === 0xFF) {
    var m = byteAt_(b, i + 1);
    if (m === 0xDA || m === 0xD9) return false;
    if (m === 0xE1) return true;
    i += 2 + byteAt_(b, i + 2) * 256 + byteAt_(b, i + 3);
  }
  return false;
}

function simpanFoto_(bytes, rec, nama) {
  var f = childFolder_(DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')), 'Checklist');
  [String(rec.plant_code), dateStr_(rec.tarikh).slice(0, 4), String(rec.checklist_id)].forEach(function (n) { f = childFolder_(f, n); });
  return f.createFile(Utilities.newBlob(bytes, 'image/jpeg', nama)).getId();
}
