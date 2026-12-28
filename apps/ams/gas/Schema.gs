/**
 * Schema.gs - struktur tab VP-AMS (BSD 3.5) + seed (BSD 6).
 *
 * Dibina ikut sistem AMS lama (voltake-energy/AMS: Appscript/Code.gs + index.html), dibaca 20/11/2026:
 *   MASTERLIST       -> Assets (lajur lama: No, Category, Make, Model, Serial No, Location Origin, Expired Date, Cert,
 *                       Calibration By, Test Set Picture, Current Location, Current Holder, Last Audit Date,
 *                       Audit Status, Remark, Audit Picture, Status Pinjaman)
 *   CALIBRATION LOG  -> CalibrationLog
 *   Log Mobiliti Aset-> Movements (satu baris setiap aset dipinjam; Dipinjam -> Menunggu pengesahan -> Selesai)
 *   audit bulanan    -> Audits (setiap rekod disimpan; Assets simpan audit terkini untuk papan pemuka)
 *   ID PASSWORD      -> TIDAK WUJUD (login Google SSO)
 * Tambahan atas BSD 3.5 (dicatat dalam BSD): lokasi_asal/lokasi_semasa, pemegang_*, status_pinjaman, audit terkini
 * dalam Assets; Movements.kumpulan, keadaan_akhir, lokasi_akhir; tab Settings.
 * 21/12/2026: kenderaan dipindah dari Compliance ke AMS (jenis_aset = Kenderaan, no. plat dalam serial_no), Rak/Level,
 * PIC kenderaan, roadtax, nama lokasi kenderaan, audit kandungan kenderaan, sync dari sistem AMS lama.
 */

var AUDIT_FIELDS = ['created_at', 'created_by', 'updated_at', 'updated_by', 'deleted', 'deleted_reason'];

var ASSET_HEADERS = [
  'asset_no', 'kategori', 'make', 'model', 'serial_no', 'lokasi_asal', 'lokasi_semasa',
  'pemegang_email', 'pemegang_nama', 'status_pinjaman',
  'calib_date', 'calib_expiry', 'calib_by', 'cert_file_id', 'photo_file_id',
  'last_audit_date', 'audit_status', 'audit_remark', 'audit_photo_file_id', 'catatan'
];

var MOVEMENT_HEADERS = [
  'movement_id', 'kumpulan', 'asset_no', 'peminjam_email', 'peminjam_nama', 'nama_projek', 'lokasi', 'tarikh_pinjam',
  'tempoh_hari', 'keadaan_pinjam', 'catatan_pinjam', 'tarikh_pulang', 'keadaan_pulang', 'catatan_pulang',
  'return_photo_file_id', 'status', 'approved_by', 'approved_by_name', 'approved_at', 'keadaan_akhir', 'lokasi_akhir', 'peringatan_at',
  // 08/12/2026: troli guna tarikh pinjam & tarikh jangka pulang (date picker), bukan bilangan hari
  'tarikh_mula', 'tarikh_jangka_pulang',
  // 11/12/2026: lanjut tarikh (tarikh jangka pulang asal + bilangan lanjutan diluluskan)
  'tarikh_jangka_asal', 'bil_lanjut'
];

// 11/12/2026: permohonan lanjut tarikh pulang (peminjam mohon, admin lulus / tolak; admin boleh lanjut bagi pihak).
// Satu baris setiap aset; `kumpulan` = permohonan yang dihantar bersama. Sejarah kekal (tarikh asal tidak ditimpa).
var EXTENSION_HEADERS = [
  'ext_id', 'kumpulan', 'movement_id', 'asset_no', 'peminjam_email', 'peminjam_nama',
  'tarikh_asal', 'tarikh_mohon', 'tarikh_lulus', 'sebab', 'status', 'lewat_semasa_mohon', 'oleh_admin', 'amaran',
  'catatan_admin', 'decided_by', 'decided_by_name', 'decided_at'
];

// 11/12/2026: tempahan awal aset untuk tarikh akan datang (satu baris setiap aset).
var RESERVATION_HEADERS = [
  'res_id', 'kumpulan', 'asset_no', 'pemohon_email', 'pemohon_nama', 'nama_projek', 'lokasi',
  'tarikh_mula', 'tarikh_akhir', 'status', 'movement_id', 'catatan', 'dibatal_oleh', 'sebab_batal'
];

// 21/12/2026: lajur baharu DITAMBAH SELEPAS AUDIT_FIELDS. setupSystem tambah lajur yang tiada di HUJUNG baris header,
// jadi Sheet sedia ada dan Sheet baharu dapat susunan yang sama.
//   rak, level      tempat simpan tetap peralatan (teks bebas, pilihan)
//   no_lama         "No" dalam sistem AMS lama (untuk sync); kosong = aset dicipta dalam sistem baharu / import pertama
// 21/12/2026: kenderaan dipindah ke tab Kenderaan sendiri. Lajur kenderaan lama dalam Assets (jenis_aset, pic_*, roadtax_*,
// nama_lokasi) dibuang oleh setupSystem selepas data dipindah (pindahKenderaan_).
//   tak_perlu_kalibrasi  TRUE = barang yang tak perlu kalibrasi: tiada status luput, tiada amaran (25/12/2026)
var ASSET_EXTRA = ['rak', 'level', 'no_lama', 'tak_perlu_kalibrasi'];

// 25/12/2026: tarikh luput kalibrasi yang DIAKUI peminjam semasa pinjam / mohon lanjut (kosong = kalibrasi sah masa itu)
var MOVEMENT_EXTRA = ['kalibrasi_luput'];

// Kenderaan (21/12/2026). kenderaan_no K1, K2...; no_plat; jenis (Kereta, Motosikal, Pikap, Van, Lori...);
//   lokasi = lokasi kenderaan; pic_nama/pic_email (taip; AMS tiada senarai staf); roadtax_* = tarikh + dokumen terkini
//   (sejarah dalam RoadtaxLog); nama_lokasi = nama lokasi peralatan yang dipadankan ke kenderaan ini, pisah " | ";
//   photo_file_id = gambar terkini (gambar audit terakhir); last_audit_date/audit_status/audit_remark = audit terakhir.
var VEHICLE_HEADERS = ['kenderaan_no', 'no_plat', 'jenis', 'make', 'model', 'lokasi', 'pic_nama', 'pic_email', 'roadtax_expiry',
  'roadtax_file_id', 'nama_lokasi', 'photo_file_id', 'last_audit_date', 'audit_status', 'audit_remark', 'audit_photo_file_id', 'catatan'];

var SCHEMA = {
  Assets: ASSET_HEADERS.concat(AUDIT_FIELDS, ASSET_EXTRA),
  CalibrationLog: ['log_id', 'asset_no', 'tarikh_kalibrasi', 'tarikh_luput', 'calib_by', 'cert_file_id', 'catatan'].concat(AUDIT_FIELDS),
  Audits: ['audit_id', 'asset_no', 'tarikh', 'keadaan', 'lokasi_ditemui', 'photo_file_id', 'catatan', 'auditor_email', 'auditor_nama'].concat(AUDIT_FIELDS),
  Movements: MOVEMENT_HEADERS.concat(AUDIT_FIELDS, MOVEMENT_EXTRA),
  Extensions: EXTENSION_HEADERS.concat(AUDIT_FIELDS),
  Reservations: RESERVATION_HEADERS.concat(AUDIT_FIELDS),
  // 21/12/2026: sejarah roadtax (setiap kemas kini satu baris; dokumen lama kekal)
  RoadtaxLog: ['log_id', 'asset_no', 'tarikh_tamat', 'file_id', 'catatan', 'oleh_nama'].concat(AUDIT_FIELDS),
  // 21/12/2026: kenderaan + audit kenderaan dalam tab sendiri
  Kenderaan: VEHICLE_HEADERS.concat(AUDIT_FIELDS),
  AuditKenderaan: ['audit_id', 'kenderaan_no', 'tarikh', 'keadaan', 'catatan', 'photo_file_id', 'auditor_email', 'auditor_nama'].concat(AUDIT_FIELDS),
  // 21/12/2026: semakan kandungan setiap audit kenderaan (satu baris setiap barang; audit_id = baris AuditKenderaan)
  AuditKandungan: ['audit_id', 'kenderaan_no', 'asset_no', 'status', 'catatan'].concat(AUDIT_FIELDS),
  // 28/12/2026: servis & repair kenderaan, satu baris setiap repair (Maintenance.gs). pic_nama = PIC masa rekod dibuat;
  //   kos dikira ikut tarikh_siap, status Siap sahaja. Keadaan kenderaan dikira dari rekod terbuka, tidak disimpan.
  Maintenance: ['maint_id', 'kenderaan_no', 'pic_nama', 'status', 'tarikh_lapor', 'jenis', 'komponen', 'masalah', 'tahap', 'odometer', 'bengkel', 'tarikh_hantar',
    'tarikh_siap', 'kerja_dibuat', 'kos', 'no_invois', 'quotation_file_id', 'invois_file_id', 'gambar_file_id', 'dilapor_nama', 'dilapor_email', 'sebab_batal'].concat(AUDIT_FIELDS),
  // 21/12/2026: salinan terakhir setiap baris sistem lama yang disync (asas perbandingan 3 hala). Jangan edit.
  _SyncLama: ['no_lama', 'asset_no', 'data', 'synced_at'],
  Settings: ['key', 'value', 'nota'],
  AuditLog: ['ts', 'email', 'tindakan', 'sasaran', 'butiran'],
  _Counters: ['key', 'value']
};

// Nilai pilihan ikut sistem lama
var STATUS_PINJAMAN = ['Tersedia', 'Dipinjam', 'Menunggu pengesahan'];
var AUDIT_KEADAAN = ['Baik', 'Rosak', 'Hilang'];                          // confirmAuditAction
var KEADAAN_PINJAM = ['Baik', 'Ada kerosakan sedikit'];                   // mob-kondisi
var KEADAAN_PULANG = ['Baik', 'Rosak'];                                    // return-condition (Rosak = rosak / hilang komponen)
var KEADAAN_AKHIR = ['Baik', 'Rosak', 'Hilang komponen'];                 // approval-condition
var MOVEMENT_STATUS = ['Dipinjam', 'Menunggu pengesahan', 'Selesai'];
var EXT_STATUS = ['Menunggu', 'Lulus', 'Ditolak', 'Dibatal'];
var RES_STATUS = ['Aktif', 'Diambil', 'Dibatal', 'Luput'];
var JENIS_ASET = ['Peralatan', 'Kenderaan'];
var KEADAAN_KENDERAAN = ['Baik', 'Rosak'];
var STATUS_KANDUNGAN = ['Ada', 'Tiada', 'Rosak'];
var MAINT_STATUS = ['Dilapor', 'Di bengkel', 'Siap', 'Dibatal'];
var MAINT_JENIS = ['Servis', 'Repair', 'Tayar', 'Kemalangan', 'Lain-lain'];
var MAINT_TAHAP = ['Boleh guna', 'Perlu dibaiki'];

var SETTINGS_SEED = [
  ['portal_url', '', 'Alamat portal untuk pautan dalam emel, contoh https://portal.voltake.com'],
  ['admin_notify_emails', '', 'Emel admin aset (pisah dengan koma): pemulangan menunggu pengesahan + laporan Isnin'],
  ['amaran_kalibrasi_hari', '30', 'Kalibrasi tamat dalam N hari dikira "hampir luput" (sistem lama: Lagi Sebulan = 30)'],
  ['ulang_peringatan_lewat_hari', '3', 'Pinjaman lewat: emel peringatan kepada peminjam DAN admin pada hari pertama lewat, kemudian setiap N hari'],
  ['roadtax_notify_emails', '', 'Emel HR + Strategic Planning (pisah dengan koma): laporan roadtax kenderaan setiap Isnin. Kosong = guna admin_notify_emails']
];

// Tetapan yang tidak lagi dibaca. Baris sedia ada dalam Sheet kekal; setupSystem tukar nota sahaja.
var SETTINGS_LAMA = {
  sekat_pinjam_luput: 'TIDAK DIGUNAKAN sejak 25/12/2026: aset luput kalibrasi boleh dipinjam, peminjam perlu buat pengakuan. Baris ini boleh dibuang.'
};

var VALIDATIONS = [
  ['Assets', 'status_pinjaman', STATUS_PINJAMAN],
  ['Assets', 'audit_status', [''].concat(AUDIT_KEADAAN)],
  ['Assets', 'deleted', ['TRUE', 'FALSE']],
  ['Kenderaan', 'audit_status', [''].concat(KEADAAN_KENDERAAN)],
  ['Kenderaan', 'deleted', ['TRUE', 'FALSE']],
  ['AuditKenderaan', 'keadaan', KEADAAN_KENDERAAN],
  ['AuditKandungan', 'status', STATUS_KANDUNGAN],
  ['Maintenance', 'status', MAINT_STATUS],
  ['Maintenance', 'jenis', MAINT_JENIS],
  ['Maintenance', 'tahap', [''].concat(MAINT_TAHAP)],
  ['Audits', 'keadaan', AUDIT_KEADAAN],
  ['Movements', 'status', MOVEMENT_STATUS],
  ['Extensions', 'status', EXT_STATUS],
  ['Reservations', 'status', RES_STATUS]
];

function buildSeed_(tab) {
  if (tab === 'Settings') {
    return SETTINGS_SEED.map(function (s) { return [s[0], s[1], s[2]]; });
  }
  return null;
}
