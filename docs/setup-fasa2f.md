# Setup Fasa 2F - GWR (Ground Work Report OMP + PSS) selesai

Terus ke production, tiada staging. Ikut langkah 1 hingga 9 mengikut susunan. Kad modul kekal "Akan datang" kepada staf sehingga langkah 9 siap.

Dibina ikut GWR v4.2 lama (`voltake-energy/gwrompnew` untuk OMP dan `Ruzhad9494/gwrpss` untuk PSS). Kod kedua-dua sistem lama hampir sama, jadi kini **satu modul** dengan medan `dept` (OMP / PSS). Perbandingan lama vs baharu: `docs/rujukan-sistem-lama.md`.

| Bahagian | Untuk siapa | Alamat |
|---|---|---|
| Dashboard, borang report, butiran | Staf OMP / PSS | Portal > kad GWR (`/gwr/`) |
| Halaman tandatangan klien (awam, tanpa login) | Klien | `https://<portal>/public/gwr-sign/?t=...` (pautan sekali guna, luput 7 hari) |

| Role | Boleh |
|---|---|
| `manager` | Semua report department dalam skop, cipta / ubah, batalkan report (dengan sebab), tab Prestasi staf |
| `supervisor`, `engineer`, `chargeman` | Cipta report baru dan isi maklumat projek (sistem lama: manager & engineer / supervisor OMP) |
| `technician` | Sambung draf yang disediakan, isi kerja, manpower, gambar, tandatangan dan hantar. Tak boleh ubah maklumat projek (sistem lama sama) |

Skop department: kosong = department staf dalam portal (OMP atau PSS). Untuk manager kedua-dua department isi skop `dept=OMP,PSS`.

## Langkah 1 - Merge ke `main`

Sudah dibuat (push ke `main`). Pastikan deployment Production Cloudflare **Success**.

## Langkah 2 - Cipta Sheet

Drive `systems@voltake.com` > **sheets.new** > namakan tepat **`VP-GWR`**. Jangan Share, jangan Publish to web. Salin ID dari URL.

## Langkah 3 - Cipta Apps Script

1. script.google.com > **New project** > `VP-gwr`.
2. **Project Settings** > tick **Show "appsscript.json" manifest file in editor**.
3. `Code.gs`: ganti nama jadi `Actions`. Paste dari GitHub folder **`apps/gwr/gas/`**: `Actions`, `Config`, `Files`, `Notify`, `Pdf`, `Schema`, `Setup`, `VPAudit`, `VPAuth`, `VPCore`, `VPSheet`, dan `appsscript.json`. Ctrl+S.

## Langkah 4 - Script Properties dan setup

| Property | Nilai |
|---|---|
| `SPREADSHEET_ID` | ID Sheet `VP-GWR` |
| `ROOT_FOLDER_ID` | ID folder `VP-Files` (sama dengan modul lain) |
| `MODULE_SECRET` | Rentetan rawak baharu, minimum 32 aksara |
| `ENV` | `prod` |

```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

1. Run **`checkConfig`** → `checkConfig OK (ENV=prod)`.
2. Run **`setupSystem`** (benarkan Drive, emel dan trigger). Folder `VP-Files/GWR/OMP` dan `GWR/PSS`, setiap satu dengan `Images`, `Signatures`, `PDF`, dicipta.
3. Tab **Settings**, isi `value`:
   - `portal_url`: contoh `https://voltake-portal.pages.dev` (**wajib**: pautan klien dibina dari sini)
   - `pautan_luput_hari`: biar `7`
   - `emel_cc_OMP`, `emel_cc_PSS`: emel yang dapat salinan PDF final (contoh manager department), pisah koma
   - `company_*`: kepala PDF. Nilai awal diambil dari sistem lama; semak.
4. Menu **Triggers**: 1 trigger `dailyExpire` (3 pagi).

## Langkah 5 - Import report lama (pilihan)

Dalam Sheet lama setiap department, salin tab report (klik A1 > **Ctrl+A**, **Ctrl+C**) ke tab baharu dalam `VP-GWR` (klik A1 > **Paste special > Values only**):

| Sheet lama | Tab baharu |
|---|---|
| GWR OMP (`gwrompnew`) | `IMPORT_OMP` |
| GWR PSS (`gwrpss`) | `IMPORT_PSS` |

Run **`importOldData`**. Log contoh: `importOldData: OMP: 5 (dilangkau Approved: 120), PSS: 3 (dilangkau Approved: 88)`.

- **Approved tidak dibawa**: kekal dalam Sheet lama (kunci view-only). PDF final lama kekal di Drive lama.
- **Draft** jadi **Draf** (boleh disambung). **Pending** jadi **Luput**: token lama tak selamat, jadi staf tekan "Jana pautan baharu" untuk hantar semula kepada klien.
- Gambar dan PDF draf lama dirujuk ikut ID fail (fail kekal di folder lama). `systems@voltake.com` mesti ada akses ke folder lama.
- Selamat dijalankan semula (ReportID lama disimpan). Padam tab `IMPORT_*` selepas semak.

## Langkah 6 - Deploy web app

**Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone** > Deploy > salin URL `/exec`.

## Langkah 7 - Cloudflare env (Production)

Settings > Variables and Secrets > **Production**:

| Name | Value | Jenis |
|---|---|---|
| `GAS_URL_GWR` | URL Langkah 6 | Secret |
| `MODULE_SECRET_GWR` | Sama tepat dengan `MODULE_SECRET` Langkah 4 | Secret |

`TURNSTILE_SECRET` dan `TURNSTILE_SITE_KEY` sudah ada dari Fasa 2E dan dikongsi. Di widget Turnstile, pastikan hostname portal ada (tiada perubahan jika sama).

Kemudian **Deployments** > deployment terkini > **Retry deployment**. Tanpa langkah ini kad GWR akan papar "Modul belum dikonfigurasi".

## Langkah 8 - Akses staf

Admin > Akses modul > **GWR**: setiap staf OMP / PSS diberi satu role (`manager`, `supervisor`, `engineer`, `chargeman` atau `technician`). Manager dua department: skop `dept=OMP,PSS`.

## Langkah 9 - Uji, kemudian buka kepada semua

| # | Ujian | Lulus bila |
|---|---|---|
| 1 | Engineer PSS > Report baru > isi projek, kerja (tanda shutdown MV), manpower, 4 gambar, tandatangan > Hantar | Kotak "Pautan tandatangan klien" muncul; butang WhatsApp buka mesej "Berikut merupakan Ground Work Report Form \| ..." |
| 2 | Buka pautan di telefon lain tanpa login | Butiran report, "Lihat PDF penuh" muat turun `<Lokasi>_<Klien>_<DDMMYYYY>_Draft.pdf` |
| 3 | Klien isi nama, jawatan, telefon, emel, tandatangan, tanda pengesahan > Sahkan | "Report telah disahkan"; klien, staf dan `emel_cc_PSS` dapat emel dengan PDF final |
| 4 | Buka pautan yang sama sekali lagi | "Pautan tidak sah atau sudah digunakan" |
| 5 | Staf buka report itu | Status Disahkan, butang PDF final, tiada butang Ubah |
| 6 | Telefon mod kapal terbang > isi report > Simpan draf | "1 report menunggu dihantar" |
| 7 | Hidupkan internet, buka GWR | Draf dihantar sendiri, barisan kosong |
| 8 | Technician > Isi report | Ditegur: sambung draf sahaja; medan projek dikunci bila sambung draf |
| 9 | Staf OMP buka dashboard | Tidak nampak report PSS |
| 10 | Report Menunggu klien diubah | Status jadi Draf, pautan lama mati |
| 11 | Folder `VP-Files/GWR` | Tiada "anyone with link" |
| 12 | `VP-GWR` > File > Share > Publish to web | Tiada yang diterbitkan |

Padam report ujian (Dashboard > Document > Padam) sebelum go-live.

**Go-live:**
1. Sheet `VP-Access` > tab Modules > baris `gwr` > `status` = **`aktif`**.
2. Minta staf buka GWR sekali semasa ada internet (supaya app tersimpan untuk kegunaan di site tanpa line).
3. Sistem lama (selepas semua Pending lama selesai): kunci Sheet lama, buang perkongsian "anyone with link" pada folder gambar & PDF lama (Fasa 0A), archive repo `gwrompnew` dan `gwrpss`.

## Kalau ada masalah

| Gejala | Punca biasa |
|---|---|
| "Modul belum dikonfigurasi" | `GAS_URL_GWR` / `MODULE_SECRET_GWR` belum diisi atau deployment belum di-Retry |
| Pautan klien bermula `/public/gwr-sign` tanpa domain | `portal_url` dalam Settings kosong |
| Klien: "Borang belum dikonfigurasi (Turnstile)" | `TURNSTILE_SECRET` tiada di Production |
| "Department anda bukan OMP / PSS" | Department staf dalam portal lain; isi skop `dept=OMP` atau `dept=PSS` |
| PDF final tiada selepas klien sahkan | Lihat Apps Script > Executions (log "PDF final gagal"); gambar terlalu banyak / besar |
| Report tersekat "Gagal" dalam barisan telefon | Mesej ralat dipapar (contoh report sudah disahkan). Buang dari barisan selepas semak |

## Kemas kini 21/11/2026: PDF ikut susun atur GWR lama

PDF draf dan final kini ditiru dari pratonton A4 sistem lama: kepala dengan logo report + "VOLTAKE ENERGY (PSS/OMP)",
no. pendaftaran, telefon, emel, laman web; kotak "PROJECT INFORMATION" 2 lajur; jadual JOB DESCRIPTION / REMARK dengan
lencana merah SHUTDOWN; UNRESOLVED ISSUE; MANPOWER (Position | Pax | Name + Total); muka "VERIFICATIONS / PENGESAHAN";
muka gambar 2 x 3 bernombor; kaki "© tahun All Right Reserved by Voltake" dan "Page X of N". Masa ikut format lama
(`21/11/2026 ; 08:30 AM`). Tarikh DD/MM/YYYY.

Kalau Apps Script `VP-gwr` sudah disetup, buat ini sekali:

1. Paste semula dari GitHub folder `apps/gwr/gas/`: **`Pdf`** (berubah), **`Schema`** (berubah), **`appsscript.json`** (tambah kebenaran "external request" untuk muat logo report dari portal), dan fail BARU **`ReportAssets`** (+ > Script > namakan `ReportAssets`). Ctrl+S.
2. Run **`setupSystem`** sekali lagi. Benarkan kebenaran baharu "Connect to an external service". Tab Settings dapat baris baru `report_logo_file_id`.
3. Run **`ujiPdf`**. Log papar pautan PDF contoh dalam Drive. Buka dan semak rupa PDF (kepala, logo, jadual). Padam fail ujian itu selepas semak.
4. **Deploy > Manage deployments >** pensel (Edit) **> Version: New version > Deploy**. URL `/exec` kekal sama, jadi env Cloudflare tak perlu diubah.

**Logo report** (berbeza dari logo V aplikasi): lalai ialah logo "Voltake Energy Services" dari sistem lama. Untuk tukar:
- cara mudah: ganti fail `shared/ui/report-logo.png` dalam GitHub (PNG, < 70KB). Report GWR, borang HR dan Senarai Kerja Compliance terus guna logo baru selepas deployment Cloudflare; ATAU
- untuk PDF GWR sahaja: upload logo ke Drive `VP-Files`, salin ID fail, isi Settings `report_logo_file_id`.

Nota: penukar HTML ke PDF Google tidak sama 100% dengan pelayar. Susun atur dibina dengan jadual (bukan flex/grid) supaya
selamat. Jika ada bahagian yang lari (contoh muka kosong tambahan), hantar screenshot PDF `ujiPdf` untuk diselaraskan.

## Kemas kini 10/12/2026: borang + pratonton, cari draf, padam, dashboard 5 tab

Perubahan (ikut sistem lama gwrpss dan keputusan 10/12/2026):

- **Semua role staf boleh cipta & hantar report sendiri** (technician juga). Technician yang sambung draf orang lain: maklumat projek dikunci.
- **Pratonton A4 langsung** semasa isi borang (borang kiri, pratonton kanan; telefon: butang Borang / Pratonton). PDF rasmi tetap dijana server.
- **Cari Maklumat Draf & Pending** dalam borang: isi No. PO atau biar kosong, tekan Cari Maklumat. Senarai Draf / Pending department dengan butang **Pilih** dan **Salin link**.
- **Gambar wajib minimum 1** sebelum hantar. Draf boleh disimpan tanpa gambar (No. PO sahaja wajib).
- **PIC staf**: nama, jawatan dan **emel staf** diisi dalam borang (lalai dari login). PDF final dihantar ke emel ini selepas klien sign.
- **Tandatangan staf**: **Lukis terus** atau **Upload gambar** (latar putih dibuang sendiri, boleh dimatikan).
- **Salin link** boleh diulang tanpa matikan pautan (token HMAC + `approval_nonce`). Pautan lama sebelum kemas kini ini: tekan "Jana pautan baharu" sekali.
- **Padam** (padam lembut, rekod & fail disimpan untuk audit): manager / superadmin boleh padam apa-apa status (sebab wajib jika sudah dihantar). Staf lain hanya boleh padam **draf yang dia cipta sendiri**; yang lain hubungi manager / superadmin.
- **Dashboard**: Overview (KPI, donut status, graf 10 hari, recent reports), Job Monitoring, Issue & Risk, Performance (manager sahaja), Document (View draft, status approval + Salin link, Download final, Emel, WhatsApp, Padam). Penapis Mula / Akhir + Refresh, **muat turun senarai report Excel / PDF ikut julat tarikh**.
- **Siapa nampak apa**: manager / superadmin nampak semua report department dalam skop. Role lain nampak **report sendiri sahaja** dalam dashboard (draf / pending department masih boleh dicari melalui Cari Maklumat untuk sambung kerja).

Langkah (Apps Script `VP-gwr`):

1. Paste semula dari GitHub folder `apps/gwr/gas/`: **`Actions`**, **`Schema`**, **`Setup`**, **`Notify`**. Ctrl+S.
2. Run **`setupSystem`**. Tab Reports dapat lajur baharu `submitted_by` dan `approval_nonce` (di hujung).
3. **Deploy > Manage deployments >** pensel **> Version: New version > Deploy**. URL `/exec` kekal.
4. Cloudflare: tiada perubahan env. Frontend dikemas kini sendiri selepas push ke `main`.

Uji ringkas selepas deploy:

| # | Langkah | Jangkaan |
|---|---|---|
| 1 | Technician > Report baru, isi PO & klien | Pratonton kanan berubah ikut taipan |
| 2 | Simpan draf tanpa gambar | Berjaya, muncul dalam dashboard technician |
| 3 | Akaun lain > Report baru > Cari Maklumat (kosong) | Draf tadi tersenarai, Pilih buka borang |
| 4 | Hantar tanpa gambar | Ditolak "Gambar (minimum 1)" |
| 5 | Upload gambar sign atas kertas putih | Latar hilang, sign hitam dalam pratonton muka 2 |
| 6 | Hantar, kemudian Document > Salin link approval | Pautan sama dengan yang dihantar |
| 7 | Klien sign | Emel PDF final sampai ke emel staf dalam borang |
| 8 | Technician cuba padam report pending | Tiada butang padam; manager boleh padam dengan sebab |
| 9 | Manager > set Mula / Akhir > Excel / PDF | Fail senarai report julat itu dimuat turun |

## Kemas kini 10/12/2026 (2): PDF popup, ingatkan klien, nombor teks, susunan Drive

- **PDF draf & final dibuka dalam popup** dalam sistem (pdf.js), bukan muat turun terus. Butang **Muat turun** ada di dalam popup.
- **Ingatkan klien** (tab Document dan halaman butiran, report Pending sahaja): satu klik **Emel** (emel peringatan + pautan ke emel PIC klien) atau **WhatsApp** (teks peringatan + pautan sama). Pautan tidak dimatikan. Lajur Approval status papar "Hari ke-N" dan "Diingatkan Nx (terakhir DD/MM/YYYY)"; 3 hari ke atas ditanda amber.
- Borang seksyen 7: medan baharu **Emel PIC klien** (pilihan) untuk peringatan; emel ini juga diisi automatik di halaman tandatangan klien.
- **Nombor kekal teks**: sel telefon, PO, quotation, MOS diformat Plain text sebelum ditulis (0 di depan tidak hilang). `setupSystem` membaiki sel lama: nombor, teks tanpa 0 (cth 134874206 -> 0134874206) dan `'` yang tertinggal. Log sentiasa tulis "Nombor dibaiki sebagai teks: N".
- **Drive ikut konsep gwrpss**: satu folder setiap report.

```
VP-Files/GWR/<OMP|PSS>/<YYYY-MM tarikh kerja>/<Lokasi>_<Klien>_<DDMMYYYY>/
  <Lokasi>_<Klien>_<DDMMYYYY>_Draft.pdf
  <Lokasi>_<Klien>_<DDMMYYYY>_Final.pdf
  <Lokasi>_<Klien>_<DDMMYYYY>_StaffSign.png
  <Lokasi>_<Klien>_<DDMMYYYY>_ClientSign.png
  <Lokasi>_<Klien>_<DDMMYYYY>_Image_<masa>_<n>.jpg
```

Lokasi = teks sebelum koma pertama, ruang jadi `_`, hanya huruf/nombor/`_`. Report ID ditulis dalam keterangan (description) setiap fail. Fail peribadi (tiada perkongsian awam). Fail lama kekal di `GWR/<dept>/{Images,Signatures,PDF}/<YYYY-MM>`.

Langkah (Apps Script `VP-gwr`):

1. Paste semula: **`Actions`**, **`Schema`**, **`Setup`**, **`Files`**, **`Pdf`**. Ctrl+S.
2. Run **`setupSystem`**. Log mesti tunjuk `Reports +sign_client_email,peringatan_at,bil_peringatan` (kali pertama sahaja) dan `Nombor dibaiki sebagai teks: N`. Jika tiada `+sign_client_email`, fail `Schema` belum dikemas kini.
3. **Deploy > Manage deployments >** pensel **> Version: New version > Deploy**.

Uji ringkas: Document > View draft (popup, bukan muat turun); report Pending > Ingatkan klien > Emel / WhatsApp; semak nombor PIC bermula dengan 0; hantar report baharu dan semak folder Drive `GWR/<dept>/<YYYY-MM>/<Lokasi>_<Klien>_<DDMMYYYY>/`.
