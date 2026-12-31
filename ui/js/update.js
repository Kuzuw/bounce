/** Kendini güncelleme: yeni sürüm arkada iner, kurulması için tek tık yeter. */
import { tx, locale } from './words.js';
import { call, listen } from './backend.js';
import { attempt, dialog, el, icon, toast } from './dom.js';

const EVERY = 4 * 60 * 60 * 1000;
const place = document.getElementById('update');
/** { version, notes } kurulmaya hazır sürüm. */
let ready = null, busy = null, percent = 0, last = '', me = null;
export const onchange = new Set();
/** Çağrılan sayfa kendini yeniden çizerken listeyi değiştirebilir; o yüzden kopyası gezilir. */
const tell = () => { draw(); for (const callback of [...onchange]) callback(); };

function draw() {
  place.replaceChildren(...(ready ? [el('button.main', { title: tx`Bounce ${ready.version} hazır`, onclick: () => offer() }, icon('export'), el('span', {}, tx`${ready.version} hazır, kur`))] : []));
}

/** `asked`: kullanıcı kendisi baktı, sonuç her durumda söylenir. */
async function look(asked = false) {
  if (busy) return busy;
  busy = (async () => {
    const news = await call('update_check');
    last = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    if (!news) return;
    percent = 0;
    tell();
    await call('update_fetch');
    ready = news;
  })();
  tell();
  try { await busy; } catch (error) {
    // İnternet yokken kimseyi rahatsız etmez; dört saat sonra yine bakar.
    if (asked) { busy = null; tell(); throw error; }
    console.warn(error);
  }
  busy = null;
  tell();
}

const lines = (notes) => notes.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => (/^[-*] /.test(line) ? el('li', {}, line.slice(2).replaceAll('**', '')) : el('p', {}, line.replace(/^#+ /, '').replaceAll('**', ''))));
/** Yenilikleri gösterir, onaylanınca kurar. Süren iş varken kapanmaz. */
function offer() {
  dialog('pick', (close) => {
    const work = document.querySelector('#jobs .job span')?.textContent;
    return [el('h2', {}, `Bounce ${ready.version}`), el('div.notes', {}, lines(ready.notes || tx('Küçük düzeltmeler.'))),
      el('p.dim', {}, work ? tx`Önce şu işin bitmesini bekle: ${work}` : tx('Bounce kapanır, yarım dakika içinde yeni sürümle kendisi açılır. Kayıtların durur.')),
      el('div.row', {}, el('span.grow'), el('button', { onclick: () => close() }, tx('Sonra')), el('button.main', { disabled: Boolean(work), autofocus: true, onclick: () => attempt(async () => { localStorage.setItem('kurulan', JSON.stringify(ready)); await call('update_install'); }) }, tx('Şimdi kur')))];
  });
}

export async function start() {
  listen('update-step', (value) => { percent = value; tell(); });
  me = await call('update_state').catch(() => null);
  // Kurulumdan sonraki ilk açılış: ne değiştiği bir kez söylenir.
  try {
    const put = JSON.parse(localStorage.getItem('kurulan') ?? 'null');
    localStorage.removeItem('kurulan');
    if (put && put.version === me?.version) toast(tx`Bounce ${put.version} kuruldu`, { action: tx('Yenilikler'), run: () => dialog('pick', (close) => [el('h2', {}, `Bounce ${put.version}`), el('div.notes', {}, lines(put.notes)), el('div.row', {}, el('span.grow'), el('button.main', { onclick: () => close() }, tx('Tamam')))]) });
  } catch { /* bozuk kayıt */ }
  setTimeout(look, 6000);
  setInterval(look, EVERY);
}

/** Ayarlar'daki bölüm. */
export function section() {
  return el('div.list-row', {}, el('div.grow', {}, el('div', {}, `Bounce ${me?.version ?? ''}`),
    el('div.dim', {}, ready ? tx`${ready.version} indi, kurulmayı bekliyor` : busy ? (percent ? tx`Yeni sürüm iniyor, %${percent}` : tx('Bakılıyor…')) : last ? tx`En yeni sürüm sende, son bakış ${last}` : tx('Yeni sürüme kendisi bakar'))),
    ready ? el('button.main', { onclick: offer }, tx('Kur')) : el('button', { disabled: Boolean(busy), onclick: () => attempt(() => look(true)) }, tx('Şimdi bak')));
}
