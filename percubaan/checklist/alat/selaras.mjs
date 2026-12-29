// alat/selaras.mjs - jana web/fields.js dan web/rules.js dari gas/Fields.gs dan gas/Rules.gs,
// dan salin 4 fail VP*.gs dari shared/gas. Jalankan selepas edit fail-fail itu. --semak: gagal jika tak selaras.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = path.resolve(DIR, '..', '..', 'shared', 'gas');
const semak = process.argv.includes('--semak');

/** nama_ (gaya Apps Script) -> nama (gaya modul web). */
const eksport = (src) => {
  const fn = [...src.matchAll(/^function ([A-Za-z0-9]+)_\(/gm)].map((m) => `${m[1]}_ as ${m[1]}`);
  const v = [...src.matchAll(/^var ([A-Z][A-Z0-9_]*) =/gm)].map((m) => m[1]);
  return `export { ${[...v, ...fn].join(', ')} };\n`;
};
const fields = fs.readFileSync(path.join(DIR, 'gas/Fields.gs'), 'utf8');
const rules = fs.readFileSync(path.join(DIR, 'gas/Rules.gs'), 'utf8');
const guna = [...fields.matchAll(/^function ([A-Za-z0-9]+)_\(/gm)].map((m) => m[1]).filter((n) => new RegExp(`\\b${n}_\\(`).test(rules));
const HEAD = (n) => `// DIJANA oleh alat/selaras.mjs dari gas/${n}. Jangan edit di sini.\n`;
const keluar = {
  'web/fields.js': HEAD('Fields.gs') + fields + eksport(fields),
  'web/rules.js': HEAD('Rules.gs') + `import { SEBAB_TAK_DIAMBIL, ${guna.map((n) => `${n} as ${n}_`).join(', ')} } from './fields.js';\n` + rules + eksport(rules),
};
for (const f of fs.readdirSync(SHARED).filter((x) => x.endsWith('.gs'))) keluar['gas/' + f] = fs.readFileSync(path.join(SHARED, f), 'utf8');

let beza = 0;
for (const [f, isi] of Object.entries(keluar)) {
  const p = path.join(DIR, f);
  if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === isi) continue;
  beza++;
  if (semak) console.error('Tak selaras: ' + f);
  else { fs.writeFileSync(p, isi); console.log('tulis ' + f); }
}
if (semak && beza) process.exit(1);
