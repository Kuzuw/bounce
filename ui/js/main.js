import { tx, lang, mac, DAW } from './words.js';
import { stopAll } from './audio.js';
import { call, listen } from './backend.js';
import * as diary from './diary.js';
import { attempt, baseName, clearToast, el, icon, iconButton, toast } from './dom.js';
import * as library from './library.js';
import * as player from './player.js';
import * as theme from './theme.js';
import * as update from './update.js';
import { hostOf } from './browser/address.js';
import * as bar from './browser/bar.js';
import { set, setting } from './browser/books.js';
import * as files from './browser/downloads.js';
import { away } from './browser/outside.js';
import * as pages from './browser/pages.js';
import * as pop from './browser/pop.js';
import * as shape from './browser/shape.js';
import * as strip from './browser/strip.js';
import * as web from './browser/tabs.js';

const view = document.getElementById('view');
const rail = document.getElementById('rail');
const menuBox = document.getElementById('tabs');
let leave = () => {}, page = null, turn = 0;
/** Stüdyo öndeyken true; değilken bir site ya da tarayıcının kendi sayfası görünür. */
const inStudio = () => web.tabs.active === web.STUDIO;
/** Sekmeye geri dönünce son açılan şarkı ya da sürümler yerinde dursun. */
const kept = {};

const crafts = async () => { const craft = await import('./craft.js'); craft.wire(navigate, visit); return craft; };
/** Sayfalar ilk açıldıklarında yüklenir; Bounce açılırken yalnızca kütüphane okunur. */
const PAGES = {
  library: [tx('Kütüphane'), () => library.show(view)],
  ideas: [tx('Fikirler'), async () => { const { ideas: wanted } = kept; delete kept.ideas; const ideas = await import('./ideas.js'); return () => ideas.show(view, navigate, wanted); }],
  shorts: ['Shorts', async () => { const shorts = await import('./shorts.js'); return () => shorts.show(view, kept.shorts, navigate); }],
  beat: ['Beat', async () => { const { beat: wanted } = kept; delete kept.beat; const beat = await import('./beat.js'); return () => beat.show(view, visit, wanted, navigate); }],
  visual: ['Visualizer', async () => { const visual = await import('./visual.js'); return () => visual.show(view, navigate); }],
  cover: [tx('Kapak'), async () => { const { cover: picked } = kept; delete kept.cover; const cover = await import('./cover.js'); return () => cover.show(view, picked, mac ? null : async (file) => (await crafts()).send('photocraft', [file])); }],
  montage: [tx('Montaj'), async () => { const montage = await import('./montage.js'); return () => montage.show(view); }],
  photocraft: [tx('Fotoğraf'), async () => { const craft = await crafts(); return () => craft.show(view, 'photocraft'); }],
  lightcraft: [tx('Renk'), async () => { const craft = await crafts(); return () => craft.show(view, 'lightcraft'); }],
  effectcraft: [tx('Efekt'), async () => { const craft = await crafts(); return () => craft.show(view, 'effectcraft'); }],
  lynx: [DAW, async () => { const lynx = await import('./lynx.js'); return () => lynx.show(view); }],
  download: [tx('İndirici'), async () => { const { download: wanted } = kept; delete kept.download; const download = await import('./download.js'); return () => download.show(view, wanted); }],
  tools: [tx('Araçlar'), async () => { const tools = await import('./tools.js'); return () => tools.show(view); }],
  stream: ['SoundCloud Pro', async () => { const stream = await import('./stream.js'); return () => stream.show(view, navigate, visit, () => { theme.reveal('stream'); drawTabs(); }); }],
};
// Montaj masasının motoru yalnızca Windows'ta çalışıyor, öbür üçü de şimdilik orada iniyor.
if (mac) for (const id of ['montage', 'photocraft', 'lightcraft', 'effectcraft', 'lynx']) delete PAGES[id];
/** Kendi başına açılmayan sayfalar: bir şarkıyla gelir, iş bitene kadar menüde kütüphanenin altında durur. */
const WORK = {
  editor: [(track) => baseName(track.name), async () => {
    const track = kept.editor, editor = await import('./editor.js');
    return () => editor.show(view, library.find(track.path) ?? track);
  }],
  compare: [(tracks) => tx`${tracks.length} sürüm`, async () => { const compare = await import('./compare.js'); return () => compare.show(view, kept.compare); }],
};

const arranged = () => { const { order, hidden } = theme.arrange(Object.keys(PAGES)); return [order.filter((id) => !hidden.includes(id)), order.filter((id) => hidden.includes(id))]; };
/** Menüde kapatılmış bölümler; dar menüde başlık olmadığı için hepsi açık durur. */
const shut = new Set(JSON.parse(localStorage.getItem('kapali-bolumler') ?? '[]'));
function groupName(id, name) {
  return el('button.group-name', { ariaExpanded: String(!shut.has(id)), onclick() { if (!shut.delete(id)) shut.add(id); localStorage.setItem('kapali-bolumler', JSON.stringify([...shut])); drawTabs(); menuBox.querySelector(`[data-group="${id}"] .group-name`)?.focus({ focusVisible: false }); } }, el('span', {}, name), icon('down'));
}

const tab = (name, picture, current, onclick, props = {}) => el('button', { onclick, title: name, 'aria-current': current ? 'page' : null, ...props }, icon(picture), el('span', {}, name));
/** Açık şarkı ya da karşılaştırma; çarpısı onu bırakır. */
function workTab(id) {
  const name = WORK[id][0](kept[id]);
  return el('div.site-tab.live.work', {}, tab(name, id, page === id, () => navigate(id)),
    iconButton('close', `${name}: kapat`, () => { delete kept[id]; if (page === id) navigate('library'); else drawTabs(); }));
}
function drawTabs() {
  const [visible, rest] = arranged();
  const pageTab = (id) => tab(PAGES[id][0], id, page === id, () => navigate(id));
  const wide = localStorage.getItem('daha') === '1' || rest.includes(page);
  const works = Object.keys(WORK).filter((id) => kept[id]).map(workTab);
  const more = el('button.more-pages', { title: tx('Daha fazla'), ariaExpanded: String(wide), onclick() { localStorage.setItem('daha', wide ? '0' : '1'); if (wide && rest.includes(page)) navigate('library'); else drawTabs(); } }, icon(wide ? 'up' : 'down'), el('span', {}, wide ? tx('Daha az') : tx('Daha fazla')));
  const groups = theme.grouped(visible).map(([id, name, pages]) => el(`div.tab-group${shut.has(id) ? '.shut' : ''}`, { role: 'group', ariaLabel: name, 'data-group': id }, groupName(id, name), pages.flatMap((one) => (one === 'library' ? [pageTab(one), ...works] : [pageTab(one)]))));
  const top = menuBox.scrollTop;
  menuBox.replaceChildren(...[
    !visible.includes('library') && works.length > 0 && el('div.tab-group', { role: 'group', ariaLabel: tx('Açık şarkılar') }, works), ...groups,
    rest.length > 0 && el('div.tab-group', { role: 'group', ariaLabel: tx('Daha fazla') }, wide && rest.map(pageTab), more)].filter(Boolean));
  menuBox.scrollTop = top;
  document.getElementById('rail-end').replaceChildren(tab(tx('Ayarlar'), 'settings', page === 'gorunum', () => navigate('gorunum'), { id: 'look' }), iconButton('flag', tx('Sorun bildir'), () => diary.openReport()));
}

// --- Stüdyonun sol menüsü: dar ya da geniş ---
const narrow = matchMedia('(max-width: 900px)');
function foldRail() {
  rail.classList.toggle('folded', narrow.matches || localStorage.getItem('menu') === 'dar');
}
document.getElementById('fold').onclick = () => {
  if (narrow.matches) return;
  localStorage.setItem('menu', rail.classList.contains('folded') ? 'genis' : 'dar');
  foldRail();
};
narrow.onchange = foldRail;

// --- Site öndeyken: görünüm paneli ve yükleme yardımcısı sitenin yanında durur ---
const helperButton = el('button', { hidden: true, onclick: () => (helperButton.ariaPressed === 'true' ? closePanel?.() : openHelper()) }, tx('Yükleme yardımcısı'));
let closePanel = null, parcel = null;
const panelShut = () => { closePanel = null; helperButton.ariaPressed = 'false'; };
async function openSkin() {
  const tab = web.current();
  closePanel?.();
  if (web.isWeb(tab)) closePanel = await (await import('./skins.js')).openPanel({ title: hostOf(tab.url), url: tab.url }, panelShut);
}
/** Siteye elle yüklenecek dosyanın adı, yazıları ve yeri sitenin yanında durur. */
async function openHelper() {
  closePanel?.();
  if (!parcel) return;
  helperButton.ariaPressed = 'true';
  closePanel = (await import('./helper.js')).openHelper(parcel, panelShut);
}
/** Siteyi yeni sekmede açar. `package_`: yanında yükleme yardımcısı açılır. */
async function visit(title, url, package_) {
  if (away()) {
    web.open(url, { title });
    if (!package_) return;
    // Site başka pencerede: yardımcı stüdyonun yanında durur.
    closePanel?.();
    parcel = null;
    closePanel = (await import('./helper.js')).openHelper(package_, panelShut);
    return;
  }
  const known = !package_ && web.tabs.list.find((tab) => web.isWeb(tab) && hostOf(tab.url) === hostOf(url));
  const tab = known || web.open(url, { title });
  if (known) web.select(known.id);
  if (!package_) return;
  parcel = { ...package_, tab: tab.id };
  arrangeFront('active');
  openHelper();
}
/** Bir sayfayı stüdyoda açar; nereden çağrılırsa çağrılsın stüdyo öne gelir. */
function studio(to, subject) {
  if (!inStudio()) web.select(web.STUDIO);
  navigate(to, subject);
}

/** Öndeki sekme değişince sayfanın kendisi de değişir. */
const favbar = document.getElementById('favbar'), sideTabs = document.getElementById('side-tabs'), strips = [document.getElementById('strip'), bar.bar, favbar, sideTabs];
function arrangeFront(what) {
  if (what === 'tab' && inStudio()) return;
  const tab = web.current(), front = inStudio() ? 'studio' : web.isWeb(tab) ? 'web' : 'own';
  if (what !== 'tab') {
    if (closePanel && (front !== 'web' || arrangeFront.last !== tab?.id)) closePanel();
    arrangeFront.last = tab?.id;
    if (parcel && !web.find(parcel.tab)) parcel = null;
    helperButton.hidden = !parcel || parcel.tab !== tab?.id;
    clearToast();
  }
  document.body.dataset.front = front;
  bar.bar.hidden = front === 'studio';
  frame();
  // Stüdyo ilk açılışta değil, ilk gelişte kurulur; tarayıcı onu beklemeden açılır.
  if (front === 'studio' && page === null) navigate(arranged()[0][0]);
  if (front === 'studio' && !setting('studio', false)) set({ studio: true });
}
let framed = '';
const frame = () => {
  if (bar.bar.hidden) return;
  const top = (favbar.hidden ? bar.bar : favbar).getBoundingClientRect().bottom, left = sideTabs.hidden ? 0 : sideTabs.offsetWidth;
  if (framed === `${top} ${left}`) return;
  framed = `${top} ${left}`;
  call('tab_frame', { top, left }).catch(() => {});
};
strips.forEach((one) => new ResizeObserver(frame).observe(one));

/** Sitede sessizce çalan şarkıyla stüdyonunki üst üste binmesin. */
let loudBefore = false;
function hush() {
  const loud = web.tabs.list.some((tab) => tab.sound && !tab.mute);
  if (loud && !loudBefore) stopAll();
  loudBefore = loud;
}

function navigate(to, subject) {
  if (!inStudio()) { web.select(web.STUDIO); }
  if (WORK[to] && subject === undefined && !kept[to]) to = 'library';
  const same = page === to && subject === undefined;
  if (subject !== undefined) kept[to] = subject;
  if (same) return drawTabs();
  diary.note(`sayfa ${to}`);
  leave();
  leave = () => {};
  turn++;
  clearToast();
  page = to;
  drawTabs();
  if (to === 'gorunum') return theme.show(view, PAGES, drawTabs, subject ?? 'gorunum');
  // Sayfa yüklenirken başka sayfaya geçildiyse açılmaz.
  const ready = (PAGES[to] ?? WORK[to])[1]();
  if (!(ready instanceof Promise)) { leave = ready ?? leave; return; }
  const mine = ++turn;
  view.replaceChildren();
  attempt(async () => { const run = await ready; if (mine === turn) leave = run() ?? leave; });
}

const SHORTCUTS = {
  new: () => web.open(), close: () => (inStudio() ? null : web.close(web.tabs.active)), reopen: web.reopen, secret: () => web.open(web.BLANK, { secret: true }),
  next: () => web.step(1), previous: () => web.step(-1), address: () => (inStudio() ? web.open() : bar.focus()), favourite: bar.toggleStar, downloads: () => (inStudio() ? web.open('bounce:indirilenler') : bar.showDownloads()),
  history: () => web.open('bounce:gecmis'), full: () => call('tab_full', {}), studio: () => web.select(inStudio() ? web.tabs.before ?? web.tabs.list[0]?.id ?? web.STUDIO : web.STUDIO),
};
function shortcut(name) {
  const number = /^tab(\d)$/.exec(name)?.[1];
  // 9 her tarayıcıda son sekmedir.
  if (number) { const { list } = web.tabs, tab = number === '9' ? list.at(-1) : list[number - 1]; if (tab) web.select(tab.id); return; }
  pop.hide();
  SHORTCUTS[name]?.();
}
listen('tab-key', shortcut);
/** Google, gömülü tarayıcı motorunda bazı hesapların girişini kabul etmiyor. Atlatılmaz; öbür yol söylenir. */
web.onpage.add((tab) => {
  if (/^https:\/\/accounts\.google\.com\/.*(signin\/rejected|disallowed_useragent)/.test(tab.url)) toast(tx('Google bu girişi Bounce’ta kabul etmedi'), { error: true, action: tx('Öbür tarayıcında aç'), run: () => attempt(() => call('tab_outside', { url: 'https://accounts.google.com/' })) });
});
listen('open-link', (url) => web.open(url));
/** Yeni tarayıcıdan "Stüdyoya gönder" ile gelenler. Hiçbiri sorulmadan bir yere konmaz. */
function receive(things) {
  const songs = things.filter((one) => one.kind === 'song').map(files.arrived), picture = things.findLast((one) => one.kind === 'picture'), links = things.filter((one) => one.kind === 'link').map((one) => one.place);
  if (songs.length) return toast(songs.length === 1 ? tx`${files.fileName(songs[0])} geldi` : tx`${songs.length} şarkı geldi`, { action: tx('Kütüphaneye al'), run: async () => { for (const one of songs) await files.keepSong(one); studio('library'); } });
  if (picture) return toast(tx('Görsel geldi'), { action: tx('Kapak yap'), run: () => attempt(async () => { const name = picture.place.split('\\').pop(); studio('cover', new File([await call('file_read', { path: picture.place })], name)); }) });
  if (links.length) toast(links.length === 1 ? tx`${hostOf(links[0])} bağlantısı geldi` : tx`${links.length} bağlantı geldi`, { action: tx('İndir'), run: () => studio('download', links.join(' ')) });
}
listen('things', receive);
// Arayüz öndeyken aynı kısayollar buradan yürür; WebView'in kendi yenileme ve arama kısayolları burada anlamsız.
document.addEventListener('keydown', (event) => {
  const { key, shiftKey: shift, altKey: alt } = event, letter = key.toLowerCase(), ctrl = event.ctrlKey || (mac && event.metaKey);
  if (key === 'F9' && ctrl && shift) { event.preventDefault(); theme.rescue(); if (page === 'gorunum') navigate('gorunum', 'gorunum'); }
  if (document.querySelector('dialog[open]')) return;
  const name = ctrl && alt ? null : ctrl && key === 'Tab' ? (shift ? 'previous' : 'next') : ctrl && !shift && /^[1-9]$/.test(key) ? `tab${key}`
    : ctrl && shift ? { t: 'reopen', n: 'secret', b: 'studio' }[letter] : ctrl ? { t: 'new', w: 'close', l: 'address', d: 'favourite', j: 'downloads', h: 'history', pagedown: 'next', pageup: 'previous', f4: 'close' }[letter]
      : alt && letter === 'd' ? 'address' : key === 'F6' ? 'address' : key === 'F11' ? 'full' : null;
  // Stüdyodaki editörlerin kendi Ctrl kısayolları kalsın; yalnızca sekme işleri geçer.
  if (name && (!inStudio() || ['new', 'reopen', 'secret', 'next', 'previous', 'studio', 'full', 'history'].includes(name) || name.startsWith('tab'))) { event.preventDefault(); event.stopPropagation(); return shortcut(name); }
  if (key === 'F5' || (ctrl && letter === 'r')) { event.preventDefault(); if (web.isWeb(web.current())) call('tab_act', { id: web.tabs.active, action: shift ? 'fresh' : 'reload' }).catch(() => {}); }
  if (ctrl && ['p', 'g'].includes(letter)) event.preventDefault();
}, true);
document.addEventListener('contextmenu', (event) => {
  if (!event.target.closest('input, textarea, [contenteditable], .lyrics')) event.preventDefault();
});

// Pinterest gibi bir yerden kopyalanan görsel, hangi sayfada olursan ol kapağa dönüşebilir.
document.addEventListener('paste', (event) => {
  if (page === 'cover' || event.target.closest?.('input, textarea, [contenteditable]')) return;
  const image = [...event.clipboardData.items].find((item) => item.type.startsWith('image/'))?.getAsFile();
  if (image) toast(tx('Panodaki görseli aldım'), { action: tx('Kapak yap'), run: () => studio('cover', image) });
});

foldRail();
library.setup(studio);
player.onchange.add(() => theme.sing(player.chosen()));
// Bounce arkadayken basılan kısayol: defter açılır, kayıt başlar; yeniden basınca biter.
listen('idea-now', async () => { if (!(await import('./ideas.js')).finishTake()) studio('ideas', 'kayit'); });
// Boşluk, hiçbir şey seçili değilken alttaki şarkıyı çalar.
document.addEventListener('keydown', (event) => {
  if (event.key !== ' ' || !inStudio() || !['library', 'ideas', 'stream', 'tools'].includes(page) || !player.chosen() || document.querySelector('dialog[open]') || event.target.closest?.('button, input, textarea, select, summary, canvas, [contenteditable]')) return;
  event.preventDefault();
  player.toggle();
});
diary.start(() => library.all().map((track) => track.name));
/** SoundCloud'u 1.2'den önce bağlamış olanın menüsünden o sayfa kaybolmasın; bir kez bakılır. */
async function keepStream() {
  if (localStorage.getItem('sc-bakildi')) return;
  const me = await call('sc_me').catch(() => null);
  if (!me) return;
  localStorage.setItem('sc-bakildi', '1');
  if (me.connected) { theme.reveal('stream'); drawTabs(); }
}
call('language_set', { language: lang }).catch(() => {});
theme.start().then(async () => {
  await shape.ready;
  shape.wear();
  foldRail();
  drawTabs();
  bar.place(helperButton);
  const jobs = { studio, skin: openSkin, grab: async (url, kind) => (kind ? (await import('./grab.js')).quick(url, kind, studio) : studio('download', url)), tailor: pages.tailor };
  bar.start(jobs);
  strip.start();
  pages.start(jobs);
  web.onchange.add(arrangeFront);
  web.onchange.add(hush);
  await web.start();
  arrangeFront('active');
  library.read();
  update.start();
  keepStream();
  for (const url of await call('links_waiting').catch(() => null) ?? []) web.open(url);
  receive(await call('things_waiting').catch(() => null) ?? []);
});
