/** LYNX SHARE sayfası: ayrı bir program olan DAW bir kez iner, penceresi bu sayfanın içinde çalışır. */
import { tx, DAW as NAME } from './words.js';
import { stopAll } from './audio.js';
import { call, listen } from './backend.js';
import { attempt, el } from './dom.js';
import { hold, onGuest, stateOf } from './guest.js';
import { confirmDownload } from './storage.js';

const ID = 'lynx';
const box = document.getElementById('guest');
let redraw = () => {}, shown = false;
onGuest(ID, () => redraw());

async function launch(path = null) {
  const done = await attempt(async () => { await call('lynx_open', { path }); return true; });
  if (done) redraw();
}
async function pick() {
  const path = await attempt(() => call('lynx_pick'));
  if (path) launch(path);
}
listen('tauri://drag-drop', ({ paths }) => { if (shown && paths?.length) launch(paths[0]); });

/** Çalışırken: üstte küçük çubuk, altında programın yeri. */
function working(state) {
  const apart = state === 'ayri';
  const place = el('div.guest-spot', {}, el('p.dim', {}, apart ? tx`${NAME} kendi penceresinde açık.` : state === 'aciliyor' ? tx`${NAME} açılıyor…` : tx`${NAME} buraya sığmıyor. Bounce’u büyüt ya da ayrı pencereye al.`));
  box.replaceChildren(el('div.montage-bar', {},
    el('button', { onclick: pick }, tx('Proje aç…')), el('span.dim', {}, tx('Beta: sık kaydet, projenin yedeğini tut')), el('span.grow'),
    state !== 'aciliyor' && el('button', { onclick: () => call('guest_inside', { id: ID, inside: apart }) }, apart ? tx('Bounce’un içine al') : tx('Ayrı pencere')),
    state !== 'aciliyor' && el('button', { onclick: () => call('guest_close', { id: ID }) }, tx('Kapat'))), place);
  box.hidden = false;
  return apart ? () => {} : hold(ID, place);
}

function welcome(view, state, run) {
  const meter = el('progress', { max: 100, value: 0 }), text = el('p.dim');
  const busy = el('div.panel', { hidden: true }, text, meter, el('div', {}, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur'))));
  const get = el('button.main', { async onclick() {
    if (!await confirmDownload(NAME, state.megabytes, state.unpacked_mb)) return;
    get.disabled = true;
    busy.hidden = false;
    let live = true;
    listen('lyrics-progress', ([step, percent]) => { if (!live) return; meter.value = percent; text.textContent = step === 'check' ? tx('İnen dosya doğrulanıyor…') : tx`İniyor, %${percent}`; });
    await attempt(() => call('lynx_download'));
    live = false;
    run();
  } }, tx('İndir'));
  view.replaceChildren(el('section.page', {}, el('div.empty', {}, el('h1', {}, NAME),
    el('p.dim', {}, tx('FL Studio düzeninde çalışan ücretsiz DAW. FL Studio (.flp), Ableton (.als) ve MIDI dosyalarını açar, VST3 eklentilerini çalıştırır. Arayüzü kendi programı, Bounce’un içinde durur.')),
    state.ready
      ? el('div.row', {}, el('button.main', { onclick: () => launch() }, tx('Aç')), el('button', { onclick: pick }, tx('Proje aç…')))
      : get,
    el('p.dim', {}, state.own ? tx('Bilgisayarında kurulu olan kullanılıyor.') : state.ready ? tx('Projeni bu sayfaya da bırakabilirsin.') : tx`Bir kez ${state.megabytes} MB iner, hangi diske ineceğini sen seçersin.`),
    el('p.dim', {}, tx('Program LYNX SHARE (Ka1-S), hâlâ beta. Önemli projelerinin yedeğini tut.')), busy)));
}

export function show(view) {
  let closed = false, release = () => {}, turn = 0;
  const run = async () => {
    const mine = ++turn;
    const [state, disk] = await attempt(() => Promise.all([stateOf(ID), call('lynx_status')])) ?? [];
    if (closed || mine !== turn || !state) return;
    release();
    release = () => {};
    box.hidden = true;
    if (state === 'yok') return welcome(view, disk, run);
    view.replaceChildren();
    release = working(state);
  };
  stopAll();
  shown = true;
  redraw = run;
  run();
  return () => { closed = true; shown = false; redraw = () => {}; release(); box.hidden = true; };
}
