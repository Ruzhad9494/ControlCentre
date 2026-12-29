/** Schema.gs - tab VP-Checklist (BSD modul 4). Header = susunan lajur. */

var AUDIT_COLS = ['created_at', 'created_by', 'updated_at', 'updated_by', 'deleted', 'deleted_reason'];

var SCHEMA = {
  Plants: ['plant_code', 'nama', 'kapasiti', 'status', 'emel_alert', 'tarikh_mula'].concat(AUDIT_COLS),
  PlantConfig: ['config_id', 'plant_code', 'versi', 'config_json', 'dibuat_pada', 'dibuat_oleh'],
  Checklists: ['checklist_id', 'client_req_id', 'plant_code', 'config_id', 'tarikh', 'tahun_iso', 'minggu_iso', 'pic_email', 'pic_nama', 'saksi',
    'status', 'versi', 'bacaan_json', 'bil_flag', 'bil_gambar', 'alert_pada', 'diisi_pada', 'diterima_pada'].concat(AUDIT_COLS),
  ChecklistData: ['data_id', 'checklist_id', 'versi', 'data_json', 'sebab', 'disimpan_pada', 'disimpan_oleh'],
  Flags: ['flag_id', 'checklist_id', 'versi', 'plant_code', 'tarikh', 'key', 'label', 'kod', 'nilai', 'had', 'catatan'],
  Issues: ['issue_id', 'client_req_id', 'plant_code', 'checklist_id', 'key', 'butiran', 'criticality', 'status', 'tindakan', 'selesai_pada', 'selesai_oleh'].concat(AUDIT_COLS),
  IssueLog: ['ts', 'issue_id', 'checklist_id', 'status', 'catatan', 'oleh'],
  Photos: ['photo_id', 'client_photo_id', 'batch_id', 'checklist_id', 'jenis', 'slot', 'issue_id', 'kapsyen', 'file_id'].concat(AUDIT_COLS),
  Settings: ['key', 'value', 'nota'],
  AuditLog: ['ts', 'email', 'tindakan', 'sasaran', 'butiran'],
  _Counters: ['key', 'value']
};

var STATUS_PLANT = ['draf', 'aktif', 'tidak_aktif'];
var STATUS_CHECKLIST = ['Memuat naik', 'Dihantar', 'Dibetulkan'];
var STATUS_ISU = ['Terbuka', 'Dalam tindakan', 'Selesai'];
var CRITICALITY = ['Low', 'Medium', 'High'];
var JENIS_FOTO = ['wajib', 'tambahan', 'isu'];

var VALIDATIONS = [
  ['Plants', 'status', STATUS_PLANT],
  ['Checklists', 'status', STATUS_CHECKLIST],
  ['Issues', 'status', STATUS_ISU],
  ['Issues', 'criticality', CRITICALITY],
  ['Photos', 'jenis', JENIS_FOTO]
];

/** Lajur ID, tarikh dan JSON sebagai teks: Sheets jangan tukar jadi nombor / tarikh. */
var TEXT_COLUMNS = {
  Plants: ['plant_code', 'nama', 'kapasiti', 'emel_alert', 'tarikh_mula'],
  PlantConfig: ['config_id', 'plant_code', 'config_json', 'dibuat_pada'],
  Checklists: ['checklist_id', 'client_req_id', 'plant_code', 'config_id', 'tarikh', 'pic_nama', 'saksi', 'bacaan_json', 'alert_pada', 'diisi_pada', 'diterima_pada'],
  ChecklistData: ['data_id', 'checklist_id', 'data_json', 'sebab', 'disimpan_pada'],
  Flags: ['flag_id', 'checklist_id', 'plant_code', 'tarikh', 'key', 'label', 'nilai', 'had', 'catatan'],
  Issues: ['issue_id', 'client_req_id', 'plant_code', 'checklist_id', 'key', 'butiran', 'tindakan', 'selesai_pada'],
  IssueLog: ['ts', 'issue_id', 'checklist_id', 'catatan'],
  Photos: ['photo_id', 'client_photo_id', 'batch_id', 'checklist_id', 'slot', 'issue_id', 'kapsyen', 'file_id'],
  Settings: ['value']
};

var SETTINGS_SEED = [
  ['portal_url', '', 'Alamat portal, untuk pautan dalam emel'],
  ['emel_peringatan', '', 'Penerima peringatan minggu belum submit (pisah koma)'],
  ['hari_peringatan', '5', '1 = Isnin ... 5 = Jumaat ... 7 = Ahad'],
  ['jam_betulkan', '48', 'Tempoh PIC boleh betulkan rekod sendiri (jam selepas diterima server)']
];
