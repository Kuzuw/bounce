/** Yazı tipleri: Bounce'la gelenler, Windows'unkiler ve kullanıcının ekledikleri. Bütün sayfalar bu listeyi kullanır. */
import { tx } from './words.js';
import { call } from './backend.js';
import { attempt, el, toast } from './dom.js';

/** Bounce'la gelenler, türlerine göre. Dosyanın adı, adın boşluksuz hâlidir. */
const BUNDLED = {
  Düz: ['Instrument Sans', 'Inter', 'Space Grotesk', 'Manrope', 'Outfit', 'Sora', 'DM Sans', 'Poppins', 'Syne', 'Bricolage Grotesque', 'Archivo Narrow', 'Unbounded'],
  'Dar ve afiş': ['Anton', 'League Gothic', 'Six Caps', 'Bebas Neue', 'Oswald', 'Teko', 'Staatliches', 'Bungee', 'Righteous'],
  Tırnaklı: ['Instrument Serif', 'Fraunces', 'Young Serif', 'Gloock', 'Cormorant Garamond'],
  'Daktilo ve piksel': ['JetBrains Mono', 'Space Mono', 'Major Mono Display', 'VT323', 'Press Start 2P', 'Handjet'],
  Gelecek: ['Michroma', 'Chakra Petch', 'Tektur', 'Audiowide', 'Monoton'],
  'El yazısı': ['Caveat', 'Shadows Into Light', 'Pacifico'],
  'Gotik ve bozuk': ['Pirata One', 'Grenze Gotisch', 'Rubik Glitch', 'Rubik Wet Paint', 'Nosifer'],
};
const WINDOWS = ['Segoe UI', 'Bahnschrift', 'Franklin Gothic Medium', 'Trebuchet MS', 'Verdana', 'Candara', 'Corbel', 'Arial Black', 'Impact', 'Georgia', 'Constantia', 'Palatino Linotype', 'Times New Roman', 'Cascadia Code', 'Consolas', 'Courier New', 'Comic Sans MS', 'Ink Free', 'Segoe Print', 'Segoe Script', 'Gabriola'];
const COMES = Object.values(BUNDLED).flat();
/** Seçilebilen bütün adlar; kullanıcının ekledikleri başa gelir. */
export const FONTS = [...COMES, ...WINDOWS];
/** Tuvale yazılacak yazı tipi yüklenmeden çizilirse yanlış harf görünür. */
export const bundledReady = () => Promise.allSettled(COMES.map((font) => document.fonts.load(`40px "${font}"`, 'Aağİ')));

// --- Kullanıcının kendi yazı tipleri: eklenen dosyalar ve uygulamada çizilenler ---
const faces = new Map();
const familyOf = (file) => file.replace(/\.[^.]+$/, '');

async function open(file) {
  const family = familyOf(file);
  const face = new FontFace(family, await call('font_read', { name: file }));
  await face.load();
  if (faces.has(family)) document.fonts.delete(faces.get(family).face);
  document.fonts.add(face);
  faces.set(family, { face, file });
  if (!FONTS.includes(family)) FONTS.unshift(family);
  return family;
}
let loading;
/** Bozuk bir dosya ötekileri engellemesin. */
export const loadFonts = () => (loading ??= call('fonts_list').then((files) => Promise.allSettled(files.map(open))).catch(() => {}));

export const myFonts = () => [...faces.keys()];
/** Eklenen son yazı tipinin adı; vazgeçilirse undefined. */
export async function addFonts() {
  let last;
  for (const file of await call('font_add')) {
    try { last = await open(file); } catch { await call('font_remove', { name: file }); throw tx('Bu yazı tipi dosyası açılamadı'); }
  }
  return last;
}
export async function saveFont(family, bytes) {
  const path = await call('font_save', bytes, { headers: { 'x-name': encodeURIComponent(`${family}.ttf`) } });
  await open(`${family}.ttf`);
  return path;
}
export async function removeFont(family) {
  const { face, file } = faces.get(family);
  await call('font_remove', { name: file });
  document.fonts.delete(face);
  faces.delete(family);
  FONTS.splice(FONTS.indexOf(family), 1);
}

const option = (font, value, name = font) => { const one = el('option', { value: font, selected: font === value }, name); if (font) one.style.fontFamily = `"${font}"`; return one; };
/** Her adı kendi harfleriyle gösteren seçim kutusu. `none`: "seçilmedi"nin adı; verilmezse o seçenek olmaz. */
export function fontSelect(value, onpick, { none, label = tx('Yazı tipi') } = {}) {
  const mine = myFonts();
  const known = !value || FONTS.includes(value);
  const box = el('select', { ariaLabel: label, onchange() { this.style.fontFamily = this.value ? `"${this.value}"` : ''; onpick(this.value); } },
    none !== undefined && option('', value, none), !known && option(value, value),
    [...(mine.length ? [[tx('Senin yazı tiplerin'), mine]] : []), ...Object.entries(BUNDLED), ['Windows', WINDOWS]].map(([title, fonts]) => el('optgroup', { label: tx(title) }, fonts.map((font) => option(font, value)))));
  if (value) box.style.fontFamily = `"${value}"`;
  return box;
}
/** Bilgisayardan yazı tipi dosyası ekleyen düğme; eklenen hemen seçilir. */
export const fontAdd = (onpick) => el('button', { title: tx('TTF, OTF ya da WOFF dosyası'), onclick: async () => { const font = await attempt(addFonts); if (font) { onpick(font); toast(tx`${font} eklendi`); } } }, tx('Dosyadan ekle'));
