/** Yükleme yardımcısı: site açıkken yanında durur, dosyayı ve yazıları hazır tutar. */
import { tx } from './words.js';
import { call } from './backend.js';
import { attempt, el, iconButton, toast } from './dom.js';

const WIDTH = 320;
/** `parcel`: { title, file, fields: [[ad, yazı]], done() }. Kapatan işlevi döndürür. */
export function openHelper(parcel, closed) {
  const panel = el('aside.skin-panel.helper', { ariaLabel: tx('Yükleme yardımcısı') });
  const close = () => { panel.remove(); call('tab_frame', { side: 0 }); closed(); };
  const copy = (text, what) => attempt(async () => { await navigator.clipboard.writeText(text); toast(tx`${what} kopyalandı`); });
  panel.append(...[
    el('div.row', {}, el('h2.grow', {}, parcel.title), iconButton('close', tx('Paneli kapat'), close)),
    el('p.dim', {}, tx('Sitede dosya seç penceresi açılınca yolu yapıştırıp Enter’a bas ya da videoyu klasörden sayfaya sürükle.')),
    parcel.file && el('div.fields', {}, el('b.break', {}, parcel.file.split(/[\\/]/).pop()), el('div.row.wrap', {}, el('button.main', { onclick: () => copy(parcel.file, tx('Dosya yolu')) }, tx('Yolu kopyala')), el('button', { onclick: () => attempt(() => call('track_reveal', { path: parcel.file })) }, tx('Klasörde göster')))),
    ...parcel.fields.filter(([, text]) => text).map(([name, text]) => el('div.text-field', {}, el('div.row', {}, el('span', {}, name), el('span.grow'), el('button', { onclick: () => copy(text, name) }, tx('Kopyala'))), el('div.helper-text', {}, text))),
    parcel.done && el('button', { onclick: () => { parcel.done(); close(); toast(tx('Yayınlandı olarak işaretlendi')); } }, tx('Yükledim, işaretle')),
  ].filter(Boolean));
  document.body.append(panel);
  attempt(() => call('tab_frame', { side: WIDTH }));
  return close;
}
