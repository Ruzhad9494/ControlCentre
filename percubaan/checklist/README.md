# Percubaan: Checklist Chargeman

Modul baharu untuk checklist mingguan chargeman (PRD F-90 hingga F-100). Folder ini **percubaan sahaja**: tiada fail portal lain bergantung padanya, dan ia tak pernah masuk build production.

## Isi folder

| Folder | Kandungan |
|---|---|
| `gas/` | Backend Apps Script sebenar (akan jadi `apps/checklist/gas/`) |
| `web/` | Frontend sebenar (akan jadi `apps/checklist/web/`) |
| `simulasi/` | Percubaan sahaja: Apps Script tiruan dalam browser, data contoh, bar tukar role |
| `alat/` | `selaras.mjs` (jana `web/fields.js`, `web/rules.js`, salin `VP*.gs`), `bungkus.mjs`, `artifact.mjs` |
| `ujian/` | Ujian backend: `node --test percubaan/checklist/ujian/*.test.mjs` |

`gas/Fields.gs` dan `gas/Rules.gs` ialah sumber tunggal medan dan peraturan. Selepas edit, jalankan `node percubaan/checklist/alat/selaras.mjs`.

## Cuba di komputer

```bash
bash tools/build.sh /tmp/cuba && bash percubaan/checklist/bina.sh /tmp/cuba && python3 -m http.server 8080 -d /tmp/cuba
```

Buka `http://localhost:8080/cuba-checklist/`. Di Cloudflare Pages, `tools/build.sh` bina percubaan ini hanya bila `CF_PAGES_BRANCH=cuba-checklist`.

## Had percubaan

- Tiada login dan tiada server. Kod backend jalan dalam browser; data tinggal dalam peranti itu sahaja.
- Emel dipapar dalam "Emel", tak dihantar.
- Belum diuji atas Google Sheets / Drive sebenar, dan belum diuji di tapak.

## Keputusan bila dokumen bercanggah

- Alert ikut BSD: termasuk status Not OK dan suis yang berubah.
- Eksport Excel: Pengurus dan Admin sahaja.
- 48 jam pembetulan dikira dari masa server terima.
- Bacaan lepas = checklist terakhir sebelum atau pada tarikh borang.
- Hanya isu High baharu hantar emel; pembetulan tak hantar emel semula.

## Gambar wajib (Q-90, dijawab 30 dan 31/12/2026)

- **Setiap station:** Tx Oil Temperature, Oil Level, Silica gel decolorization, SF6 Pressure.
- **Laluan kabel:** 33 kV Power Cable, Fiber Optic, Potential Activities Along Route.

Setiap satu diikat pada bacaannya melalui `medan` dalam `foto_wajib` (`tx.temp`, `kabel.fiber` dan sebagainya). Dua station = 8 + 3 = 11 gambar.

- Butang kamera ada di bawah bacaan itu sendiri; langkah Gambar kumpulkan semua.
- Tanpa `medan`, perkara itu diminta sekali sahaja untuk seluruh checklist (cara asal BSD).
- Bacaan yang ditanda "Tak dapat diambil" tak menuntut gambar.
- Gambar tambahan: sehingga 10 setiap checklist dengan kapsyen, dan sehingga 5 untuk setiap perkara wajib.
- Admin boleh ubah semua ini di Plant > Gambar wajib.

## E/Switch dipilih awal

E/Switch pada feeder yang ada CB (TX feeder, G2) mula dengan Open dalam checklist baharu. G3 tiada pilihan awal sebab borang November 2026 tunjuk keadaan berbeza antara station. Admin boleh ubah setiap satu di Plant > Station (`lalai_es` dalam config RMU).

## Graf oil level

Bacaan ditanda terus pada graf plat: garis dari suhu ke titik, kemudian ke skala oil level. Dalam borang graf berubah semasa PIC menaip; ada juga dalam butiran rekod dan PDF. Graf tak pernah mengisi oil level untuk PIC, sebab graf beri julat yang patut, bukan bacaan sebenar pada gauge.

## PDF

Lima muka ikut borang asal. Beza yang disengajakan: "Charger 1 Current" kedua jadi "Charger 2 Current", "3QA3" jadi "2QA3", Lamp Test 1 dan 2, Power SCADA dalam kW, dan status MCCB dikotakkan (bukan dipotong). Sel bertanda berwarna merah muda; catatan dan gambar dalam lampiran.

## Untuk masuk portal sebenar (belum dibuat)

1. Pindah `gas/` dan `web/` ke `apps/checklist/`; buang `simulasi/`, `bina.sh` dan langkah 5b dalam `tools/build.sh`.
2. Daftar modul: gateway (allowlist, nama env `GAS_URL_CHECKLIST` dan `MODULE_SECRET_CHECKLIST`), kad dashboard, role dalam Access (`pic`, `manager`, `admin`), senarai `SHELL` dalam `sw.js`, backup, dokumentasi.
3. Cipta Sheet `VP-Checklist`, projek Apps Script, isi Script Properties, jalankan `setupSystem()`, deploy web app.
4. Admin import config plant dari fail. Config sebenar tak disimpan dalam repo.
5. Isi label tiga perkara bergambar (Q-90), emel penerima, dan sahkan jalur oil level dengan engineer.
