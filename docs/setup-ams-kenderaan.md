# Setup AMS: kenderaan, roadtax, Rak/Level, sync sistem lama (21/12/2026)

Kenderaan dipindah dari Compliance ke AMS. HR urus roadtax, Strategic Planning urus semua (admin AMS), PIC setiap
kenderaan buat audit bulanan (keadaan + barang dalam kenderaan + satu gambar). Peralatan dapat lajur Rak dan Level.
Data peralatan dari database AMS lama (yang staf lama masih kemas kini) boleh di-sync berulang kali.

Web app sudah serasi dengan Apps Script lama: selagi langkah di bawah belum dibuat, AMS jalan seperti biasa dan skrin
Kenderaan papar notis "Ciri kenderaan aktif selepas Apps Script AMS dikemas kini".

Kenderaan sudah **dibuang dari Compliance Track** (23/12/2026). Tab `Vehicles` lama dalam `VP-Compliance` masih ada sebagai sumber import.

## Langkah 0 - Prasyarat

Jika kemas kini Fasa A (11/12/2026, `docs/setup-fasa1.md`) belum dibuat untuk projek lain, boleh buat kemudian.
Untuk AMS, Langkah 2 di bawah sudah termasuk fail Fasa A (`VPSheet`, `VPAuth`).

## Langkah 1 - Apps Script `access`: role `roadtax`

Projek `VP-access`. Paste dari GitHub folder **`apps/access/gas/`**:

| Fail | Tindakan |
|---|---|
| `Schema` | Ganti seluruh isi (AMS: role sah `admin,auditor,staff,roadtax`) |

Ctrl+S, kemudian:

1. Pilih fungsi **`syncModuleMeta`** > Run. Log: `syncModuleMeta: dikemas kini ams`.
2. Deploy > Manage deployments > Edit > Version: **New version** > Deploy.

## Langkah 2 - Apps Script `ams`: paste kod

Projek `VP-AMS`. Paste dari GitHub folder **`apps/ams/gas/`**:

| Fail | Tindakan |
|---|---|
| `Kenderaan` | **Fail baru**: + > Script > namakan `Kenderaan` |
| `SyncLama` | **Fail baru**: + > Script > namakan `SyncLama` |
| `Actions`, `Schema`, `Setup`, `Notify`, `Files` | Ganti seluruh isi |
| `VPSheet`, `VPAuth` | Ganti seluruh isi (Fasa A; abaikan jika sudah) |

Ctrl+S, kemudian:

1. Pilih **`setupSystem`** > Run. Log mesti ada `Kenderaan (baru)`, `AuditKenderaan (baru)`, `RoadtaxLog`,
   `AuditKandungan`, `_SyncLama`, `Assets +rak,level,no_lama` (jika belum), folder `Roadtax` (dalam `VP-Files/AMS`) dan
   `Settings +roadtax_notify_emails`. Lajur baharu ditambah di **hujung** header `Assets`; lajur lama tidak berubah.
   **Jika kenderaan sudah diimport ke `Assets` dengan kod 21/12/2026 yang awal** (baris K1, K2... dalam `Assets`), log juga
   tunjuk `Kenderaan: N dipindah dari Assets (...), N PIC diisi dari lokasi; Assets -jenis_aset,pic_nama,...`. Baris itu
   pindah ke tab `Kenderaan` (no K, roadtax dan dokumen kekal), PIC diisi dari lokasi seperti `HQ -PIC (HAIRYIZAD)`
   (lokasi jadi `HQ`, PIC `Hairyizad`), dan lajur kenderaan dalam `Assets` dibuang. Tak perlu import semula. Emel PIC
   masih perlu diisi (Langkah 5).
2. Deploy > Manage deployments > Edit > Version: **New version** > Deploy.
3. Buka portal > AMS sebagai admin. Menu kini: Papan pemuka, Aset, Kenderaan, Mobiliti, Audit. Kalibrasi dibuka dari
   butang **Kalibrasi** dalam skrin Aset (menu maksimum 5 item).

## Langkah 3 - Settings dan role

1. `VP-AMS` > tab **Settings** > `roadtax_notify_emails`: emel HR dan Strategic Planning, pisah dengan koma. Kosong =
   guna `admin_notify_emails`. Laporan roadtax (tamat / 30 / 60 / 90 hari / tiada tarikh) dihantar setiap Isnin bersama
   laporan mingguan. PIC dapat emel sendiri (juga setiap Isnin) bila roadtax tinggal 30 hari atau sudah tamat.
2. Portal > Admin > Akses modul > staf HR > lajur AMS: pilih **`roadtax`**. HR nampak skrin Kenderaan sahaja
   (roadtax, dokumen, emel PIC), tiada peralatan.
3. Strategic Planning kekal **`admin`** (urus semua termasuk roadtax).

## Langkah 4 - Import kenderaan dari Compliance

1. Buka `VP-Compliance` > tab **Vehicles** > klik sel A1 > Ctrl+A > Ctrl+C.
2. Buka `VP-AMS` > + (tab baharu) > namakan **`IMPORT_KENDERAAN`** > klik A1 > Edit > Paste special > **Values only**.
3. Apps Script AMS > pilih **`importKenderaan`** > Run. Log contoh:
   `importKenderaan: 12 kenderaan ditambah (K1 VBA 1234, ...), 0 dilangkau (plat sudah wujud), 5 dipadankan automatik ke lokasi peralatan, 8 PIC diisi dari lokasi (emel PIC perlu diisi).`
   Kenderaan masuk tab **`Kenderaan`** (bukan `Assets`). PIC dalam teks lokasi (`HQ -PIC (NAMA)`) diisi automatik.
   Baca bahagian `Amaran` jika ada (contoh tarikh roadtax tak sah).
4. Selamat dijalankan semula: plat yang sudah wujud dilangkau.
5. Tarikh roadtax dan dokumen dibawa. Dokumen kekal dalam folder Compliance (ID fail sama), tiada fail disalin.
6. Data UniTrack lama (jika ada): tab `IMPORT_KERETA` / `IMPORT_MOTOSIKAL`, jalan `importKenderaan` sekali lagi.
7. Tab `IMPORT_*` boleh dipadam selepas semakan.

## Langkah 5 - Isi PIC dan nama lokasi

Portal > AMS > **Kenderaan** > penapis **Tiada PIC** dan **PIC tanpa emel** > buka setiap kenderaan > **Kemaskini**:

- **PIC**: nama + emel (cadangan muncul dari PIC sedia ada). Tanpa emel, PIC tak dapat audit atau peringatan roadtax.
- **Nama lokasi peralatan**: pilih nama lokasi peralatan yang sebenarnya kenderaan ini (contoh `HILUX (VBA 1234)`).
  Lokasi yang mengandungi no. plat dicadangkan automatik. Satu nama lokasi hanya untuk satu kenderaan.
  Padanan abaikan huruf besar/kecil, ruang, kurungan dan tarikh di hujung.

Selepas itu, butiran kenderaan papar **Barang dalam kenderaan** dan PIC boleh mula audit bulanan.

## Langkah 6 - Sync peralatan dari database AMS lama

Dua pilihan sumber. **A** disyorkan kerana boleh dijadualkan harian.

**A. Terus dari spreadsheet lama**

1. Buka spreadsheet AMS lama > Share > `systems@voltake.com` > **Viewer**.
2. Salin ID dari URL spreadsheet lama (antara `/d/` dan `/edit`).
3. Apps Script AMS > Project Settings (ikon gear) > Script Properties > Add:
   `AMS_LAMA_SPREADSHEET_ID` = ID tadi. Jika tab bukan `MASTERLIST`, tambah `AMS_LAMA_TAB` = nama tab.

**B. Salin manual** (sekali-sekala)

1. Spreadsheet lama > tab `MASTERLIST` > Ctrl+A > Ctrl+C.
2. `VP-AMS` > tab baharu **`IMPORT_MASTERLIST`** > A1 > Paste special > **Values only**.

**Jalankan**

1. Pilih **`semakSyncLama`** > Run. **Tiada perubahan** dibuat. Buka tab **`SYNC_LAMA_LAPORAN`**:

   | Jenis | Maksud |
   |---|---|
   | `BARU` | Aset baharu akan ditambah (no. aset = No lama jika belum diguna) |
   | `PAUT` | Baris lama dipadankan ke aset AMS sedia ada (ikut no. siri) |
   | `KONFLIK` | Medan diubah di kedua-dua sistem: nilai AMS dikekalkan, semak manual |
   | `SEMAK` | No sama tetapi no. siri berbeza: betulkan dalam AMS jika aset sama |
   | `NOTA` | Perubahan dibawa (contoh tarikh kalibrasi lebih baharu) |
   | `DILUPUS` | Aset dilupus dalam AMS tetapi masih ada dalam sistem lama: tidak dihidupkan semula |
   | `TIADA DALAM LAMA` | Aset AMS dari sistem lama yang tiada lagi di sana: lapor sahaja, tidak dilupus |
   | `AMARAN` | Baris tanpa No, No berulang, no. siri berulang dalam AMS: dilangkau |
   | `DIBATAL` | Lebih 50% aset akan berubah medan utama: kemungkinan tab / lajur salah |

2. Jika laporan munasabah: pilih **`syncLama`** > Run.
3. Jika `DIBATAL` tetapi memang betul (contoh sistem lama baru dibetulkan besar-besaran): `syncLamaPaksa`.
4. Sumber A sahaja: **`pasangSyncHarian`** > Run (setiap hari 6:00 pagi). Admin aset dapat emel bila ada `KONFLIK` /
   `SEMAK`, sync dibatalkan atau gagal. Bila staf lama sudah guna sistem baharu: **`hentikanSyncHarian`**.

Peraturan sync:

- Sistem lama dianggap terkini pada sync pertama. Selepas itu gabungan 3 hala: medan yang hanya berubah di sistem lama
  dibawa; berubah di kedua-dua = `KONFLIK` (AMS menang).
- Kalibrasi: tarikh luput lebih lewat menang (+ baris `CalibrationLog`). Audit: tarikh audit lebih lewat menang.
- Status pinjaman, pemegang dan lokasi semasa dilangkau jika aset ada pinjaman aktif dalam AMS.
- **Tidak disentuh**: kenderaan, Rak/Level, PIC, roadtax, catatan.

Tab sync boleh dipadam? `SYNC_LAMA_LAPORAN`: ya, bila-bila (ditulis semula setiap kali). `_SyncLama`: hanya selepas
`hentikanSyncHarian` dan tiada sync lagi. Ia asas perbandingan 3 hala; jika dipadam semasa sync masih berjalan, sync
seterusnya dianggap kali pertama dan nilai sistem lama boleh menimpa perubahan dalam AMS. `setupSystem` cipta semula tab
kosong jika dipadam. Lajur `no_lama` dalam `Assets` jangan dipadam. Tab `IMPORT_*` boleh dipadam selepas semakan.

## Langkah 7 - Rak dan Level

Isi melalui **Aset > Kemaskini** (medan Rak, Level, dengan cadangan dari nilai sedia ada). Untuk isi pukal: lajur `rak`
dan `level` dalam tab `Assets` boleh diisi terus (teks). Rak/Level dipapar semasa pinjam, pulang ("Simpan semula di
HQ · Rak B · Level 3"), carian dan eksport. Admin boleh betulkan semasa **Sahkan pulang**.

## Semakan akhir

- [ ] Admin: menu ada Kenderaan; KPI roadtax betul; Excel kenderaan boleh dimuat turun.
- [ ] HR (`roadtax`): terus ke senarai kenderaan, boleh kemas kini roadtax + dokumen, tiada menu peralatan.
- [ ] PIC: papan pemuka papar "Kenderaan jagaan anda" > Audit sekarang > simpan dengan gambar.
- [ ] Barang `Tiada` / `Rosak` dalam audit kenderaan: emel sampai kepada `admin_notify_emails`.
- [ ] Isnin: laporan mingguan ada bahagian roadtax dan kenderaan belum diaudit bulan ini.

## Rollback

Deploy > Manage deployments > Edit > Version: pilih versi sebelum ini > Deploy. Lajur dan tab baharu boleh dibiarkan;
kod lama tidak membacanya. Web app kembali ke paparan lama secara automatik. Selepas pindahan ke tab `Kenderaan`, kod lama tidak
nampak kenderaan langsung (tab baharu tidak dibaca).

## Selepas data disahkan (kemudian)

Selesai 23/12/2026: modul Kenderaan dibuang dari Compliance. Tab `Vehicles` dalam `VP-Compliance` boleh dipadam bila tak perlu
lagi sebagai rujukan. **Jangan padam folder Drive `Compliance/Vehicles`**: dokumen roadtax yang diimport masih di situ. Fasa 3 (laporan
kenderaan / motor oleh supervisor plant) dibina kemudian.
