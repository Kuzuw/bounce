/** Görünümün verisi ve hesabı: hazır temalar, renkler, skin dosyasındaki alanlar. Uygulamanın geri kalanına bağlı değildir;
    Chromium sürümünün yeni sekmesi de bu dosyayı kullanır (engine/chromium/prepare.py kopyalar). */
import { tx } from './words.js';
import { el } from './dom.js';

export const ACCENTS = ['#d4f53c', '#5dff8f', '#3ddbc1', '#4cc9f0', '#7c9cff', '#b28dff', '#ff7ac8', '#ff2e88', '#ff5a5f', '#ff6a3d', '#ff9f43', '#ffd23f', '#f1efe9'];
export const GROUNDS = { komur: [tx('Kömür'), '#14151a'], siyah: [tx('Siyah'), '#000000'], lacivert: [tx('Lacivert'), '#0d1220'], murdum: [tx('Mürdüm'), '#17101c'], kahve: [tx('Kahve'), '#17130f'], orman: [tx('Orman'), '#0e1613'], bordo: [tx('Bordo'), '#1b0f12'], petrol: [tx('Petrol'), '#0b1719'], gri: [tx('Gri'), '#232427'], pembe: [tx('Toz pembe'), '#f6e9ec'], buz: [tx('Buz mavisi'), '#e9f0f5'], krem: [tx('Krem'), '#f0eadd'], beyaz: [tx('Beyaz'), '#f7f7f8'] };
export const EMPTY = { accent: ACCENTS[0], ground: GROUNDS.komur[1], font: 'Instrument Sans', head: '', gap: 0, dense: 1, radius: 8, zoom: 1, image: '', dim: 60, blur: 0, follow: false, calm: false, css: '' };
export const READY = {
  Bounce: {}, 'Gece yolu': { accent: '#ff7ac8', ground: '#120d1f', radius: 14 }, Buz: { accent: '#8fe3ff', ground: '#0b141b', radius: 6 },
  Terminal: { accent: '#5dff8f', ground: '#050805', font: 'JetBrains Mono', radius: 0 }, Kor: { accent: '#ff6a3d', ground: '#17100d', radius: 10 },
  Kulüp: { accent: '#ff2e88', ground: '#08060f', font: 'Chakra Petch', head: 'Michroma', radius: 2 }, Kaset: { accent: '#ff9f43', ground: '#1b1512', font: 'Space Mono', head: 'VT323', radius: 0 },
  Beton: { accent: '#ffffff', ground: '#1c1d1f', font: 'Archivo Narrow', head: 'Anton', radius: 0 }, Orman: { accent: '#9bd17a', ground: '#0e1613', font: 'Manrope', head: 'Young Serif', radius: 12 }, Karabasan: { accent: '#c40018', ground: '#070506', head: 'Pirata One', radius: 0 },
  Dergi: { accent: '#d1121b', ground: '#f6f3ee', font: 'Manrope', head: 'Gloock', radius: 0 }, Şeker: { accent: '#e0457b', ground: '#f6e9ec', font: 'Outfit', head: 'Pacifico', radius: 18 },
  Kâğıt: { accent: '#c8452d', ground: '#f0eadd', font: 'Georgia', radius: 4 }, Pamuk: { accent: '#6a5cff', ground: '#f7f7f8', radius: 16 }, Mürekkep: { accent: '#f1efe9', ground: '#000000', radius: 2 },
};

const parts = (color) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
/** Gözün gördüğü parlaklık, 0-1. */
export const light = (color) => { const [r, g, b] = parts(color).map((one) => (one / 255) ** 2.2); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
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
/** Dışarıdan gelen dosyadan yalnızca bilinen ve doğru türde alanlar alınır. */
export const checked = (theme) => Object.fromEntries(Object.entries(EMPTY).map(([key, usual]) => {
  const value = theme[key];
  const fine = typeof value === typeof usual && (!String(usual).startsWith('#') || /^#[0-9a-f]{6}$/i.test(value)) && (key !== 'image' || !value || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value));
  const [least, most] = { gap: [-1, 4], dense: [0.7, 1.5], radius: [0, 40], zoom: [0.7, 1.6], dim: [0, 95], blur: [0, 40] }[key] ?? [];
  return [key, !fine ? usual : least === undefined ? value : Math.min(most, Math.max(least, value))];
}));


const sheet = new CSSStyleSheet();
document.adoptedStyleSheets = [sheet];
/** Görünümü sayfaya giydirir. `accent`: şarkıya uyan vurgu gibi, görünümdekinin yerine geçen renk. */
export function dress(look, accent = look.accent) {
  const { style } = document.documentElement;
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
