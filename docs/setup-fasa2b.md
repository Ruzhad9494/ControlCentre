# Setup Fasa 2B - ClaimPro (production terus)

Terus ke production, tiada staging. Ikut langkah 1 hingga 9 mengikut susunan. Kad ClaimPro kekal "Akan datang" kepada staf sehingga Langkah 9.

Peraturan (dikemas kini pemilik 20/11/2026):

| Role ClaimPro | Untuk siapa | Boleh |
|---|---|---|
| `staff` | Semua staf | Buat tuntutan sendiri, sahkan terima bayaran sendiri |
| `admin` | Admin HR | Lulus/tolak tuntutan staf **bukan HR**, laporan, senarai bayaran. **Tak boleh** lulus tuntutan sendiri atau rakan HR |
| `ketua` | Head of HR | Semua kuasa `admin` + lulus tuntutan staf HR + lulus tuntutan **sendiri** |

Sistem **tak membaca designation** (Manager / Head / apa-apa). Kuasa ikut role yang ditanda di Admin > Akses modul. Tiada siapa (termasuk ketua) boleh tanda tuntutan orang lain sebagai Dibayar.

> **Dah setup ClaimPro sebelum 20/11/2026 (petang)?** Kod dikemas kini ikut sistem lama dan bukti bayaran syarikat. Buat ini sahaja:
> 1. Merge PR terbaru ke `main` (Langkah 1).
> 2. Dalam projek `VP-claimpro`: ganti isi fail **Actions, Files, Notify, Schema, Setup** dengan versi GitHub terbaru. Ctrl+S.
> 3. Run **`setupSystem`** (tambah lajur baharu `sesi_makan`, `paid_*`, `had_tahunan_rm`, `guna_sesi_makan` dan kunci Settings `kadar_makan_*`; data sedia ada tak disentuh).
> 4. Run **`syncOldClaimRules`** (betulkan nama "Makan & Minum", tambah Keraian, Perubatan RM350 setahun, sesi makan).
> 5. **Deploy > Manage deployments > pensel > New version > Deploy.**
> 6. Uji #15 hingga #19 di bawah.

> **Kemas kini 20/11/2026 (malam): ubah/padam ikut cara lama + PDF.** Tiada lajur baharu, jadi tak perlu run setupSystem:
> 1. Merge PR terbaru ke `main`. Tunggu Cloudflare Pages siap deploy (PDF guna fail baharu `/shared/vendor/`).
> 2. Dalam projek `VP-claimpro`: ganti isi fail **Actions** dan **Notify** dengan versi GitHub terbaru. Ctrl+S.
> 3. **Deploy > Manage deployments > pensel > New version > Deploy.**
> 4. Uji #20 hingga #24 di bawah.

---

## Langkah 1 - Merge ke `main` (GitHub)

Pull Request dari branch `claude/compassionate-edison-ouik0h` ke `main` > **Merge**. Tunggu deployment Production Cloudflare jadi **Success**.

## Langkah 2 - Kemas kini Apps Script lama (disyorkan, buat sebelum ClaimPro)

Fasa ni membetulkan tiga pepijat dalam kod kongsi: (a) ID berjujukan boleh melepaskan kunci milik pemanggil, (b) dua tulisan serentak boleh menimpa baris yang sama, (c) cap masa susunan tak stabil. **Cost Calculator dan portal tetap jalan tanpa kemas kini ini**, tapi pepijat (a) dan (b) lebih berbahaya bila ramai staf guna serentak.

Dalam setiap projek di bawah: paste ganti seluruh isi fail dari GitHub (Raw), **Ctrl+S**, kemudian **Deploy > Manage deployments > ikon pensel > Version: New version > Deploy** (URL kekal sama).

| Projek | Fail untuk diganti |
|---|---|
| `VP-access` | `VPCore`, `VPSheet`, `Access` |
| `VP-costcalc` | `VPCore`, `VPSheet`, `Actions` |

Ganti `VPCore` dan `VPSheet` **dahulu** sebelum `Actions` / `Access`, sebab fail itu guna fungsi baharu di dalamnya.

## Langkah 3 - Cipta Sheet

Drive `systems@voltake.com` > **sheets.new** > namakan tepat **`VP-ClaimPro`**. Biar kosong, jangan Share, jangan Publish to web. Salin ID dari URL.

## Langkah 4 - Cipta Apps Script

1. script.google.com > **New project** > `VP-claimpro`.
2. **Project Settings** > tick **Show "appsscript.json" manifest file in editor**.
3. `Code.gs`: ganti nama jadi `Actions`. Paste dari GitHub folder **`apps/claimpro/gas/`**:

| Nama dalam editor | Fail GitHub |
|---|---|
| `Actions` | `Actions.gs` |
| `Config` | `Config.gs` |
| `Files` | `Files.gs` |
| `Notify` | `Notify.gs` |
| `Schema` | `Schema.gs` |
| `Setup` | `Setup.gs` |
| `VPAudit` | `VPAudit.gs` |
| `VPAuth` | `VPAuth.gs` |
| `VPCore` | `VPCore.gs` |
| `VPSheet` | `VPSheet.gs` |
| `appsscript.json` | ganti seluruh isi |

Ctrl+S.

## Langkah 5 - Script Properties dan setup

**Project Settings > Script Properties**, empat sahaja:

| Property | Nilai |
|---|---|
| `SPREADSHEET_ID` | ID Sheet `VP-ClaimPro` |
| `ROOT_FOLDER_ID` | ID folder `VP-Files` (**folder yang sama** dengan projek `access`; ClaimPro cipta `ClaimPro/Receipts` dan `ClaimPro/Payments` di dalamnya) |
| `MODULE_SECRET` | Rentetan rawak baharu, minimum 32 aksara. Jangan guna semula secret modul lain |
| `ENV` | `prod` |

```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Kemudian dalam editor:

1. Run **`checkConfig`**. Log: `checkConfig OK (ENV=prod)`.
2. Run **`setupSystem`**. Google akan minta kebenaran **Drive** dan **hantar emel**; benarkan. Log: `setupSystem selesai: VP-ClaimPro | ClaimTypes (baru) seed=6 | Claims (baru) | Approvals (baru) | Settings (baru) seed=7 | ...`
3. Buka Sheet `VP-ClaimPro` > tab **Settings**, isi lajur `value`:
   - `portal_url`: contoh `https://voltake-portal.pages.dev` (tanpa `/` di hujung)
   - `admin_notify_emails`: emel yang terima "tuntutan baru" dan "beza bayaran" (satu peti emel HR, atau beberapa emel dipisah koma)
   - `head_report_email`: emel Head of HR (laporan bulanan beza bayaran)
4. Tab **ClaimTypes**: 6 jenis ikut sistem lama (Perjalanan, Makan & Minum, Keraian, Penginapan, Perubatan, Lain-lain) dengan peraturan lama: Perubatan had RM350 setahun setiap staf; Makan & Minum had ikut sesi (Siang RM10, Malam RM15, kedua-dua RM25) x pax; semua jenis perlu sekurang-kurangnya satu resit. Sejak 09/12/2026 sesi makan dan kadar diurus di portal (Laporan > Jenis tuntutan > **Sesi makan**); hanya Malam RM15 aktif. Perbandingan penuh lama vs baharu: `docs/rujukan-sistem-lama.md`.
5. Menu **Triggers** (ikon jam): patut ada 3 trigger (`dailyArchive`, `dailyReminders`, `monthlyBezaReport`).

## Langkah 6 - Deploy web app

**Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone** > Deploy > salin URL `/exec`.

## Langkah 7 - Cloudflare env (Production)

Settings > Variables and Secrets > **Production** > tambah (jenis Secret):

| Name | Value |
|---|---|
| `GAS_URL_CLAIMPRO` | URL Langkah 6 |
| `MODULE_SECRET_CLAIMPRO` | Sama tepat dengan `MODULE_SECRET` Langkah 5 |

Kemudian **Deployments** > deployment terkini > **Retry deployment**.

## Langkah 8 - Akses staf

**8a. Tambah role `ketua` dalam senarai role ClaimPro (sekali sahaja).** Sheet `VP-Access` > tab **Modules** > baris `claimpro` > lajur `roles_sah`: tukar `staff,admin` kepada **`staff,admin,ketua`**. (Atau paste `Schema.gs` terbaru ke projek `VP-access` dan Run `syncModuleMeta`.) Tanpa ini, kotak `ketua` tak muncul di skrin akses.

**8b. Semak department.** Peraturan "tuntutan staf HR hanya Head of HR" bergantung pada **department** dalam Admin > Staf. Pastikan semua staf HR (termasuk Head of HR) ada department **`HR`**.

**8c. Admin > Akses modul > ClaimPro:**
- Semua staf: `staff`
- Admin HR: `staff` + `admin`
- Head of HR: `staff` + `ketua`

**8d. Untuk awak (superadmin) uji semua fungsi:** beri akaun awak sendiri `staff` + `ketua` di ClaimPro. Dengan itu awak boleh hantar tuntutan, lulus (termasuk tuntutan sendiri), dan buka laporan. Selepas ujian, buang role tu jika awak bukan pelulus sebenar. Setiap perubahan direkod dalam log.

## Langkah 9 - Uji, kemudian buka kepada semua

Uji dengan akaun sebenar (taip `/claimpro/` terus):

| # | Ujian | Lulus bila |
|---|---|---|
| 1 | Staf hantar tuntutan Makan & Minuman dengan gambar resit dari telefon (iPhone dan Android) | ID `CLM-2026-00001`. Gambar masuk Drive `VP-Files/ClaimPro/Receipts/2026-11/` |
| 2 | Emel "tuntutan baru" sampai ke `admin_notify_emails` | Ada pautan ke portal; tiada emel peribadi staf dalam kandungan |
| 3 | Admin HR lulus tuntutan staf biasa | Lulus. Staf dapat emel |
| 4 | Admin HR cuba lulus tuntutan **sendiri** | Ditolak: "hanya boleh diluluskan Head of HR" |
| 5 | Admin HR cuba lulus tuntutan staf **HR lain** | Ditolak: "staf HR hanya boleh diluluskan Head of HR" |
| 6 | Head of HR lulus tuntutan Admin HR, dan tuntutan **sendiri** | Kedua-duanya Lulus |
| 7 | Staf A cuba panggil tuntutan staf B (curl dengan cookie A ke `/api/claimpro/getClaim`) | 403 |
| 8 | Admin cuba tukar tuntutan ke Dibayar (`confirmReceived`) | 403 |
| 9 | Staf sahkan terima dengan jumlah **sama** | Dibayar, tiada emel |
| 10 | Staf sahkan terima dengan jumlah **berbeza** | Dibayar, amaran "beza bayaran", emel ke Admin |
| 11 | Hantar fail `.exe` dinamakan `.jpg` (guna curl) | Ditolak 400 |
| 12 | Laporan > pilih bulan > Eksport CSV, buka dalam Excel | Tiada emel staf; sel `=...` dipapar sebagai teks |
| 13 | Folder Drive `VP-Files` | Tiada "anyone with link"; tiada dikongsi ke Gmail staf |
| 14 | `VP-ClaimPro` > File > Share > Publish to web | Tiada yang diterbitkan |
| 15 | Makan & Minum, 2 pax, Siang, RM25 | Ditolak: had RM20. RM20 diterima |
| 16 | Perubatan RM300, kemudian RM60 (tahun sama) | Kedua ditolak: baki tinggal RM50. Baki dipapar di Tuntutan saya |
| 17 | Tuntutan dengan 3 resit (gambar + PDF) | Butang Resit 1, 2, 3 di butiran |
| 18 | Admin HR: Lulus dengan tanda "Bayaran dah dibuat" + slip | Lulus, bukti bayaran direkod, staf dapat emel dengan jumlah |
| 19 | Laporan > Belum dibayar: pilih 2 tuntutan seorang staf, satu jumlah kurang, satu slip | Kedua-dua ada bukti; satu ditanda "Separa"; staf dapat satu emel. Staf sahkan terima: jumlah pra-isi ikut bayaran syarikat |
| 20 | Staf hantar tuntutan, kemudian tekan **Betulkan**, tukar amaun, Simpan perubahan | Status kekal Dihantar; sejarah tunjuk "amaun lama -> baharu". Admin tak dapat emel kali kedua |
| 21 | Admin HR tolak tuntutan; staf tekan **Betulkan & hantar semula** | Status Dihantar semula; sebab tolak lama hilang; admin dapat emel |
| 22 | Selepas Lulus, staf buka tuntutan | Tiada butang ubah/padam (dikunci) |
| 23 | Admin HR: Laporan > tuntutan staf > **Ubah (HR)**, tukar amaun tanpa sebab, kemudian dengan sebab. Kemudian **Padam tuntutan** dengan sebab | Tanpa sebab ditolak. Dengan sebab: status kekal, staf dapat emel. Padam: hilang dari senarai staf, resit masih dalam Drive |
| 24 | Laporan > pilih Dari/Hingga > **PDF untuk pengurusan**, dan butang **PDF** pada satu staf | PDF dimuat turun: halaman ringkasan + satu halaman setiap staf, tiada emel staf, tanda SULIT |

Padam tuntutan ujian dari Sheet (atau tanda `deleted` = TRUE) sebelum go-live.

**Go-live:** Sheet `VP-Access` > tab Modules > baris `claimpro` > `status` = **`aktif`**. Umum kepada semua staf (taklimat 30 minit pun elok, IPD seksyen 9).

---

## Tuntutan dalam sistem lama

Cadangan: **tiada migrasi**. Staf habiskan tuntutan yang masih terbuka dalam sistem ClaimPro lama; semua tuntutan baharu dibuat di sini. Bila semua tuntutan lama dah dibayar, kunci Sheet lama (view-only) dan archive repo `voltake-energy/claimpro`. Jika ada terlalu banyak tuntutan terbuka dan awak mahu pindahkan, beritahu saya.

## Kalau ada masalah

| Gejala | Punca biasa |
|---|---|
| `setupSystem` minta kebenaran lagi / gagal "Drive" | `appsscript.json` lama: paste semula (mesti ada scope Drive dan send_mail) |
| "Folder tak dijumpai" | `ROOT_FOLDER_ID` salah, atau folder bukan milik `systems@voltake.com` |
| Muat naik resit gagal "hanya JPG, PNG, HEIC atau PDF" | Fail rosak atau bukan gambar sebenar |
| Emel tak sampai | `admin_notify_emails` kosong dalam Settings; semak juga folder Spam |
| "Konfigurasi modul tidak sepadan (secret)" | `MODULE_SECRET_CLAIMPRO` tak sama tepat dengan `MODULE_SECRET` |
| Admin HR boleh lulus tuntutan staf HR lain | `department` staf tu bukan `HR`; betulkan di Admin > Staf |
| Kotak `ketua` tiada di skrin Akses modul | Langkah 8a belum dibuat |
| Head of HR tak boleh lulus tuntutan sendiri | Head of HR diberi `admin`, bukan `ketua` |

---

## Kemas kini 08/12/2026 (review ClaimPro)

**Apa yang berubah**

| Perkara | Ringkasan |
|---|---|
| Pelulus ganti | `superadmin` portal boleh lulus/tolak, rekod bayaran dan buka laporan, termasuk tuntutan staf HR. **Tak boleh** lulus tuntutan sendiri (tuntutan superadmin diluluskan Head of HR atau Admin HR). |
| Auto-sah 14 hari | Tuntutan **Lulus** yang syarikat dah rekod bayaran **penuh** (ada bukti) dan staf tak sahkan dalam 14 hari selepas bayaran direkod, ditukar ke **Dibayar** oleh kerja harian 9:00 pagi. Staf diemel, sejarah tunjuk "Sistem (automatik)". Bayaran separa atau tanpa bukti **tidak** disahkan automatik. Tempoh diubah di tab Settings `auto_sah_hari` (0 = matikan). |
| Resit pendua | Setiap resit disimpan bersama cap jari (SHA-256). Fail yang sama tak boleh digunakan dalam dua tuntutan Dihantar/Lulus/Dibayar (mana-mana staf). Draf dan Ditolak tak dikira. Pelulus juga nampak amaran **kemungkinan pendua** bila staf sama hantar tarikh + jenis + amaun yang sama. |
| Papan pemuka | Laporan > **Papan pemuka** (HR): KPI, garis masa, kategori, status bayaran, 10 staf teratas, tapis Mula/Akhir. **Tuntutan saya** (staf): carta yang sama untuk tuntutan sendiri. |
| Resit | Dua butang: **Pilih fail(s) / gambar** (galeri, boleh banyak, termasuk PDF) dan **Buka kamera**. Resit dipapar terus dalam popup (gambar dan PDF). |
| Bayaran pukal | Laporan > **Semakan pukal bayaran**: satu baris setiap staf (Kasar, Dibayar, Baki, Status), tab Ada baki / Selesai / Semua, **Bayar** (satu slip untuk semua tuntutan staf itu yang ada baki) dan **Butiran** (pilih tuntutan tertentu), PDF dan CSV. |
| Laporan | PDF kini ada logo rasmi, tajuk biru jenama dan kaki "© Copyright by Voltake Core" + nombor halaman. Butang **Excel** ditambah (CSV format lama kekal). |

**Langkah (Apps Script projek VP-ClaimPro)**

1. Paste semula 4 fail dari repo: `apps/claimpro/gas/Actions.gs`, `Notify.gs`, `Schema.gs`, `Setup.gs`. Fail lain tak berubah.
2. Run **`setupSystem`**. Logger patut tunjuk `Claims +receipt_hashes,received_auto` dan `Settings +auto_sah_hari`. Tiada trigger baharu (auto-sah berjalan dalam `dailyReminders`).
3. Run **`backfillReceiptHashes`** sekali, supaya resit dalam tuntutan sedia ada juga disemak. Kalau Logger kata "BELUM SELESAI", Run sekali lagi.
4. **Deploy > Manage deployments > Edit > Version: New version > Deploy.** URL kekal sama, tiada perubahan Cloudflare.
5. Superadmin tak perlu diberi role `admin`/`ketua` lagi untuk jadi pelulus ganti. Kalau awak tak mahu superadmin melulus, beritahu saya.

**Uji selepas deploy**

| # | Langkah | Jangkaan |
|---|---|---|
| 25 | Staf: Tuntutan saya | 4 KPI, garis masa, kategori, donut status bayaran; tapis Mula/Akhir mengubah angka |
| 26 | Staf: Tuntutan baru > **Buka kamera** di telefon | Kamera belakang terbuka; gambar masuk ke senarai resit |
| 27 | Hantar tuntutan baharu dengan **fail resit yang sama** seperti tuntutan lain | Ditolak: "Resit ini telah digunakan dalam tuntutan ..." |
| 28 | Superadmin: Kelulusan > lulus tuntutan staf HR | Berjaya. Tuntutan superadmin sendiri: butang Lulus tiada |
| 29 | HR: Laporan > Semakan pukal bayaran > **Bayar** pada satu staf, muat naik slip | Staf keluar dari tab Ada baki, masuk Selesai; staf dapat emel |
| 30 | HR: Laporan > PDF untuk pengurusan / Excel | PDF ada logo dan kaki rasmi; Excel 2 sheet (Tuntutan, Ringkasan staf) |
| 31 | (Pilihan) Dalam Sheet, ubah `paid_recorded_at` satu tuntutan Lulus berbayar penuh ke 15 hari lalu, Run `dailyReminders` | Status jadi Dibayar, `received_auto` = TRUE, staf dapat emel "disahkan automatik" |

| Gejala | Punca biasa |
|---|---|
| "Sheet ClaimPro belum dikemas kini (receipt_hashes)" bila simpan tuntutan | Langkah 2 belum dibuat |
| Superadmin nampak "Hanya Admin ClaimPro" | Pelayar masih guna fail lama: tutup tab dan buka semula portal |
| Resit lama boleh digunakan semula | Langkah 3 (`backfillReceiptHashes`) belum dibuat |

## Kemas kini 09/12/2026 (sesi makan boleh disetup)

**Apa yang berubah**

- Makan & Minum kini hanya ada sesi **Malam, RM15 setiap pax** (Siang dan Siang + Malam dinyahaktif). Staf tak perlu pilih: bila hanya satu sesi aktif, ia dipilih automatik.
- Sesi dan kadar diurus terus di portal: Laporan > **Jenis tuntutan** > bahagian **Sesi makan**. Admin HR, Head of HR dan superadmin boleh **tambah sesi** (contoh Sahur RM12), **ubah kadar** (contoh Malam RM15 ke RM20) atau **nyahaktif** sesi. Setiap perubahan direkod dalam AuditLog.
- Kadar baharu terpakai untuk tuntutan yang disimpan selepas itu. Tuntutan lama kekal dengan amaun asal. Sesi tak dipadam supaya tuntutan lama masih berlabel.
- Kadar sekarang disimpan dalam tab baharu **MealSessions**. Kunci Settings `kadar_makan_siang/malam/kedua` tak digunakan lagi (boleh dibiarkan).

**Langkah (Apps Script projek VP-ClaimPro)**

1. Paste semula 3 fail: `apps/claimpro/gas/Actions.gs`, `Schema.gs`, `Setup.gs`.
2. Run **`setupSystem`**. Logger patut tunjuk `MealSessions (baru) seed=3`.
3. **Deploy > Manage deployments > Edit > Version: New version > Deploy.**

Sebelum langkah 2, borang masih guna kadar lama (Siang/Malam/Kedua) supaya tak rosak, dan bahagian Sesi makan papar amaran "minta IT jalankan setupSystem()".

**Uji selepas deploy**

| # | Langkah | Jangkaan |
|---|---|---|
| 32 | Staf: Tuntutan baru > Makan & Minum | Satu pilihan sahaja "Malam (RM 15.00/pax)", sudah dipilih. Pax 2 = had RM30 |
| 33 | HR: Laporan > Jenis tuntutan > Sesi makan > **Ubah** Malam, kadar 20 | Jadual jenis tunjuk "Malam RM 20.00 (x pax)"; borang staf tunjuk RM20 |
| 34 | HR: **Sesi baharu** "Sahur" RM12 | Staf nampak dua pilihan (Malam, Sahur) dan perlu pilih satu |
