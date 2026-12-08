// shared/lib/xlsx.js: zip STORE sah (CRC), bahagian OOXML lengkap, teks sebagai inline string (bukan formula).
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildXlsx } from '../../shared/lib/xlsx.js';

function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = {};
  let o = 0;
  while (dv.getUint32(o, true) === 0x04034b50) {
    const crc = dv.getUint32(o + 14, true);
    const size = dv.getUint32(o + 18, true);
    const nlen = dv.getUint16(o + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(o + 30, o + 30 + nlen));
    const data = bytes.subarray(o + 30 + nlen, o + 30 + nlen + size);
    assert.equal(zlib.crc32(data) >>> 0, crc, 'CRC ' + name);
    out[name] = new TextDecoder().decode(data);
    o += 30 + nlen + size;
  }
  assert.equal(dv.getUint32(bytes.length - 22, true), 0x06054b50, 'penutup zip');
  return out;
}

test('buildXlsx: struktur OOXML, header beku + penapis, nombor kekal nombor, teks selamat', () => {
  const bytes = buildXlsx([{ name: 'Senarai/Aset', columns: [{ header: 'No.', width: 6 }, { header: 'Catatan', width: 40 }],
    rows: [[1, '=HYPERLINK("x")'], [2, 'A & B <c> "d"\u0001']] }]);
  const f = unzip(bytes);
  assert.deepEqual(Object.keys(f).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
  const sh = f['xl/worksheets/sheet1.xml'];
  assert.match(f['xl/workbook.xml'], /<sheet name="Senarai Aset"/, 'aksara terlarang dalam nama sheet dibuang');
  assert.match(sh, /state="frozen"/);
  assert.match(sh, /<autoFilter ref="A1:B3"\/>/);
  assert.match(sh, /<c r="A2" s="2"><v>1<\/v><\/c>/, 'nombor');
  assert.match(sh, /<c r="B2" t="inlineStr" s="2"><is><t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\)<\/t>/, 'formula disimpan sebagai teks');
  assert.ok(!/<f>/.test(sh), 'tiada formula');
  assert.match(sh, /A &amp; B &lt;c&gt; &quot;d&quot;<\/t>/, 'escape XML, aksara kawalan dibuang');
});
