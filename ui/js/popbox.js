/** Sekmenin üstünde açılan kutunun sayfası: verilen satırları çizer, seçileni geri söyler. */
import { call, listen } from './backend.js';
import { el, icon } from './dom.js';

let look = null;
function show(data) {
  if (!data) return;
  const { rows, chosen, scheme } = data;
  // Arayüzün renkleri ve yazısı; kutu ona benzesin.
  if (data.look !== null && data.look !== look) { look = data.look; document.documentElement.setAttribute('style', look); }
  document.documentElement.style.colorScheme = scheme || 'dark';
  const top = document.body.scrollTop;
  document.body.replaceChildren(...rows.map((row, i) => {
    if (!row) return el('hr');
    const pick = (part) => (event) => { event.preventDefault(); event.stopPropagation(); call('pop_pick', { pick: { row: i, part } }); };
    const face = row.picture ? el('img', { src: row.picture, alt: '' }) : icon(row.icon);
    return el(`div.row${row.tall ? '.tall' : ''}`, { role: 'menuitem', ariaSelected: String(i === chosen), onclick: pick() }, face,
      el('span.text', {}, row.text, row.tall && el('small', {}, row.note)), !row.tall && row.note && el('span.note', {}, row.note), row.hint && el('span.note', {}, row.hint),
      (row.parts ?? []).map(([id, picture, title]) => el('button', { title, ariaLabel: title, onclick: pick(id) }, icon(picture))), row.bar !== undefined && el('i.bar', { style: `--done: ${row.bar}` }));
  }));
  document.body.scrollTop = top;
  document.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
document.addEventListener('contextmenu', (event) => event.preventDefault());
listen('pop', show);
call('pop_now').then(show);
