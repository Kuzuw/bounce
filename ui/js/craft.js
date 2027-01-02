/** Fotoğraf, Renk ve Efekt sayfaları (PhotoCraft, LightCraft, EffectCraft): üçü de bir kez iner, kendi penceresi bu sayfanın içinde çalışır. */
import { tx } from './words.js';
import { stopAll } from './audio.js';
import { call, listen, writeFile } from './backend.js';
import { attempt, el } from './dom.js';
import { hold, onGuest, stateOf } from './guest.js';
import { confirmDownload } from './storage.js';

export const CRAFTS = {
  photocraft: { name: tx('Fotoğraf'), about: tx('Katman, maske, fırça, yazı ve efektlerle fotoğraf ve kapak düzenleme. PSD dosyalarını açar ve kaydeder.') },
  lightcraft: { name: tx('Renk'), about: tx('Fotoğraf arşivi ve renk: ışık, renk, maske ve hazır ayarlar. RAW açar, özgün dosyaya dokunmaz. Arayüzü İngilizce.') },
  effectcraft: { name: tx('Efekt'), about: tx('Hareketli grafik ve efekt: katmanlar, anahtar kareler, 300’den fazla efekt, 3B kamera. Arayüzü İngilizce.') },
};
const box = document.getElementById('guest');
/** Açık sayfa; olayları o dinler. */
let shown = null, redraw = () => {}, go = () => {};
for (const id of Object.keys(CRAFTS)) onGuest(id, () => { if (shown === id) redraw(); });

async function launch(id, paths = []) {
  const done = await attempt(async () => { await call('craft_open', { id, paths }); return true; });
  if (done && shown === id) redraw();
}
async function pick(id) {
  const paths = await attempt(() => call('craft_pick', { id }));
  if (paths?.length) launch(id, paths);
}
listen('tauri://drag-drop', ({ paths }) => { if (shown && paths?.length) launch(shown, paths); });

/** Başka sayfadan gelen resim: dosyaya yazılır, program inmemişse indikten sonra açılır. */
const sent = new Map();
export async function send(id, file) {
  sent.set(id, [await writeFile(await call('craft_folder'), file.name, file)]);
  go(id);
}
export const wire = (navigate) => { go = navigate; };

/** Çalışırken: üstte küçük çubuk, altında programın yeri. */
function working(id, state, joins) {
  const { name } = CRAFTS[id], apart = state === 'ayri', opening = state === 'aciliyor';
  const place = el('div.guest-spot', {}, el('p.dim', {}, apart ? tx`${name} kendi penceresinde açık.` : opening ? tx`${name} açılıyor…` : tx`${name} buraya sığmıyor. Bounce’u büyüt ya da ayrı pencereye al.`));
  box.replaceChildren(el('div.montage-bar', {},
    joins ? el('button', { onclick: () => pick(id) }, tx('Dosya aç')) : el('span.dim', {}, tx('Dosyanı programın içine bırakabilirsin')), el('span.grow'),
    !opening && el('button', { onclick: () => call('guest_inside', { id, inside: apart }) }, apart ? tx('Bounce’un içine al') : tx('Ayrı pencere')),
    !opening && el('button', { onclick: () => call('guest_close', { id }) }, tx('Kapat'))), place);
  box.hidden = false;
  return apart ? () => {} : hold(id, place);
}

function welcome(view, id, state, run) {
  const { name, about } = CRAFTS[id];
  const meter = el('progress', { max: 100, value: 0 }), text = el('p.dim');
  const busy = el('div.panel', { hidden: true }, text, meter, el('div', {}, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur'))));
  const get = el('button.main', { async onclick() {
    if (!await confirmDownload(name, state.megabytes, state.unpacked_mb)) return;
    get.disabled = true;
    busy.hidden = false;
    let live = true;
    listen('lyrics-progress', ([step, percent]) => { if (!live) return; meter.value = percent; text.textContent = step === 'check' ? tx('İnen dosya doğrulanıyor…') : tx`İniyor, %${percent}`; });
    const done = await attempt(async () => { await call('craft_download', { id, name }); return true; });
    live = false;
    if (done && shown === id) await launch(id, take(id));
    else run();
  } }, tx('İndir ve aç'));
  view.replaceChildren(el('section.page', {}, el('div.empty', {}, el('h1', {}, name), el('p.dim', {}, about),
    state.ready
      ? el('div.row', {}, el('button.main', { onclick: () => launch(id) }, tx('Aç')), el('button', { onclick: () => pick(id) }, tx('Dosya aç')))
      : get,
    el('p.dim', {}, state.ready ? tx('Dosyanı bu sayfaya da bırakabilirsin.') : tx`Kendi programı olarak, Bounce’un içinde çalışır. Bir kez ${state.megabytes} MB iner, hangi diske ineceğini sen seçersin.`), busy)));
}

const take = (id) => { const paths = sent.get(id) ?? []; sent.delete(id); return paths; };

export function show(view, id) {
  let closed = false, release = () => {}, turn = 0;
  const run = async () => {
    const mine = ++turn;
    const [state, disk] = await attempt(() => Promise.all([stateOf(id), call('craft_status', { id })])) ?? [];
    if (closed || mine !== turn || !state) return;
    if (disk.ready && sent.has(id)) return launch(id, take(id));
    release();
    release = () => {};
    box.hidden = true;
    if (state === 'yok') return welcome(view, id, disk, run);
    view.replaceChildren();
    release = working(id, state, disk.joins);
  };
  stopAll();
  shown = id;
  redraw = run;
  run();
  return () => { closed = true; shown = null; redraw = () => {}; release(); box.hidden = true; };
}
