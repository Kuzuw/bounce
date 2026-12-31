/** Tarayıcının biçimi: sekmeler, çubuk ve yeni sekme nasıl dursun. Renk ve yazı theme.js'tedir. */
import { tx } from '../words.js';
import { call } from '../backend.js';

/** Her ayarın ilk hâli. Buraya eklenen, ayar sayfasında ve tema dosyasında kendiliğinden geçerli olur. */
export const USUAL = {
  tabs: 'ust', tabLook: 'klasik', tabWidth: 216, tabClose: 'her', sideWidth: 220, mark: true, chip: true,
  barHeight: 44, whereWidth: 860, whereLook: 'hap', whereSide: 'orta', fullUrl: false,
  home: false, steps: true, reload: true, star: true, downloads: true, exts: true, extsOff: [],
  favbar: 'yok', favbarNames: true,
  ask: true, askWidth: 620, spot: 'orta', clock: 'yok', clockSize: 64, hello: '',
  tiles: true, tileCount: 12, tileCols: 6, tileSize: 52, tileLook: 'kutu', tileNames: true, wave: false,
  backdrop: '', backdropDim: 35, newUrl: '', homeUrl: '', ownMark: '',
};
/** Seçmeli ayarların alabileceği değerler; dosyadan gelen temada başkası kabul edilmez. */
export const PICKS = {
  tabs: { ust: tx('Üstte'), yan: tx('Solda') },
  tabLook: { klasik: tx('Klasik'), hap: tx('Hap'), kutu: tx('Kutu'), cizgi: tx('Altı çizili') },
  tabClose: { her: tx('Hep'), ustunde: tx('Üstüne gelince'), yok: tx('Hiç') },
  whereLook: { hap: tx('Yuvarlak'), kose: tx('Köşeli'), cizgi: tx('Çerçeveli'), duz: tx('Zeminsiz') },
  whereSide: { sol: tx('Solda'), orta: tx('Ortada') },
  favbar: { yok: tx('Gizli'), yeni: tx('Yeni sekmede'), her: tx('Hep') },
  spot: { ust: tx('Yukarıda'), orta: tx('Ortada'), alt: tx('Aşağıda') },
  clock: { yok: tx('Yok'), saat: tx('Saat'), tarih: tx('Saat ve gün') },
  tileLook: { kutu: tx('Kutu'), daire: tx('Daire'), kart: tx('Kart'), bos: tx('Zeminsiz') },
};
/** Sayıların [en az, en çok, adım] değerleri. */
export const RANGES = {
  tabWidth: [90, 320, 2], sideWidth: [140, 420, 4], barHeight: [36, 60, 1], whereWidth: [320, 2400, 20], askWidth: [320, 1100, 10], clockSize: [28, 160, 2],
  tileCount: [4, 60, 1], tileCols: [3, 12, 1], tileSize: [32, 104, 2], backdropDim: [0, 90, 1],
};

let kept = {}, timer;
export const ready = call('data_load', { name: 'shape' }).catch(() => null).then((saved) => { kept = saved ?? {}; });
export const shape = (key) => kept[key] ?? USUAL[key];
export const all = () => Object.fromEntries(Object.keys(USUAL).map((key) => [key, shape(key)]));
const hears = new Set();
export const onchange = hears;
export function change(values) {
  // Yalnızca ilk hâlinden farklı olan saklanır; sonraki sürümde değişen varsayılan herkese ulaşsın.
  const next = Object.entries({ ...kept, ...values }).filter(([key, value]) => key in USUAL && JSON.stringify(value) !== JSON.stringify(USUAL[key]));
  kept = Object.fromEntries(next);
  clearTimeout(timer);
  timer = setTimeout(() => call('data_save', { name: 'shape', value: kept }).catch(() => {}), 500);
  wear();
}
/** Dosyadan gelen biçimden yalnızca bilinen ve doğru türde olan alınır. */
export function checked(values) {
  return Object.fromEntries(Object.entries(USUAL).flatMap(([key, usual]) => {
    let value = values?.[key];
    if (typeof value !== typeof usual || Array.isArray(value) !== Array.isArray(usual)) return [];
    if (PICKS[key] && !Object.hasOwn(PICKS[key], value)) return [];
    if (RANGES[key]) value = Math.min(RANGES[key][1], Math.max(RANGES[key][0], value));
    if (['backdrop', 'ownMark'].includes(key) && value && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return [];
    if (['newUrl', 'homeUrl'].includes(key) && value && !/^https?:\/\//i.test(value)) return [];
    if (key === 'extsOff') value = value.filter((one) => typeof one === 'string').slice(0, 50);
    return [[key, typeof value === 'string' && key === 'hello' ? value.slice(0, 80) : value]];
  }));
}

export const reset = () => change(USUAL);

/** Biçimi sayfaya giydirir; gerisini browser.css yapar. */
export function wear() {
  const { body } = document, { style } = document.documentElement;
  for (const key of ['tabs', 'tabLook', 'tabClose', 'whereLook', 'whereSide', 'spot', 'tileLook']) body.dataset[key] = shape(key);
  for (const [name, key, unit] of [['tab-width', 'tabWidth', 'px'], ['side-width', 'sideWidth', 'px'], ['bar-height', 'barHeight', 'px'], ['where-width', 'whereWidth', 'px'], ['ask-width', 'askWidth', 'px'], ['clock-size', 'clockSize', 'px'], ['tile-cols', 'tileCols', ''], ['tile-size', 'tileSize', 'px'], ['backdrop-dim', 'backdropDim', '%']]) style.setProperty(`--${name}`, `${shape(key)}${unit}`);
  body.classList.toggle('no-mark', !shape('mark'));
  body.classList.toggle('no-tile-names', !shape('tileNames'));
  for (const run of hears) run();
}
