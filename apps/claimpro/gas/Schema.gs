/**
 * Schema.gs - struktur tab VP-ClaimPro (BSD 3.6) + seed (BSD 6).
 * Tambahan atas BSD 3.6 (dicatat dalam BSD): Claims.staff_id, submitted_at, approved_by_name,
 * peringatan_at; tab Settings (emel pemberitahuan, URL portal).
 */

var AUDIT_FIELDS = ['created_at', 'created_by', 'updated_at', 'updated_by', 'deleted', 'deleted_reason'];

var CLAIM_HEADERS = [
  'claim_id', 'staff_email', 'staff_id', 'staff_name', 'department', 'tarikh', 'jenis', 'pax', 'sesi_makan', 'keterangan', 'amaun_rm',
  'receipt_file_id', 'status', 'submitted_at', 'approved_by', 'approved_by_name', 'approved_at', 'sebab_tolak',
  'received_date', 'received_amount_rm', 'received_proof_file_id', 'beza_bayaran', 'peringatan_at',
  // Bukti bayaran SYARIKAT (direkod Admin HR / Head of HR sebagai evidence; tambahan 20/11/2026).
  // Tidak menukar status: staf tetap sahkan terima (Lulus -> Dibayar).
  'paid_proof_file_id', 'paid_by', 'paid_by_name', 'paid_date', 'paid_amount_rm', 'paid_recorded_at',
  // 08/12/2026: cap jari SHA-256 setiap resit (sejajar dengan receipt_file_id, untuk semakan resit pendua) dan
  // tanda tuntutan yang disahkan automatik oleh sistem (staf tak sahkan dalam auto_sah_hari selepas bayaran penuh)
  'receipt_hashes', 'received_auto'
];

var SCHEMA = {
  ClaimTypes: ['jenis', 'had_rm', 'had_tahunan_rm', 'guna_sesi_makan', 'perlu_resit', 'aktif'].concat(AUDIT_FIELDS),
  Claims: CLAIM_HEADERS.concat(AUDIT_FIELDS),
  Approvals: ['id', 'claim_id', 'dari_status', 'ke_status', 'oleh_email', 'ts', 'catatan'],
  Settings: ['key', 'value', 'nota'],
  // 09/12/2026: sesi makan & kadar (RM setiap pax) diurus admin di portal (Laporan > Jenis tuntutan).
  // kod = nilai yang disimpan dalam Claims.sesi_makan (tak berubah); label & kadar boleh diubah; aktif=FALSE = tak boleh dipilih lagi
  MealSessions: ['kod', 'label', 'kadar_rm', 'aktif', 'susunan'].concat(AUDIT_FIELDS),
  AuditLog: ['ts', 'email', 'tindakan', 'sasaran', 'butiran'],
  _Counters: ['key', 'value']
};

var STATUSES = ['Draf', 'Dihantar', 'Lulus', 'Ditolak', 'Dibayar'];

// Jenis tuntutan ikut sistem ClaimPro lama (voltake-energy/claimpro Code.gs: ALLOWED_TYPES), susunan sama.
// Peraturan lama dibawa sebagai data (admin boleh ubah di portal, Laporan > Jenis tuntutan):
//   - Perubatan: had tahunan RM350 setiap staf (ANNUAL_MEDICAL_LIMIT), ikut tahun tarikh perbelanjaan
//   - Makan & Minum: had ikut sesi x pax; sesi & kadar dalam tab MealSessions (asal MEAL_RATE_SIANG/MALAM/BOTH;
//     keputusan pemilik 09/12/2026: hanya sesi Malam RM15 aktif)
//   - semua jenis: sekurang-kurangnya satu resit semasa hantar (handleSubmitClaim)
var TYPE_SEED = [
  // jenis,           perlu_resit, had_tahunan_rm, guna_sesi_makan
  ['Perjalanan',      true,        '',             false],
  ['Makan & Minum',   true,        '',             true],
  ['Keraian',         true,        '',             false],
  ['Penginapan',      true,        '',             false],
  ['Perubatan',       true,        350,            false],
  ['Lain-lain',       true,        '',             false]
];
// Nama lama yang mungkin wujud dari seed versi awal portal (dibetulkan oleh syncOldClaimRules)
var TYPE_ALIASES = { 'Makan & Minum': ['Makan & Minuman', 'Makan'] };

var SETTINGS_SEED = [
  ['portal_url', '', 'Alamat portal untuk pautan dalam emel, contoh https://portal.voltake.com'],
  ['admin_notify_emails', '', 'Emel penerima "tuntutan baru" & "beza bayaran" (pisah dengan koma). Contoh peti emel HR'],
  ['head_report_email', '', 'Penerima laporan bulanan beza bayaran (Head of HR)'],
  ['reminder_hari', '14', 'Peringatan emel kepada staf bila claim Lulus belum disahkan selepas N hari'],
  ['auto_sah_hari', '14', 'Tuntutan Lulus yang syarikat dah bayar PENUH disahkan automatik (Dibayar) jika staf tak sahkan dalam N hari selepas bayaran direkod. 0 = matikan']
];
// Kunci lama kadar_makan_siang/malam/kedua (Settings) tak digunakan lagi sejak tab MealSessions (09/12/2026).

// Seed tab MealSessions: kod, label, kadar_rm, aktif. Kod lama dikekalkan supaya tuntutan lama masih berlabel.
var MEAL_SESSION_SEED = [
  ['siang', 'Siang', 10, false],
  ['malam', 'Malam', 15, true],
  ['siang+malam', 'Siang + Malam', 25, false]
];

var VALIDATIONS = [
  ['Claims', 'status', STATUSES],
  ['Claims', 'deleted', ['TRUE', 'FALSE']],
  ['ClaimTypes', 'perlu_resit', ['TRUE', 'FALSE']],
  ['ClaimTypes', 'aktif', ['TRUE', 'FALSE']],
  ['ClaimTypes', 'guna_sesi_makan', ['TRUE', 'FALSE']],
  ['MealSessions', 'aktif', ['TRUE', 'FALSE']]
];
// Lajur yang dulu ada senarai tetap; validasi dibuang oleh setupSystem (sesi makan kini boleh ditambah admin)
var VALIDATIONS_REMOVED = [['Claims', 'sesi_makan']];

function buildSeed_(tab, ctx) {
  var audit = { created_at: ctx.now, created_by: ctx.by, updated_at: ctx.now, updated_by: ctx.by, deleted: 'FALSE', deleted_reason: '' };
  var align = function (tabName, obj) { return SCHEMA[tabName].map(function (h) { return Object.prototype.hasOwnProperty.call(obj, h) ? obj[h] : ''; }); };
  if (tab === 'ClaimTypes') {
    return TYPE_SEED.map(function (t) {
      return align('ClaimTypes', Object.assign({ jenis: t[0], had_rm: '', had_tahunan_rm: t[2], guna_sesi_makan: t[3] ? 'TRUE' : 'FALSE', perlu_resit: t[1] ? 'TRUE' : 'FALSE', aktif: 'TRUE' }, audit));
    });
  }
  if (tab === 'Settings') {
    return SETTINGS_SEED.map(function (s) { return align('Settings', { key: s[0], value: s[1], nota: s[2] }); });
  }
  if (tab === 'MealSessions') {
    return MEAL_SESSION_SEED.map(function (m, i) {
      return align('MealSessions', Object.assign({ kod: m[0], label: m[1], kadar_rm: m[2], aktif: m[3] ? 'TRUE' : 'FALSE', susunan: i + 1 }, audit));
    });
  }
  return null;
}
