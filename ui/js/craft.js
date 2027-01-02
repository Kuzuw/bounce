/** Fotoğraf, Renk ve Efekt sayfaları (PhotoCraft, LightCraft, EffectCraft): üçü de bir kez iner, sonra Bounce'un içinde çalışır. */
import { tx, lang } from './words.js';
import { stopAll } from './audio.js';
import { call, listen, saveFile, writeFile } from './backend.js';
import { attempt, el, toast } from './dom.js';
import { confirmDownload } from './storage.js';

export const CRAFTS = {
  photocraft: { name: tx('Fotoğraf'), about: tx('Katman, maske, fırça, yazı ve efektlerle fotoğraf ve kapak düzenleme. PSD dosyalarını açar ve kaydeder.'), keeps: tx('Bu sayfa kendiliğinden kaydetmez, bitince Ctrl+S ile kaydet') },
  lightcraft: { name: tx('Renk'), about: tx('Fotoğraf arşivi ve renk: ışık, renk, maske ve hazır ayarlar. RAW açar, özgün dosyaya dokunmaz. Arayüzü İngilizce.') },
  effectcraft: { name: tx('Efekt'), about: tx('Hareketli grafik ve efekt: katmanlar, anahtar kareler, 300’den fazla efekt, 3B kamera. Arayüzü İngilizce.') },
};
const PIECE = 16 * 1024 * 1024;
/** Bundan büyüğü sayfanın belleğine sığmaz. */
const HEAVY = 900 * 1024 * 1024;
/** Bundan büyük çıktı kaydetme penceresinden değil, parça parça klasöre yazılır. */
const LARGE = 64 * 1024 * 1024;
const box = document.getElementById('craft');
const homeOf = (id) => `http://${id}.localhost`;

/** Açık programlar. Sayfa değişince de yerinde durur, iş kaybolmaz. */
const open = new Map();
let shown = null, go = () => {}, visit = () => {};

addEventListener('message', ({ source, origin, data }) => {
  const desk = [...open.values()].find((one) => one.frame.contentWindow === source);
  if (!desk || origin !== homeOf(desk.id) || !data?.craft) return;
  if (data.craft === 'ready') { desk.ready = true; desk.say(''); hand(desk); }
  else if (data.craft === 'save') keep(desk, data);
  else if (data.craft === 'lost') toast(tx`${data.name} kaydedilemedi: ${data.text}`, { error: true });
  else if (data.craft === 'link' && /^https:\/\//.test(data.url)) visit(CRAFTS[desk.id].name, data.url);
});
listen('tauri://drag-drop', ({ paths }) => { if (shown && paths?.length) attempt(() => bring(open.get(shown), paths)); });

const reveal = (path) => attempt(() => call('track_reveal', { path }));
async function keep(desk, { name, blob }) {
  const path = await attempt(async () => (blob.size > LARGE ? writeFile(await call('craft_folder'), name, blob) : saveFile(name, blob)));
  if (!path) return;
  toast(tx('Kaydedildi'), { action: tx('Klasörde göster'), run: () => reveal(path) });
  // Çıkan dosya öbür programda sürdürülebilir; yalnızca açabilenler gösterilir.
  const others = await Promise.all(Object.keys(CRAFTS).filter((id) => id !== desk.id).map(async (id) => [id, (await call('craft_media', { id, paths: [path] }).catch(() => [])).length]));
  desk.next.replaceChildren(...others.filter(([, fits]) => fits).map(([id]) => el('button', { onclick() { desk.next.replaceChildren(); send(id, [path]); } }, tx`Çıkanı ${CRAFTS[id].name} sayfasında aç`)));
}

/** Açılışı beklerken biriken dosyaları verir. */
function hand(desk) {
  if (!desk.ready || !desk.waiting.length) return;
  desk.frame.contentWindow.postMessage({ do: 'add', files: desk.waiting.splice(0) }, homeOf(desk.id));
  desk.frame.focus();
}
/** Bilgisayardaki dosyaları programa koyar; `paths` yoksa seçtirir. */
async function bring(desk, paths = null) {
  const pieces = await call('craft_media', { id: desk.id, paths });
  if (paths && !pieces.length) return void toast(tx`${CRAFTS[desk.id].name} bu dosyayı açamıyor`, { error: true });
  for (const { path, name, size } of pieces) {
    if (size > HEAVY) { toast(tx`${name} çok büyük, açılmadı`, { error: true }); continue; }
    const parts = [];
    for (let at = 0; at < size; at += PIECE) {
      desk.say(tx`${name} geliyor, %${Math.round((at / size) * 100)}`);
      parts.push(new Blob([await call('craft_read', { id: desk.id, path, at, length: PIECE })]));
    }
    desk.waiting.push(new File(parts, name));
  }
  desk.say('');
  hand(desk);
}

/** Programı, gerekirse önce indirip, bu dosyalarla açar. `things`: dosya yolları ya da hazır dosyalar. */
const sent = new Map();
export function send(id, things) {
  sent.set(id, things);
  go(id);
}
export const wire = (navigate, open_) => { go = navigate; visit = open_; };

function start(id) {
  const note = el('span.dim'), next = el('span.row');
  const say = (text) => { note.textContent = text || (CRAFTS[id].keeps ?? ''); };
  const frame = el('iframe', { title: CRAFTS[id].name, allow: 'fullscreen; clipboard-read; clipboard-write; autoplay', src: `${homeOf(id)}/index.html?nosw&lang=${lang}&name=${encodeURIComponent(CRAFTS[id].name)}&home=${encodeURIComponent(location.origin)}` });
  const desk = { id, frame, say, next, waiting: [], ready: false };
  let sure = false;
  const shut = el('button', { title: tx('Belleği boşaltır'), onclick() {
    // Kaydedilmemiş iş yanlışlıkla gitmesin: ikinci tıklama kapatır.
    if (!sure && CRAFTS[id].keeps) {
      sure = true;
      shut.textContent = tx('Kaydedilmeyen gider, kapat');
      setTimeout(() => { sure = false; shut.textContent = tx('Kapat'); }, 4000);
      return;
    }
    desk.pane.remove();
    open.delete(id);
    go('library');
  } }, tx('Kapat'));
  desk.pane = el('div.craft-pane', {}, el('div.montage-bar', {}, el('button', { onclick: () => attempt(() => bring(desk)) }, tx('Dosya aç')), next, note, el('span.grow'), shut), frame);
  open.set(id, desk);
  say(tx`${CRAFTS[id].name} açılıyor…`);
  box.append(desk.pane);
  return desk;
}

/** Program inmemişse indirme teklifini `view` içine çizer. */
export function show(view, id) {
  const { name, about } = CRAFTS[id];
  let closed = false;
  stopAll();
  const run = () => {
    if (closed) return;
    view.replaceChildren();
    const desk = open.get(id) ?? start(id);
    for (const one of open.values()) one.pane.hidden = one !== desk;
    box.hidden = false;
    shown = id;
    const things = sent.get(id);
    sent.delete(id);
    if (!things) return;
    if (typeof things[0] === 'string') attempt(() => bring(desk, things));
    else { desk.waiting.push(...things); hand(desk); }
  };
  const offer = (state) => {
    const meter = el('progress', { max: 100, value: 0 }), text = el('p.dim');
    const working = el('div.panel', { hidden: true }, text, meter, el('div', {}, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur'))));
    const button = el('button.main', { async onclick() {
      if (!await confirmDownload(name, state.megabytes, state.unpacked_mb)) return;
      button.disabled = true;
      working.hidden = false;
      let live = true;
      listen('lyrics-progress', ([step, percent]) => { if (!live) return; meter.value = percent; text.textContent = step === 'check' ? tx('İnen dosya doğrulanıyor…') : tx`İniyor, %${percent}`; });
      const done = await attempt(async () => { await call('craft_download', { id }); return true; });
      live = false;
      button.disabled = false;
      working.hidden = true;
      if (done) run();
    } }, tx('İndir ve aç'));
    view.replaceChildren(el('section.page', {}, el('div.empty', {}, el('h1', {}, name), el('p.dim', {}, about),
      el('p.dim', {}, tx`Bounce’un içinde çalışır; dosyaların bilgisayarından çıkmaz. Bir kez ${state.megabytes} MB iner, hangi diske ineceğini sen seçersin.`), button, working)));
  };
  (async () => {
    if (open.has(id)) return run();
    const state = await attempt(() => call('craft_status', { id }));
    if (!state || closed) return;
    if (state.ready) run();
    else offer(state);
  })();
  return () => { closed = true; shown = null; box.hidden = true; };
}
