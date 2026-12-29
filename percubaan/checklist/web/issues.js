// issues.js - S-95 Isu (F-97). Isu kekal terbuka antara minggu sehingga Pengurus / Admin tutup.
import { el, clear, append } from '/shared/lib/escape.js';
import { formatDate, formatDateTime } from '/shared/lib/format.js';
import { icon, toast, openModal, busy, badge, emptyState } from '/shared/ui/components.js';
import { pilihPlant, petakFoto } from './list.js';

const TONA = { High: 'danger', Medium: 'warning', Low: '' };
const TONA_STATUS = { Terbuka: 'warning', 'Dalam tindakan': 'info', Selesai: 'success' };

export async function renderIsu(view, app, params) {
  const data = await app.call('listIssues');
  let plant = params.get('plant') || '', tab = 'terbuka';
  const badan = el('div', { class: 'stack' });
  const nama = (c) => data.plants.find((p) => p.plant_code === c)?.nama || c;
  const lukis = () => {
    const l = data.isu.filter((i) => (!plant || i.plant_code === plant) && (tab === 'selesai') === (i.status === 'Selesai'));
    clear(badan);
    if (!l.length) { badan.append(emptyState('circle-check', tab === 'selesai' ? 'Belum ada isu yang selesai.' : 'Tiada isu terbuka.')); return; }
    append(badan, l.map((i) => el('section', { class: 'card ck-kad' },
      el('div', { class: 'row-between' }, el('div', { class: 'row' }, badge(i.criticality, TONA[i.criticality]), badge(i.status, TONA_STATUS[i.status]), el('span', { class: 'caption' }, i.issue_id)), app.bolehPantau ? el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onclick: () => ubah(app, i) }, icon('pencil'), 'Kemas kini') : null),
      el('p', { class: 'ck-butir' }, i.butiran),
      el('p', { class: 'caption' }, `${nama(i.plant_code)}, dibuka ${formatDate(i.dibuka)} dalam `, el('a', { href: '#/rekod/' + i.checklist_id }, i.checklist_id)),
      i.tindakan ? el('p', null, el('strong', null, 'Tindakan: '), i.tindakan, i.status === 'Selesai' ? el('span', { class: 'caption' }, ` (${i.selesai_oleh}, ${formatDate(i.selesai_pada)})`) : null) : null,
      i.foto.length ? el('div', { class: 'ck-galeri' }, i.foto.map((f, n) => petakFoto(app, f, `Gambar isu ${n + 1}`))) : null,
      el('details', { class: 'ck-buka' }, el('summary', null, el('span', { class: 'grow' }, `Sejarah (${i.log.length})`)), el('ul', { class: 'ck-tandaan' }, i.log.map((x) => el('li', null, badge(x.status, TONA_STATUS[x.status]), el('div', { class: 'grow' }, x.catatan || (x.checklist_id ? 'Disemak dalam ' + x.checklist_id : '-'), el('div', { class: 'caption' }, `${x.oleh}, ${formatDateTime(x.ts)}`)))))))));
  };
  const tabs = el('div', { class: 'tabs', role: 'tablist' }, [['terbuka', 'Terbuka'], ['selesai', 'Selesai']].map(([k, t]) => el('button', { type: 'button', role: 'tab', dataset: { k }, 'aria-selected': String(k === tab), onclick: () => { tab = k; [...tabs.children].forEach((b) => b.setAttribute('aria-selected', String(b.dataset.k === k))); lukis(); } }, `${t} (${data.isu.filter((i) => (k === 'selesai') === (i.status === 'Selesai')).length})`)));
  append(view, el('h1', null, 'Isu'), el('div', { class: 'row' }, tabs, el('div', { style: 'min-width:200px' }, pilihPlant(data.plants, plant, (v) => { plant = v; lukis(); }))), badan);
  lukis();
}

function ubah(app, i) {
  const s = el('select', { class: 'input', id: 'ck-ist' }, Object.keys(TONA_STATUS).map((x) => el('option', null, x)));
  const k = el('select', { class: 'input', id: 'ck-icr' }, Object.keys(TONA).map((x) => el('option', null, x)));
  const c = el('textarea', { class: 'input', id: 'ck-ict', maxlength: 1000 });
  s.value = i.status; k.value = i.criticality;
  openModal({ title: 'Kemas kini ' + i.issue_id, body: el('div', { class: 'stack' }, el('p', null, i.butiran),
    el('div', { class: 'form-grid two' }, el('div', { class: 'field' }, el('label', { for: 'ck-ist' }, 'Status'), s), el('div', { class: 'field' }, el('label', { for: 'ck-icr' }, 'Criticality'), k)),
    el('div', { class: 'field' }, el('label', { for: 'ck-ict' }, 'Catatan tindakan'), c, el('span', { class: 'hint' }, 'Wajib bila status Selesai.'))),
  actions: [{ label: 'Batal', class: 'btn-secondary' }, { label: 'Simpan', onClick: ({ close, button }) => busy(button, async () => {
    try { await app.call('updateIssue', { issue_id: i.issue_id, status: s.value, criticality: k.value, catatan: c.value }); close(); toast('Isu dikemas kini.', 'success'); app.muatSemula(); } catch (e) { toast(e.message, 'danger'); }
  }) }] });
}
