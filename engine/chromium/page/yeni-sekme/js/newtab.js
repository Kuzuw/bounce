/** Yeni sekme: saat, karşılama, arama kutusu, kutucuklar ve yanda Özelleştir paneli. Biçimi ve görünümü ui/ ile ortaktır. */
import { attempt, el, icon, menu, toast } from './dom.js';
import { asAddress, hostOf, KEYS, match, resolve, short, teach } from './browser/address.js';
import { lift } from './browser/plate.js';
import { onchange as shaped, shape } from './browser/shape.js';
import { call } from './backend.js';
import { studio } from './frame.js';
import { panel } from './panel.js';
import * as skin from './skin.js';
import { lang, locale, t } from './words.js';

const box = document.getElementById('own'), bar = document.getElementById('favbar');
const web = /^https?:/i;
document.documentElement.lang = lang;
document.title = t('Yeni sekme');

// --- Kutucuklar: yer imleri çubuğunun kendisi ---
const STARTERS = [['SoundCloud', 'https://soundcloud.com/discover'], ['YouTube', 'https://www.youtube.com/'], ['Spotify', 'https://open.spotify.com/'], ['Pinterest', 'https://www.pinterest.com/'], ['Twitter', 'https://x.com/home']];
let shelf = '1', tiles = [], kept = {};
const setting = (name, usual) => kept[name] ?? usual;
export function setKept(values) { kept = { ...kept, ...values }; teachWords(); return call('data_save', { name: 'browser', value: kept }); }
const teachWords = () => teach({}, { ...(lang === 'tr' ? {} : { w: ['Wikipedia', 'https://en.wikipedia.org/w/index.php?search='] }), ...setting('words', {}) });

async function readTiles() {
  if (setting('tilesFrom', 'favori') === 'sik') { tiles = (await chrome.topSites.get()).map(({ title, url }) => ({ title: title || hostOf(url), url })); return; }
  const [root] = await chrome.bookmarks.getTree();
  shelf = (root.children.find((one) => one.folderType === 'bookmarks-bar') ?? root.children[0]).id;
  tiles = (await chrome.bookmarks.getChildren(shelf)).filter((one) => one.type !== 'separator');
  if (!tiles.length && !setting('seeded', false)) {
    for (const [title, url] of STARTERS) await chrome.bookmarks.create({ parentId: shelf, title, url });
    tiles = await chrome.bookmarks.getChildren(shelf);
  }
  if (!setting('seeded', false)) setKept({ seeded: true });
}

/** Simgesi hiç bilinmeyen sitede tarayıcı aynı küreyi verir; onun yerine sitenin baş harfi yazılır. */
const faces = new Map();
const picture = async (url) => { const answer = await fetch(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=64`); return answer.blob(); };
const print = async (blob) => new Uint8Array(await crypto.subtle.digest('SHA-1', await blob.arrayBuffer())).join();
let globe;
async function iconOf(url) {
  if (faces.has(url)) return faces.get(url);
  globe ??= picture('https://bounce.invalid/').then(print).catch(() => '');
  const found = await picture(url).catch(() => null), src = found && (await print(found)) !== (await globe) ? URL.createObjectURL(found) : '';
  faces.set(url, src);
  return src;
}
function face(one) {
  const node = el('span.face', {}, one.children || !one.url ? icon('folder') : el('b', {}, (one.title || hostOf(one.url) || '?')[0].toLocaleUpperCase(locale)));
  if (one.url) iconOf(one.url).then((src) => { if (src) { node.replaceChildren(el('img', { src, alt: '' })); lift(node); } });
  return node;
}

const go = (url) => (web.test(url) ? location.assign(url) : chrome.tabs.update({ url }));
const behind = (url) => chrome.tabs.create({ url, active: false });
async function inside(place, folder) {
  const all = (await chrome.bookmarks.getChildren(folder.id)).filter((one) => one.url).slice(0, 40);
  menu(place, all.length ? all.map((one) => [one.title || hostOf(one.url), () => go(one.url)]) : [[t('Klasör boş'), () => {}]]);
}
let held = null;
function tile(one, i) {
  const mine = setting('tilesFrom', 'favori') === 'favori', name = one.title || hostOf(one.url ?? '');
  const props = {
    title: one.url ?? name,
    oncontextmenu(event) {
      event.preventDefault();
      menu(event, [one.url && [t('Yeni sekmede aç'), () => behind(one.url)], mine && [t('Düzenle'), () => edit(one)], mine && i > 0 && [t('Öne al'), () => chrome.bookmarks.move(one.id, { parentId: shelf, index: i - 1 })], null,
        [t('Kaldır'), () => (mine ? (one.url ? chrome.bookmarks.remove(one.id) : chrome.bookmarks.removeTree(one.id)) : chrome.history.deleteUrl({ url: one.url }).then(refresh))]]);
    },
    ...(mine && {
      ondragstart(event) { held = one; event.dataTransfer.effectAllowed = 'move'; },
      ondragend() { held = null; document.querySelectorAll('.drop').forEach((other) => other.classList.remove('drop')); },
      ondragover(event) { if (held && held !== one) { event.preventDefault(); this.classList.add('drop'); } },
      ondragleave() { this.classList.remove('drop'); },
      // Sağa taşınan yer imi önce yerinden çıkar; Chromium sırayı ondan önceki hâle göre sayar.
      ondrop(event) { event.preventDefault(); if (held) chrome.bookmarks.move(held.id, { parentId: shelf, index: tiles.indexOf(held) < i ? i + 1 : i }); },
    }),
  };
  if (!one.url) return el('button.favourite', { ...props, draggable: mine, onclick() { inside(this, one); } }, face(one), el('span', {}, name));
  return el('a.favourite', { ...props, href: one.url, onclick(event) { if (web.test(one.url)) return; event.preventDefault(); go(one.url); } }, face(one), el('span', {}, name));
}

/** Favori ekleme ve düzenleme penceresi. */
function edit(one) {
  const folder = one && !one.url;
  const title = el('input', { value: one?.title ?? '', placeholder: t('Ad'), ariaLabel: t('Ad'), maxLength: 60 }), url = el('input', { value: one?.url ?? '', placeholder: t('ornek.com'), ariaLabel: t('Adres'), required: !folder });
  const dialog = el('dialog.small-dialog', { onclose() { dialog.remove(); } }, el('form', { method: 'dialog', onsubmit(event) {
    const address = folder ? null : web.test(url.value) || !/^[a-z-]+:/i.test(url.value) ? asAddress(url.value) : url.value;
    if (!folder && !address) { event.preventDefault(); return toast(t('Bu bir adrese benzemiyor'), { error: true }); }
    const values = { title: title.value.trim() || (folder ? one.title : hostOf(address)), ...(address && { url: address }) };
    attempt(() => (one ? chrome.bookmarks.update(one.id, values) : chrome.bookmarks.create({ parentId: shelf, ...values })));
  } }, el('h2', {}, folder ? t('Klasörü düzenle') : one ? t('Favoriyi düzenle') : t('Favori ekle')), !folder && el('label.field', {}, t('Adres'), url), el('label.field', {}, t('Ad'), title), el('div.row', {}, el('span.grow'), el('button', { type: 'button', onclick: () => dialog.close() }, t('Vazgeç')), el('button.main', {}, one ? t('Kaydet') : t('Ekle')))));
  document.body.append(dialog);
  dialog.showModal();
}

// --- Arama kutusu ---
let places;
/** Favoriler ve son geçmiş; hepsi bu bilgisayardan okunur, yazdıkların hiçbir yere gitmez. */
const readPlaces = () => (places ??= Promise.all([chrome.history.search({ text: '', startTime: 0, maxResults: 3000 }), chrome.bookmarks.search({})]).then(([history, books]) => {
  const all = new Map(history.map(({ url, title, visitCount, lastVisitTime }) => [url, { url, title, visits: visitCount, at: lastVisitTime }]));
  for (const { url, title } of books) if (url) all.set(url, { visits: 1, at: 0, ...all.get(url), url, title, favourite: true });
  return [...all.values()];
}).catch(() => []));
function rowsFor(text, known) {
  const typed = text.trim();
  if (!typed) return [];
  const { url, name, words } = resolve(typed), place = Object.values(KEYS).some(([title]) => title === name) && words !== typed;
  const first = place ? { icon: 'search', text: words, note: name, go: () => go(url) } : name ? { icon: 'search', text: typed, note: t('Ara'), go: () => chrome.search.query({ text: typed, disposition: 'CURRENT_TAB' }) } : { icon: 'site', text: typed, note: t('Aç'), go: () => go(url) };
  return [first, ...match(typed, known, 6).filter((one) => one.url !== url).map((one) => ({ url: one.url, text: one.title || short(one.url).join(''), note: hostOf(one.url), go: () => go(one.url) }))];
}
function search() {
  const input = el('input', { type: 'text', spellcheck: false, autocomplete: 'off', ariaLabel: t('Ara ya da adres yaz'), placeholder: t('Ara ya da adres yaz'), role: 'combobox', ariaExpanded: 'false' });
  const list = el('div.answers', { role: 'listbox', hidden: true });
  let rows = [], at = 0;
  const paint = () => {
    list.hidden = !rows.length;
    input.ariaExpanded = String(!list.hidden);
    list.replaceChildren(...rows.map((row, i) => {
      const mark = row.icon ? icon(row.icon) : icon('site'), node = el('button.answer', { role: 'option', ariaSelected: String(i === at), onmousedown: (event) => event.preventDefault(), onclick: () => row.go() }, mark, el('span.text', {}, row.text), el('span.dim', {}, row.note));
      if (row.url) iconOf(row.url).then((src) => { if (src) mark.replaceWith(el('img', { src, alt: '' })); });
      return node;
    }));
  };
  input.oninput = input.onfocus = async () => {
    const text = input.value;
    at = 0;
    rows = rowsFor(text, []);
    paint();
    if (!rows.length) return;
    const known = await readPlaces();
    if (input.value !== text || at > 0 || !input.isConnected) return;
    rows = rowsFor(text, known);
    paint();
  };
  input.onblur = () => { rows = []; paint(); };
  input.onkeydown = (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') { const [first] = rowsFor(input.value, []); if (first) { event.preventDefault(); (rows[at] ?? first).go(); } return; }
    if (event.key === 'Escape') { input.value = ''; rows = []; return paint(); }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || !rows.length) return;
    event.preventDefault();
    at = (at + step + rows.length) % rows.length;
    paint();
  };
  return { input, node: el('div.ask', {}, icon('search'), input, list) };
}
/** Sayfaya tıklayıp yazmaya başlayınca harf kutuya düşer. */
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey && event.shiftKey && event.key === 'F9') { skin.rescue(); return toast(t('Görünüm ilk hâline döndü')); }
  if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest?.('input, textarea, select, dialog, .menu, .tailor')) box.querySelector('.ask input')?.focus();
});

// --- Sayfa ---
/** Saat dakikada bir değişir; ikisi bir arada boşuna uyanmasın diye sonraki dakikaya kurulur. */
function clock() {
  const time = el('time'), day = el('span'), node = el('div.clock', {}, time, shape('clock') === 'tarih' && day);
  let timer;
  const tick = () => { const now = new Date(); time.textContent = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }); day.textContent = now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }); timer = setTimeout(tick, 60_050 - (now % 60_000)); };
  tick();
  return { node, stop: () => clearTimeout(timer) };
}
const stage = el('div.stage'), fresh = el('div.fresh', {}, stage);
let stop = () => {}, tailoring = null, installed = false;
/** Stüdyo kuruluysa sol altta durur. Programı tarayıcı bulur ve açar, sayfa yalnızca "aç" diyebilir. */
const door = () => installed && el('button.tailor-open.to-studio', { async onclick() { if (await studio(true)) return; toast(t('Stüdyo açılamadı'), { error: true }); installed = await studio(); paint(); } }, icon('library'), t('Stüdyo'));
function paint() {
  const typed = stage.querySelector('.ask input')?.value ?? '', watch = shape('clock') !== 'yok' ? clock() : null, back = shape('backdrop'), ask = shape('ask') ? search() : null;
  stop();
  stop = () => watch?.stop();
  const most = shape('tileCount'), shown = tiles.slice(0, most), mine = setting('tilesFrom', 'favori') === 'favori';
  const add = mine && el('button.favourite.add', { title: t('Favori ekle'), onclick: () => edit() }, el('span.face', {}, icon('add')), el('span', {}, t('Ekle')));
  const grid = shape('tiles') && el('div.favourites', {}, shown.map(tile), add);
  if (grid) grid.style.setProperty('--cols', Math.max(1, Math.min(shape('tileCols'), shown.length || 1)));
  if (ask) ask.input.value = typed;
  stage.classList.toggle('pictured', Boolean(back));
  stage.style.backgroundImage = back ? `url("${back}")` : '';
  stage.style.zoom = skin.now('zoom');
  stage.replaceChildren(el('section.blank', {}, el('div.middle', {}, watch?.node, shape('hello') && el('p.hello', {}, shape('hello')), ask?.node, grid)), tailoring ? '' : el('button.tailor-open', { onclick: tailor }, icon('brush'), t('Özelleştir')), door() || '');
  bar.hidden = shape('favbar') !== 'yeni' || !tiles.length;
  bar.ariaLabel = t('Favoriler çubuğu');
  if (!bar.hidden) bar.replaceChildren(...tiles.map((one) => el('button', { title: one.url ?? one.title, onclick() { if (one.url) go(one.url); else inside(this, one); } }, face(one), shape('favbarNames') && el('span', {}, one.title || hostOf(one.url ?? '')))));
}
function tailor() {
  tailoring = panel({ setting, setKept: async (values) => { await setKept(values); await refresh(); } }, () => { tailoring.remove(); tailoring = null; if (location.hash) history.replaceState(null, '', location.pathname); paint(); });
  fresh.append(tailoring);
  paint();
}
async function refresh() { await readTiles().catch(console.warn); paint(); }

skin.start().then(async () => {
  const wanted = location.hash === '#ozellestir', instead = shape('newUrl');
  // Yeni sekmeye başka adres seçildiyse oraya gidilir; panel bounce://newtab/#ozellestir ile açılır.
  if (instead && !wanted) return location.replace(instead);
  kept = (await call('data_load', { name: 'browser' })) ?? {};
  teachWords();
  installed = await studio();
  box.replaceChildren(fresh);
  await refresh();
  if (wanted) tailor();
  shaped.add(paint);
  for (const event of ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered']) chrome.bookmarks[event].addListener(refresh);
  // Başka bir sekmede değişen görünüm, bu sekmeye dönünce buraya da gelir.
  let stale = false;
  chrome.storage.onChanged.addListener(() => { stale ||= document.hidden; });
  document.addEventListener('visibilitychange', () => { if (stale && !document.hidden) location.reload(); });
});
