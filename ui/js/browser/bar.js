/** Sekmenin üstündeki çubuk: geri, ileri, yenile, adres, favori, indirilenler ve menü. */
import { tx } from '../words.js';
import { call, listen } from '../backend.js';
import { attempt, el, icon, iconButton, toast } from '../dom.js';
import * as library from '../library.js';
import { asAddress, builtIn, complete, hostOf, match, resolve, short } from './address.js';
import { addFavourite, books, dropFavourite, favourite, onchange as bookish, setting } from './books.js';
import * as files from './downloads.js';
import { known as grabbable } from '../grab.js';
import { lift } from './plate.js';
import * as pop from './pop.js';
import { change, onchange as shaped, shape } from './shape.js';
import * as tabs from './tabs.js';

export const bar = document.getElementById('tools');
/** Ana dosyanın verdiği işler: { studio(sayfa, şarkı), skin(), helper() } */
let jobs = {};

const button = (name, title, onclick, id) => { const made = iconButton(name, title, onclick); if (id) made.id = id; return made; };
const act = (action) => attempt(() => call('tab_act', { id: tabs.tabs.active, action }));
const back = button('back', tx('Geri (Alt + ←)'), () => act('back'));
const forward = button('forward', tx('İleri (Alt + →)'), () => act('forward'));
const reload = button('reload', 'Yenile (Ctrl + R)', (event) => { if (!tabs.isWeb(tabs.current())) return; act(tabs.current().loading ? 'stop' : event.shiftKey ? 'fresh' : 'reload'); });
const home = button('home', tx('Ana sayfa'), () => tabs.home());
const star = button('star', 'Favorilere ekle (Ctrl + D)', () => toggleStar());
const seal = el('span.seal', { hidden: true });
const input = el('input', { id: 'where', type: 'text', spellcheck: false, autocomplete: 'off', ariaLabel: tx('Adres ya da arama'), placeholder: tx('Ara ya da adres yaz') });
const pretty = el('div.pretty', { ariaHidden: 'true' });
const field = el('div.where', { 'data-pop': '' }, seal, el('div.typed', {}, input, pretty), star);
const down = button('download', tx('İndirilenler (Ctrl + J)'), () => showDownloads(), 'downloads');
down.append(el('i.ring'));
const grabber = button('grab', tx('Bu sayfadan indir'), () => showGrab(), 'grab');
const extra = el('div.row.extra'), plugs = el('div.row.plugs');
const more = button('more', tx('Menü'), () => showMenu(), 'more');
for (const one of [grabber, down, more]) one.dataset.pop = '';
bar.append(back, forward, reload, home, field, extra, grabber, plugs, down, more);

export function toggleStar() {
  const tab = tabs.current();
  if (!tabs.isWeb(tab)) return;
  if (favourite(tab.url)) dropFavourite(tab.url); else addFavourite(tab);
  draw();
}

// --- Adres ---
/** Kullanıcı yazarken sayfanın değişen adresi yazdığını silmesin. */
let typing = false;
const shown = (tab) => (tabs.isWeb(tab) ? tab.url : '');
export function draw() {
  const tab = tabs.current(), web = tabs.isWeb(tab);
  back.disabled = !web || !tab.back;
  forward.disabled = !web || !tab.forward;
  reload.disabled = !web;
  reload.replaceChildren(icon(web && tab.loading ? 'close' : 'reload'));
  reload.title = web && tab.loading ? tx('Durdur') : 'Yenile (Ctrl + R)';
  star.hidden = !web || !shape('star');
  const known = web && favourite(tab.url);
  star.classList.toggle('on', Boolean(known));
  star.title = star.ariaLabel = known ? tx('Favorilerden çıkar (Ctrl + D)') : 'Favorilere ekle (Ctrl + D)';
  if (!typing) {
    input.value = shown(tab);
    const [host, rest] = web ? short(tab.url) : ['', ''];
    pretty.replaceChildren(...(shape('fullUrl') && web ? [tab.url] : [el('b', {}, host), rest]));
    pretty.hidden = !web;
    const open = web && tab.url.startsWith('http:') && !/^http:\/\/(localhost|127\.|192\.168\.|10\.)/.test(tab.url);
    seal.hidden = !open && !tab?.secret;
    seal.textContent = tab?.secret ? tx('Gizli') : tx('Güvenli değil');
    seal.title = tab?.secret ? tx('Bu sekme geçmişe yazılmaz, kapanınca girişleri de silinir') : tx('Bu site bağlantıyı şifrelemiyor. Şifre ya da kart bilgisi yazma.');
    seal.classList.toggle('warn', open && !tab?.secret);
  }
  grabber.hidden = !web || tab.secret || !grabbable(tab.url);
  const active = files.going(), sum = active.reduce((all, one) => [all[0] + one.got, all[1] + Math.max(one.total, one.got)], [0, 0]);
  down.hidden = !files.downloads.list.length || (!shape('downloads') && !active.length);
  down.classList.toggle('busy', active.length > 0);
  down.style.setProperty('--done', sum[1] ? sum[0] / sum[1] : 0);
}

let rows = [], at = 0, asked = 0, typed = '';
/** Kütüphanedeki şarkılar da adıyla bulunur; seçilince stüdyoda açılır. */
const asPlace = new WeakMap();
const songPlace = (track) => { let one = asPlace.get(track); if (!one) asPlace.set(track, one = { url: track.path, title: track.name, visits: 0, at: track.modified * 1000, track }); return one; };
const songs = (text) => (text.length < 2 ? [] : match(text, library.all().map(songPlace), 2));
/** Yazılanın önerileri, sırayla: Enter'ın yapacağı iş, açık sekmeler, bilinen yerler, şarkılar, arama önerileri. */
export function suggestions(text, more = []) {
  const first = resolve(text, setting('engine', 'google')), found = [];
  const places = [...books.favourites.map((one) => ({ ...one, favourite: true, visits: 4, at: Date.now() })), ...books.history];
  const known = complete(text, places);
  if (known) found.push({ icon: 'site', picture: books.favourites.find((one) => one.icon && one.url.includes(known.text))?.icon, text: known.text, note: tx('Siteye git'), go: known.url, whole: true });
  found.push(first.name ? { icon: 'search', text: first.words, note: tx`${first.name}’da ara`, go: first.url } : { icon: 'site', text: first.url.replace(/^https?:\/\//, '').replace(/\/$/, ''), note: tx('Siteye git'), go: first.url });
  const open = match(text, tabs.tabs.list.filter((tab) => tabs.isWeb(tab) && tab.id !== tabs.tabs.active).map((tab) => ({ ...tab, visits: 1, at: Date.now() })), 2);
  const seen = new Set([first.url, known?.url, ...open.map((one) => one.url)]);
  found.push(...open.map((tab) => ({ picture: tab.icon, icon: 'site', text: tab.title || tab.url, note: tx('Açık sekme'), tab: tab.id })));
  for (const place of match(text, places, 5)) {
    if (seen.has(place.url)) continue;
    seen.add(place.url);
    found.push({ picture: place.icon, icon: place.favourite ? 'star' : 'clock', text: place.title || short(place.url).join(''), note: short(place.url).join('').slice(0, 60), go: place.url });
  }
  found.push(...songs(text).map(({ track }) => ({ icon: 'library', text: track.name, note: tx('Kütüphanende'), track })));
  for (const line of more) if (found.length < 9 && !found.some((one) => one.text.toLowerCase() === line.toLowerCase())) found.push({ icon: 'search', text: line, go: resolve(line, setting('engine', 'google')).url });
  return found.slice(0, 9);
}
/** Ok tuşlarıyla gezerken kutuda görünen: gidilecek adres ya da aranacak söz. */
export const inBox = (row) => (row.go && row.icon !== 'search' ? row.go.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '') : row.text);
/** Seçilen önerinin işini yapar. */
export function take(row) {
  if (row.tab) return tabs.select(row.tab);
  if (row.track) return jobs.studio('editor', row.track);
  tabs.go(row.go);
}
/** Arama motorunun önerileri; ayardan kapatılabilir, adres yazarken hiç sorulmaz. */
export async function askEngine(text, got) {
  if (!setting('suggest', true) || !builtIn(setting('engine', 'google')) || tabs.current()?.secret || text.length < 2 || asAddress(text) || /^https?:/i.test(text)) return;
  const mine = ++asked;
  await new Promise((resolve) => setTimeout(resolve, 160));
  if (mine !== asked) return;
  const lines = await call('suggest', { engine: setting('engine', 'google'), text }).catch(() => []);
  if (mine === asked && Array.isArray(lines)) got(lines.slice(0, 5));
}

function paint() {
  const box = field.getBoundingClientRect();
  pop.show({ owner: 'where', left: box.left, top: box.bottom + 6, width: box.width }, rows, (row) => finish(rows[row]), { chosen: at });
}
/** Bilinen sitenin kalanı kutuya seçili gelir; yazmaya devam edince üstüne yazılır. Silerken tamamlanmaz. */
export function fillIn(field, rows, event) {
  if (!rows[0]?.whole || !event?.inputType?.startsWith('insert') || field.selectionStart !== field.value.length) return;
  const typed = field.value;
  if (!rows[0].text.startsWith(typed.toLowerCase())) return;
  field.value = typed + rows[0].text.slice(typed.length);
  field.setSelectionRange(typed.length, field.value.length);
}
function refresh(event) {
  typed = input.value;
  at = 0;
  if (!typed.trim()) { asked++; return pop.hide(); }
  const text = typed;
  rows = suggestions(text);
  fillIn(input, rows, event);
  paint();
  askEngine(text.trim(), (lines) => { if (!typing || typed !== text || at > 0) return; rows = suggestions(text, lines); paint(); });
}
function finish(row) {
  asked++;
  typing = false;
  pop.hide();
  input.blur();
  if (row) take(row);
  draw();
}
input.onfocus = () => { typing = true; field.classList.add('open'); pretty.hidden = true; input.select(); };
// İlk tık adresin tamamını seçer, ikincisi imleci koyar.
input.onmousedown = (event) => { if (document.activeElement === input) return; event.preventDefault(); input.focus(); };
input.onblur = () => {
  field.classList.remove('open');
  // Öneri kutusuna tıklanınca odak gider ama seçim birazdan gelir.
  setTimeout(() => { if (document.activeElement === input) return; typing = false; asked++; if (pop.isOpen('where')) return; draw(); }, 200);
};
input.oninput = refresh;
input.onkeydown = (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    const text = input.value;
    if (!text.trim()) return;
    // Kutu açık değilse (adres olduğu gibi duruyorsa) yazan neyse ona gidilir.
    const row = pop.isOpen('where') && rows[at] || { go: resolve(text, setting('engine', 'google')).url };
    finish(event.altKey ? null : row);
    if (event.altKey && row.go) tabs.open(row.go);
    return;
  }
  if (event.key === 'Escape') {
    if (pop.isOpen('where')) { pop.hide(); input.value = typed; return; }
    typing = false;
    input.blur();
    draw();
    if (tabs.isWeb(tabs.current())) act('focus');
    return;
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step || !pop.isOpen('where')) return;
  event.preventDefault();
  at = (at + step + rows.length) % rows.length;
  input.value = inBox(rows[at]);
  paint();
};
export function focus() {
  const own = document.querySelector('.ask input');
  (own ?? input).focus();
  (own ?? input).select();
}

// --- Menüler ---
/** İndirme düğmesinin kutusu; açıkken ilerleme yerinde yenilenir. */
function listDownloads() {
  const last = files.downloads.list.slice(0, 6), box = down.getBoundingClientRect();
  const rows = [...last.map((one) => ({
    tall: true, icon: files.isSong(one) ? 'library' : 'file', text: files.fileName(one), note: files.stateOf(one), bar: one.state === 'going' && one.total > 0 ? one.got / one.total : undefined,
    parts: one.state === 'going' ? [['stop', 'close', tx('Durdur')]] : one.state === 'done' ? [files.isSong(one) && !one.kept && ['keep', 'add', tx('Kütüphaneye al')], ['show', 'folder', tx('Klasörde göster')]].filter(Boolean) : [],
  })), null, { icon: 'download', text: tx('Bütün indirilenler') }];
  pop.show({ owner: 'downloads', left: box.right - 340, top: box.bottom + 6, width: 340 }, rows, (row, part) => {
    const one = last[row];
    if (!one) return tabs.open('bounce:indirilenler');
    if (part === 'stop') files.act(one, 'stop');
    else if (part === 'keep') files.keepSong(one);
    else if (part === 'show') files.showFile(one);
    else if (one.state === 'done') files.openFile(one);
  });
}
export function showDownloads() {
  if (pop.isOpen('downloads')) return pop.hide();
  if (files.downloads.list.length) listDownloads(); else tabs.open('bounce:indirilenler');
}

/** Engellemenin kapalı olduğu siteler; uzantı bütünüyle kapalıysa `null`. */
let free = null;
export async function readShield() {
  const [all, mine] = await Promise.all([call('extensions_list').catch(() => null), call('privacy_get').catch(() => null)]);
  free = mine?.blocker === 'kalkan' && all?.find((one) => one.id === 'kalkan')?.on ? mine.free : null;
  installed = all ?? [];
  drawPlugs();
}

// --- Uzantıların düğmeleri ---
let installed = [], openPlug = null, shutAt = { id: null, at: 0 };
/** Düğmesine basınca kutusu açılan uzantılar. */
export const plugins = () => installed.filter((one) => one.on && one.popup);
const SIZES = { ublock: [270, 480], ublocklite: [340, 480], bitwarden: [390, 600], darkreader: [330, 580] };
export async function showPlug(one, button, options = false) {
  if (openPlug === one.id || (!options && one.id === shutAt.id && Date.now() - shutAt.at < 300)) { openPlug = null; return call('bubble_hide').catch(() => {}); }
  pop.hide();
  const spot = (button ?? more).getBoundingClientRect(), [wide, tall] = options ? [Math.min(920, innerWidth - 40), 700] : SIZES[one.id] ?? [380, 560];
  const top = bar.getBoundingClientRect().bottom + 4, width = Math.min(wide, innerWidth - 16);
  openPlug = one.id;
  if (!await attempt(() => call('bubble_show', { id: one.id, options, place: { left: Math.max(8, Math.min(spot.right - width, innerWidth - width - 8)), top, width, height: Math.min(tall, innerHeight - top - 12) } }).then(() => true))) openPlug = null;
}
/** Uzantının kendi açtığı büyük sayfa: ortada, geniş. */
listen('plug-page', (url) => {
  const top = bar.getBoundingClientRect().bottom + 12, width = Math.min(1000, innerWidth - 40);
  openPlug = 'sayfa';
  attempt(() => call('bubble_page', { url, place: { left: (innerWidth - width) / 2, top, width, height: innerHeight - top - 16 } }));
});
listen('blocker-lite', () => { toast(tx('Windows tam uBlock Origin’i artık çalıştırmıyor. Yerine Lite sürümü geçti.'), { error: true }); readShield(); });
listen('bubble-gone', () => { shutAt = { id: openPlug, at: Date.now() }; openPlug = null; });
addEventListener('pointerdown', () => { if (openPlug) call('bubble_hide').catch(() => {}); }, true);
function drawPlugs() {
  const off = shape('extsOff');
  plugs.replaceChildren(...(shape('exts') ? plugins().filter((one) => !off.includes(one.id)) : []).map((one) => {
    const node = el('button.icon.plug', { title: one.name, ariaLabel: one.name, onclick: () => showPlug(one, node), oncontextmenu(event) { event.preventDefault(); plugMenu(one, node); } }, one.icon ? el('img', { src: one.icon, alt: '' }) : icon('plug'));
    return node;
  }));
}
function plugMenu(one, node) {
  pop.menuUnder(node, [
    { icon: 'plug', text: one.name, run: () => showPlug(one, node) },
    one.options && { icon: 'settings', text: tx('Uzantının ayarları'), run: () => showPlug(one, node, true) },
    { icon: 'close', text: tx('Çubuktan gizle'), run: () => change({ extsOff: [...shape('extsOff'), one.id] }) },
    null,
    { icon: 'list', text: tx('Bütün uzantılar'), run: () => tabs.open('bounce:uzantilar') },
  ], { align: 'right', owner: `uzanti ${one.id}` });
}

// --- Favoriler çubuğu ---
const favs = document.getElementById('favbar');
function drawFavs() {
  const tab = tabs.current(), when = shape('favbar'), studio = tabs.tabs.active === tabs.STUDIO;
  favs.hidden = studio || when === 'yok' || (when === 'yeni' && tab?.url !== tabs.BLANK) || !books.favourites.length || tab?.url === tabs.WELCOME;
  if (favs.hidden) return;
  favs.replaceChildren(...books.favourites.map((one) => el('button', { title: `${one.title}\n${one.url}`, onclick: (event) => (event.ctrlKey ? tabs.open(one.url, { behind: true, title: one.title, icon: one.icon }) : tabs.go(one.url)), onauxclick(event) { if (event.button === 1) tabs.open(one.url, { behind: true, title: one.title, icon: one.icon }); } }, lift(el('span.face', {}, one.icon ? el('img', { src: one.icon, alt: '' }) : icon('site'))), shape('favbarNames') && el('span', {}, one.title))));
}
favs.onwheel = (event) => { favs.scrollLeft += event.deltaY; };

function reshape() {
  back.hidden = forward.hidden = !shape('steps');
  reload.hidden = !shape('reload');
  home.hidden = !shape('home');
  drawPlugs();
  drawFavs();
  draw();
}
/** Bozulan sitede engellemeyi kapatır ya da geri açar, sayfayı yeniler. */
async function shieldHere(host, on) {
  if (await attempt(() => call('shield_site', { host, on }).then(() => true))) { await readShield(); setTimeout(() => act('fresh'), 400); toast(on ? tx`${host}: engelleme açık` : tx`${host}: engelleme kapalı`); }
}
/** Açık sayfadaki videoyu ya da sesi indirir (yerel indirici, bkz. grab.js). */
function grabs(url) {
  return [
    { icon: 'download', text: 'MP3 indir', run: () => jobs.grab(url, 'mp3') },
    { icon: 'download', text: tx('WAV indir'), run: () => jobs.grab(url, 'wav') },
    { icon: 'montage', text: 'MP4 indir', hint: '1080p', run: () => jobs.grab(url, 'mp4') },
    null,
    { icon: 'list', text: tx('Başka seçenekler'), run: () => jobs.grab(url) },
  ];
}
const showGrab = () => pop.menuUnder(grabber, grabs(tabs.current().url), { align: 'right', width: 240, owner: 'indir' });
function showMenu() {
  const tab = tabs.current(), web = tabs.isWeb(tab), here = web ? hostOf(tab.url) : '', open = Boolean(free?.some((one) => here === one || here.endsWith(`.${one}`)));
  pop.menuUnder(more, [
    { icon: 'add', text: tx('Yeni sekme'), hint: 'Ctrl+T', run: () => tabs.open() },
    { icon: 'mask', text: tx('Gizli sekme'), hint: 'Ctrl+Shift+N', run: () => tabs.open(tabs.BLANK, { secret: true }) },
    tabs.canReopen() && { icon: 'undo', text: tx('Kapatılan sekmeyi aç'), hint: 'Ctrl+Shift+T', run: tabs.reopen },
    null,
    { icon: 'star', text: tx('Favoriler'), run: () => tabs.open('bounce:favoriler') },
    { icon: 'clock', text: tx('Geçmiş'), hint: 'Ctrl+H', run: () => tabs.open('bounce:gecmis') },
    { icon: 'download', text: tx('İndirilenler'), hint: 'Ctrl+J', run: () => tabs.open('bounce:indirilenler') },
    web && null,
    web && { icon: 'grab', text: tx('Bu sayfadan indir'), run: () => jobs.grab(tab.url) },
    web && { icon: 'cover', text: tx('Bu sitenin görünümü'), run: () => jobs.skin() },
    web && free && { icon: 'shield', text: open ? tx('Reklam engellemeyi aç') : tx('Reklamları burada engelleme'), run: () => shieldHere(hostOf(tab.url), open) },
    web && { icon: 'larger', text: tx('Büyüt'), hint: 'Ctrl +', run: () => act('larger') },
    web && { icon: 'smaller', text: tx('Küçült'), hint: 'Ctrl −', run: () => act('smaller') },
    web && { icon: 'print', text: tx('Yazdır'), hint: 'Ctrl+P', run: () => act('print') },
    web && { icon: 'full', text: tx('Tam ekran'), hint: 'F11', run: () => call('tab_full', { on: true }) },
    null,
    { icon: 'brush', text: tx('Özelleştir'), run: () => jobs.tailor() },
    { icon: 'settings', text: tx('Ayarlar'), run: () => tabs.open('bounce:ayarlar') },
  ], { align: 'right', width: 280 });
}

export function start(given) {
  jobs = given;
  readShield();
  // Uzantılar profile birkaç saniyede yerleşir; düğmeleri o zaman gelsin.
  setTimeout(readShield, 6000);
  shaped.add(reshape);
  reshape();
  tabs.onchange.add((what) => { if (what === 'active') { typing = false; pop.hide(); } draw(); if (what !== 'tab') drawFavs(); });
  files.onchange.add(() => { draw(); if (pop.isOpen('downloads')) listDownloads(); });
  bookish.add(() => { draw(); drawFavs(); });
}
/** Siteye özel düğmeler (yükleme yardımcısı gibi) menünün soluna gelir. */
export const place = (...nodes) => extra.replaceChildren(...nodes.filter(Boolean));
