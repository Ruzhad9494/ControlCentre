# BSD: Voltake Operations Portal
Tarikh: 19/11/2026 | Versi: 1.3 (draf, dikemas kini 19/11/2026) | Rujuk: 01-PRD, 02-TRD, 03-AFD

## 1. Overview

Database: **Google Sheets**, satu spreadsheet baharu per modul + satu spreadsheet akses pusat. Semua dimiliki `systems@voltake.com`, tidak dikongsi kepada sesiapa selain admin IT, dan **tidak pernah** "Publish to Web". Hanya Apps Script modul masing-masing baca/tulis Sheet modul itu. Sebab pilih Sheets: zero-cost, data kekal berasingan per modul (permintaan pemilik), dan saiz data sekarang kecil. Kriteria pindah ke Supabase ada dalam TRD seksyen 7.

| Spreadsheet | Modul | Apps Script | Production | Staging |
|---|---|---|---|---|
| VP-Access | portal | `access` | VP-Access | VP-STG-Access |
| VP-HR | draftmohonkerja | `hr` | VP-HR | VP-STG-HR |
| VP-CostCalc | costcalculator | `costcalc` | VP-CostCalc | VP-STG-CostCalc |
| VP-GWR | gwr (OMP + PSS) | `gwr` | VP-GWR | VP-STG-GWR |
| VP-AMS | ams | `ams` | VP-AMS | VP-STG-AMS |
| VP-ClaimPro | claimpro | `claimpro` | VP-ClaimPro | VP-STG-ClaimPro |
| VP-Compliance | compliance-track | `compliance` | VP-Compliance | VP-STG-Compliance |
| VP-ClaimReport | claimreport | `claimreport` | VP-ClaimReport | VP-STG-ClaimReport |
| VP-Voltrack | voltrack | `voltrack` | VP-Voltrack | VP-STG-Voltrack |

### Konvensyen semua tab
- Baris 1 = header (nama `snake_case`, Bahasa Melayu/English ikut kod lama), freeze baris 1.
- Setiap tab data ada medan audit: `created_at` (ISO datetime, Asia/Kuala_Lumpur), `created_by` (email), `updated_at`, `updated_by`, `deleted` (TRUE/FALSE, soft delete), `deleted_reason`.
- `id` dijana server: `<PREFIX>-<YYYY>-<NNNNN>` guna `LockService` + counter dalam tab `_Counters`. Contoh `CLM-2027-00012`.
- Fail tidak disimpan dalam Sheet, hanya `*_file_id` (ID Google Drive).
- Rujukan staf guna `email` (kunci identiti SSO) + `staff_id` untuk paparan.
- Semua nilai input user lalu `sanitizeForSheet()` (prefix `'` jika bermula `= + - @`).

## 2. Data Model

```mermaid
erDiagram
  STAFF ||--o{ APPROLES : "ada"
  DEPTDEFAULTS }o--|| MODULES : "untuk"
  APPROLES }o--|| MODULES : "untuk"
  STAFF ||--o{ CLAIMS : "hantar"
  CLAIMS ||--o{ CLAIM_APPROVALS : "ada"
  CLAIMTYPES ||--o{ CLAIMS : "jenis"
  POSITIONS ||--o{ APPLICANTS : "dipohon"
  APPLICANTS ||--o{ INTERVIEWS : "ada"
  STAFF ||--o{ INTERVIEWS : "interviewer"
  STAFF ||--o{ GWR_REPORTS : "buat"
  VOLTRACK_PROJECTS ||--o{ GWR_REPORTS : "rujuk (pilihan)"
  VOLTRACK_PROJECTS ||--o{ ESTIMATES : "rujuk (pilihan)"
  VOLTRACK_PROJECTS ||--|| COMMERCIAL : "1:1"
  VOLTRACK_PROJECTS ||--|| OPERATION : "1:1"
  VOLTRACK_PROJECTS ||--|| CLAIM_PHASE : "1:1"
  VOLTRACK_PROJECTS ||--|| LOD : "1:1"
  ASSETS ||--o{ CALIBRATION_LOG : "ada"
  ASSETS ||--o{ AUDITS : "ada"
  ASSETS ||--o{ MOVEMENTS : "ada"
  STAFF ||--o{ STAFF_CERTS : "pegang"
  STAFF ||--o{ CHARGEMAN : "boleh jadi"
  DELIVERY_ORDERS }o--o| PARTIES : "dari/ke"
```

Relationship merentas spreadsheet hanya melalui nilai kunci (`email`, `project_id`), bukan formula. Tiada `IMPORTRANGE`.

## 3. Jadual / Sheet

### 3.1 VP-Access (F-01, F-02, F-03, F-05, F-06, F-09)

#### `Staff`
| Field | Jenis | Wajib | Unik | Default | Penerangan / Validasi |
|---|---|---|---|---|---|
| staff_id | text | ya | ya | - | No. pekerja syarikat, contoh `VE0123` |
| email | text | ya | ya | - | Allowlist login. Mana-mana emel akaun Google (Gmail peribadi atau syarikat), huruf kecil, trim. **Data peribadi**: hanya superadmin & HR boleh lihat |
| jenis_emel | enum | ya | tidak | `gmail` | `syarikat` (Workspace @voltake.com: pengurusan & engineer), `gmail` (peribadi: technician). Untuk laporan & polisi MFA |
| google_sub | text | tidak | ya | kosong | ID akaun Google, diisi automatik login pertama; mesti padan pada login seterusnya. Admin kosongkan bila tukar emel |
| mfa_disahkan | bool | ya | tidak | FALSE | HR tanda selepas semak 2-Step Verification hidup semasa onboard (Q-12). Tidak dikuatkuasa sistem |
| last_login_at | datetime | tidak | tidak | - | Untuk kesan akaun tak aktif |
| nama | text | ya | tidak | - | Nama penuh |
| department | enum | ya | tidak | - | `HR`, `COMMERCIAL`, `PSS`, `OMP`, `ADMIN`, `ACCOUNT`, `STRATEGIC` (Strategic Planning), `MGMT`, `IT`, `PROJECT` (ditambah 11/12/2026) |
| designation | text | ya | tidak | - | Jawatan rasmi, **maklumat sahaja** untuk bantu Admin pilih akses. Contoh `Head of Strategic Planner`, `Manager of Power System Solutions`, `Manager of Operation Maintenance and Performance`, `Engineer`, `Technician`. Tidak beri akses secara automatik |
| status | enum | ya | tidak | `aktif` | `aktif`, `tamat`, `gantung` |
| token_version | number | ya | tidak | 1 | Naikkan untuk paksa semua sesi tamat |
| tarikh_mula | date | tidak | tidak | - | |
| tarikh_tamat | date | tidak | tidak | - | Wajib bila status `tamat` |
| + medan audit | | | | | |

#### `Modules`
| Field | Jenis | Wajib | Penerangan |
|---|---|---|---|
| module_id | text | ya (unik) | `hr`, `costcalc`, `gwr`, `ams`, `claimpro`, `compliance`, `claimreport`, `voltrack` |
| nama | text | ya | Nama paparan, contoh "Draft Mohon Kerja" |
| path | text | ya | Contoh `/draftmohonkerja/` |
| ikon | text | ya | Nama ikon Lucide |
| subtajuk | text | tidak | Contoh "HR Only", "All Staff" |
| roles_sah | text (csv) | ya | Role yang wujud untuk modul ni |
| susunan | number | ya | Susunan kad |
| status | enum | ya | `aktif`, `maintenance`, `belum_live` |

#### `UserAccess` - akses modul setiap staf, format matriks (ditetapkan manual oleh Admin)
Tiada peraturan automatik. Superadmin atau `admin` Portal (HR) pilih sendiri modul dan role setiap staf berdasarkan designation, melalui skrin S-05. **Satu baris = satu staf, satu lajur = satu modul** (sejak 11/12/2026; sebelum itu satu baris untuk setiap gabungan staf + modul).

| Field | Jenis | Wajib | Penerangan |
|---|---|---|---|
| email | text | ya | Rujuk `Staff.email`. Unik |
| nama | text | tidak | Salinan `Staff.nama` supaya Sheet mudah dibaca. Dikemas kini sendiri bila nama/emel staf diubah |
| portal | text (csv) | tidak | Role Portal: `superadmin`, `admin`, `viewer` (dulu `module_id` = `*`) |
| hr, costcalc, gwr, ams, claimpro, compliance, claimreport, voltrack | text (csv) | tidak | Role modul, mesti subset `Modules.roles_sah`. Contoh `staff,admin`. Sel kosong = tiada akses modul tu. Modul baharu dalam `Modules` dapat lajur sendiri semasa `setupSystem` |
| skop | text | tidak | Skop department ikut modul, contoh `gwr=OMP,PSS; hr=PSS`. Hanya dibaca oleh GWR (report department mana) dan `hr` interviewer (calon department mana). Tiada = ikut department staf sendiri |
| + medan audit | | | `updated_by` = Admin yang ubah |

Kunci unik: `email`. Tiada baris atau sel kosong = tiada akses. `tamat_pada` dibuang (tak digunakan).
Pindahan dari format lama dibuat oleh `setupSystem`: tab lama dinamakan semula `UserAccess_lama` (simpanan), baris pendua digabung. Server masih boleh baca format lama, tetapi `setAccess` tolak simpan sehingga `setupSystem` dijalankan.

#### `AccessChangeLog` - jejak setiap perubahan akses
`ts`, `admin_email`, `staff_email`, `module_id`, `roles_lama`, `roles_baru`, `sebab`. Ditulis oleh server setiap kali Admin simpan di S-04/S-05; tak boleh diedit. Simpan 24 bulan.

**Peraturan role efektif** (dalam `access.getAccess`): `roles` = sel modul dalam baris `UserAccess` emel tu (lajur `portal` = `*`). Itu sahaja. Staf yang `status` bukan `aktif` dapat tiada role.

#### `LoginLog`
`ts`, `email`, `hasil` (`ok`, `tiada_staf`, `tamat`, `sub_tak_padan`, `email_tak_sah`, `rate_limit`), `ip_hash` (SHA-256 IP + salt, bukan IP mentah), `user_agent`. Simpan 12 bulan.

#### `Settings`
`key`, `value`, `nota`. Bukan rahsia sahaja (contoh `company_name`, `it_contact`, `privacy_notice_version`). Rahsia dalam Script Properties.

### 3.2 VP-HR (F-10 hingga F-14)

#### `Positions`
`position_id` (`POS-2027-001`), `jawatan`, `department`, `lokasi`, `penerangan`, `aktif` (TRUE/FALSE), `tarikh_tutup`, + audit.

#### `Applicants`
| Field | Jenis | Wajib | Penerangan / Validasi | Siapa boleh baca |
|---|---|---|---|---|
| app_no | text | ya, unik | `APP-2027-00001`, dipapar kepada pemohon | HR, interviewer |
| position_id | text | ya | Rujuk Positions aktif | HR, interviewer |
| department | text | ya | Dari Positions | HR, interviewer |
| nama | text | ya | 3-100 aksara | HR, interviewer |
| ic | text | ya | 12 digit tanpa sengkang | HR (penuh); interviewer `******-**-1234` |
| dob | date | ya | Dikira dari IC, disemak | HR |
| jantina | enum | ya | `L`, `P` | HR, interviewer |
| status_kahwin | enum | tidak | | HR |
| email | text | ya | Format emel | HR |
| tel_bimbit | text | ya | `01X-XXXXXXX` | HR |
| alamat | text | ya | | HR |
| akademik_json | JSON text | ya | Senarai kelayakan | HR, interviewer |
| pengalaman_json | JSON text | tidak | | HR, interviewer |
| kecemasan_nama, kecemasan_hubungan, kecemasan_tel | text | ya | | HR |
| pernah_disabit | enum | ya | `Ya`/`Tidak` | HR sahaja |
| disabit_penerangan | text | jika Ya | | HR sahaja |
| gaji_dijangka | number | tidak | RM | HR, interviewer |
| ref1_*, ref2_* | text | tidak | nama, jawatan, syarikat, tel | HR |
| photo_file_id | text | tidak | Drive private | HR, interviewer (melalui `getFile`) |
| resume_file_id | text | ya | PDF ≤ 5MB | HR, interviewer |
| status | enum | ya | `Baru`, `Disaring`, `Interview`, `Ditawar`, `Diterima`, `Ditolak`, `Tarik diri` | HR, interviewer |
| tarikh_interview | datetime | tidak | | HR, interviewer |
| interviewer_email | text | tidak | | HR |
| catatan_hr | text | tidak | | HR sahaja |
| consent_at | datetime | ya | Masa tanda consent | HR |
| consent_version | text | ya | Contoh `PN-HR-2027-01` | HR |
| retention_until | date | ya | Dikira bila status akhir (Q-05) | HR |
| anonymised | bool | ya | Default FALSE | HR |
| + medan audit | | | `created_by` = `public` untuk borang | |

Medan **dibuang** berbanding sistem lama (cadangan Q-09): `socso`, `kwsp`. KWSP/SOCSO dikumpul selepas tawaran (proses onboarding, luar skop v1.0).

Nota pelaksanaan Fasa 2E (ikut sistem lama draftmohonkerja, 21/11/2026): `tel_rumah` dan `kebenaran_semak` (lama `semak`, kebenaran semakan latar belakang) **dikekalkan** seperti borang lama. Status ikut dashboard lama: `Baru`, `Disaring`, `Temuduga Dijadualkan`, `Ditawarkan`, `Diterima`, `Ditolak` + `Tarik diri`. Jantina `Lelaki` / `Perempuan`. `ic` disimpan 12 digit, `dob` dikira dari IC. Tambahan: `jawatan` (salinan nama, juga untuk "jawatan sendiri" bila pemohon taip jawatan yang tiada dalam senarai), `kecemasan_jenis_tel`, `signature_file_id` (tandatangan digital, sistem lama), `borang_lama_file_id` (PDF borang dari sistem lama), `status_at`, `interview_tukar` (kiraan tukar tarikh interview, sistem lama `Interview_Tukar`), `ip_hash`. `resume_file_id` **pilihan** (sistem lama tiada resume; borang itu sendiri ialah dokumen). `interviewer_email` tidak digunakan: interviewer ditentukan oleh skop department. `Interviews.markah_json` 5 kriteria 1-5 + `purata`, `interviewer_nama`. Tab `Settings` (`portal_url`, `hr_notify_emails`, `retention_bulan` 12, `benarkan_jawatan_lain`, `amaran_interview_hari` 7).

#### `Interviews`
`interview_id`, `app_no`, `interviewer_email`, `tarikh`, `markah` (1-5 per kriteria, JSON), `cadangan` (`Teruskan`, `Simpan`, `Tolak`), `catatan`, + audit.

#### `AuditLog` (sama format untuk semua modul)
`ts`, `email`, `action`, `record_id`, `ringkasan` (tanpa data sensitif), `ip_hash`.

### 3.3 VP-CostCalc (F-20 hingga F-22)

#### `Rates`
`rate_key` (unik: `ot_per_hour`, `transport_per_km`, `makan_per_day_pax`, `homestay_per_night`, `overnight_per_pax`, ikut 5 kadar sistem lama), `label`, `nilai_rm` (number ≥ 0), `unit`, `berkuat_kuasa` (date), + audit. Nilai sebenar diisi oleh admin costcalc di skrin S-22 (bukan dari repo lama yang public). Setiap perubahan direkod dalam `AuditLog` dengan nilai lama.

#### `Estimates`
`estimate_id` (`EST-2027-00001`), `project_id` (pilihan, rujuk Voltrack), `nama_projek`, `klien`, `lokasi`, `hari`, `manpower`, `mobilisasi_json`, `nilai_po_rm`, `kos_subkon_rm`, `rates_snapshot_json`, `jumlah_kos_rm`, `margin_rm`, `margin_peratus`, `status` (`Draf`, `Muktamad`), + audit. Kiraan dibuat semula di server bila simpan (frontend hanya preview). `department` (department pencipta, untuk skop "R semua dalam dept" di seksyen 4.2; ditambah semasa Fasa 2A). `mobilisasi_json` simpan tarikh, unit, OT, mileage, SST %, senarai subkon, pecahan kos dan nama pencipta (emel pencipta tidak dipapar kepada staf lain). Estimate `Muktamad` dikunci untuk `user`; `Draf` yang disimpan semula dikira dengan kadar semasa.

### 3.4 VP-GWR (F-30 hingga F-34)

#### `Reports`
Dari `HEADERS` GWR v4.2 lama, dengan perubahan keselamatan.

| Field | Jenis | Wajib | Penerangan |
|---|---|---|---|
| report_id | text | ya, unik | `GWR-PSS-2027-00001` / `GWR-OMP-...` |
| dept | enum | ya | `OMP`, `PSS` (dari department staf) |
| client_req_id | text | ya, unik | Kunci anti-duplikat offline queue |
| tarikh | date | ya | |
| po_number, quotation_number, mos_number | text | po wajib | |
| project_id | text | tidak | Rujuk Voltrack (F-85) |
| client_company, project_title, location | text | ya | |
| time_in, time_out | time | ya | |
| pic_name, pic_phone | text | ya | Data peribadi klien |
| job_desc | text | ya | |
| unresolved_issue | text | tidak | |
| manpower | text | ya | |
| job_shutdown | enum | ya | `NO`, `YES - LV`, `YES - MV`, `YES - LV/MV` |
| ptw | enum | ya | `YES`, `NO` |
| staff_email, staff_name, staff_position | text | ya | PIC staf, diisi dalam borang (lalai dari sesi SSO). `staff_email` = penerima PDF final (10/12/2026) |
| submitted_by | text | bila hantar | Emel login yang menekan Hantar (pemilik report untuk dashboard) |
| approval_nonce | text | bila hantar | Nonce pautan klien. Token = HMAC-SHA256(MODULE_SECRET, `gwr-link:<report_id>:<nonce>`) supaya Salin Link boleh diulang; hanya hash token disimpan |
| sign_client_email | text | tidak | Emel PIC klien (pilihan) untuk peringatan; dicadang di halaman tandatangan (10/12/2026) |
| peringatan_at | datetime | tidak | Masa peringatan klien terakhir (emel / WhatsApp) |
| bil_peringatan | number | tidak | Bilangan peringatan untuk pautan semasa; kembali 0 bila pautan baharu dijana |
| staff_signature_file_id | text | ya | |
| image_file_ids | JSON text | tidak | Senarai ID gambar |
| draft_pdf_file_id | text | ya | |
| approval_token_hash | text | ya | SHA-256 token klien. **Token mentah tak disimpan** |
| approval_token_expires | datetime | ya | +7 hari |
| status | enum | ya | `Draf`, `Menunggu klien`, `Disahkan`, `Luput`, `Dibatalkan` |
| client_sign_name, client_sign_position, client_sign_phone | text | bila sah | |
| client_signature_file_id, final_pdf_file_id | text | bila sah | |
| client_email, client_phone | text | ya | |
| + medan audit | | | |

Dibuang dari versi lama: `StaffToken` (diganti SSO), `ApprovalToken` mentah, `DraftImageData` base64 dalam sel (diganti `image_file_ids`).

#### `Settings`
`key`, `value`: contoh `pdf_template_doc_id_OMP`, `pdf_template_doc_id_PSS`, `emel_cc_OMP`, `emel_cc_PSS`.

#### `AuditLog`

### 3.5 VP-AMS (F-40 hingga F-43)

#### `Assets`
`asset_no` (unik, kekal format lama jika ada), `kategori`, `make`, `model`, `serial_no` (unik), `lokasi`, `status` (`Tersedia`, `Dipinjam`, `Kalibrasi`, `Rosak`, `Lupus`), `calib_expiry` (date), `calib_by`, `cert_file_id`, `photo_file_id`, + audit.

#### `CalibrationLog`
`log_id`, `asset_no`, `tarikh_kalibrasi`, `tarikh_luput`, `calib_by`, `cert_file_id`, `catatan`, + audit.

#### `Audits`
`audit_id`, `asset_no`, `tarikh`, `keadaan` (`Baik`, `Rosak ringan`, `Rosak`, `Hilang`), `lokasi_ditemui`, `photo_file_id`, `catatan`, `auditor_email`, + audit.

#### `Movements`
`movement_id`, `asset_no`, `peminjam_email`, `nama_projek`, `lokasi`, `tarikh_pinjam`, `tempoh_hari`, `keadaan_pinjam`, `tarikh_pulang`, `keadaan_pulang`, `return_photo_file_id`, `status` (`Dipinjam`, `Menunggu lulus pulang`, `Dipulangkan`), `approved_by`, `approved_at`, + audit.

Tab `ID PASSWORD` lama **tidak wujud** dalam sistem baru.

Nota pelaksanaan Fasa 2C (ikut sistem AMS lama, 20/11/2026): `Assets.status` dipecah kepada `status_pinjaman` (`Tersedia`, `Dipinjam`, `Menunggu pengesahan`) dan audit terkini (`last_audit_date`, `audit_status` `Baik`/`Rosak`/`Hilang`, `audit_remark`, `audit_photo_file_id`) seperti MASTERLIST lama; lupus = padam lembut dengan sebab. Tambahan: `lokasi_asal`, `lokasi_semasa`, `pemegang_email`, `pemegang_nama`, `calib_date`, `catatan`. `Audits` tambah `auditor_nama`, keadaan ikut sistem lama (`Baik`, `Rosak`, `Hilang`). `Movements` tambah `kumpulan` (satu troli), `peminjam_nama`, `catatan_pinjam`, `catatan_pulang`, `approved_by_name`, `keadaan_akhir` (`Baik`, `Rosak`, `Hilang komponen`), `lokasi_akhir`, `peringatan_at`; status `Dipinjam` → `Menunggu pengesahan` → `Selesai`. Tab `Settings` (`portal_url`, `admin_notify_emails`, `amaran_kalibrasi_hari`). 25/12/2026: `Assets.tak_perlu_kalibrasi` (TRUE = tiada status luput), `Movements.kalibrasi_luput` (tarikh luput yang diakui peminjam); `sekat_pinjam_luput` tidak dibaca lagi. `asset_no` = No lama (No terakhir + 1 untuk aset baharu). Status kalibrasi dikira, bukan disimpan: Telah Luput / Lagi Seminggu (≤ 7 hari) / Lagi Sebulan (≤ 30) / Masih Aktif / Tiada Data.

Kemas kini 11/12/2026 (lanjut tarikh & tempahan): `Movements` tambah `tarikh_jangka_asal` (tarikh pulang asal, diisi sekali pada lanjutan pertama) dan `bil_lanjut`. Tab baharu `Extensions`: `ext_id`, `kumpulan`, `movement_id`, `asset_no`, `peminjam_email`, `peminjam_nama`, `tarikh_asal`, `tarikh_mohon`, `tarikh_lulus`, `sebab`, `status` (`Menunggu`, `Lulus`, `Ditolak`, `Dibatal`), `lewat_semasa_mohon`, `oleh_admin`, `amaran`, `catatan_admin`, `decided_by`, `decided_by_name`, `decided_at`, + audit. Tab baharu `Reservations`: `res_id`, `kumpulan`, `asset_no`, `pemohon_email`, `pemohon_nama`, `nama_projek`, `lokasi`, `tarikh_mula`, `tarikh_akhir`, `status` (`Aktif`, `Diambil`, `Dibatal`, `Luput`), `movement_id`, `catatan`, `dibatal_oleh`, `sebab_batal`, + audit. Settings tambah `ulang_peringatan_lewat_hari` (lalai 3). Akses: semua role ams mohon / batal lanjutan sendiri, tempah / batal tempahan sendiri; admin lulus / tolak, lanjut bagi pihak peminjam, batal tempahan orang lain (sebab wajib).

Kemas kini 21/12/2026 (kenderaan, Rak/Level, sync sistem lama). Kenderaan dipindah dari Compliance ke AMS dalam **tab sendiri** (keputusan pemilik: tidak dicampur dengan peralatan dalam `Assets`). Lajur baharu `Assets` (ditambah di hujung header oleh `setupSystem`): `rak`, `level` (tempat simpan tetap peralatan, teks bebas), `no_lama` (No. aset dalam sistem AMS lama, untuk sync). Padanan lokasi peralatan ke kenderaan abaikan huruf besar/kecil, ruang, kurungan dan tarikh di hujung; satu nama lokasi hanya milik satu kenderaan. Tab baharu:

- `Kenderaan`: `kenderaan_no` (`K1`, `K2`...; nombor dilupus tidak diguna semula), `no_plat` (unik), `jenis`, `make`, `model`, `lokasi`, `pic_nama`, `pic_email`, `roadtax_expiry`, `roadtax_file_id`, `nama_lokasi` (nama lokasi peralatan yang dipaut ke kenderaan, pisah ` | `, maks 10), `photo_file_id`, `last_audit_date`, `audit_status`, `audit_remark`, `audit_photo_file_id`, `catatan`, + audit. Lupus = padam lembut.
- `AuditKenderaan`: `audit_id`, `kenderaan_no`, `tarikh`, `keadaan` (`Baik`, `Rosak`), `catatan`, `photo_file_id` (wajib), `auditor_email`, `auditor_nama`, + audit.

- `RoadtaxLog`: `log_id`, `asset_no`, `tarikh_tamat`, `file_id`, `catatan`, `oleh_nama`, + audit. Satu baris setiap kemas kini roadtax (dokumen lama kekal).
- `AuditKandungan`: `audit_id`, `kenderaan_no`, `asset_no`, `status` (`Ada`, `Tiada`, `Rosak`), `catatan`, + audit. Satu baris setiap barang yang disemak dalam audit kenderaan (`audit_id` = baris `AuditKenderaan`). Status barang dalam `Assets` tidak diubah oleh audit kenderaan.
- `Maintenance` (28/12/2026): `maint_id` (`MNT-YYYY-00001`), `kenderaan_no`, `pic_nama` (PIC masa rekod dibuat), `status` (`Dilapor`, `Di bengkel`, `Siap`, `Dibatal`), `tarikh_lapor`, `jenis` (`Servis`, `Repair`, `Tayar`, `Kemalangan`, `Lain-lain`), `komponen`, `masalah`, `tahap` (`Boleh guna`, `Perlu dibaiki`), `odometer`, `bengkel`, `tarikh_hantar`, `tarikh_siap`, `kerja_dibuat`, `kos`, `no_invois`, `quotation_file_id`, `invois_file_id`, `gambar_file_id`, `dilapor_nama`, `dilapor_email`, `sebab_batal`, + audit. Satu baris setiap repair, tiada kelulusan. Fail dalam `VP-Files/AMS/Maintenance`.
  - Keadaan kenderaan dan jumlah kos **tidak disimpan**. Keadaan ikut rekod terbuka: `Repairing` (ada yang di bengkel), `Need to repair` (dilapor, perlu dibaiki), `Satisfactory` (dilapor, masih boleh guna), `Good` (tiada). Kos = jumlah `kos` rekod `Siap`, ikut `tarikh_siap`.
  - Action: `reportMaintenance` (PIC kenderaan itu / admin), `listMaintenance` (admin, auditor), `saveMaintenance` dan `cancelMaintenance` (admin). Kos, no. invois, invois dan quotation dihantar kepada admin + auditor sahaja; PIC nampak status, kerja dibuat dan gambar; `roadtax` dan staf lain tidak nampak maintenance.
  - `importMaintenance` (editor): tab `IMPORT_MAINTENANCE` (`no_plat`, `tarikh`, `kos`; pilihan `jenis`, `komponen`, `kerja_dibuat`, `bengkel`, `no_invois`, `odometer`, `catatan`). Plat + tarikh + kos yang sudah direkod dilangkau.
- `_SyncLama`: `no_lama`, `asset_no`, `data` (JSON salinan terakhir baris sistem lama), `synced_at`. Asas gabungan 3 hala untuk `syncLama`. Jangan ubah dengan tangan.
- `SYNC_LAMA_LAPORAN`: laporan `semakSyncLama` / `syncLama`, ditulis semula setiap kali.

`Settings` tambah `roadtax_notify_emails` (HR + Strategic Planning; kosong = `admin_notify_emails`). Role AMS baharu `roadtax` (HR): kenderaan + roadtax sahaja, tiada akses peralatan.

Pindahan (sekali, automatik dalam `setupSystem`): versi awal 21/12/2026 menyimpan kenderaan sebagai baris `Assets` (`jenis_aset = Kenderaan`, plat dalam `serial_no`) dengan lajur `jenis_aset`, `pic_nama`, `pic_email`, `roadtax_expiry`, `roadtax_file_id`, `nama_lokasi`. `setupSystem` memindah baris itu ke `Kenderaan` (no K kekal), audit kenderaan dari `Audits` ke `AuditKenderaan`, mengisi `pic_nama` kosong dari teks lokasi seperti `HQ -PIC (NAMA)` (lokasi jadi `HQ`), membuang baris kenderaan dari `Assets`, kemudian membuang lajur kenderaan dalam `Assets` jika semuanya kosong.

### 3.6 VP-ClaimPro (F-50 hingga F-53)

#### `ClaimTypes`
`jenis` (unik; seed ikut ClaimPro lama: `Perjalanan`, `Makan & Minum`, `Keraian`, `Penginapan`, `Perubatan`, `Lain-lain`), `had_rm` (had setiap tuntutan, pilihan), `had_tahunan_rm` (had setiap staf setahun ikut tahun tarikh; Perubatan 350 dari sistem lama), `guna_sesi_makan` (bool; Makan & Minum), `perlu_resit` (bool), `aktif`. Perbandingan penuh: `docs/rujukan-sistem-lama.md`.

#### `Claims`
| Field | Jenis | Wajib | Penerangan |
|---|---|---|---|
| claim_id | text | ya, unik | `CLM-2027-00001` |
| staff_email | text | ya | Dari sesi, bukan input |
| staff_name, department | text | ya | Dari VP-Access semasa hantar |
| tarikh | date | ya | Tarikh perbelanjaan, tak boleh masa depan |
| jenis | enum | ya | Rujuk ClaimTypes |
| pax | number | tidak | ≥ 1 |
| keterangan | text | ya | ≤ 500 aksara |
| amaun_rm | number | ya | > 0, 2 titik perpuluhan |
| receipt_file_id | text | ikut jenis | Drive private |
| status | enum | ya | `Draf`, `Dihantar`, `Lulus`, `Ditolak`, `Dibayar` |
| approved_by, approved_at, sebab_tolak | | | Admin ClaimPro sahaja; `approved_by` ≠ `staff_email` |
| received_date, received_amount_rm, received_proof_file_id | | | Diisi oleh **staf pemilik claim sahaja**, hanya bila status `Lulus`. `received_date` tak boleh sebelum `approved_at` atau masa depan |
| beza_bayaran | bool | ya | FALSE; server set TRUE jika `received_amount_rm` ≠ `amaun_rm` dan emel Admin |
| staff_id | text | ya | No. pekerja dari VP-Access semasa hantar (paparan; tambahan Fasa 2B) |
| submitted_at | datetime | tidak | Masa dihantar (tambahan Fasa 2B) |
| approved_by_name | text | tidak | Nama pelulus untuk paparan; emel pelulus kekal dalam `approved_by` (tambahan Fasa 2B) |
| peringatan_at | datetime | tidak | Masa peringatan "sahkan terima bayaran" terakhir dihantar; ulang setiap 7 hari (tambahan Fasa 2B) |
| sesi_makan | text | ikut jenis | `kod` dari tab `MealSessions` bila jenis `guna_sesi_makan`. Had = kadar sesi x pax. Sesi tak aktif hanya dibenarkan jika tuntutan memang sesi itu (ubah tuntutan lama) |
| receipt_file_id | text | ya bila hantar | **Senarai** ID fail dipisah koma, 1-10 fail (sistem lama: MAX_FILES_PER_CLAIM 10, 10MB sefail) |
| paid_proof_file_id, paid_by, paid_by_name, paid_date, paid_amount_rm, paid_recorded_at | | tidak | Bukti bayaran **syarikat** direkod admin/ketua (evidence). Satu fail boleh dikongsi beberapa tuntutan staf yang sama. `paid_amount_rm` ≤ `amaun_rm` (kurang = separa). Tidak menukar status (tambahan 20/11/2026) |

Nota pelaksanaan Fasa 2B (peraturan pemilik 20/11/2026): pelulus ialah `admin` (Admin HR) dan `ketua` (Head of HR). `admin` tak boleh lulus tuntutan sendiri dan tak boleh lulus tuntutan staf `department` = `HR`; hanya `ketua` boleh, termasuk tuntutan `ketua` sendiri. Sistem tak membaca `designation`; kuasa ditentukan oleh role di S-05. `superadmin` portal bukan automatik pelulus (beri role `admin`/`ketua` di S-05 jika perlu, dan ia direkod dalam AccessChangeLog). Setiap bacaan resit/bukti direkod dalam `AuditLog` (`VIEW_FILE`). Laporan (S-54) membaca tab `Claims` sahaja; tuntutan yang dah diarkib (`Archive_YYYY`) tak termasuk.

Asingan tugas ClaimPro: Admin (HR, Head of Strategic Planner) lulus; HR buat pindahan wang di luar sistem berdasarkan senarai "Lulus, belum dibayar"; staf sendiri sahkan terima. Oleh sebab HR boleh lulus dan bayar, server tolak Admin lulus claim sendiri, dan claim staf HR hanya boleh diluluskan oleh Head of Strategic Planner (semakan: `approved_by` bukan dari department HR jika `staff.department` = HR). Laporan bulanan beza bayaran dihantar ke Head of Strategic Planner.
| + medan audit | | | |

#### `Settings` (tambahan Fasa 2B)
`key`, `value`, `nota`. Bukan rahsia: `portal_url` (pautan dalam emel), `admin_notify_emails` (penerima emel "tuntutan baru" dan "beza bayaran", pisah koma), `head_report_email` (laporan bulanan beza bayaran, Head of HR), `reminder_hari` (lalai 14), `auto_sah_hari` (lalai 14). Kunci lama `kadar_makan_*` tak digunakan lagi sejak 09/12/2026 (diganti tab `MealSessions`).

#### `MealSessions` (tambahan 09/12/2026)
`kod`, `label`, `kadar_rm`, `aktif`, `susunan` + medan audit. Sesi makan dan kadar RM setiap pax, diurus Admin HR / Head of HR / superadmin di portal (Laporan > Jenis tuntutan > Sesi makan). `kod` dijana dari nama semasa cipta dan tak berubah (disimpan dalam `Claims.sesi_makan`). Tiada padam: nyahaktif supaya tuntutan lama masih berlabel. Seed: `siang` RM10 (tak aktif), `malam` RM15 (aktif), `siang+malam` RM25 (tak aktif).

#### `Approvals`
`id`, `claim_id`, `dari_status`, `ke_status`, `oleh_email`, `ts`, `catatan`. Satu baris setiap peralihan.

#### `Archive_YYYY` - tuntutan `Dibayar` > 12 bulan dipindah ke tab tahun berkenaan (asalnya 24 bulan; ditukar 11/12/2026). Maksimum 300 tuntutan sekali jalan; baki dipindah malam berikutnya.

#### `AuditLog`

### 3.7 VP-Compliance (F-60 hingga F-64)

#### `Vehicles` (tidak digunakan sejak 23/12/2026; kenderaan dalam VP-AMS tab `Kenderaan`)
Tab lama dibiarkan sebagai rujukan; kod Compliance tidak membaca atau mengubahnya. Struktur asal:
`vehicle_id`, `jenis` (`Kereta`, `Motosikal`), `plate_no` (unik), `lokasi`, `keadaan`, `roadtax_expiry` (date), `doc_file_id`, + audit.

#### `Chargeman`
`id`, `solar_farm`, `staff_email` (jika staf dalaman), `nama`, `competency_no`, `expiry_date`, `doc_file_id`, + audit.

#### `StaffCerts` (format panjang, satu baris setiap sijil)
`cert_id`, `staff_email`, `staff_id`, `jenis` (`CIDB`, `NIOSH`, `WaH`, `FirstAid`), `no_sijil`, `expiry_date`, `cert_file_id`, + audit, `cert_back_file_id` (gambar belakang kad dua muka: NIOSH; lajur ditambah 23/12/2026).
Sistem lama guna satu baris per staf dengan lajur per sijil; format baru lebih mudah ditapis dan tambah jenis sijil baru.

#### `JobLog`
Medan **perlu disahkan** dari tab `Job_Log` lama dalam spreadsheet PSS (kod lama tak tunjuk header penuh). Minimum: `id`, `tarikh`, `staff_email`, `lokasi`, `kerja`, + audit.

#### `AuditLog`

Nota: imej IC staf (`getIcImages` dalam sistem lama) **tidak** dibawa ke v1.0 kecuali ada keperluan jelas (soalan untuk HR). Jika perlu, hanya `hr_admin` boleh baca.

Nota pelaksanaan Fasa 2D (ikut sistem lama "UniTrack", 20/11/2026): IC **dibawa** kerana sistem lama memerlukannya untuk **Senarai Kerja** (dokumen "DETAILS OF WORKING PERSONNEL" untuk kebenaran masuk tapak: jadual nama / designation / tarikh CIDB / no. IC / no. kompetensi chargeman + salinan IC bertanda "FOR OFFICIAL SITE WORK ONLY" + lampiran sijil). Inilah "Job log" F-64: tab `JobLog` (`job_id`, `tarikh`, `kerja`, `tempat`, `tajuk`, `staff_ids`, `bil_orang`, `sijil`, `dibuat_oleh`, `dibuat_oleh_nama`, `created_at`) merekod setiap Senarai Kerja dijana, sama dengan `Job_Log` lama. Tab baharu `Staff` (`staff_id`, `staff_email`, `nama`, `designation`, `ic_no`, `ic_front_file_id`, `ic_back_file_id`, `ic_consent_version`, `ic_consent_at`, `ic_oleh`) menggantikan lajur IC / IC Attachment / Designation dalam tab Cert lama. `StaffCerts` dikunci pada `staff_id` sesi (sistem lama: ID ditaip). `Chargeman.chargeman_id` ikut `nextId_` (CHG-); `Chargeman.staff_id` dipadankan ke staf (lajur ID lama). Jenis sijil `CIDB`, `NIOSH`, `WAH`, `FA`. Tab `Settings` (`portal_url`, `notify_emails`, `amaran_hari` lalai 60, `peringatan_staf`, `company_name`, `company_address`). Padam = padam lembut dengan sebab (sistem lama: arkib `Deleted_Rows`).

### 3.8 VP-ClaimReport (F-70 hingga F-72)

#### `DeliveryOrders`
Dari `logToDatabase()` lama: `bil` (number, auto), `do_no` (unik), `ref_no`, `ma_no`, `tarikh`, `apac_json`, `from_name`, `from_address`, `from_attn`, `from_tel`, `to_name`, `to_address`, `to_attn`, `to_tel`, `item_count`, `items_json` (productCode, description, qty, unit), `total_carton`, `truck`, `note`, `signer`, `pdf_file_id`, `xlsx_file_id`, `refs_json`, + audit (`deleted` untuk F-72).

#### `Parties`
`party_id`, `nama`, `alamat`, `attn`, `tel`, `jenis` (`from`, `to`). Simpan alamat biasa supaya tak taip semula.

#### `Template`
Salinan tab "DO SUNGROW NEW" lama (layout), diguna untuk jana PDF/Excel.

#### `AuditLog`

### 3.9 VP-Voltrack (F-80 hingga F-85)

Ikut `SCHEMA` Voltrack v2 lama, tanpa tab `Users` (diganti SSO).

- `Commercial`: `id` (`EL-YYYY-NNN`), `company`, `date_request`, `quotation_no`, `quotation_amount`, `status_quotation`, `date_proceed`, `presentation_date`, `job_description`, `remark`, + audit
- `Operation`: `id`, `mos_ready`, `jsa_ready`, `ptw_ready`, `date_start_job`, `date_completed_job`, `gwr_submitted`, `gwr_date`, `gwr_report_ids` (baru, F-85), `full_report_submitted`, `full_report_date`, `status_job`, `report_pic`, + audit
- `Claim`: `id`, `invoice_no`, `invoice_date`, `po_no`, `followup_1`, `followup_2`, `followup_3`, `payment_due_date`, `payment_status`, `overdue_days` (dikira server), `paid_date` (baru, 21/11/2026), + audit
- Setiap tab fasa juga ada `updated_by_name` (nama staf, dipapar di skrin; emel tidak dipapar). `Settings`: `portal_url`, `emel_peringatan`, `tempoh_bayaran_hari`
- `LOD`: `id`, `lod_reminder_sent`, `lod_reminder_date`, `lod_issue`, `lod_issue_date`, `ctos_action`, `legal_action`, `case_status`, `case_remark`, + audit
- `AuditLog`

## 4. Access Control

### 4.1 Role modul dan panduan akses ikut designation

Admin tetapkan akses setiap staf secara manual di S-05. Jadual di bawah ialah **panduan** dari jawapan pemilik dan mockup, bukan peraturan automatik. Seorang staf boleh ada lebih dari satu role dalam satu modul.

| Modul | Role sah | Panduan: siapa biasanya dapat apa |
|---|---|---|
| Portal (`*`) | `superadmin`, `admin`, `viewer` | Pemilik/IT → `superadmin`; HR yang urus onboarding → `admin` (09/12/2026); pengurusan yang perlu lihat semua → `viewer`. Hanya superadmin boleh beri role Portal |
| hr | `hr_admin`, `interviewer` | HR → `hr_admin`; manager yang interview → `interviewer` (skop `dept=`) |
| costcalc | `user`, `admin` | Commercial, PSS, OMP → `user`; ketua Commercial → `admin` (disahkan pemilik 19/11/2026) |
| gwr | `manager`, `supervisor`, `engineer`, `chargeman`, `technician` | Pasukan OMP & PSS ikut tahap masing-masing (skop `dept=OMP/PSS`) |
| ams | `admin`, `auditor`, `staff` | Admin aset → `admin`; auditor → `auditor`; peminjam aset → `staff` |
| claimpro | `staff`, `admin`, `ketua` | Semua staf → `staff`. Admin HR → `staff,admin` (lulus/tolak, laporan, senarai bayaran). Head of HR → `staff,ketua` (kuasa `admin` + boleh lulus tuntutan sendiri dan tuntutan staf HR). Dikemas kini pemilik 20/11/2026: Head of Strategic Planner bukan lagi pelulus |
| compliance | `hr_admin`, `pss`, `staff_self` | HR → `hr_admin`; PSS → `pss`; semua staf → `staff_self` |
| claimreport | `user`, `admin` | Strategic Planning → `user`; Head of Strategic Planner → `admin` |
| voltrack | `admin`, `commercial`, `operation`, `claim`, `lod` | Commercial → `commercial`; Manager of Power System Solutions & Manager of Operation Maintenance and Performance → `operation`; HR → `claim,lod`; Account → `lod`; `admin` ikut keputusan pemilik |
| * (portal) | `superadmin` | Ir Aswad |
| * (portal) | `viewer` | Pengurusan atasan (baca sahaja, jika diperlukan) |

Kemudahan dalam S-05 (bukan automatik): butang **"Salin akses dari staf lain"** untuk pra-isi akses staf baru daripada rakan sejawat dengan designation sama. Admin masih semak dan tekan Simpan.

Padanan dengan role PRD: R-01 = `superadmin`; R-02 hingga R-11 dan R-14 = gabungan sel `UserAccess` ikut panduan di atas; R-08 = claimpro `admin`; R-12, R-13 = public (tiada role, action public sahaja).

### 4.2 Matriks akses per tab

C = cipta, R = baca, U = kemas kini, D = soft delete. "sendiri" = rekod `staff_email`/`created_by` = user. "dept" = skop department.

| Tab | Akses |
|---|---|
| VP-Access.Staff | superadmin CRUD · `admin` Portal CRU (tambah, ubah semua medan, reset akaun Google, paksa log keluar) · HR (`hr_admin` hr) R + U medan `status`, `tarikh_tamat`, `mfa_disahkan` sahaja · staf R rekod sendiri (nama, department, emel) melalui `/auth/me` · lain: - |
| VP-Access.Modules, UserAccess | superadmin CRUD · `admin` Portal CRUD baris modul (bukan `*`) · setiap perubahan ditulis ke AccessChangeLog · lain: - (portal hanya terima roles diri sendiri) |
| VP-Access.LoginLog, AccessChangeLog | superadmin & `admin` Portal R |

Had `admin` Portal dan `hr_admin` (semakan server, `protectedTarget_`): tak boleh ubah rekod atau akses **diri sendiri**; tak boleh ubah staf yang ada apa-apa role Portal (`superadmin`/`admin`/`viewer`); `admin` tak boleh beri atau tarik role Portal. Cubaan yang ditolak direkod dalam AccessChangeLog (modul `_ditolak`). Role `admin` Portal tak dihantar gateway ke modul lain, jadi tiada kuasa tambahan dalam ClaimPro, AMS dan lain-lain.
| VP-HR.Positions | hr_admin CRUD · public R (aktif sahaja, medan terhad) |
| VP-HR.Applicants | hr_admin RU (penuh) + anonimkan · interviewer R (dept skop sendiri, medan "interviewer" seksyen 3.2, IC dimask; di luar skop = 404) · public C sahaja melalui `/public/api` (tak boleh baca) · superadmin seperti hr_admin |
| VP-HR.Interviews | hr_admin R semua + CRU sendiri · interviewer CRU (sendiri; satu penilaian setiap pemohon) |
| VP-CostCalc.Rates | admin CRU · user R |
| VP-CostCalc.Estimates | user CRU (sendiri), R (semua dalam dept) · admin CRUD |
| VP-GWR.Reports | (10/12/2026) semua role staf CRU report sendiri; R/U draf & pending department melalui Cari Maklumat; dashboard = report sendiri · D draf yang dicipta sendiri · manager / superadmin R semua dept dalam skop + D apa-apa status (sebab wajib jika sudah dihantar, padam lembut) · public U medan klien sahaja melalui token sah |
| VP-AMS.Assets, CalibrationLog | admin CRUD (D = lupus lembut) · auditor R · staff R semua aset (ikut sistem lama; tanpa emel pemegang) |
| VP-AMS.Audits | auditor CR · admin CR (sistem lama: admin juga audit) · staff tiada akses |
| VP-AMS.Movements | semua role C (pinjam, troli), R/U sendiri (pulang) · admin R semua + U (sahkan pemulangan / terima terus) |
| VP-ClaimPro.Claims | staff CRUD (sendiri, U/D bila `Draf`, `Dihantar` atau `Ditolak`; dikunci selepas `Lulus`) + U medan `received_*` (sendiri, `Lulus` → `Dibayar`) · admin R semua + U status (`Dihantar` → `Lulus`/`Ditolak`) kecuali tuntutan sendiri dan tuntutan staf HR · ketua seperti admin + boleh tuntutan sendiri dan staf HR; admin/ketua juga U/D tuntutan staf lain pada apa-apa status (ikut peraturan pelulus yang sama, sebab wajib, status & identiti staf kekal, padam lembut dan fail disimpan); admin/ketua **tak boleh** tukar ke `Dibayar` |
| VP-ClaimPro.ClaimTypes | admin CRU · lain R |
| VP-Compliance.Chargeman | hr_admin & pss CRUD (sistem lama: satu PIN admin dikongsi HR & PSS) · staff_self R chargeman sendiri |
| VP-Compliance.Staff, StaffCerts | hr_admin & pss CRUD · staff_self CRU sijil sendiri (`staff_id` = sesi), IC sendiri C sekali sahaja dengan persetujuan; tak boleh baca semula IC |
| VP-Compliance.JobLog (Senarai Kerja) | hr_admin & pss CR · IC dibaca hanya dalam Senarai Kerja / borang staf, setiap bacaan direkod `VIEW_IC` |
| VP-ClaimReport.DeliveryOrders, Parties | user CR + U (sendiri, hari sama) · admin CRUD |
| VP-Voltrack.* | semua role voltrack R semua tab · `commercial` CU Commercial · `operation` U Operation · `claim` U Claim · `lod` U LOD · `admin` CRUD semua |
| `<modul>`.AuditLog | sistem C sahaja · superadmin R |

### 4.3 Semakan dalam Apps Script

Setiap projek gas ada `ACTION_ROLES` dan fungsi skop. Corak (dalam `shared/gas/VPAuth.gs`):

```javascript
// Dipanggil oleh doPost selepas verifySignature_()
const ACTION_ROLES = {
  listMyClaims:   ['staff'],
  submitClaim:    ['staff'],
  listPending:    ['admin'],
  decideClaim:    ['admin'],   // + tolak jika claim.staff_email === user.email
  confirmReceived:['staff'],   // hanya claim sendiri, status mesti 'Lulus'
  claimReport:    ['admin'],
  getFile:        ['staff', 'admin'] // staff: fail tuntutan sendiri sahaja (semakan pemilikan dalam handler)
};

function authorize_(action, user) {
  const allowed = ACTION_ROLES[action];
  if (!allowed) throw httpError_(400, 'Action tidak dikenali');
  const roles = user.roles || [];
  if (!roles.some(r => allowed.includes(r)) && !roles.includes('superadmin')) {
    audit_(user.email, 'FORBIDDEN', action, '');
    throw httpError_(403, 'Tiada kebenaran');
  }
}
// Skop data: setiap handler tapis di server, contoh
// claims.filter(c => c.staff_email === user.email) untuk 'staff'
// interviewer: applicants.filter(a => a.department === user.scope.dept)
```

Senarai `ACTION_ROLES` penuh untuk setiap modul ditulis dalam `apps/<modul>/gas/Actions.gs` semasa Fasa 2, dan mesti sepadan dengan seksyen 4.2.

## 5. Storan Fail

| Modul | Folder Drive (dalam `VP-Files/`) | Jenis | Had | Akses |
|---|---|---|---|---|
| hr | `HR/Photos`, `HR/Signatures`, `HR/Resumes`, `HR/Forms` | JPG/PNG (gambar, tandatangan), PDF (resume) | 5MB | hr_admin, interviewer (dept) melalui `getFile`; tandatangan HR sahaja |
| claimpro | `ClaimPro/Receipts/YYYY-MM`, `ClaimPro/Payments` (bukti terima staf + bukti bayaran syarikat) | JPG/PNG/HEIC/WEBP/PDF | 10MB sefail, 10 resit | pemilik tuntutan, claimpro `admin`/`ketua` |
| gwr | `GWR/<dept>/<YYYY-MM>/<Lokasi>_<Klien>_<DDMMYYYY>/` satu folder setiap report (konsep gwrpss): `<folder>_Draft.pdf`, `_Final.pdf`, `_StaffSign`, `_ClientSign`, `_Image_<masa>_<n>`; report ID dalam keterangan fail. Fail sebelum 10/12/2026 kekal di `GWR/<dept>/{Images,Signatures,PDF}` | JPG/PNG, PDF | 5MB/gambar, 10 gambar | staf pemilik, dept (engineer ke atas) melalui `getFile`. PDF final dihantar sebagai lampiran emel kepada staf & klien (tiada perkongsian Drive) |
| ams | `AMS/Photos`, `AMS/Certs`, `AMS/Audits`, `AMS/Returns` | JPG/PNG/HEIC/WEBP/PDF | 10MB (sama ClaimPro) | sijil & gambar aset: semua role ams; gambar audit: admin/auditor; gambar pulang: admin + peminjam |
| compliance | `Compliance/Chargeman`, `StaffCerts`, `IC` (folder `Vehicles` lama jangan dipadam: dokumen roadtax AMS yang diimport masih di situ) | PDF/JPG/PNG/HEIC/WEBP | 10MB | hr_admin, pss, pemilik sijil; folder IC: hr_admin & pss sahaja |
| claimreport | `ClaimReport/DO/YYYY` | PDF, XLSX | - | role claimreport |

Konvensyen nama: `<record_id>_<jenis>_<YYYYMMDD-HHmmss>.<ext>`, contoh `CLM-2027-00012_resit_20270105-143010.jpg`. Semua folder dimiliki akaun sistem syarikat, tiada "anyone with link", dan **tiada folder atau fail dikongsi terus ke Gmail peribadi staf** (supaya offboard tak tinggalkan salinan). Server semak MIME (senarai dibenarkan) dan saiz sebelum simpan.

## 6. Setup Function

Setiap projek gas ada `setupSystem()` yang **dijalankan sekali** dari editor Apps Script oleh `systems@voltake.com` (IPD Fasa 0 dan awal setiap modul Fasa 2). Semua idempotent: cipta tab/header yang belum wujud, tambah lajur yang hilang di hujung, **tidak** padam atau ubah data sedia ada.

```javascript
// apps/<modul>/gas/Setup.gs - corak umum
const SCHEMA = { /* nama tab: [header...] dari seksyen 3 */ };
const SEED   = { /* nama tab: [[baris], ...] */ };

function setupSystem() {
  const ss = SpreadsheetApp.openById(prop_('SPREADSHEET_ID'));
  Object.keys(SCHEMA).forEach(name => {
    let sh = ss.getSheetByName(name) || ss.insertSheet(name);
    const want = SCHEMA[name];
    const have = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    const missing = want.filter(h => !have.includes(h));
    if (missing.length) sh.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#F3F6FA');
    if (SEED[name] && sh.getLastRow() === 1) sh.getRange(2, 1, SEED[name].length, SEED[name][0].length).setValues(SEED[name]);
  });
  ensureCounters_(ss); ensureFolders_(); ensureTriggers_(); applyValidation_(ss);
  Logger.log('setupSystem selesai: ' + ss.getName());
}
```

| Projek | Tab dicipta | Seed awal | Validasi dropdown | Trigger dicipta |
|---|---|---|---|---|
| access | Staff, Modules, UserAccess, AccessChangeLog, LoginLog, Settings, _Counters | 8 baris `Modules`; 1 baris `Staff` + `UserAccess` (`portal` = `superadmin`) untuk Ir Aswad (emel diisi semasa run, bukan dalam kod); `Settings` asas | department, status, jenis_emel, mod | Bulanan: senarai staf `aktif` yang tak login > 60 hari dihantar ke HR untuk semakan |
| hr | Positions, Applicants, Interviews, Settings, AuditLog, _Counters | Settings | status, cadangan, aktif | Harian 2:00 retention (anonimkan Ditolak / Tarik diri selepas `retention_bulan`) |
| costcalc | Rates, Estimates, AuditLog, _Counters | `Rates` dengan `rate_key` sahaja, nilai kosong (diisi Commercial) | status | - |
| gwr | Reports, Settings, AuditLog, _Counters | Settings kunci template | dept, status, job_shutdown, ptw | Harian: tandakan `Luput` token tamat |
| ams | Assets, CalibrationLog, Audits, Movements, Extensions, Reservations, Settings, AuditLog, _Counters | Settings | status, keadaan, status lanjutan / tempahan | Isnin 8:00 ringkasan admin; harian 7:00 peringatan esok pulang, lewat (peminjam + admin), tempahan |
| claimpro | ClaimTypes, Claims, Approvals, Settings, AuditLog, _Counters | `ClaimTypes` (5 jenis awal), `Settings` | jenis, status | Harian 2:00 arkib; harian 9:00 peringatan; bulanan 1hb 8:00 laporan beza bayaran |
| compliance | Chargeman, Staff, StaffCerts, JobLog, Settings, AuditLog, _Counters | - | jenis | Isnin 8:00 peringatan luput |
| claimreport | DeliveryOrders, Parties, Template, AuditLog, _Counters | Template disalin dari fail lama (manual, sekali) | - | - |
| voltrack | Commercial, Operation, Claim, LOD, AuditLog, _Counters | - | status_quotation, status_job, payment_status, case_status | Harian: kira `overdue_days` |

Script Properties wajib setiap projek: `SPREADSHEET_ID`, `ROOT_FOLDER_ID`, `MODULE_SECRET` (sama dengan Cloudflare `MODULE_SECRET_<MODULE>`), `ENV` (`prod`/`staging`). `access` juga perlukan `ACCESS_SECRET`. Fungsi `checkConfig()` gagal awal jika ada yang kosong.

## 7. Migrasi Data Sedia Ada

Keputusan muktamad perlukan Q-04. Cadangan: **mula bersih 2027, bawa master data dan rekod terbuka sahaja**.

| Modul | Dibawa | Tidak dibawa | Cara |
|---|---|---|---|
| access | Senarai staf (dari ClaimPro "Senarai Pekerja" + HR) | Password lama (semua) | HR kumpul emel Google setiap staf (kebanyakan Gmail) + sahkan setiap emel milik staf tu sendiri, bukan akaun dikongsi; import ke `Staff`; `google_sub` kosong sehingga login pertama |
| hr | Pemohon status aktif (`Interview`, `Ditawar`) sahaja, dengan consent baru dari pemohon jika boleh | Pemohon lama lain | Skrip `migrateApplicants()` sekali; selebihnya kekal dalam Sheet lama yang dikunci & dijadual dipadam ikut retention |
| costcalc | Tiada (sistem lama tiada data) | - | Commercial isi `Rates` |
| gwr | Report status `Menunggu klien` | Report lama (kekal dalam Sheet lama, read-only) | Jana token baru untuk klien yang belum sign |
| ams | Semua aset aktif + kalibrasi terkini | Log audit lama (arkib) | Import `MASTERLIST` ke `Assets`, petakan lajur: No→asset_no, Category→kategori, Make, Model, Serial No, Location→lokasi, Expired Date→calib_expiry |
| claimpro | Tuntutan belum `Dibayar` (**belum dibina**: perlu struktur Sheet lama, dibuat selepas Fasa 2B live) | Tuntutan dibayar (kekal dalam Sheet lama) | Petakan "ID Tuntutan"→claim_id (prefix `OLD-`), "Nama Pekerja"→staff_email (melalui jadual nama ke email) |
| compliance | Semua chargeman, sijil aktif (kenderaan: import dalam AMS) | Baris dipadam | Tukar format lebar `cert` ke format panjang `StaffCerts` |
| claimreport | Senarai `Parties` (preset From lama) + **semua DO lama** (dilaksana 21/11/2026: supaya nombor DO bersambung & semakan pendua) | - | `importOldData` dari tab `IMPORT_DATABASE` (lajur A-X `logToDatabase` lama) |
| voltrack | Projek belum tutup (semua 4 tab) | Projek tutup | Salin baris ikut `id`; buang tab Users |

Langkah setiap migrasi: (1) salin Sheet lama ke folder arkib, (2) jalankan skrip di staging, (3) bandingkan kiraan baris + 10 sampel rawak, (4) jalankan di production, (5) kunci Sheet lama (Protect range / tukar kepada view-only), (6) catat dalam AuditLog.

Penting: kod migrasi baca Sheet lama melalui `SpreadsheetApp.openById` sahaja, **bukan** URL CSV awam.

## 8. Backup & Retention

| Perkara | Polisi |
|---|---|
| Backup | Trigger Ahad 2:00 pagi dalam projek `access`: `makeCopy()` setiap VP-* ke `VP-Backup/YYYY-MM-DD/`; simpan 8 salinan terakhir. Folder backup akses superadmin sahaja |
| Pemohon kerja | Status akhir `Ditolak`/`Tarik diri`: anonimkan selepas 12 bulan (Q-05) - kosongkan medan peribadi, padam fail Drive, kekal `app_no`, `position_id`, `status`, `tarikh` untuk statistik |
| Tuntutan | Dibayar > 12 bulan ke tab `Archive_YYYY` (maks 300 sekali jalan); simpan 7 tahun (**sahkan keperluan LHDN**) |
| GWR | 7 tahun (dokumen kontrak, **sahkan**) |
| LoginLog / AuditLog | 12 bulan / 24 bulan |
| Emel peribadi staf tamat (`Staff.email`) | 12 bulan selepas `tarikh_tamat`, emel ditukar kepada `tamat+<staff_id>@invalid` dan `google_sub` dikosongkan; nama & staff_id kekal untuk rekod tuntutan/GWR |
| Sheet sistem lama | Kunci read-only selepas migrasi; padam ikut polisi sama selepas tempoh disahkan |
