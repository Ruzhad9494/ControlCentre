// artifact.mjs <output build + bina.sh> <folder tujuan> - versi percubaan untuk halaman artifact Claude (peribadi).
// Beza: laluan relatif, tiada service worker, muat turun melalui kebenaran "downloads" halaman itu.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

const [, , OUT, D] = process.argv;
rmSync(D, { recursive: true, force: true });
mkdirSync(D, { recursive: true });
cpSync(join(OUT, 'cuba-checklist'), D, { recursive: true });
rmSync(join(D, 'sw.js'));
const KONGSI = ['lib/escape.js', 'lib/format.js', 'lib/api.js', 'lib/xlsx.js', 'lib/pdfreport.js', 'ui/components.js', 'ui/charts.js', 'ui/fileviewer.js', 'ui/voltake.css', 'ui/icons.svg', 'ui/report-logo.png',
  'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js', ...readdirSync(join(OUT, 'shared/ui/fonts')).filter((f) => /\.woff2$/.test(f)).map((f) => 'ui/fonts/' + f)];
for (const f of [...KONGSI.map((f) => 'shared/' + f), 'icons/logo-mark.png']) { mkdirSync(dirname(join(D, f)), { recursive: true }); cpSync(join(OUT, f), join(D, f)); }

const tukar = (f, fn) => writeFileSync(join(D, f), fn(readFileSync(join(D, f), 'utf8')));
const js = (naik) => (s) => s.replaceAll("from '/shared/", `from '${naik}shared/`).replaceAll("'/shared/", "'shared/").replaceAll("'/icons/", "'icons/");
for (const d of ['web', 'simulasi']) for (const f of readdirSync(join(D, d)).filter((x) => x.endsWith('.js'))) tukar(`${d}/${f}`, js('../'));
for (const f of KONGSI.filter((x) => /^(lib|ui)\/.*\.js$/.test(x))) tukar('shared/' + f, js('../../'));
tukar('shared/ui/voltake.css', (s) => s.replaceAll('url(/icons/', 'url(../../icons/').replaceAll('url(/shared/ui/', 'url('));
const TANDA = 'export function downloadBytes(bytes, mime, nama) {';
tukar('shared/ui/fileviewer.js', (s) => {
  if (!s.includes(TANDA)) throw new Error('downloadBytes berubah: kemas kini artifact.mjs');
  return s.replace(TANDA, `export async function downloadBytes(bytes, mime, nama) {
  if (window.claude) {
    try {
      const d = await window.claude.use('downloads');
      if (!d) throw new Error('Muat turun tak disokong di sini');
      await d.save({ filename: nama, data: new Blob([bytes], { type: mime }) });
    } catch (e) { toast('Fail tak disimpan: ' + (e.message || e), 'warning', 7000); }
    return;
  }`);
});
tukar('index.html', (s) => s.replaceAll('href="/shared/', 'href="shared/').replace(/ {2}<link rel="(icon|apple-touch-icon)".*\n/g, '').replace(/( {2}<title>.*\n)/, '$1  <meta name="claude:search" content="Percubaan borang checklist mingguan chargeman: isi bacaan, ambil gambar, hantar, lihat rekod, isu dan trend. Data contoh sahaja, disimpan dalam browser pengguna.">\n'));
tukar('simulasi/mula.js', (s) => s.replace(/.*serviceWorker\.register.*\n/, ''));
