/** Pencerenin kendisi: sekme düzeni, çubuk ve renkler. Tarayıcının ayarlarını okur ve yazar. */
import { light, surfaces } from './look.js';

/** Çerçevenin giydiği beş renk: şerit, çubuk, yazı, soluk yazı, vurgu. theme_service.cc bu sırayla okur. */
export function tokens({ ground, accent }) {
  const tones = surfaces(ground);
  // Simsiyah zeminin koyusu olmaz; öndeki sekme belli olsun diye şerit bu kez açığı giyer.
  const strip = light(ground) < 0.001 ? tones.raised : tones.rail;
  return [strip, tones.ink, tones.text, tones.dim, accent].map((one) => one.slice(1).toLowerCase()).join(' ');
}

/** helium_layout_state_controller.h > HeliumLayoutType */
export const LAYOUTS = { ust: 0, tek: 1, yan: 2, akilli: 3 };
export const SKIN = 'helium.browser.bounce_skin';
const PREFS = {
  layout: 'helium.browser.layout', right: 'helium.browser.vertical_right_aligned', zen: 'helium.browser.zen_mode',
  centered: 'helium.browser.centered_location_bar', minimal: 'helium.browser.minimal_location_bar',
  back: 'helium.browser.show_back_button', forward: 'browser.show_forward_button', reload: 'helium.browser.show_reload_button', exts: 'helium.browser.show_extensions_button',
  home: 'browser.show_home_button', homepage: 'homepage', homeIsNew: 'homepage_is_newtabpage', favbar: 'bookmark_bar.show_on_all_tabs', skin: SKIN,
};
const api = globalThis.chrome?.settingsPrivate;
const ask = (name, ...args) => new Promise((resolve, reject) => api[name](...args, (answer) => { const { lastError } = chrome.runtime; if (lastError) reject(new Error(lastError.message)); else resolve(answer); }));

/** Stüdyo bu bilgisayarda kurulu mu? `open` ile penceresini de açar, o yalnızca tıklamayla olur. Mac'te ve sıradan Chromium'da yanıt hayırdır. */
export const studio = (open = false) => (api?.bounceStudio ? ask('bounceStudio', open).catch(() => false) : Promise.resolve(false));

const now = {};
/** Sıradan bir Chromium'da (denemede) bu ayarlar yoktur; sayfa onlarsız da çalışır. */
export const here = () => Object.keys(now).length > 0;
export const frame = (key) => now[key];
export async function read() {
  if (!api) return;
  const all = new Map((await ask('getAllPrefs')).map(({ key, value }) => [key, value]));
  for (const [name, key] of Object.entries(PREFS)) if (all.has(key)) now[name] = all.get(key);
}
/** Yalnızca değişeni yazar. Tarayıcının tanımadığı ayar sessizce geçilir. */
export async function write(values) {
  for (const [name, value] of Object.entries(values)) {
    if (now[name] === undefined || now[name] === value) continue;
    now[name] = value;
    await ask('setPref', PREFS[name], value).catch(console.warn);
  }
}

/** Skin'deki biçimin tarayıcıdaki karşılığı. Tek satır ve akıllı düzen de üstte sayılır, skin onları bozmaz. */
export const toFrame = (shape) => ({
  layout: shape('tabs') === 'yan' ? LAYOUTS.yan : now.layout === LAYOUTS.yan ? LAYOUTS.ust : now.layout,
  centered: shape('whereSide') === 'orta', minimal: !shape('fullUrl'), back: shape('steps'), forward: shape('steps'), reload: shape('reload'), exts: shape('exts'),
  home: shape('home'), favbar: shape('favbar') === 'her', homeIsNew: !shape('homeUrl'), ...(shape('homeUrl') && { homepage: shape('homeUrl') }),
});
/** Tarayıcının ayarlarından değiştirilmiş olanlar; sayfadaki düğmeler gerçeği göstersin. */
export const fromFrame = (shape) => (here() ? {
  tabs: now.layout === LAYOUTS.yan ? 'yan' : 'ust', whereSide: now.centered ? 'orta' : 'sol', fullUrl: !now.minimal, steps: now.back, reload: now.reload, exts: now.exts,
  home: now.home, favbar: now.favbar ? 'her' : shape('favbar') === 'her' ? 'yok' : shape('favbar'), homeUrl: now.homeIsNew ? '' : now.homepage,
} : {});
