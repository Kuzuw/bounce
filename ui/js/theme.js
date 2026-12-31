/** Bounce'un görünümü ve Ayarlar sayfası: renkler, yazı, zemin, arka plan, kısayollar, sekmeler. */
import { call, saveFile } from './backend.js';
import { openReport } from './diary.js';
import { attempt, el, iconButton, keyColor, toast } from './dom.js';
import { outside } from './browser/outside.js';
import * as settle from './browser/settle.js';
import * as shape from './browser/shape.js';
import * as storage from './storage.js';
import { FONTS, fontAdd, fontSelect, loadFonts, myFonts, removeFont } from './typefaces.js';
import * as update from './update.js';

const ACCENTS = ['#d4f53c', '#5dff8f', '#3ddbc1', '#4cc9f0', '#7c9cff', '#b28dff', '#ff7ac8', '#ff2e88', '#ff5a5f', '#ff6a3d', '#ff9f43', '#ffd23f', '#f1efe9'];
const GROUNDS = { komur: ['Kömür', '#14151a'], siyah: ['Siyah', '#000000'], lacivert: ['Lacivert', '#0d1220'], murdum: ['Mürdüm', '#17101c'], kahve: ['Kahve', '#17130f'], orman: ['Orman', '#0e1613'], bordo: ['Bordo', '#1b0f12'], petrol: ['Petrol', '#0b1719'], gri: ['Gri', '#232427'], pembe: ['Toz pembe', '#f6e9ec'], buz: ['Buz mavisi', '#e9f0f5'], krem: ['Krem', '#f0eadd'], beyaz: ['Beyaz', '#f7f7f8'] };
const EMPTY = { accent: ACCENTS[0], ground: GROUNDS.komur[1], font: 'Instrument Sans', head: '', gap: 0, dense: 1, radius: 8, zoom: 1, image: '', dim: 60, blur: 0, follow: false, calm: false, css: '' };
export const READY = {
  Bounce: {}, 'Gece yolu': { accent: '#ff7ac8', ground: '#120d1f', radius: 14 }, Buz: { accent: '#8fe3ff', ground: '#0b141b', radius: 6 },
  Terminal: { accent: '#5dff8f', ground: '#050805', font: 'JetBrains Mono', radius: 0 }, Kor: { accent: '#ff6a3d', ground: '#17100d', radius: 10 },
  Kulüp: { accent: '#ff2e88', ground: '#08060f', font: 'Chakra Petch', head: 'Michroma', radius: 2 }, Kaset: { accent: '#ff9f43', ground: '#1b1512', font: 'Space Mono', head: 'VT323', radius: 0 },
  Beton: { accent: '#ffffff', ground: '#1c1d1f', font: 'Archivo Narrow', head: 'Anton', radius: 0 }, Orman: { accent: '#9bd17a', ground: '#0e1613', font: 'Manrope', head: 'Young Serif', radius: 12 }, Karabasan: { accent: '#c40018', ground: '#070506', head: 'Pirata One', radius: 0 },
  Dergi: { accent: '#d1121b', ground: '#f6f3ee', font: 'Manrope', head: 'Gloock', radius: 0 }, Şeker: { accent: '#e0457b', ground: '#f6e9ec', font: 'Outfit', head: 'Pacifico', radius: 18 },
  Kâğıt: { accent: '#c8452d', ground: '#f0eadd', font: 'Georgia', radius: 4 }, Pamuk: { accent: '#6a5cff', ground: '#f7f7f8', radius: 16 }, Mürekkep: { accent: '#f1efe9', ground: '#000000', radius: 2 },
};
/** Menüde değil "Daha fazla"nın altında duran sayfalar. */
const ASIDE = ['montage', 'tools', 'stream'];
let look = { ...EMPTY, order: [], hidden: ASIDE, menu: 2, mine: {} };

const parts = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
/** Gözün gördüğü parlaklık, 0-1. */
const light = (color) => { const [r, g, b] = parts(color).map((one) => (one / 255) ** 2.2); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const mix = (a, b, share) => `#${parts(a).map((one, i) => Math.round(one + (parts(b)[i] - one) * share).toString(16).padStart(2, '0')).join('')}`;
/** Vurgu renginin üstünde koyu mu açık mı yazı okunur? */
export const inkOn = (color) => (light(color) > 0.2 ? '#14151a' : '#ffffff');
/** Üstüne beyaz yazılacak yerler için vurgu renginin yeterince koyusu. */
export const deep = (color) => { let dark = color; for (let i = 0; i < 12 && light(dark) > 0.2; i++) dark = mix(dark, '#000000', 0.12); return dark; };
/** Zemin renginden bütün yüzeyler türer; açık zeminde yazı koyulaşır. */
export function surfaces(ground) {
  const day = light(ground) > 0.3, far = day ? '#1a1b20' : '#ffffff';
  return { day, ink: ground, raised: day ? mix(ground, '#ffffff', 0.6) : mix(ground, far, 0.055), hover: mix(ground, far, 0.1), line: mix(ground, far, day ? 0.15 : 0.115), rail: mix(ground, '#000000', day ? 0.045 : 0.28), text: day ? '#1b1c21' : '#edebe5', dim: day ? '#5d5f69' : '#a0a2ad' };
}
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
const sheet = new CSSStyleSheet();
document.adoptedStyleSheets = [sheet];
function apply() {
  const { style } = document.documentElement;
  const accent = (look.follow && song) || look.accent;
  const family = (font) => `"${font.replaceAll('"', '')}", "Instrument Sans", "Segoe UI"`;
  const { day, ...tones } = surfaces(look.ground);
  for (const [name, value] of Object.entries({ lime: accent, on: inkOn(accent), ...tones, warn: day ? '#b8431a' : '#ff9466' })) style.setProperty(`--${name}`, value);
  style.setProperty('--tile', day ? '#ffffff' : '#16171c');
  // Açık zeminde sarı gibi parlak vurgu yazıda okunmaz; yazıda koyusu kullanılır.
  style.setProperty('--vivid', day && light(accent) > 0.25 ? mix(accent, '#000000', 0.5) : accent);
  style.setProperty('--radius', `${look.radius}px`);
  style.setProperty('--font', family(look.font));
  style.setProperty('--head', family(look.head || look.font));
  style.setProperty('--gap', `${look.gap}px`);
  style.setProperty('--dense', look.dense);
  document.body.classList.toggle('calm', look.calm);
  document.body.classList.toggle('daylight', day);
  style.colorScheme = day ? 'light' : 'dark';
  document.body.classList.toggle('pictured', Boolean(look.image));
  style.setProperty('--picture', look.image ? `url("${look.image}")` : 'none');
  style.setProperty('--veil', `color-mix(in srgb, ${look.ground} ${look.dim}%, transparent)`);
  style.setProperty('--haze', `${look.blur}px`);
  sheet.replaceSync(look.css);
}
let zoomed = 1;
function zoom() {
  if (zoomed === look.zoom) return;
  zoomed = look.zoom;
  attempt(() => call('ui_zoom', { scale: look.zoom }));
}
/** Eski kayıtta zemin renk değil addır; yazı tipi de seçilmediyse eski varsayılandır. */
const modern = (saved) => { const ground = saved?.ground && GROUNDS[saved.ground]?.[1]; return { ...saved, ...(ground && { ground }), ...(saved?.font === 'Segoe UI' && !saved.form && { font: EMPTY.font }), ...(saved && { form: 2 }), ...(saved?.hidden && !saved.menu && { hidden: [...new Set([...saved.hidden, ...ASIDE])], menu: 2 }) }; };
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
  toast('Görünüm ilk hâline döndü');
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
export const looks = () => [...Object.entries(READY).map(([name, theme]) => [name, theme, false]), ...Object.entries(look.mine).map(([name, theme]) => [name, theme, true])].map(([name, theme, mine]) => { const tones = surfaces(theme.ground ?? EMPTY.ground); return [name, { ...theme, ink: tones.text, line: tones.line }, mine]; });
/** Skin: renkler, yazılar, CSS ve tarayıcının biçimi bir arada. Hazır temalar biçime dokunmaz. */
const skin = () => ({ ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, look[key]])), web: shape.all() });
function wearSkin({ web, ...theme }) { look = { ...look, ...EMPTY, ...theme }; store(); if (web) shape.change({ ...shape.USUAL, ...shape.checked(web) }); }
export const wearLook = (name, mine) => (mine ? wearSkin(look.mine[name]) : wear(name));
export const skinFile = () => JSON.stringify({ bounceTema: 2, ...skin() });
export async function wearFile(file) {
  const found = JSON.parse(await file.text());
  if (![1, 2].includes(found.bounceTema)) throw 'Bu bir Bounce skini değil';
  wearSkin({ ...checked(found), web: found.web });
}
export function arrange(pages) {
  const known = look.order.filter((id) => pages.includes(id));
  return { order: [...known, ...pages.filter((id) => !known.includes(id))], hidden: look.hidden };
}
/** "Daha fazla"daki sayfayı menüye çıkarır. */
export function reveal(id) {
  if (!look.hidden.includes(id)) return;
  look = { ...look, hidden: look.hidden.filter((one) => one !== id) };
  store();
}

/** Seçilen görseli kayda sığacak boyuta indirir. */
export async function shrink(file, side = 1600, quality = 0.82, square = false) {
  const image = await createImageBitmap(file);
  // Kapak kare olmalı: ortası alınır.
  const [w, h] = square ? [Math.min(image.width, image.height), Math.min(image.width, image.height)] : [image.width, image.height];
  const scale = Math.min(1, side / Math.max(w, h));
  const canvas = new OffscreenCanvas(Math.round(w * scale), Math.round(h * scale));
  canvas.getContext('2d').drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(blob); });
}
/** Bilgisayardan tek dosya; vazgeçilirse çözülmez. */
export const pickFile = (accept) => new Promise((resolve) => el('input', { type: 'file', accept, onchange() { if (this.files[0]) resolve(this.files[0]); } }).click());

const NAMES = { toggle: 'Bounce’u aç ya da gizle', mini: 'Mini pencere', idea: 'Fikir kaydet' };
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
        this.textContent = 'Tuşlara bas…';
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
      } }, 'Değiştir');
      return el('div.list-row', {}, el('span.grow', {}, name), el('span.dim', {}, (keys[id] ?? '').replaceAll('+', ' + ')), change);
    }));
  }
  draw();
  return box;
}

let tab = 'gorunum';
const TABS = { gorunum: 'Görünüm', depolama: 'Paketler ve depolama', kisayollar: 'Kısayollar', sekmeler: 'Menü', hakkinda: 'Güncelleme ve yardım' };

/** Tarayıcı bölümü yalnızca kendi derlediğimiz tarayıcı kuruluyken vardır. */
const tabsNow = () => (outside.list.length ? { gorunum: TABS.gorunum, tarayici: 'Tarayıcı', ...TABS } : TABS);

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
    el('div.head', {}, el('h1', {}, 'Ayarlar'), el('div.row.page-tabs', {}, Object.entries(tabsNow()).map(([id, name]) => el('button.quiet', { 'aria-current': tab === id ? 'page' : null, onclick: () => { tab = id; again(); } }, name)))),
    el('div.scroll', {}, body)));
  if (!wanted) view.querySelector('.scroll').scrollTop = scroll;
}

export const slider = (name, value, [min, max, step], say, oninput) => el('label.slider', {}, name,
  el('input', { type: 'range', min, max, step, value, oninput() { this.nextElementSibling.textContent = say(Number(this.value)); oninput(Number(this.value)); } }), el('output', {}, say(value)));

let more = false;
function appearance(set) {
  const swatch = (color) => { const button = el('button.swatch', { ariaLabel: `Renk ${color}`, ariaPressed: look.accent === color, onclick: () => set({ accent: color }) }); button.style.background = color; return button; };
  const sample = (name, theme, extra, mine) => {
    const one = { ...EMPTY, ...theme }, tones = surfaces(one.ground);
    const card = el('button.theme-card', { onclick: () => { wearLook(name, mine); set({}); } }, el('span', {}, name), el('i'), extra);
    Object.assign(card.style, { background: one.ground, color: tones.text, borderColor: tones.line, borderRadius: `${one.radius}px`, fontFamily: `"${one.head || one.font}"` });
    card.querySelector('i').style.background = one.accent;
    return card;
  };
  const name = el('input', { placeholder: 'Temana ad ver', maxLength: 24, ariaLabel: 'Tema adı' });
  const keep = () => { const title = name.value.trim(); if (!title) return name.focus(); set({ mine: { ...look.mine, [title]: skin() } }); toast(`${title} kaydedildi`); };
  return el('div.settings', {},
    el('h2', {}, 'Hazır temalar'),
    el('div.themes', {}, Object.entries(READY).map(([title, theme]) => sample(title, theme)),
      Object.entries(look.mine).map(([title, theme]) => el('div.own-theme', {}, sample(title, theme, null, true), iconButton('close', `${title} temasını sil`, () => { const { [title]: _, ...mine } = look.mine; set({ mine }); })))),
    el('h2', {}, 'Vurgu rengi'),
    el('div.row.wrap', {}, ACCENTS.map(swatch), el('input', { type: 'color', value: look.accent, ariaLabel: 'Kendi rengin', onchange() { set({ accent: this.value }); } })),
    el('label.row', {}, el('input', { type: 'checkbox', checked: look.follow, onchange() { set({ follow: this.checked }, false); } }), 'Şarkı çalarken vurgu, şarkının ton rengi olsun'),
    el('h2', {}, 'Zemin'),
    el('div.row.wrap', {}, el('div.chips', {}, Object.values(GROUNDS).map(([title, color]) => el('button', { ariaPressed: look.ground === color, onclick: () => set({ ground: color }) }, title))),
      el('input', { type: 'color', value: look.ground, ariaLabel: 'Kendi zemin rengin', onchange() { set({ ground: this.value }); } })),
    el('details.more-look', { open: more, ontoggle() { more = this.open; } }, el('summary', {}, 'Yazı tipi, arka plan ve başka ayarlar'), el('div.settings', {},
    el('h2', {}, 'Arka plan görseli'),
    el('div.row.wrap', {}, el('button', { onclick: async () => { const file = await pickFile('image/*'); const image = await attempt(() => shrink(file)); if (image) set({ image }); } }, look.image ? 'Başka görsel seç' : 'Görsel seç'),
      look.image && el('button', { onclick: () => set({ image: '' }) }, 'Kaldır')),
    look.image && el('div.narrow', {}, slider('Karartma', look.dim, [0, 95, 1], (value) => `%${value}`, (dim) => set({ dim }, false)), slider('Bulanıklık', look.blur, [0, 40, 1], (value) => `${value} px`, (blur) => set({ blur }, false))),
    el('h2', {}, 'Yazı ve biçim'),
    el('div.row.wrap', {},
      el('label.field', {}, 'Yazı tipi', fontSelect(look.font, (font) => set({ font }))),
      el('label.field', {}, 'Başlıkların yazısı', fontSelect(look.head, (head) => set({ head }), { none: 'Aynı yazı', label: 'Başlıkların yazısı' }))),
    el('div.row.wrap', {}, fontAdd((font) => set({ font })), myFonts().includes(look.font) && el('button', { onclick: () => attempt(async () => { await removeFont(look.font); set({ font: EMPTY.font }); }) }, 'Bu yazıyı kaldır'),
      el('input', { placeholder: 'Windows’ta kurulu başka bir yazı', ariaLabel: 'Başka yazı tipi', onchange() { if (this.value.trim()) set({ font: this.value.trim() }); } })),
    el('div.chips', {}, [[0.84, 'Sık'], [1, 'Normal'], [1.18, 'Ferah']].map(([value, title]) => el('button', { ariaPressed: look.dense === value, onclick: () => set({ dense: value }) }, title))),
    el('div.narrow', {},
      slider('Köşeler', look.radius, [0, 18, 1], (value) => (value ? `${value} px` : 'keskin'), (radius) => set({ radius }, false)),
      slider('Harf arası', look.gap, [-0.5, 2, 0.1], (value) => `${value} px`, (gap) => set({ gap }, false)),
      el('label.slider', {}, 'Boyut', el('input', { type: 'range', min: 0.8, max: 1.4, step: 0.05, value: look.zoom, oninput() { this.nextElementSibling.textContent = `%${Math.round(this.value * 100)}`; }, onchange() { set({ zoom: Number(this.value) }, false); } }), el('output', {}, `%${Math.round(look.zoom * 100)}`))),
    el('label.row', {}, el('input', { type: 'checkbox', checked: look.calm, onchange() { set({ calm: this.checked }, false); } }), 'Animasyonları kapat'),
    el('details', { open: Boolean(look.css) }, el('summary', {}, 'Kendi CSS’in'),
      el('div.panel', {}, el('p.dim', {}, 'Bounce’un her yerini değiştirir. Renkler: --lime, --ink, --rail, --raised, --hover, --line, --text, --dim. Bir şey bozulursa Ctrl+Shift+F9 görünümü sıfırlar.'),
        el('textarea.code', { rows: 8, spellcheck: false, value: look.css, placeholder: '.tracks tr { font-size: 16px; }', onchange() { set({ css: this.value }, false); } }))),
    el('h2', {}, 'Temanı sakla ve paylaş'),
    el('div.row.wrap', {}, name, el('button', { onclick: keep }, 'Kaydet'),
      el('button', { onclick: () => attempt(async () => { if (await saveFile(`${name.value.trim() || 'Bounce teması'}.bounce-tema`, skinFile())) toast('Tema dosyası kaydedildi'); }) }, 'Dosya olarak ver'),
      el('button', { onclick: async () => {
        const file = await pickFile('.bounce-tema,.json');
        if (await attempt(() => wearFile(file).then(() => true))) set({});
      } }, 'Tema dosyası aç'), el('span.grow'), el('button', { onclick: () => set(EMPTY) }, 'İlk hâline döndür')))));
}
/** Dışarıdan gelen dosyadan yalnızca bilinen ve doğru türde alanlar alınır. */
const checked = (theme) => Object.fromEntries(Object.entries(EMPTY).map(([key, usual]) => {
  const value = theme[key];
  const fine = typeof value === typeof usual && (!String(usual).startsWith('#') || /^#[0-9a-f]{6}$/i.test(value)) && (key !== 'image' || !value || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value));
  const [least, most] = { gap: [-1, 4], dense: [0.7, 1.5], radius: [0, 40], zoom: [0.7, 1.6], dim: [0, 95], blur: [0, 40] }[key] ?? [];
  return [key, !fine ? usual : least === undefined ? value : Math.min(most, Math.max(least, value))];
}));

const keysSection = () => el('div.settings', {}, el('p.dim', {}, 'Başka programdayken de çalışır. Ctrl, Alt ya da bir F tuşu içermeli.'), keysRows());

function tabsSection(pages, set) {
  const { order, hidden } = arrange(Object.keys(pages));
  const move = (index, step) => { const next = [...order]; [next[index], next[index + step]] = [next[index + step], next[index]]; set({ order: next }); };
  return el('div.settings', {}, el('p.dim', {}, 'İşaretsizler kaybolmaz, menüde “Daha fazla”nın altına iner. Stüdyo en üsttekiyle açılır.'),
    el('div', {}, order.map((id, i) => el('div.list-row', {},
      el('label.row.grow', {}, el('input', { type: 'checkbox', checked: !hidden.includes(id), disabled: !hidden.includes(id) && order.length - hidden.length === 1, onchange() { set({ hidden: this.checked ? hidden.filter((one) => one !== id) : [...hidden, id] }); } }), pages[id][0]),
      i > 0 && iconButton('up', `${pages[id][0]} sekmesini öne al`, () => move(i, -1)), i < order.length - 1 && iconButton('down', `${pages[id][0]} sekmesini geri al`, () => move(i, 1))))));
}

const about = () => el('div.settings', {},
  el('h2', {}, 'Güncelleme'), el('div.update-box', {}, update.section()),
  el('h2', {}, 'Bir şey mi bozuldu?'),
  el('div.list-row', {}, el('div.grow', {}, el('div', {}, 'Sorun bildir'), el('div.dim', {}, 'Son hataları ve bilgisayarın özelliklerini toplar, kopyalayıp gönderirsin.')), el('button', { onclick: openReport }, 'Rapor hazırla')),
  el('h2', {}, 'Hakkında'),
  el('p', {}, 'Şarkıların, videoların, sözlerin ve fikirlerin bu bilgisayarda durur; bir yere ancak sen yüklersen gider.'),
  el('div.list-row', {}, el('div.grow', {}, el('div', {}, 'Bounce açık kaynak'), el('div.dim', {}, 'GPL-3.0. Kodu, skinler ve yenilikler GitHub’da.')), el('button', { onclick: () => attempt(() => call('link_open', { name: 'bounce' })) }, 'GitHub’da aç')),
  el('h2', {}, 'İçindeki açık kaynak işler'),
  el('div', {}, [
    ['FilmCraft', 'Montaj masası ve video çıkarma motoru. ArtCraft ekibi, MIT / Apache-2.0', 'filmcraft'],
    ['EasyList ve EasyPrivacy', 'Reklam ve izleyici listeleri. EasyList ekibi, GPL-3.0'],
    ['scam', 'SoundCloud hesap değiştirici. Özgün hâli sad, bu sürüm Kuzuw, MIT', 'scam'],
    ['whisper.cpp ve Whisper', 'Söz çıkarma. ggml ekibi ve OpenAI, MIT'], ['stems.cpp, Mel-Band RoFormer, HTDemucs', 'Vokal ayırma. MIT'], ['LAME', 'MP3 çıkarma. LAME ekibi, LGPL; ayrı bir program olarak gelir, kaynağı ve lisansı kurulum klasöründe'], ['Yazı tipleri', 'Bounce’la gelen 45 yazı tipi Google Fonts’tan, SIL Open Font License; lisansları uygulamanın içinde'], ['Tauri, Symphonia', 'Uygulama kabuğu ve ses açma. MIT, Apache-2.0, MPL-2.0'], ['Tam liste', 'Herkesin adı, lisansı ve Bounce’taki yeri', 'bounce-isler'],
  ].map(([title, text, link]) => el('div.list-row', {}, el('div.grow', {}, el('div', {}, title), el('div.dim', {}, text)), link && el('button', { onclick: () => attempt(() => call('link_open', { name: link })) }, 'Sayfası')))));
