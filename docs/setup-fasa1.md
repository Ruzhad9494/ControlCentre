# Setup Fasa 1 - langkah manual

Kod Fasa 1 (portal teras) dah ada dalam repo. Langkah di bawah dibuat dalam konsol Google dan Cloudflare. Tak perlu npm atau clasp. **Buat untuk staging dahulu**, uji, baru production.

## A. Kemas kini Apps Script `VP-STG-access`

Ambil kod dari GitHub, folder `apps/access/gas/` (butang **Raw**, Ctrl+A, Ctrl+C, paste dalam editor). Fail yang sama nama: ganti seluruh isi. Fail baru: klik **+ > Script**, namakan tanpa `.gs`.

| Fail | Tindakan |
|---|---|
| `Access` | **Baru**. doPost, login, admin staf/akses/log |
| `Maintenance` | **Baru**. `syncModuleMeta`, `normalizeStaff` |
| `VPCore`, `VPAuth`, `VPSheet`, `VPAudit` | **Baru** (4 fail). Kod kongsi semua modul |
| `Config` | **Ganti**. Helper dah pindah ke `VPCore` |
| `Schema` | **Ganti**. Ikon modul ikut DBD seksyen 7 |
| `Setup` | **Ganti**. Format teks untuk `google_sub` |
| `Reports`, `appsscript.json` | Tiada perubahan |

Lepas paste semua, tekan **Save** (Ctrl+S), kemudian:

1. Run `setupSystem`. Selamat dijalankan semula: tak sentuh data sedia ada.
2. Run `syncModuleMeta`. Log patut sebut `dikemas kini hr, gwr, ams, compliance, claimreport` (ikon baru).

## B. Deploy Apps Script sebagai web app

1. Klik **Deploy > New deployment**. Ikon gear di sebelah "Select type" > **Web app**.
2. Description: `access staging v1`.
3. **Execute as: Me** (`systems@voltake.com`). **Who has access: Anyone**.
4. Klik **Deploy**, benarkan kebenaran. Salin **Web app URL** (berakhir `/exec`).

Kalau dah pernah deploy: **Deploy > Manage deployments > ikon pensel > Version: New version > Deploy**. URL kekal sama.

Kenapa "Anyone": Cloudflare bukan pengguna Google. Keselamatan datang dari tandatangan HMAC (`ACCESS_SECRET`). Permintaan tanpa tandatangan sah ditolak sebelum Sheet dibuka. URL ni jangan letak dalam chat, emel atau repo.

## C. Cloudflare env variables

Pages > projek > **Settings > Variables and Secrets**. Isi untuk **Preview** (staging). **Production** sama, cuma guna nilai production bila VP-Access production siap.

| Nama | Nilai |
|---|---|
| `GOOGLE_CLIENT_ID` | Client ID dari Google Cloud (0.5) |
| `SESSION_SECRET` | Rentetan rawak, minimum 32 aksara. Berbeza untuk Preview dan Production |
| `ACCESS_SECRET` | **Sama tepat** dengan Script Property `ACCESS_SECRET` projek Apps Script tu |
| `ACCESS_GAS_URL` | Web app URL dari langkah B |

Semua jenis **Secret**. Selepas ubah env, buat deploy semula (Deployments > ... > Retry deployment), sebab env baru hanya dibaca oleh deployment baru.

## D. Google OAuth: daftar URL yang betul

Google Cloud > APIs & Services > Credentials > OAuth client (Web).

- **Authorized JavaScript origins**: tambah URL tepat yang awak buka untuk uji, contoh `https://claude-compassionate-edison-ouik0h.<projek>.pages.dev` (URL preview dalam Cloudflare Deployments), dan `https://cc.voltake.com`.
- **Authorized redirect URIs**: origin yang sama + `/auth/google`, contoh `https://cc.voltake.com/auth/google`.

Perubahan Google boleh ambil masa 5 minit hingga beberapa jam.

## E. Uji (IPD seksyen 6, bahagian Fasa 1)

Guna URL preview. Untuk akaun ujian, tambah staf di Admin > Staf, kemudian beri akses di Admin > Akses modul.

| # | Ujian | Lulus bila |
|---|---|---|
| 1 | Buka `/` tanpa login | Terus ke skrin Log masuk |
| 2 | Login dengan emel superadmin | Dashboard: 8 kad modul (semua "Akan datang"), More Info, Admin |
| 3 | Login dengan Gmail yang **tiada** dalam Staff | Skrin "Emel belum didaftar" dengan emel dicuba. LoginLog `tiada_staf` |
| 4 | Admin > Staf > Tambah staf (Gmail ujian), Akses modul > ClaimPro `staff` dengan sebab | Simpan berjaya. AccessChangeLog ada baris dengan sebab |
| 5 | Login dengan Gmail ujian tu | Hanya kad ClaimPro + More Info. `google_sub` terisi dalam Sheet |
| 6 | Dalam Sheet, tukar `google_sub` staf ujian kepada `123`, login semula | Skrin "Akaun tak sepadan". LoginLog `sub_tak_padan`. Kemudian Admin > Ubah > Reset akaun Google |
| 7 | Admin > Staf > ubah staf ujian ke status Tamat | Dalam ≤ 10 minit (preview: serta-merta) staf tu dibawa ke Log masuk dan tak boleh masuk |
| 8 | Tambah staf HR dengan `hr_admin` modul Draft Mohon Kerja, login sebagai HR, buka Senarai Staf | Hanya tab Staf. Hanya status, tarikh tamat, 2SV boleh diubah |
| 9 | Tambah staf dengan nama `<img src=x onerror=alert(1)>` | Nama dipapar sebagai teks, tiada popup |
| 10 | Tambah staf dengan jawatan `=HYPERLINK("http://x")`, buka Sheet | Sel bermula dengan `'` (tak jadi formula) |
| 11 | iPhone (Safari) dan Android (Chrome): login, kemudian install ikut menu > Install app | Ikon "V" Voltake di skrin utama. Buka dari ikon dan login berfungsi (iPhone perlu login sekali lagi dalam app) |
| 12 | Sheet VP-STG-Access: File > Share > Publish to web | Tiada yang diterbitkan |

Nota preview `*.pages.dev`: Cache API Cloudflare tak aktif di domain `pages.dev`. Jadi di preview, had kadar login, cache akses 10 minit dan revoke selepas log keluar **tidak berkesan** (setiap panggilan terus ke Apps Script, lebih perlahan sedikit). Semuanya aktif di `cc.voltake.com`. Ujian 7 akan nampak serta-merta di preview.

## F. Task 1.14 - CPU time

Selepas beberapa login di preview/production: Cloudflare > projek > **Metrics** (atau Workers & Pages > Observability) > lihat **CPU time** Functions. Had Workers Free 10 ms. Ukuran tempatan: login ~0.2 ms, API ~0.2 ms CPU (anggaran, bukan angka Cloudflare). Kalau median Cloudflare lebih 5 ms, rekod dan bincang Workers Paid.

## G. Task 1.15 - import senarai staf

1. Dalam tab `Staff`, tampal data dari HR mulai baris 2 di lajur: `staff_id`, `email`, `nama`, `department`, `designation` (ikut nama header). Lajur lain boleh dibiar kosong.
2. Department mesti salah satu: HR, COMMERCIAL, PSS, OMP, ADMIN, ACCOUNT, STRATEGIC, MGMT, IT.
3. Apps Script: Run `normalizeStaff`. Ia isi nilai lalai (status aktif, token_version 1, jenis_emel) dan tukar emel ke huruf kecil. Baca log: senarai "PERLU SEMAK" (emel tak sah, ID berulang) mesti dibetulkan dalam Sheet.
4. Portal > Admin > Akses modul: tetapkan akses setiap staf ikut panduan BSD 4.1. Guna "Salin akses dari staf lain" untuk jawatan yang sama.

## H. Production

Bila staging lulus semua ujian: ulang A hingga D untuk `VP-access` (Sheet `VP-Access`, `ENV=prod`, secret production yang berbeza), isi env **Production**, dan merge branch ke `main` (production branch Cloudflare).

## Kemas kini 21/11/2026: gambar profil staf

Staf boleh letak gambar profil sendiri: menu profil (bucu kanan atas) > **Gambar profil**. Gambar dipotong segi empat dan
dikecilkan ke 256px dalam pelayar, kemudian disimpan PERIBADI dalam `VP-Files/Access/Photos` (bukan "anyone with link").
Staf hanya boleh tukar / buang gambar sendiri (emel diambil dari sesi).

Dalam Apps Script `VP-access` (projek access), buat sekali:

1. Paste semula dari GitHub folder `apps/access/gas/`: **`Access`** dan **`Schema`** (berubah), dan tambah fail BARU **`Photo`** (+ > Script > namakan `Photo`). Ctrl+S.
2. Run **`setupSystem`**. Tab Staff dapat lajur baru `photo_file_id` di hujung.
3. **Deploy > Manage deployments >** pensel (Edit) **> Version: New version > Deploy**. URL `/exec` kekal sama.

Sehingga langkah ini dibuat, menu "Gambar profil" akan papar ralat dan avatar kekal huruf awal nama.

## Kemas kini 09/12/2026: role Portal `admin` untuk HR (Pilihan 3)

HR yang urus onboarding boleh diberi role Portal **`admin`**, supaya tak perlu jadi superadmin.

| `admin` boleh | `admin` tak boleh |
|---|---|
| Tambah staf, ubah semua maklumat staf (nama, emel, department, jawatan, status) | Ubah rekod atau akses **diri sendiri** |
| Beri / tarik akses modul (ClaimPro, AMS, Compliance dan lain-lain) | Ubah staf yang ada role Portal (superadmin, admin lain, viewer) |
| Reset akaun Google, paksa log keluar | Beri atau tarik role Portal (superadmin / admin / viewer) |
| Lihat Audit log (log masuk, perubahan akses) | Dapat kuasa tambahan dalam modul. Dalam ClaimPro dan lain-lain dia ikut role modulnya sendiri |

Setiap tindakan direkod dalam Audit log > Perubahan akses. Cubaan yang ditolak pun direkod sebagai **Cubaan ditolak**.
Had "diri sendiri" dan "staf ber-role Portal" juga kini terpakai kepada `hr_admin` (Draft Mohon Kerja).

Dalam Apps Script `VP-access`:

1. Paste semula **`Access`** dari `apps/access/gas/Access.gs`. Fail lain tak berubah. Tiada `setupSystem`.
2. **Deploy > Manage deployments > Edit > Version: New version > Deploy.** URL kekal sama.
3. Di portal (sebagai superadmin): Admin > **Akses modul** > staf HR > blok **Portal (semua modul)** > tanda **admin** > isi sebab > Simpan.
   Staf itu perlu log keluar dan masuk semula (atau tunggu 10 minit) untuk nampak kad **Admin**.

Uji: login sebagai staf HR itu. Kad Admin ada 3 tab. Baris diri sendiri dan superadmin tunjuk ikon kunci. Tambah staf
ujian, beri akses ClaimPro staff, kemudian semak Audit log > Perubahan akses.

Sebelum langkah 1, superadmin tak nampak pilihan `admin` dalam blok Portal (Apps Script lama tolak role itu).

## Kemas kini 11/12/2026: UserAccess format matriks

Tab `UserAccess` kini satu baris untuk setiap staf. Lajur: `email`, `nama`, `portal`, satu lajur untuk setiap modul
(`hr`, `costcalc`, `gwr`, `ams`, `claimpro`, `compliance`, `claimreport`, `voltrack`), `skop`, kemudian medan audit.
Sel kosong = tiada akses. Skop ditulis dalam satu sel, contoh `gwr=OMP,PSS; hr=PSS`. `tamat_pada` dibuang.

Dalam Apps Script `VP-access`, ikut susunan ini:

1. Paste semula **`Access`**, **`Schema`** dan **`Setup`** dari `apps/access/gas/`. `VPSheet` tak berubah.
2. **Deploy > Manage deployments > Edit > Version: New version > Deploy** dahulu. Kod baharu boleh baca format lama dan
   baharu, jadi tiada staf hilang akses antara langkah 2 dan 3.
3. Run **`setupSystem`**. Log patut tunjuk `UserAccess ditukar ke matriks: N baris lama -> M staf. Salinan lama: UserAccess_lama`.
4. Buka Sheet: semak tab `UserAccess` baharu (satu baris setiap staf). Tab `UserAccess_lama` ialah salinan, boleh dipadam
   selepas seminggu kalau semua okay.

Sebelum langkah 3, Admin > Akses modul papar amaran "format lama" dan simpan akan ditolak.
`setupSystem` selamat dijalankan semula: kalau tab dah format matriks, ia cuma tambah lajur modul baharu dan kemas kini nama.


## Kemas kini 11/12/2026 (2): department PROJECT

Department baharu `PROJECT` untuk team Project. GWR kekal OMP dan PSS sahaja buat masa ini.

1. Paste semula **`Schema`** dari `apps/access/gas/Schema.gs` dalam `VP-access`.
2. **Deploy > Manage deployments > Edit > Version: New version > Deploy.**
3. Run **`setupSystem`** supaya dropdown department dalam tab Staff ada `PROJECT`.

Kemudian di portal: Admin > Staf boleh pilih PROJECT. Role HR `interviewer` boleh diberi skop PROJECT.


## Kemas kini 11/12/2026 (3): hasil semakan sistem (Fasa A)

Apa yang berubah:

- **Simpan perubahan** dalam semua modul kini tulis lajur yang berubah sahaja. Formula atau teks yang dah selamat
  (contoh pautan resit, telefon `0123...`) tak lagi "hidup semula" bila baris itu diubah, dan dua staf yang ubah lajur
  berbeza pada baris sama tak lagi tindih kerja masing-masing.
- **Baris ganti berformat**: bila tab tinggal kurang 20 baris kosong, 500 baris ditambah dengan format baris 2, jadi
  baris baharu kekal format teks (`AuditLog` dan `LoginLog` dikecualikan).
- **Sistem sibuk**: ralat Google bila terlalu ramai serentak (kunci, "too many simultaneous invocations") kini dipapar
  sebagai "Sistem sedang sibuk. Cuba lagi sebentar." Bacaan (senarai, papan pemuka) dicuba semula 2 kali secara
  automatik. Simpan / hantar **tidak** dicuba semula sendiri supaya tiada rekod berganda.
- **Alamat lama** `voltake-portal.pages.dev` dialih ke `https://portal.voltake.com` (path sama), kecuali bila offline
  atau outbox GWR masih ada report belum sync.
- Role Portal **`viewer`** hanya nampak kad Cost Calculator, ClaimReport dan Voltrack (modul yang memang dia boleh baca).
- **ClaimPro** arkib tuntutan Dibayar selepas **12 bulan** (asal 24), maksimum 300 sekali jalan.
- **ClaimReport**: telefon dalam DO kekal `0` di depan dalam PDF dan Excel.

Langkah dalam Apps Script (tiada `setupSystem`, URL `/exec` kekal sama, env Cloudflare tak berubah):

1. Dalam **9 projek** (`VP-access`, `VP-costcalc`, `VP-claimpro`, `VP-ams`, `VP-compliance`, `VP-hr`, `VP-gwr`,
   `VP-claimreport`, `VP-voltrack`): paste semula **`VPSheet`** dan **`VPAuth`** dari `shared/gas/`. Ctrl+S.
2. `VP-claimpro` sahaja: paste juga **`Notify`** dari `apps/claimpro/gas/Notify.gs`.
3. `VP-claimreport` sahaja: paste juga **`Doc`** dari `apps/claimreport/gas/Doc.gs`.
4. Setiap projek: **Deploy > Manage deployments > Edit > Version: New version > Deploy.**

Sebelum langkah 4 dibuat untuk sesuatu modul, modul itu masih jalan dengan kod lama (tiada yang rosak, cuma
pembetulan belum aktif).

Kesan kepada staf:

- Staf yang buka `voltake-portal.pages.dev` akan dialih ke `portal.voltake.com` dan perlu **log masuk sekali lagi**
  (cookie sesi terikat pada domain).
- PWA yang dipasang dari `pages.dev`: buang ikon lama, buka `https://portal.voltake.com` dan pasang semula.
- GWR: kalau ada report dalam outbox di `pages.dev`, biar ia sync dahulu. Halaman tak dialih selagi outbox belum kosong,
  dan login di `pages.dev` masih dibenarkan untuk kes ini. Sebab itu **jangan buang** origin `pages.dev` dari OAuth client.
- `portal_url` dalam tab Settings patut `https://portal.voltake.com`. Kalau masih `pages.dev`, pautan dalam emel tetap
  jalan (dialih), cuma tambah satu lompatan.

Uji:

1. Buka `https://voltake-portal.pages.dev/claimpro/` dalam incognito: mesti beralih ke `https://portal.voltake.com/claimpro/`.
2. ClaimReport: jana satu DO dengan telefon `0124445566`. PDF dan Excel mesti tunjuk `0` di depan.
3. ClaimPro: hantar satu tuntutan ujian dengan keterangan `=1+1`, kemudian lulus. Dalam Sheet `VP-ClaimPro` > Claims,
   lajur `keterangan` mesti tunjuk `=1+1` sebagai teks, bukan `2`.
