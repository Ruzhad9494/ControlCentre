# Setup Fasa 2C - AMS (production terus)

Terus ke production, tiada staging. Ikut langkah 1 hingga 9 mengikut susunan. Kad AMS kekal "Akan datang" kepada staf sehingga Langkah 9.

AMS dibina ikut sistem lama `voltake-energy/AMS` (papan pemuka, status kalibrasi, audit bulanan, troli mobiliti, pulang + admin sahkan). Perbandingan lama vs baharu: `docs/rujukan-sistem-lama.md`.

| Role AMS | Untuk siapa (sistem lama: designation) | Boleh |
|---|---|---|
| `staff` | Semua staf yang pinjam aset | Lihat senarai aset & sijil, pinjam (troli), pulangkan pinjaman sendiri |
| `auditor` | Auditor (designation "Auditor") | Semua kuasa `staff` + audit bulanan (Baik / Rosak / Hilang) |
| `admin` | Admin aset (designation "Admin") | Semua: tambah/ubah/lupus aset, kalibrasi semula, audit, sahkan pemulangan |

Superadmin portal dikira `admin` aset (tiada isu asingan tugas dalam AMS).

## Langkah 1 - Merge ke `main` (GitHub)

Pull Request dari branch `claude/compassionate-edison-ouik0h` ke `main` > **Merge**. Tunggu deployment Production Cloudflare jadi **Success**.

## Langkah 2 - Cipta Sheet

Drive `systems@voltake.com` > **sheets.new** > namakan tepat **`VP-AMS`**. Biar kosong, jangan Share, jangan Publish to web. Salin ID dari URL.

## Langkah 3 - Cipta Apps Script

1. script.google.com > **New project** > `VP-ams`.
2. **Project Settings** > tick **Show "appsscript.json" manifest file in editor**.
3. `Code.gs`: ganti nama jadi `Actions`. Paste dari GitHub folder **`apps/ams/gas/`**:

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

## Langkah 4 - Script Properties dan setup

**Project Settings > Script Properties**, empat sahaja:

| Property | Nilai |
|---|---|
| `SPREADSHEET_ID` | ID Sheet `VP-AMS` |
| `ROOT_FOLDER_ID` | ID folder `VP-Files` (**folder yang sama** dengan ClaimPro; AMS cipta `AMS/Photos`, `AMS/Certs`, `AMS/Audits`, `AMS/Returns` di dalamnya) |
| `MODULE_SECRET` | Rentetan rawak baharu, minimum 32 aksara. Jangan guna semula secret modul lain |
| `ENV` | `prod` |

```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Kemudian dalam editor:

1. Run **`checkConfig`**. Log: `checkConfig OK (ENV=prod)`.
2. Run **`setupSystem`**. Benarkan kebenaran **Drive** dan **hantar emel**. Log: `setupSystem selesai: VP-AMS | Assets (baru) | CalibrationLog (baru) | Audits (baru) | Movements (baru) | Settings (baru) | ...`
3. Sheet `VP-AMS` > tab **Settings**, isi lajur `value`:
   - `portal_url`: `https://portal.voltake.com` (tanpa `/` di hujung)
   - `admin_notify_emails`: emel admin aset (pemulangan menunggu pengesahan + laporan Isnin)
   - `amaran_kalibrasi_hari`: biar `30` (sistem lama: "Lagi Sebulan")
4. Menu **Triggers**: patut ada 1 trigger `weeklyReport` (Isnin 8 pagi).

## Langkah 5 - Import data sistem lama

Tiada tab password dibawa. Hanya senarai aset (dan log kalibrasi jika mahu).

**5a. Senarai aset (wajib).**
1. Buka Sheet AMS **lama** > tab **MASTERLIST** > klik sel A1 > **Ctrl+A**, **Ctrl+C**.
2. Sheet `VP-AMS` > tambah tab baharu bernama tepat **`IMPORT_MASTERLIST`** > klik A1 > **Edit > Paste special > Values only** (Ctrl+Shift+V).
3. Apps Script > pilih fungsi **`importMasterlist`** > Run. Log contoh: `importMasterlist: 152 aset ditambah, 0 dilangkau (No sudah wujud). Amaran: ...`
4. Baca amaran (contoh no. siri berulang, tarikh tak difahami) dan betulkan terus dalam tab `Assets` jika perlu.

Yang dibawa: No (dikekalkan sebagai no. aset), Category, Make, Model, Serial No, Location Origin, Current Location, Expired Date, Calibration By, pautan sijil / gambar / gambar audit (disimpan sebagai ID fail; fail kekal dalam folder Drive lama), Last Audit Date, Audit Status, Remark, Status Pinjaman. Aset yang sedang "Dipinjam" dalam sistem lama dibawa dengan nama pemegang; bila aset dipulangkan, admin tekan **Terima pulang** di butiran aset.

Selamat dijalankan semula: aset yang No-nya sudah ada dilangkau.

**5b. Log kalibrasi (pilihan).** Tab **CALIBRATION LOG** lama > salin ke tab **`IMPORT_CALIBRATION`** > Run **`importCalibrationLog`**. Dipadankan ke aset ikut no. siri.

Selepas semak, tab `IMPORT_MASTERLIST` dan `IMPORT_CALIBRATION` boleh dipadam.

> Sijil dan gambar lama masih dalam folder Drive sistem lama. Ia boleh dibuka dari portal selagi akaun yang deploy Apps Script ini ada akses ke fail itu. Jika keluar "Fail tidak dapat dibuka", share folder lama itu kepada `systems@voltake.com` (bukan "anyone with link").

## Langkah 6 - Deploy web app

**Deploy > New deployment > Web app**: Execute as **Me**, Who has access **Anyone** > Deploy > salin URL `/exec`.

## Langkah 7 - Cloudflare env (Production)

Settings > Variables and Secrets > **Production** > tambah (jenis Secret):

| Name | Value |
|---|---|
| `GAS_URL_AMS` | URL Langkah 6 |
| `MODULE_SECRET_AMS` | Sama tepat dengan `MODULE_SECRET` Langkah 4 |

Kemudian **Deployments** > deployment terkini > **Retry deployment**.

## Langkah 8 - Akses staf

Admin > Akses modul > **AMS**:
- Staf yang pinjam aset (teknikal, engineer): `staff`
- Auditor: `auditor`
- Admin aset: `admin`

Bagi diri sendiri `admin` dahulu untuk uji (atau guna superadmin).

## Langkah 9 - Uji, kemudian buka kepada semua

Uji dengan akaun sebenar (taip `/ams/` terus):

| # | Ujian | Lulus bila |
|---|---|---|
| 1 | Admin buka Papan pemuka | Jumlah aset sama dengan MASTERLIST lama; kad lokasi; senarai tindakan kalibrasi |
| 2 | Klik KPI "Telah luput" | Senarai aset ditapis kepada yang luput sahaja |
| 3 | Aset > CSV | Lajur sama macam sistem lama; tiada emel |
| 4 | Buka butiran aset lama > Sijil kalibrasi | Sijil lama terbuka (lihat nota Langkah 5 jika gagal) |
| 5 | Tambah aset baharu dengan no. siri yang sudah ada | Ditolak: "sudah didaftar" |
| 6 | Kalibrasi > pilih aset luput > Kalibrasi semula dengan sijil PDF | Status jadi "Masih Aktif"; sejarah kalibrasi bertambah |
| 7 | Staf (telefon): Mobiliti > tambah 2 aset ke troli > Sahkan pinjaman | Kedua-dua "Dipinjam" dengan nama staf; nama tak boleh ditaip sendiri |
| 8 | Staf cuba pinjam aset yang kalibrasinya luput | Kotak pengakuan keluar; tanpa tanda ditolak, dengan tanda berjaya dan direkod |
| 9 | Staf pulangkan satu aset sebagai Rosak tanpa gambar, kemudian dengan gambar | Pertama ditolak; kedua jadi "Menunggu pengesahan" dan admin dapat emel |
| 10 | Staf lain cuba pulangkan pinjaman staf pertama (curl ke `/api/ams/returnAsset`) | 403 |
| 11 | Admin: Mobiliti > Sahkan pemulangan > lokasi "Lab A" | Aset "Tersedia" di Lab A; sejarah pinjaman lengkap di butiran aset |
| 12 | Auditor: Audit > tekan Baik pada satu aset, Rosak pada satu lagi (tanpa catatan, kemudian dengan catatan) | Kemajuan naik; Rosak tanpa catatan ditolak |
| 13 | Staf cuba buka `/api/ams/saveAsset` atau `recordAudit` | 403 |
| 14 | Folder Drive `VP-Files/AMS` | Tiada "anyone with link" |
| 15 | `VP-AMS` > File > Share > Publish to web | Tiada yang diterbitkan |

Padam aset/pinjaman ujian dari Sheet (atau tanda `deleted` = TRUE) sebelum go-live.

**Go-live:** Sheet `VP-Access` > tab Modules > baris `ams` > `status` = **`aktif`**. Selepas semua staf guna sistem baharu: kunci Sheet AMS lama (view-only), **unpublish** CSV awam MASTERLIST dan ID PASSWORD (Fasa 0A), dan archive repo `voltake-energy/AMS`.

## Kalau ada masalah

| Gejala | Punca biasa |
|---|---|
| `setupSystem` gagal "Drive" | `appsscript.json` lama: paste semula |
| "Folder tak dijumpai" | `ROOT_FOLDER_ID` salah, atau folder bukan milik `systems@voltake.com` |
| `importMasterlist`: "Tab IMPORT_MASTERLIST tiada atau kosong" | Nama tab mesti tepat; header mesti di baris 1 |
| Tarikh luput kosong selepas import | Format tarikh lama tak dikenali (lihat amaran dalam log); isi terus dalam tab `Assets` lajur `calib_expiry` format `YYYY-MM-DD` |
| "Fail tidak dapat dibuka" untuk sijil lama | Akaun Apps Script tiada akses ke fail Drive lama |
| "Konfigurasi modul tidak sepadan (secret)" | `MODULE_SECRET_AMS` tak sama tepat dengan `MODULE_SECRET` |
| Emel tak sampai | `admin_notify_emails` kosong dalam Settings; semak folder Spam |

## Kemas kini 08/12/2026: rupa baharu AMS

Arahan pemilik (review AMS). Bahagian web naik sendiri melalui Cloudflare; Apps Script perlu dikemas kini manual.

**Apps Script `VP-ams`:** paste semula dari GitHub folder `apps/ams/gas/` fail **`Actions`**, **`Notify`**, **`Schema`**, **`Setup`** (ganti seluruh isi), Ctrl+S, kemudian:

1. Run **`setupSystem`**. Log mesti ada `Movements +tarikh_mula,tarikh_jangka_pulang` (dua lajur baharu di hujung tab Movements).
2. Deploy > Manage deployments > Edit > Version: **New version** > Deploy.

**Apa yang berubah**

| Bahagian | Baharu |
|---|---|
| Papan pemuka | KPI berwarna, donut status kalibrasi & pinjaman (klik legenda = senarai ditapis), ringkasan audit, Tindakan segera 10 sehalaman, aset ikut lokasi, butang Segar semula |
| Aset | Klik mana-mana bahagian kad: popup bergambar (No., S/N, kategori, status, luput, lokasi, pemegang, audit). Butiran aset: gambar di kanan. 20 kad sehalaman. Eksport **PDF** dan **Excel** (CSV dibuang) |
| Sijil | Lihat sijil: PDF dipapar terus dalam popup (semua halaman, zoom), butang Muat turun serta-merta |
| Mobiliti | Grid kad bertanda (tick), 20 sehalaman, Info = popup bergambar. Tanda tidak lagi lompat ke atas |
| Troli | Tarikh pinjam & tarikh jangka pulang (kalendar). "Semua baik", atau tanda "Ada kerosakan" pada aset rosak sahaja (catatan wajib untuk aset itu). Lokasi: pilih dari senarai sedia ada atau "Lokasi lain" |
| Pulang | Pilih beberapa aset, pulang sekali (satu emel kepada admin). Rosak: catatan + gambar untuk aset itu sahaja |
| Sahkan pemulangan | Lokasi simpanan: pilih dari senarai atau tambah baharu |
| Audit | **Gambar wajib** untuk Baik dan Rosak (butang Baik terus buka kamera). Hilang: catatan sahaja. Gambar audit terbaru menjadi gambar aset (gambar lama kekal dalam Drive sebagai bukti) |
| Kelajuan | Data aset disimpan sementara 60 saat: tukar tab tak tunggu server |

**Ujian ringkas selepas kemas kini**

| # | Langkah | Jangka |
|---|---|---|
| 1 | Papan pemuka | 4 KPI, 2 donut, Tindakan segera |
| 2 | Aset > klik kad > Lihat sijil | Sijil terus dipapar, Muat turun berfungsi |
| 3 | Aset > PDF dan Excel | Dua fail dimuat turun |
| 4 | Mobiliti > tanda 2 aset jauh di bawah | Skrin tak lompat; Troli (2) |
| 5 | Troli > satu aset "Ada kerosakan" tanpa catatan | Ditegur; dengan catatan berjaya |
| 6 | Pinjaman saya > Pilih semua > Pulangkan dipilih | Semua Menunggu pengesahan, satu emel admin |
| 7 | Audit > Baik | Kamera dibuka; selepas gambar, aset pindah ke Selesai |

## Kemas kini 11/12/2026: lanjut tarikh pulang, tempahan, peringatan lewat kepada admin

Arahan pemilik: staf boleh mohon lanjut tarikh pulang (admin lulus / tolak), tempah aset untuk tarikh akan datang, dan setiap peringatan lewat dihantar kepada peminjam **dan** admin. Bahagian web naik sendiri melalui Cloudflare; Apps Script perlu dikemas kini manual.

**Apps Script `VP-ams`:** paste semula dari GitHub folder `apps/ams/gas/` fail **`Schema`**, **`Setup`**, **`Actions`**, **`Notify`** (ganti seluruh isi), Ctrl+S, kemudian:

1. Run **`setupSystem`**. Log mesti ada:
   - `Extensions (baru)` dan `Reservations (baru)` (dua tab baharu)
   - `Movements +tarikh_jangka_asal,bil_lanjut` (dua lajur baharu di hujung)
2. Semak tab **Settings** ada baris `ulang_peringatan_lewat_hari` = `3` (ubah jika mahu peringatan lewat lebih kerap / jarang).
3. Semak **Triggers** (ikon jam): `weeklyReport` (Isnin 8 pagi) dan **`dailyReminders`** (setiap hari 7 pagi, baharu).
4. Deploy > Manage deployments > Edit > Version: **New version** > Deploy.

**Apa yang berubah**

| Bahagian | Baharu |
|---|---|
| Pinjaman saya | Butang **Mohon lanjut** setiap aset dan **Mohon lanjut dipilih** (boleh pilih sebahagian aset dalam satu pinjaman). Tarikh baharu + sebab wajib. Badge "menunggu admin" dan butang Batal permohonan lanjut. Kad tunjuk "Dilanjut Nx (tarikh asal ...)" |
| Lewat | Boleh mohon lanjut walaupun sudah lewat; permohonan ditanda "Mohon selepas lewat" untuk admin |
| Kalibrasi | Kalibrasi luput sebelum tarikh baharu: amaran sahaja. Kalibrasi **sudah** luput: peminjam mesti tanda pengakuan |
| Tab Tempah | Pilih aset, isi projek, lokasi, tarikh mula & akhir (sehingga 180 hari ke depan). Tolak jika bertindih tempahan lain atau aset dijangka masih dipinjam pada tarikh itu. Senarai Tempahan saya + Batal |
| Pinjam aset | Kad tunjuk tempahan akan datang. Aset yang ditempah orang lain mulai hari ini tidak boleh dipinjam orang lain. Troli beri amaran jika tarikh pulang melepasi tarikh mula tempahan orang lain. Pemohon tempahan pinjam aset itu: tempahan jadi `Diambil` |
| Tab Lanjut & tempahan (admin) | Permohonan menunggu (Lulus / Tolak, satu-satu atau pukal). Lulus boleh pendekkan tarikh. Tolak: sebab wajib. Bertindih tempahan orang lain: sistem minta tekan Luluskan sekali lagi untuk teruskan. Tempahan aktif dengan tanda **Konflik** + Batal (sebab wajib, emel kepada pemohon). Keputusan lanjutan terkini |
| Sahkan pemulangan (admin) | Butang **Lanjutkan** pada aset Sedang dipinjam: admin lanjut bagi pihak peminjam (contoh peminjam telefon). Peminjam dapat emel |
| Butiran aset | Sejarah pinjaman tunjuk setiap lanjutan (tarikh asal → baharu, sebab, keputusan) |
| Emel harian 7 pagi | (1) Esok tarikh pulang: peringatan kepada peminjam (dilangkau jika permohonan lanjut sedang menunggu). (2) **Lewat: peminjam + admin**, hari pertama lewat kemudian setiap `ulang_peringatan_lewat_hari` hari. (3) Tempahan bermula esok: peringatan kepada pemohon. (4) Tempahan esok tetapi aset belum dipulangkan: emel konflik kepada admin, pemohon dan peminjam semasa. (5) Tempahan yang tamat tanpa diambil ditanda `Luput` |
| Emel mingguan Isnin | Ringkasan admin kini termasuk permohonan lanjut menunggu dan tempahan bermula dalam 7 hari |

Tarikh jangka pulang ialah **hari terakhir** untuk pulang; dikira lewat mulai hari berikutnya (sama seperti sebelum ini). Tarikh pulang asal disimpan sekali dalam `Movements.tarikh_jangka_asal` untuk laporan.

**Ujian ringkas selepas kemas kini**

| # | Langkah | Jangka |
|---|---|---|
| 1 | Staf: Pinjaman saya > Mohon lanjut (sebab kosong) | Ditegur; dengan sebab berjaya, admin dapat emel |
| 2 | Admin: Mobiliti > Lanjut & tempahan > Lulus | Tarikh pulang berubah, staf dapat emel, kad tunjuk Dilanjut 1x |
| 3 | Staf lain: Tempah aset sama selepas tarikh pulang baharu | Berjaya; tempah bertindih ditolak |
| 4 | Staf ketiga: Pinjam aset yang ditempah mulai hari ini | Kad dikelabukan "Ditempah ..." |
| 5 | Admin: Sahkan pemulangan > Lanjutkan | Tarikh berubah tanpa permohonan, peminjam dapat emel |
| 6 | Apps Script: Run `dailyReminders` sekali | Log tiada ralat; jika ada aset lewat, admin dan peminjam dapat emel |

## Kemas kini 25/12/2026: kalibrasi luput, barang dipinjam

Kotak **Barang dipinjam** di papan pemuka terus aktif selepas web di-deploy. Bahagian kalibrasi perlukan Apps Script:

1. Apps Script `VP-AMS`: ganti isi `Schema.gs`, `Setup.gs`, `Actions.gs`, `Kenderaan.gs` dan `Notify.gs` dengan versi terkini dari `apps/ams/gas/`, kemudian **Save**.
2. Run **`setupSystem`** sekali. Log menunjukkan `Assets +tak_perlu_kalibrasi` dan `Movements +kalibrasi_luput`. Data sedia ada tidak berubah.
3. **Deploy > Manage deployments > Edit (pensel) > Version: New version > Deploy**. Jangan cipta deployment baharu: URL akan berubah.
4. Portal: Aset > **Kalibrasi** > **Tak perlu kalibrasi**, pilih kategori yang berkenaan, Simpan. Satu aset sahaja: Kemaskini aset itu.
5. Semak **Triggers**: `weeklyReport` dan `dailyReminders` ada. Tab Settings: `admin_notify_emails` berisi. Tanpanya emel peringatan lewat tidak sampai.

## Kemas kini 28/12/2026: maintenance kenderaan

Butang dan skrin Maintenance muncul hanya selepas langkah 1 hingga 4. Kod ini termasuk kemas kini 25/12/2026.

1. Apps Script `VP-AMS`: **+ > Script**, namakan `Maintenance`, tampal isi `apps/ams/gas/Maintenance.gs`.
2. Ganti isi `Schema.gs`, `Setup.gs`, `Files.gs`, `Actions.gs`, `Kenderaan.gs` dan `Notify.gs` dengan versi terkini, kemudian **Save**.
3. Run **`setupSystem`** sekali. Log menunjukkan `Maintenance (baru)`.
4. **Deploy > Manage deployments > Edit (pensel) > Version: New version > Deploy**.
5. Rekod lama (pilihan): dalam Sheet `VP-AMS` sediakan tab `IMPORT_MAINTENANCE` (header `no_plat`, `tarikh`, `kos`), run **`importMaintenance`**, dan bandingkan jumlah RM dalam log dengan report lama. Plat mesti sudah didaftar dalam Kenderaan.
6. Semak: PIC lapor masalah > admin aset terima emel > Hantar bengkel > Tanda siap > Report PDF.
