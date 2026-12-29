// bungkus.mjs <folder percubaan> <folder output> - jadikan semua .gs satu modul JS untuk browser (CSP larang eval), dan isi senarai fail sw.js.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [, , D, OUT] = process.argv;
const PERKHIDMATAN = ['Date', 'Logger', 'PropertiesService', 'SpreadsheetApp', 'DriveApp', 'LockService', 'CacheService', 'ContentService', 'ScriptApp', 'MailApp', 'Utilities'];
const gs = readdirSync(join(AKAR, 'gas')).filter((f) => f.endsWith('.gs')).sort().map((f) => `// ==== ${f}\n${readFileSync(join(AKAR, 'gas', f), 'utf8')}`).join('\n');
writeFileSync(join(D, 'simulasi/backend.js'), `// Dijana dari percubaan/checklist/gas/*.gs. Jangan edit.\nexport default function binaBackend({ ${PERKHIDMATAN.join(', ')} }) {\n${gs}\nreturn { routeChecklist_, setupSystem, semakMingguPada_ };\n}\n`);

const semua = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? semua(join(d, f)) : [join(d, f)]));
const fail = [...semua(D), ...['shared/lib', 'shared/ui', 'shared/vendor'].flatMap((x) => semua(join(OUT, x))).filter((f) => !f.includes('pdfjs') && !/\.txt$/.test(f)), join(OUT, 'icons/logo-mark.png')];
const url = ['/cuba-checklist/', ...fail.map((f) => '/' + relative(OUT, f)).filter((u) => !u.endsWith('/index.html'))];
const h = createHash('sha256');
fail.forEach((f) => h.update(readFileSync(f)));
writeFileSync(join(D, 'sw.js'), readFileSync(join(AKAR, 'simulasi/sw.js'), 'utf8').replace('__VERSI__', h.digest('hex').slice(0, 10)).replace('__SENARAI__', JSON.stringify(url)));
