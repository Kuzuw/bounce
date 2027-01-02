/** Bounce'un görünümü ve Ayarlar sayfası: renkler, yazı, zemin, arka plan, kısayollar, sekmeler. */
import { tx, lang } from './words.js';
import { call, saveFile } from './backend.js';
import { openReport } from './diary.js';
import { attempt, segments, el, iconButton, keyColor, toast } from './dom.js';
import { outside } from './browser/outside.js';
import * as settle from './browser/settle.js';
import { ACCENTS, checked, dress, EMPTY, GROUNDS, pickFile, READY, shrink, surfaces } from './look.js';
import * as shape from './browser/shape.js';
import * as storage from './storage.js';
import { FONTS, fontAdd, fontSelect, loadFonts, myFonts, removeFont } from './typefaces.js';
import * as update from './update.js';

export { deep, inkOn, mix, pickFile, READY, shrink, surfaces } from './look.js';
/** Stüdyo menüsünün bölümleri. Burada adı geçmeyen sayfa son bölüme düşer. */
const GROUPS = [
  ['muzik', tx('Müzik'), ['library', 'ideas', 'beat', 'lynx', 'tools']],
  ['video', 'Video', ['shorts', 'visual', 'montage', 'effectcraft']],
  ['gorsel', tx('Görsel'), ['cover', 'photocraft', 'lightcraft']],
  ['internet', tx('İnternet'), ['download', 'stream']],
];
const groupOf = (id) => (GROUPS.find(([, , pages]) => pages.includes(id)) ?? GROUPS.at(-1))[0];
/** Bölümler gelmeden önce "Daha fazla"nın altında duranlar; artık kendi bölümlerinde görünürler. */
const ASIDE = ['montage', 'photocraft', 'lightcraft', 'effectcraft', 'tools', 'stream'];
let look = { ...EMPTY, order: [], hidden: [], menu: 3, mine: {} };

/** Çalan şarkının ton rengi; "vurgu şarkıya uysun" açıkken kullanılır. */
let song = null;
export function sing(track) {
  const key = track?.analysis?.key;
  let next = null;
  if (key) {
    const g = new OffscreenCanvas(1, 1).getContext('2d');
    g.fillStyle = keyColor(key);
    g.fillRect(0, 0, 1, 1);
    next = `#${[...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((one) => one.toString(16).padStart(2, '0')).join('')}`;
  }
  if (next === song) return;
  song = next;
  if (look.follow) apply();
}
let zoomed = 1;
function zoom() {
  if (zoomed === look.zoom) return;
  zoomed = look.zoom;
  attempt(() => call('ui_zoom', { scale: look.zoom }));
}
const apply = () => dress(look, (look.follow && song) || look.accent);
/** Eski kayıtta zemin renk değil addır; yazı tipi de seçilmediyse eski varsayılandır. */
const modern = (saved) => { const ground = saved?.ground && GROUNDS[saved.ground]?.[1]; return { ...saved, ...(ground && { ground }), ...(saved?.font === 'Segoe UI' && !saved.form && { font: EMPTY.font }), ...(saved && { form: 2 }), ...(saved && saved.menu !== 3 && { hidden: (saved.hidden ?? []).filter((id) => !ASIDE.includes(id)), menu: 3 }) }; };
export async function start() {
  // Açılışta renk zıplamasın diye son hali tarayıcı kaydından hemen okunur.
  try { look = { ...look, ...modern(JSON.parse(localStorage.getItem('look') ?? '{}')) }; } catch { /* bozuk kayıt */ }
  apply();
  look = { ...look, ...modern(await call('data_load', { name: 'look' }).catch(() => null)) };
  apply();
  zoom();
  // Seçilen yazı kullanıcının eklediği dosyaysa ancak o açılınca görünür.
  if ([look.font, look.head].some((font) => font && !FONTS.includes(font))) loadFonts();
}
/** Kendi CSS'i sayfayı kullanılmaz ederse Ctrl+Shift+F9 her şeyi ilk hâline döndürür. */
export function rescue() {
  look = { ...look, ...EMPTY };
  store();
  toast(tx('Görünüm ilk hâline döndü'));
}
function store() {
  localStorage.setItem('look', JSON.stringify(look));
  apply();
  zoom();
  attempt(() => call('data_save', { name: 'look', value: look }));
}
/** Hazır temayı giydirir. */
export function wear(name) { look = { ...look, ...EMPTY, ...READY[name] }; store(); }
export const worn = (name) => Object.entries({ ...EMPTY, ...READY[name] }).every(([key, value]) => look[key] === value);
/** Özelleştir panelindeki kartlar: [ad, renkleriyle tema, kullanıcının mı]. */
export const looks = () => [...Object.entries(READY).map(([name, theme]) => [tx(name), theme, false]), ...Object.entries(look.mine).map(([name, theme]) => [name, theme, true])].map(([name, theme, mine]) => { const tones = surfaces(theme.ground ?? EMPTY.ground); return [name, { ...theme, ink: tones.text, line: tones.line }, mine]; });
/** Skin: renkler, yazılar, CSS ve tarayıcının biçimi bir arada. Hazır temalar biçime dokunmaz. */
const skin = () => ({ ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, look[key]])), web: shape.all() });
function wearSkin({ web, ...theme }) { look = { ...look, ...EMPTY, ...theme }; store(); if (web) shape.change({ ...shape.USUAL, ...shape.checked(web) }); }
export const wearLook = (name, mine) => (mine ? wearSkin(look.mine[name]) : wear(name));
export const skinFile = () => JSON.stringify({ bounceTema: 2, ...skin() });
export async function wearFile(file) {
  const found = JSON.parse(await file.text());
  if (![1, 2].includes(found.bounceTema)) throw tx('Bu bir Bounce skini değil');
  wearSkin({ ...checked(found), web: found.web });
}
/** Sayfaları menüdeki bölümlere ayırır: [kimlik, ad, sayfalar]. Boş bölüm gelmez. */
export const grouped = (pages) => GROUPS.map(([id, name]) => [id, name, pages.filter((page) => groupOf(page) === id)]).filter(([, , mine]) => mine.length);
export function arrange(pages) {
  const known = look.order.filter((id) => pages.includes(id)), usual = [...new Set([...GROUPS.flatMap(([, , mine]) => mine), ...pages])].filter((id) => pages.includes(id) && !known.includes(id));
  return { order: grouped([...known, ...usual]).flatMap(([, , mine]) => mine), hidden: look.hidden };
}
/** "Daha fazla"daki sayfayı menüye çıkarır. */
export function reveal(id) {
  if (!look.hidden.includes(id)) return;
  look = { ...look, hidden: look.hidden.filter((one) => one !== id) };
  store();
}

const NAMES = { toggle: tx('Bounce’u aç ya da gizle'), mini: tx('Mini pencere'), idea: tx('Fikir kaydet') };
/** Tuş olayı -> "Ctrl+Alt+B"; değiştirici tuşsuz ya da tanınmayan tuşta undefined. */
function keysOf(event) {
  const key = /^Key([A-Z])$|^Digit(\d)$|^(F\d+|Space|Arrow\w+|Home|End|PageUp|PageDown|Insert)$/.exec(event.code);
  const held = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift'].filter(Boolean);
  return key && (held.length || /^F\d+$/.test(event.code)) && held.join() !== 'Shift' ? [...held, key[1] ?? key[2] ?? key[3]].join('+') : undefined;
}
/** Başka programdayken de çalışan kısayollar. */
function keysRows() {
  const box = el('div');
  let stop = () => {};
  async function draw() {
    const keys = (await attempt(() => call('settings_get')))?.keys ?? {};
    box.replaceChildren(...Object.entries(NAMES).map(([id, name]) => {
      const change = el('button', { onclick() {
        stop();
        this.textContent = tx('Tuşlara bas…');
        const listen = async (event) => {
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') { stop(); draw(); return; }
          const wanted = keysOf(event);
          if (!wanted) return;
          stop();
          await attempt(() => call('keys_set', { id, keys: wanted }));
          draw();
        };
        document.addEventListener('keydown', listen, true);
        stop = () => { document.removeEventListener('keydown', listen, true); stop = () => {}; };
      } }, tx('Değiştir'));
      return el('div.list-row', {}, el('span.grow', {}, name), el('span.dim', {}, (keys[id] ?? '').replaceAll('+', ' + ')), change);
    }));
  }
  draw();
  return box;
}

let tab = 'gorunum';
const TABS = { gorunum: tx('Görünüm'), depolama: tx('Paketler ve depolama'), kisayollar: tx('Kısayollar'), sekmeler: tx('Menü'), hakkinda: tx('Güncelleme ve yardım') };

/** Tarayıcı bölümü yalnızca kendi derlediğimiz tarayıcı kuruluyken vardır. */
const tabsNow = () => (outside.list.length ? { gorunum: TABS.gorunum, tarayici: tx('Tarayıcı'), ...TABS } : TABS);

export function show(view, pages, changed, wanted) {
  loadFonts().then(() => { if (myFonts().length && !show.fonts) { show.fonts = true; if (view.querySelector('.themes')) again(); } });
  if (tabsNow()[wanted]) tab = wanted;
  Object.assign(show, { pages, changed });
  const again = () => show(view, pages, changed);
  update.onchange.clear();
  if (tab === 'hakkinda') update.onchange.add(() => { if (tab === 'hakkinda' && view.querySelector('.update-box')) again(); });
  const set = (values, redraw = true) => { look = { ...look, ...values }; store(); changed(); if (redraw) again(); };
  const scroll = view.querySelector('.scroll')?.scrollTop ?? 0;
  const body = { gorunum: () => appearance(set), tarayici: () => settle.section(skinFile), depolama: storage.section, kisayollar: keysSection, sekmeler: () => tabsSection(pages, set), hakkinda: about }[tab]();
  view.replaceChildren(el('section.page', {},
    el('div.head', {}, el('h1', {}, tx('Ayarlar')), el('div.row.page-tabs', {}, Object.entries(tabsNow()).map(([id, name]) => el('button.quiet', { 'aria-current': tab === id ? 'page' : null, onclick: () => { tab = id; again(); } }, name)))),
    el('div.scroll', {}, body)));
  if (!wanted) view.querySelector('.scroll').scrollTop = scroll;
}

export const slider = (name, value, [min, max, step], say, oninput) => el('label.slider', {}, name,
  el('input', { type: 'range', min, max, step, value, oninput() { this.nextElementSibling.textContent = say(Number(this.value)); oninput(Number(this.value)); } }), el('output', {}, say(value)));

let more = false;
function appearance(set) {
  const swatch = (color) => { const button = el('button.swatch', { ariaLabel: tx`Renk ${color}`, ariaPressed: look.accent === color, onclick: () => set({ accent: color }) }); button.style.background = color; return button; };
  const sample = (name, theme, extra, mine) => {
    const one = { ...EMPTY, ...theme }, tones = surfaces(one.ground);
    const card = el('button.theme-card', { onclick: () => { wearLook(name, mine); set({}); } }, el('span', {}, name), el('i'), extra);
    Object.assign(card.style, { background: one.ground, color: tones.text, borderColor: tones.line, borderRadius: `${one.radius}px`, fontFamily: `"${one.head || one.font}"` });
    card.querySelector('i').style.background = one.accent;
    return card;
  };
  const name = el('input', { placeholder: tx('Temana ad ver'), maxLength: 24, ariaLabel: tx('Tema adı') });
  const keep = () => { const title = name.value.trim(); if (!title) return name.focus(); set({ mine: { ...look.mine, [title]: skin() } }); toast(tx`${title} kaydedildi`); };
  return el('div.settings', {},
    el('h2', {}, 'Dil / Language'), segments(lang, [['tr', 'Türkçe'], ['en', 'English']], (id) => { if (id === lang) return; localStorage.setItem('dil', id); location.reload(); }, tx('Arayüzün dili')),
    el('h2', {}, tx('Hazır temalar')),
    el('div.themes', {}, Object.entries(READY).map(([title, theme]) => sample(tx(title), theme)),
      Object.entries(look.mine).map(([title, theme]) => el('div.own-theme', {}, sample(title, theme, null, true), iconButton('close', tx`${title} temasını sil`, () => { const { [title]: _, ...mine } = look.mine; set({ mine }); })))),
    el('h2', {}, tx('Vurgu rengi')),
    el('div.row.wrap', {}, ACCENTS.map(swatch), el('input', { type: 'color', value: look.accent, ariaLabel: tx('Kendi rengin'), onchange() { set({ accent: this.value }); } })),
    el('label.row', {}, el('input', { type: 'checkbox', checked: look.follow, onchange() { set({ follow: this.checked }, false); } }), tx('Şarkı çalarken vurgu, şarkının ton rengi olsun')),
    el('h2', {}, tx('Zemin')),
    el('div.row.wrap', {}, el('div.chips', {}, Object.values(GROUNDS).map(([title, color]) => el('button', { ariaPressed: look.ground === color, onclick: () => set({ ground: color }) }, title))),
      el('input', { type: 'color', value: look.ground, ariaLabel: tx('Kendi zemin rengin'), onchange() { set({ ground: this.value }); } })),
    el('details.more-look', { open: more, ontoggle() { more = this.open; } }, el('summary', {}, tx('Yazı tipi, arka plan ve başka ayarlar')), el('div.settings', {},
    el('h2', {}, tx('Arka plan görseli')),
    el('div.row.wrap', {}, el('button', { onclick: async () => { const file = await pickFile('image/*'); const image = await attempt(() => shrink(file)); if (image) set({ image }); } }, look.image ? tx('Başka görsel seç') : tx('Görsel seç')),
      look.image && el('button', { onclick: () => set({ image: '' }) }, tx('Kaldır'))),
    look.image && el('div.narrow', {}, slider(tx('Karartma'), look.dim, [0, 95, 1], (value) => tx`%${value}`, (dim) => set({ dim }, false)), slider(tx('Bulanıklık'), look.blur, [0, 40, 1], (value) => `${value} px`, (blur) => set({ blur }, false))),
    el('h2', {}, tx('Yazı ve biçim')),
    el('div.row.wrap', {},
      el('label.field', {}, tx('Yazı tipi'), fontSelect(look.font, (font) => set({ font }))),
      el('label.field', {}, tx('Başlıkların yazısı'), fontSelect(look.head, (head) => set({ head }), { none: tx('Aynı yazı'), label: tx('Başlıkların yazısı') }))),
    el('div.row.wrap', {}, fontAdd((font) => set({ font })), myFonts().includes(look.font) && el('button', { onclick: () => attempt(async () => { await removeFont(look.font); set({ font: EMPTY.font }); }) }, tx('Bu yazıyı kaldır')),
      el('input', { placeholder: tx('Windows’ta kurulu başka bir yazı'), ariaLabel: tx('Başka yazı tipi'), onchange() { if (this.value.trim()) set({ font: this.value.trim() }); } })),
    el('div.chips', {}, [[0.84, tx('Sık')], [1, 'Normal'], [1.18, tx('Ferah')]].map(([value, title]) => el('button', { ariaPressed: look.dense === value, onclick: () => set({ dense: value }) }, title))),
    el('div.narrow', {},
      slider(tx('Köşeler'), look.radius, [0, 18, 1], (value) => (value ? `${value} px` : tx('keskin')), (radius) => set({ radius }, false)),
      slider(tx('Harf arası'), look.gap, [-0.5, 2, 0.1], (value) => `${value} px`, (gap) => set({ gap }, false)),
      el('label.slider', {}, tx('Boyut'), el('input', { type: 'range', min: 0.8, max: 1.4, step: 0.05, value: look.zoom, oninput() { this.nextElementSibling.textContent = tx`%${Math.round(this.value * 100)}`; }, onchange() { set({ zoom: Number(this.value) }, false); } }), el('output', {}, tx`%${Math.round(look.zoom * 100)}`))),
    el('label.row', {}, el('input', { type: 'checkbox', checked: look.calm, onchange() { set({ calm: this.checked }, false); } }), tx('Animasyonları kapat')),
    el('details', { open: Boolean(look.css) }, el('summary', {}, tx('Kendi CSS’in')),
      el('div.panel', {}, el('p.dim', {}, tx('Bounce’un her yerini değiştirir. Renkler: --lime, --ink, --rail, --raised, --hover, --line, --text, --dim. Bir şey bozulursa Ctrl+Shift+F9 görünümü sıfırlar.')),
        el('textarea.code', { rows: 8, spellcheck: false, value: look.css, placeholder: '.tracks tr { font-size: 16px; }', onchange() { set({ css: this.value }, false); } }))),
    el('h2', {}, tx('Temanı sakla ve paylaş')),
    el('div.row.wrap', {}, name, el('button', { onclick: keep }, tx('Kaydet')),
      el('button', { onclick: () => attempt(async () => { if (await saveFile(`${name.value.trim() || tx('Bounce teması')}.bounce-tema`, skinFile())) toast(tx('Tema dosyası kaydedildi')); }) }, tx('Dosya olarak ver')),
      el('button', { onclick: async () => {
        const file = await pickFile('.bounce-tema,.json');
        if (await attempt(() => wearFile(file).then(() => true))) set({});
      } }, tx('Tema dosyası aç')), el('span.grow'), el('button', { onclick: () => set(EMPTY) }, tx('İlk hâline döndür'))))));
}
const keysSection = () => el('div.settings', {}, el('p.dim', {}, tx('Başka programdayken de çalışır. Ctrl, Alt ya da bir F tuşu içermeli.')), keysRows());

function tabsSection(pages, set) {
  const { order, hidden } = arrange(Object.keys(pages));
  const move = (index, step) => { const next = [...order]; [next[index], next[index + step]] = [next[index + step], next[index]]; set({ order: next }); };
  return el('div.settings', {}, el('p.dim', {}, tx('İşaretsizler kaybolmaz, menüde “Daha fazla”nın altına iner. Stüdyo en üsttekiyle açılır.')),
    ...grouped(order).map(([, name, mine]) => el('div', {}, el('h2', {}, name), mine.map((id, at) => [id, order.indexOf(id), at]).map(([id, i, at]) => el('div.list-row', {},
      el('label.row.grow', {}, el('input', { type: 'checkbox', checked: !hidden.includes(id), disabled: !hidden.includes(id) && order.length - hidden.length === 1, onchange() { set({ hidden: this.checked ? hidden.filter((one) => one !== id) : [...hidden, id] }); } }), pages[id][0]),
      at > 0 && iconButton('up', tx`${pages[id][0]} sekmesini öne al`, () => move(i, -1)), at < mine.length - 1 && iconButton('down', tx`${pages[id][0]} sekmesini geri al`, () => move(i, 1)))))));
}

const about = () => el('div.settings', {},
  el('h2', {}, tx('Güncelleme')), el('div.update-box', {}, update.section()),
  el('h2', {}, tx('Bir şey mi bozuldu?')),
  el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Sorun bildir')), el('div.dim', {}, tx('Son hataları ve bilgisayarın özelliklerini toplar, kopyalayıp gönderirsin.'))), el('button', { onclick: openReport }, tx('Rapor hazırla'))),
  el('h2', {}, tx('Hakkında')),
  el('p', {}, tx('Şarkıların, videoların, sözlerin ve fikirlerin bu bilgisayarda durur; bir yere ancak sen yüklersen gider.')),
  el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Bounce açık kaynak')), el('div.dim', {}, tx('GPL-3.0. Kodu, skinler ve yenilikler GitHub’da.'))), el('button', { onclick: () => attempt(() => call('link_open', { name: 'bounce' })) }, tx('GitHub’da aç'))),
  el('h2', {}, tx('İçindeki açık kaynak işler')),
  el('div', {}, [
    ['FilmCraft', tx('Montaj masası ve video çıkarma motoru. ArtCraft ekibi, MIT / Apache-2.0'), 'filmcraft'],
    ['PhotoCraft', tx('Fotoğraf ve kapak düzenleme. ArtCraft ekibi, MIT / Apache-2.0'), 'photocraft'], ['LightCraft', tx('Fotoğraf arşivi ve renk. ArtCraft ekibi, MIT / Apache-2.0'), 'lightcraft'], ['EffectCraft', tx('Hareketli grafik ve efekt. ArtCraft ekibi, MIT / Apache-2.0'), 'effectcraft'],
    ['LYNX SHARE', tx('FL Studio projelerini açan DAW. Ka1-S, AGPL-3.0; istersen iner, ayrı bir program olarak çalışır'), 'lynx'],
    [tx('EasyList ve EasyPrivacy'), tx('Reklam ve izleyici listeleri. EasyList ekibi, GPL-3.0')],
    ['scam', tx('SoundCloud hesap değiştirici. Özgün hâli sad, bu sürüm Kuzuw, MIT'), 'scam'],
    [tx('whisper.cpp ve Whisper'), tx('Söz çıkarma. ggml ekibi ve OpenAI, MIT')], ['stems.cpp, Mel-Band RoFormer, HTDemucs', tx('Vokal ayırma. MIT')], ['LAME', tx('MP3 çıkarma. LAME ekibi, LGPL; ayrı bir program olarak gelir, kaynağı ve lisansı kurulum klasöründe')], [tx('Yazı tipleri'), tx('Bounce’la gelen 45 yazı tipi Google Fonts’tan, SIL Open Font License; lisansları uygulamanın içinde')], ['Tauri, Symphonia', tx('Uygulama kabuğu ve ses açma. MIT, Apache-2.0, MPL-2.0')], [tx('Tam liste'), tx('Herkesin adı, lisansı ve Bounce’taki yeri'), 'bounce-isler'],
  ].map(([title, text, link]) => el('div.list-row', {}, el('div.grow', {}, el('div', {}, title), el('div.dim', {}, text)), link && el('button', { onclick: () => attempt(() => call('link_open', { name: link })) }, tx('Sayfası'))))));
