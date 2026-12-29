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

## Untuk masuk portal sebenar (belum dibuat)

1. Pindah `gas/` dan `web/` ke `apps/checklist/`; buang `simulasi/`, `bina.sh` dan langkah 5b dalam `tools/build.sh`.
2. Daftar modul: gateway (allowlist, nama env `GAS_URL_CHECKLIST` dan `MODULE_SECRET_CHECKLIST`), kad dashboard, role dalam Access (`pic`, `manager`, `admin`), senarai `SHELL` dalam `sw.js`, backup, dokumentasi.
3. Cipta Sheet `VP-Checklist`, projek Apps Script, isi Script Properties, jalankan `setupSystem()`, deploy web app.
4. Admin import config plant dari fail. Config sebenar tak disimpan dalam repo.
5. Isi label tiga perkara bergambar (Q-90), emel penerima, dan sahkan jalur oil level dengan engineer.
