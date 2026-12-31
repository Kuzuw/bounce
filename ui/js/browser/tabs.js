/** Sekmeler. Sayfaların kendisi Rust tarafında açılır; burada liste, sıra, başlık ve kayıt durur. */
import { tx } from '../words.js';
import { call, listen } from '../backend.js';
import { attempt } from '../dom.js';
import { hostOf } from './address.js';
import { away, leave, onchange as moved, ready as outsideReady } from './outside.js';
import { ready as shapeReady, shape } from './shape.js';
import { books, forget, remember, set, setting, titled, visited } from './books.js';

/** Bounce'un kendi üretim sayfaları; tek ve hep en soldaki sekme. */
export const STUDIO = 'studyo';
export const BLANK = 'bounce:yeni';
export const WELCOME = 'bounce:hosgeldin';
export const tabs = { list: [], active: STUDIO, before: null };
const closed = [];
const hears = new Set();
export const onchange = hears;
const tell = (what) => { for (const run of hears) run(what); };

let serial = 0;
export const find = (id) => tabs.list.find((tab) => tab.id === id);
export const current = () => find(tabs.active);
/** Bounce'un kendi sayfası mı (yeni sekme, geçmiş gibi), yoksa site mi? */
export const isWeb = (tab) => Boolean(tab) && !tab.url.startsWith('bounce:');
const NAMES = { yeni: tx('Yeni sekme'), gecmis: tx('Geçmiş'), indirilenler: tx('İndirilenler'), favoriler: tx('Favoriler'), ayarlar: tx('Tarayıcı ayarları'), hosgeldin: tx('Hoş geldin'), uzantilar: tx('Uzantılar') };
export const nameOf = (tab) => (isWeb(tab) ? tab.title || hostOf(tab.url) || tab.url : NAMES[tab.url.slice(7)]);

let timer;
function keep() {
  // Siteler başka tarayıcıdayken eski sekmelerin listesi olduğu gibi kalır; geri dönünce yerlerindedir.
  if (away()) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const open = tabs.list.filter((tab) => !tab.secret);
    set({ tabs: open.map(({ url, title, icon, pinned }) => ({ url, title, icon, pinned })), active: open.findIndex((tab) => tab.id === tabs.active) });
  }, 900);
}

/** Öndeki sekmeyi Rust'a bildirir. Sayfa kurulurken başka sekmeye geçildiyse sonuncusu kazanır. */
async function sync() {
  const tab = current();
  if (!isWeb(tab)) return attempt(() => call('tab_show', { id: null }));
  if (tab.born) return attempt(() => call('tab_show', { id: tab.id }));
  tab.born = true;
  tab.loading = true;
  await attempt(() => call('tab_open', { id: tab.id, url: tab.url, behind: false, secret: Boolean(tab.secret) }));
  if (!find(tab.id)) call('tab_close', { id: tab.id }).catch(() => {});
  else if (tabs.active !== tab.id) sync();
}

export function open(url = BLANK, { behind = false, secret = false, near, title = '', icon, pinned = false } = {}) {
  if (away() && (url === BLANK || isWeb({ url }))) { leave(url === BLANK ? '' : url, secret, () => open(url, { behind, secret, near, title, icon, pinned })); return null; }
  if (url === BLANK && !secret && shape('newUrl')) url = shape('newUrl');
  // Geçmiş ve ayarlar gibi sayfalar bir kez açılır, sonra ona dönülür.
  const same = url.startsWith('bounce:') && url !== BLANK && tabs.list.find((one) => one.url === url);
  if (same) { select(same.id); return same; }
  const tab = { id: `t${++serial}`, url, title, icon, secret, pinned, opener: near };
  let at = tabs.list.length;
  if (near && find(near)) {
    // Bir sayfadan açılanlar onun sağına, açılış sırasıyla dizilir.
    at = tabs.list.indexOf(find(near)) + 1;
    while (tabs.list[at]?.opener === near) at++;
  }
  tabs.list.splice(Math.max(at, pinned ? 0 : tabs.list.filter((one) => one.pinned).length), 0, tab);
  if (!behind) select(tab.id);
  else if (isWeb(tab)) {
    tab.born = tab.loading = true;
    attempt(() => call('tab_open', { id: tab.id, url, behind: true, secret }));
  }
  keep();
  tell('list');
  return tab;
}

export function select(id) {
  if (id !== STUDIO && !find(id)) return;
  if (tabs.active !== id) tabs.before = tabs.active;
  tabs.active = id;
  keep();
  tell('active');
  return sync();
}

/** Öndeki sekmede gider; stüdyodayken yeni sekme açar. */
export function go(url, id = tabs.active) {
  const tab = find(id);
  if (!tab || (away() && !isWeb(tab) && isWeb({ url }))) return open(url);
  const was = tab.born;
  Object.assign(tab, { url, failed: false });
  if (url.startsWith('bounce:')) {
    if (was) call('tab_close', { id }).catch(() => {});
    Object.assign(tab, { born: false, title: '', icon: undefined, back: false, forward: false, loading: false, sound: false });
    tell('active');
    if (id === tabs.active) sync();
  } else if (was) {
    tab.loading = true;
    attempt(() => call('tab_open', { id, url, behind: id !== tabs.active, secret: Boolean(tab.secret) }));
    tell('active');
  } else {
    Object.assign(tab, { title: '', icon: undefined });
    tell('active');
    if (id === tabs.active) sync();
  }
  keep();
  return tab;
}

export function close(id) {
  const at = tabs.list.findIndex((tab) => tab.id === id);
  if (at < 0) return;
  const [tab] = tabs.list.splice(at, 1);
  if (tab.born) call('tab_close', { id }).catch(() => {});
  if (!tab.secret && isWeb(tab)) { closed.push({ ...tab, at }); closed.splice(0, closed.length - 20); }
  if (tabs.active === id) {
    // Açan sekmeye, yoksa sağdakine, o da yoksa soldakine dönülür. Son sekme de kapanınca stüdyo kalır.
    const next = find(tab.opener) ?? tabs.list[at] ?? tabs.list[at - 1];
    select(next?.id ?? STUDIO);
  }
  keep();
  tell('list');
}
export function reopen() {
  const last = closed.pop();
  if (!last) return;
  const tab = open(last.url, { title: last.title, icon: last.icon, pinned: last.pinned });
  if (!tab) return;
  tabs.list.splice(tabs.list.indexOf(tab), 1);
  tabs.list.splice(Math.min(last.at, tabs.list.length), 0, tab);
  tell('list');
}
/** Ana sayfa; seçilmediyse yeni sekme. */
export const home = () => (away() ? open : go)(shape('homeUrl') || BLANK);
export const canReopen = () => closed.length > 0;

export function step(by) {
  const all = [STUDIO, ...tabs.list.map((tab) => tab.id)];
  select(all[(all.indexOf(tabs.active) + by + all.length) % all.length]);
}
/** Sürüklenen sekmenin yeni yeri. Sabitlenenler hep solda kalır. */
export function move(id, to) {
  const tab = find(id), from = tabs.list.indexOf(tab), pins = tabs.list.filter((one) => one.pinned).length;
  const [least, most] = tab.pinned ? [0, pins - 1] : [pins, tabs.list.length - 1];
  const at = Math.min(most, Math.max(least, to));
  if (at === from) return;
  tabs.list.splice(from, 1);
  tabs.list.splice(at, 0, tab);
  keep();
  tell('list');
}
export function pin(id, on) {
  const tab = find(id);
  tabs.list.splice(tabs.list.indexOf(tab), 1);
  tab.pinned = on;
  tabs.list.splice(tabs.list.filter((one) => one.pinned).length, 0, tab);
  keep();
  tell('list');
}

const pages = new Set();
/** Sitede yeni sayfa açılınca haber verir: (sekme). */
export const onpage = pages;
const picture = (data) => (data ? `data:image/png;base64,${data.replaceAll('-', '+').replaceAll('_', '/')}` : undefined);
listen('tab', ({ id, ...news }) => {
  const tab = find(id);
  if (!tab || !tab.born) return;
  if (news.close) return close(id);
  if ('icon' in news) news.icon = picture(news.icon);
  if ('url' in news && !news.url) delete news.url;
  // Sayfanın kendi boş sayfaları adres çubuğuna yansımaz.
  if (news.url === 'about:blank') delete news.url;
  if (news.url && news.url !== tab.url) { news.icon ??= hostOf(news.url) === hostOf(tab.url) ? tab.icon : undefined; tab.noted = null; }
  Object.assign(tab, news);
  if (news.loading === false && !news.failed) {
    for (const run of pages) run(tab);
    if (!tab.secret && tab.noted !== tab.url) { tab.noted = tab.url; visited(tab.url, tab.title, tab.icon); }
  }
  if (news.title && !tab.secret) titled(tab.url, news.title);
  if (news.icon && !tab.secret) remember(tab.url, news.icon);
  if (news.url || news.title || news.icon) keep();
  tell('tab');
});
listen('tab-new', ({ url, opener, behind }) => open(url, { near: opener, behind, secret: find(opener)?.secret }));

/** Kayıttaki sekmeleri listeye koyar; sayfaları ancak tıklanınca yüklenir. */
const put = (saved) => { for (const { url, title, icon, pinned } of saved) if (typeof url === 'string') tabs.list.push({ id: `t${++serial}`, url, title, icon, pinned }); };
/** Siteler kendi tarayıcımızda açıldığı için geri getirilmeyen sekmeler var mı? Eskiye dönülünce gelirler. */
let parked = false;
moved.add(() => {
  if (away() || !parked) return;
  parked = false;
  if (setting('restore', true)) put(setting('tabs', []));
  tell('list');
});
/** Açılış: istenirse son sekmeler geri gelir ama sayfaları ancak tıklanınca yüklenir. */
export async function start() {
  await Promise.all([books.ready, shapeReady, outsideReady]);
  const clean = setting('amnesia', false);
  // Silme bitmeden sekme açılmaz: yoksa ilk sayfa eski çerezlerle gider.
  if (clean) { forget(); await Promise.all(['cookies', 'cache', 'history'].map((what) => call('browser_forget', { what }).catch(() => {}))); }
  // Siteler kendi tarayıcımızda: burada stüdyo kalır.
  if (away()) { parked = true; if (books.first) open(WELCOME); else await select(STUDIO); return tell('list'); }
  const saved = setting('tabs', []), last = setting('active', -1);
  const back = setting('restore', true) && !clean ? saved : saved.filter((tab) => tab.pinned);
  put(back);
  const to = back === saved ? tabs.list[last] : null;
  if (to) await select(to.id);
  else if (saved.length && back === saved) await select(STUDIO);
  else open(books.first ? WELCOME : BLANK);
  if (!books.first) for (const url of setting('startPages', [])) if (!tabs.list.some((tab) => tab.url === url)) open(url, { behind: tabs.list.some((tab) => isWeb(tab)) });
  tell('list');
}
