import { tx, heard, locale } from './words.js';
/** Kullanıcının seçtiği vurgu rengi; tuvallerde kullanılır. */
export const accent = () => document.documentElement.style.getPropertyValue('--lime') || '#d4f53c';

/** el('button.main', { onclick }, 'Yaz', başkaEleman) */
export function el(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (name.startsWith('on') || name in node) node[name] = value;
    else node.setAttribute(name, value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const SHAPES = {
  play: ['M6 4v12l10-6z', true],
  pause: ['M5 4h4v12H5zM11 4h4v12h-4z', true],
  stop: ['M5 5h10v10H5z', true],
  dot: ['M10 5a5 5 0 1 1 0 10 5 5 0 0 1 0-10', true],
  next: ['M4 4.5v11l8-5.5zM13.5 4.5H16v11h-2.5z', true],
  prev: ['M16 4.5v11L8 10zM4 4.5h2.5v11H4z', true],
  more: ['M4 10h.01M10 10h.01M16 10h.01'],
  folder: ['M3 5h5l2 2h7v9H3z'],
  close: ['m5 5 10 10M15 5 5 15'],
  add: ['M10 4v12M4 10h12'],
  search: ['M9 3.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11M13 13l4 4'],
  up: ['m5 12 5-5 5 5'],
  down: ['m5 8 5 5 5-5'],
  left: ['m12 5-5 5 5 5'],
  back: ['M16 10H4.5M9.5 5l-5 5 5 5'],
  forward: ['M4 10h11.5M10.5 5l5 5-5 5'],
  reload: ['M16 10a6 6 0 1 1-1.8-4.3L16 7.5M16 3.5v4h-4'],
  star: ['m10 3 2.1 4.5 4.9.6-3.6 3.4.9 4.9-4.3-2.4-4.3 2.4.9-4.9L3 8.1l4.9-.6z'],
  download: ['M10 3v9.5M6.5 9.5 10 13l3.5-3.5M4 13v4h12v-4'],
  clock: ['M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14M10 6v4.2l2.8 1.8'],
  shield: ['M10 2.8l6 2.2v4.6c0 3.7-2.5 6.300-6 7.600-3.500-1.300-6-3.900-6-7.600V5z'],
  mask: ['M2.5 9.5h15M5 9.5l1.2-5h7.6l1.2 5M6.3 12a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6M13.7 12a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6M8.6 14c.8-.6 2-.6 2.8 0'],
  home: ['M3 9.5 10 3.5l7 6M5 8.5V16h10V8.5M8.5 16v-4h3v4'],
  plug: ['M8 3.5a1.8 1.8 0 0 1 3.600 0V5H15v3.400h1a1.8 1.8 0 0 1 0 3.600h-1V16h-3.700v-1a1.700 1.700 0 0 0-3.400 0v1H4v-3.900h1a1.700 1.700 0 0 0 0-3.400H4V5h4z'],
  brush: ['M16.500 3.500 9 11M7.500 11.500a2.600 2.600 0 0 1 2.200 3.600c-.7 1.500-3 1.900-6.200 1.400 1.400-.7 1-1.700 1.300-3a2.700 2.700 0 0 1 2.700-2zM16.500 3.500c-3 .6-5.700 2.700-7.500 6.500l1.500 1.500c3.600-1.900 5.500-5 6-8z'],
  file: ['M5 3h6.5L15 6.5V17H5zM11.5 3v3.5H15'],
  blank: ['M10 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5'],
  mute: ['M3 8v4h3l4 3.5v-11L6 8zM13.5 8l4 4M17.5 8l-4 4'],
  larger: ['M9 3.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11M13 13l4 4M9 6.8v4.4M6.8 9h4.4'],
  smaller: ['M9 3.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11M13 13l4 4M6.8 9h4.4'],
  print: ['M6 7.5V3h8v4.5M6 14H3.5V7.5h13V14H14M6 11.5h8V17H6z'],
  edit: ['m4 16 .8-3.4L13 4.4l2.6 2.6-8.2 8.2zM11.4 6l2.6 2.6'],
  copy: ['M7 7h9v9H7zM4 13V4h9'],
  undo: ['M7 5 3.5 8.5 7 12M4 8.5h8a4 4 0 0 1 0 8H9'],
  redo: ['m13 5 3.5 3.5L13 12M16 8.5H8a4 4 0 0 0 0 8h3'],
  split: ['M10 3v14M6 7l-3 3 3 3M14 7l3 3-3 3'],
  trash: ['M4 6h12M8 6V4h4v2M5.5 6l.8 10h7.4l.8-10'],
  dice: ['M4 4h12v12H4zM7.5 7.5h.01M12.5 12.5h.01M10 10h.01M12.5 7.5h.01M7.5 12.5h.01'],
  full: ['M4 8V4h4M12 4h4v4M16 12v4h-4M8 16H4v-4'],
  panels: ['M3 4h14v12H3zM7.5 4v12M12.5 4v12'],
  help: ['M7.5 7.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.8-1.1 1.8M10 14.5h.01M10 2.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15'],
  library: ['M3 5h9M3 10h7M3 15h5M16.5 4v10M16.5 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0'],
  ideas: ['M10 2.5A2.5 2.5 0 0 1 12.5 5v5a2.5 2.5 0 0 1-5 0V5A2.5 2.5 0 0 1 10 2.5M4.5 10a5.5 5.5 0 0 0 11 0M10 15.5v2'],
  editor: ['M3 8.5v3M6.5 5.5v9M10 3v14M13.5 6.5v7M17 8.5v3'],
  compare: ['M10 3v14M3 6.5 7 5v10l-4-1.5zM17 6.5 13 5v10l4-1.5z'],
  visual: ['M10 7a3 3 0 1 1 0 6 3 3 0 0 1 0-6M10 2v2.2M10 15.8V18M2 10h2.2M15.8 10H18M4.4 4.4l1.5 1.5M14.1 14.1l1.5 1.5M4.4 15.6l1.5-1.5M14.1 5.9l1.5-1.5'],
  grab: ['M4 3.5v7l6-3.5zM14 3v9M11 9.5l3 3 3-3M4 16.5h13'],
  montage: ['M3 4h14v12H3zM3 8h14M7 4v4M13 4v4M8.5 10.3v3.4l3-1.7z'],
  photocraft: ['M10 3 3 6.5 10 10l7-3.5zM3 10l7 3.5 7-3.5M3 13.5 10 17l7-3.5'],
  lightcraft: ['M10 2.7c3 3.400 5 6 5 8.600a5 5 0 0 1-10 0c0-2.600 2-5.200 5-8.600M10 13.700a2.400 2.400 0 0 0 2.400-2.400'],
  effectcraft: ['M8 3.5 9.6 8 14 9.5 9.6 11 8 15.5 6.4 11 2 9.5 6.4 8zM15 3v4M13 5h4M15.5 13.5v3M14 15h3'],
  lynx: ['M3 4h14v12H3zM3 8h14M3 12h14M5.5 6h4M8 10h5M11.5 14H15'],
  tools: ['M7.5 3h5l3 14h-11zM10 13l4.5-7.5M5.5 13h9'],
  shorts: ['M6 2.5h8v15H6zM9 7.7v4.6l3.3-2.3z'],
  beat: ['M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z'],
  cover: ['M3 3h14v14H3zM3 14l4-4 4 4 2.5-2.5L17 15M13 7h.01'],
  stream: ['M3 11.5V14M5.5 9.5V14M8 7.5V14M10.5 6v8h4.7a2.7 2.7 0 0 0 .5-5.35A5.2 5.2 0 0 0 10.5 6'],
  site: ['M10 2.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15M2.5 10h15M10 2.5c2.2 2 3.2 4.8 3.2 7.5s-1 5.5-3.2 7.5c-2.2-2-3.2-4.8-3.2-7.5s1-5.5 3.2-7.5'],
  flag: ['M5 17.5V3M5 3.5h9.5L12 7.25 14.5 11H5'],
  settings: ['M3 6h7M14 6h3M3 14h3M10 14h7M14 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M10 14a2 2 0 1 1-4 0 2 2 0 0 1 4 0'],
  heart: ['M10 16.5S3 12.5 3 7.8A3.7 3.7 0 0 1 10 6a3.7 3.7 0 0 1 7 1.8c0 4.7-7 8.7-7 8.7'],
  repost: ['M4 11V7a2 2 0 0 1 2-2h9M12.5 2.5 15 5l-2.5 2.5M16 9v4a2 2 0 0 1-2 2H5M7.5 17.5 5 15l2.5-2.5'],
  comment: ['M3 4h14v9.5H9L5.5 17v-3.5H3z'],
  volume: ['M3 8v4h3l4 3.5v-11L6 8zM13 7.5a3.5 3.5 0 0 1 0 5M15.2 5a7 7 0 0 1 0 10'],
  export: ['M10 12.5V3M6.5 6 10 2.5 13.5 6M4 11v6h12v-6'],
  link: ['M8 5H4v11h11v-4M11 3.5h5.5V9M16 4l-7 7'],
  notes: ['M3 14h4M7 10h4M11 6h3M14 12h3'],
  list: ['M3 5h14M3 10h14M3 15h14'],
  grid: ['M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z'],
  pin: ['M7 3h6l-.8 5 2.8 3H5l2.8-3zM10 11v6'],
};

export function icon(name) {
  const [path, solid] = SHAPES[name];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  if (solid) svg.classList.add('solid');
  const shape = document.createElementNS(svg.namespaceURI, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

export function iconButton(name, label, onclick) {
  return el('button.icon', { title: label, ariaLabel: label, onclick }, icon(name));
}

export const clearToast = () => document.getElementById('toasts').replaceChildren();

/** Kısa bilgi; `action` verilirse yanında düğmesi olur. */
export function toast(text, { error = false, action, run } = {}) {
  const box = el(`div.toast${error ? '.error' : ''}`, {}, el('span.grow', {}, heard(text)));
  const close = () => box.remove();
  if (action) box.append(el('button', { onclick: () => { close(); run(); } }, action));
  // Eski bilginin "Geri al"ı yeni değişikliği geri almasın diye hep tek kutu durur.
  document.getElementById('toasts').replaceChildren(box);
  setTimeout(close, error || action ? 9000 : 4000);
}

/** Kullanıcıya gösterilen her hata buraya da haber verilir (günlük). */
export const onfail = new Set();
/** Hata olursa kullanıcıya gösterir ve undefined döner. */
export async function attempt(work) {
  try {
    return await work();
  } catch (error) {
    console.error(error);
    for (const callback of [...onfail]) callback(error);
    toast(typeof error === 'string' ? error : error?.message ?? tx('Bir şeyler ters gitti'), { error: true });
  }
}

export function time(seconds, digits = 0) {
  const safe = Math.max(0, seconds || 0);
  const minutes = Math.floor(safe / 60);
  const rest = (digits ? safe % 60 : Math.floor(safe % 60)).toFixed(digits);
  return `${minutes}:${rest.padStart(digits ? digits + 3 : 2, '0')}`;
}

/** Ekran yoğunluğuna göre boyutlanmış 2B çizim alanı. */
export function surface(canvas) {
  const scale = window.devicePixelRatio || 1;
  const { clientWidth: width, clientHeight: height } = canvas;
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
  const g = canvas.getContext('2d');
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, width, height);
  return { g, width, height };
}

const dayTime = () => document.documentElement.style.colorScheme === 'light';
/**
 * Tonun rengi. Beşli çemberinde yan yana duran, yani karışıma uyan tonlar yan yana
 * renkler alır; minör, ilgili majörüyle aynı rengin koyusudur. Fm turuncuysa Cm sarıya kayar.
 */
export function keyColor(key, alpha = 1) {
  if (!key) return `rgb(125 128 140 / ${alpha})`;
  const major = key.minor ? key.tonic + 3 : key.tonic;
  const hue = ((major * 7) % 12) * 30 + 25;
  const light = dayTime() ? (key.minor ? 0.5 : 0.58) : key.minor ? 0.74 : 0.82;
  return `oklch(${light} 0.135 ${hue} / ${alpha})`;
}
/** "F#m" -> { tonic: 6, minor: true }; tanınmazsa undefined. */
export function keyOf(name) {
  const [, letter, mark, minor] = /^\s*([A-Ga-g])\s*([#♯b♭]?)\s*(m|min|minor|minör)?(?!aj)/.exec(name ?? '') ?? [];
  if (!letter) return undefined;
  const tonic = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter.toUpperCase()] + (/[#♯]/.test(mark) ? 1 : mark ? -1 : 0);
  return { tonic: (tonic + 12) % 12, minor: Boolean(minor) };
}

const overviewColors = (done, key) => [keyColor(key), keyColor(key, done > 0 ? 0.32 : 0.7)];
/** Tuvallerde en son ne çizili olduğu. */
const painted = new WeakMap();
/** Görüntüyü belirleyen her şey: boyut, renkler ve boyanan çubuk sayısı. */
function overviewLook(canvas, overview, done, key) {
  const { clientWidth: width, clientHeight: height } = canvas, bars = Math.floor(width / 3);
  return [width, height, window.devicePixelRatio, overview?.length, Math.min(bars, Math.max(0, Math.ceil(done * bars))), ...overviewColors(done, key)].join();
}
/** Kütüphane ve çalardaki dalga formu. `done` 0-1: çalınmış kısım; `key`: rengini veren ton. */
export function drawOverview(canvas, overview, done = 0, key) {
  const { g, width, height } = surface(canvas);
  painted.set(canvas, { overview, look: overviewLook(canvas, overview, done, key) });
  if (!overview?.length) return;
  const bars = Math.floor(width / 3), [on, off] = overviewColors(done, key);
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * overview.length) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * overview.length) / bars));
    let peak = 0;
    for (let k = from; k < to; k++) peak = Math.max(peak, overview[k]);
    const size = Math.max(1.5, (peak / 255) ** 2 * height);
    g.fillStyle = i / bars < done ? on : off;
    g.fillRect(i * 3, (height - size) / 2, 2, size);
  }
}
/** Çalarken ilerleyen dalga: yeni bir çubuk boyanmayacaksa tuvale dokunulmaz. */
export function moveOverview(canvas, overview, done = 0, key) {
  const last = painted.get(canvas);
  if (last?.overview !== overview || last.look !== overviewLook(canvas, overview, done, key)) drawOverview(canvas, overview, done, key);
}

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (key) => (key ? NOTES[key.tonic] + (key.minor ? 'm' : '') : '–');
/** Vuruşu belirsiz dosyada (konuşma, ortam sesi) tahmin göstermek yanıltır. */
export const bpmName = (tempo) => (tempo?.confidence > 0.25 ? String(tempo.bpm) : '–');
export const lufsName = (loudness) => (loudness?.lufs == null ? '–' : loudness.lufs.toFixed(1));
export const baseName = (name) => name.replace(/\.[^.]+$/, '');

/** Uzun sayılar: 1.240, 12,4 B, 3,1 Mn. */
export const count = (value) => (value == null ? '–' : Number(value).toLocaleString(locale, value >= 1e4 ? { notation: 'compact', maximumFractionDigits: 1 } : {}));
/** "3 gün önce". */
export function ago(at) {
  const seconds = (new Date(at) - Date.now()) / 1000, say = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const [unit, size] = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]].find(([, one]) => Math.abs(seconds) >= one) ?? ['second', 1];
  return unit === 'second' ? tx('az önce') : say.format(Math.round(seconds / size), unit);
}

/** Bir düğmenin altında ya da farenin yanında açılan menü. `items`: [ad, iş, simge?, ipucu?] ya da null (çizgi). */
export function menu(place, items) {
  document.querySelector('.menu')?.remove();
  const box = el('div.menu', { role: 'menu', popover: 'auto', ontoggle(event) { if (event.newState === 'closed') box.remove(); } }, items.filter((one) => one !== undefined && one !== false).map((one) => (one ? el('button.quiet', { role: 'menuitem', title: one[3] ?? null, onclick() { box.hidePopover(); one[1](); } }, one[0]) : el('hr'))));
  document.body.append(box);
  box.showPopover();
  const spot = place instanceof Element ? place.getBoundingClientRect() : { left: place.clientX, right: place.clientX, top: place.clientY, bottom: place.clientY };
  const { offsetWidth: width, offsetHeight: height } = box;
  const down = spot.bottom + 4 + height < innerHeight;
  Object.assign(box.style, { left: `${Math.max(8, Math.min(spot.left, innerWidth - width - 8))}px`, top: `${Math.max(8, down ? spot.bottom + 4 : spot.top - height - 4)}px` });
  box.querySelector('button')?.focus({ focusVisible: false });
  box.onkeydown = (event) => {
    const all = [...box.querySelectorAll('button')], step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) { event.preventDefault(); all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus(); }
  };
}

/** Ortada açılan pencere; `build(close)` içeriğini verir. Kapanınca kendini siler. */
export function dialog(spec, build, onclose = () => {}) {
  const box = el(`dialog.${spec}`, { onclose() { box.remove(); onclose(box.returnValue); } });
  box.append(...[build((value = '') => box.close(value))].flat().filter(Boolean));
  document.body.append(box);
  box.showModal();
  return box;
}
export const field = (name, input) => el('label.field', {}, name, input);
export const choice = (value, list, onchange = () => {}, props = {}) => el('select', { onchange() { onchange(this.value); }, ...props }, list.map(([id, title]) => el('option', { value: id, selected: String(id) === String(value) }, title)));
/** Birkaç seçenekten biri. */
export function segments(value, list, onchange, label) {
  const box = el('div.switch', { role: 'group', ariaLabel: label }, list.map(([id, name]) => el('button', { type: 'button', ariaPressed: id === value, title: name instanceof Node ? name.ariaLabel : null, onclick() { for (const one of box.children) one.ariaPressed = String(one === this); onchange(id); } }, name)));
  return box;
}
