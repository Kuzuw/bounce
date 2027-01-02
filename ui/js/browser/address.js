import { tx } from '../words.js';
/** Adres kutusuna yazılanı anlar ve öneri çıkarır. Yalnızca metinle çalışır. */
export const ENGINES = {
  google: ['Google', 'https://www.google.com/search?q='],
  duckduckgo: ['DuckDuckGo', 'https://duckduckgo.com/?q='],
  bing: ['Bing', 'https://www.bing.com/search?q='],
  yandex: ['Yandex', 'https://yandex.com.tr/search/?text='],
  brave: ['Brave', 'https://search.brave.com/search?q='],
};

/** "sc aura" gibi: ilk kelime siteyi seçer, gerisi orada aranır. */
export const KEYS = {
  yt: ['YouTube', 'https://www.youtube.com/results?search_query='],
  sc: ['SoundCloud', 'https://soundcloud.com/search?q='],
  sp: ['Spotify', 'https://open.spotify.com/search/'],
  g: ['Genius', 'https://genius.com/search?q='],
  p: ['Pinterest', 'https://www.pinterest.com/search/pins/?q='],
  w: [tx('Vikipedi'), 'https://tr.wikipedia.org/w/index.php?search='],
};

const OWN = [{ ...ENGINES }, { ...KEYS }];
/** Kullanıcının eklediği arama motorları ve kısa yollar. `null` olan kısa yol kapatılmıştır. */
export function teach(engines = {}, keys = {}) {
  for (const [table, base, mine] of [[ENGINES, OWN[0], engines], [KEYS, OWN[1], keys]]) {
    for (const name of Object.keys(table)) delete table[name];
    Object.assign(table, base, mine);
    for (const name of Object.keys(table)) if (!table[name]) delete table[name];
  }
}
/** Arama adresinde aranan sözün yeri: "https://ornek.com/ara?q=%s". */
export const searchUrl = (base, words) => (base.includes('%s') ? base.replaceAll('%s', encodeURIComponent(words)) : base + encodeURIComponent(words));
/** Önerileri olan, Bounce'la gelen motor mu? */
export const builtIn = (engine) => engine in OWN[0];

const parse = (text) => { try { return new URL(text); } catch { return null; } };
/** Yazılan şey bir adres mi? Adresse tam hâli, değilse null. */
export function asAddress(text) {
  const typed = text.trim();
  if (!typed || /\s/.test(typed)) return null;
  if (/^(https?|mailto|tel):/i.test(typed)) return parse(typed)?.href ?? null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(typed)) return null;
  const host = typed.split(/[/?#]/)[0];
  const local = /^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?$/i.test(host);
  // Son parça bir alan adı uzantısı gibi durmalı: "track.wav" ya da "v1.2" arama sayılır.
  const named = /^([\p{L}\p{N}-]+\.)+(\p{L}{2,24}|xn--[a-z0-9-]+)(:\d+)?$/iu.test(host) && !/\.(wav|mp3|flac|aiff?|ogg|m4a|mp4|mov|zip|rar|flp|als|mid|midi|txt|pdf|png|jpe?g)$/i.test(host);
  if (!local && !named) return null;
  return parse(`${local ? 'http' : 'https'}://${typed}`)?.href ?? null;
}

/** Enter'a basınca gidilecek yer: { url, name, words }; `name` aramanın yapıldığı yer, adreste boş. */
export function resolve(text, engine = 'google') {
  const typed = text.trim();
  const url = asAddress(typed);
  if (url) return { url, name: '' };
  const [, key, rest] = /^(\S+)\s+(.+)$/.exec(typed) ?? [];
  const own = KEYS[key?.toLowerCase()], [name, base] = own ?? ENGINES[engine] ?? ENGINES.google, words = own ? rest : typed;
  return { url: searchUrl(base, words), name, words };
}

export const hostOf = (url) => (parse(url)?.hostname ?? '').replace(/^www\./, '');
/** Kutu seçili değilken görünen kısa hâl: [site, gerisi]. */
export function short(url) {
  const at = parse(url);
  if (!at) return [url, ''];
  let rest = `${at.pathname}${at.search}${at.hash}`;
  try { rest = decodeURI(rest); } catch { /* bozuk yüzde işareti */ }
  return [at.host.replace(/^www\./, '') || at.href, rest === '/' ? '' : rest];
}

const plain = (text) => text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
const bare = (url) => plain(url.replace(/^https?:\/\/(www\.)?/, ''));
/** Yazarken her harfte bütün geçmişe bakılır; bir yerin sade hâli yalnızca değişince yeniden çıkarılır. */
const simple = new WeakMap();
function simplified(place) {
  let one = simple.get(place);
  if (one?.from !== place.url || one.title !== place.title) simple.set(place, one = { from: place.url, title: place.title, url: bare(place.url), name: plain(place.title ?? ''), host: undefined });
  return one;
}
const hostIn = (place) => { const one = simplified(place); return one.host ??= hostOf(place.url); };
/**
 * Yazılana uyanlar, en iyisi başta. `places`: { url, title, visits, at, favourite }. Yazılan kelimelerin
 * hepsi başlıkta ya da adreste geçmeli; adresin başıyla başlayan, sık ve yakında gidilen öne çıkar.
 */
export function match(text, places, most = 6, now = Date.now()) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found = [];
  for (const place of places) {
    const { url, name: title } = simplified(place);
    if (!words.every((word) => url.includes(word) || title.includes(word))) continue;
    const days = Math.max(0, now - (place.at ?? 0)) / 864e5;
    const start = url.startsWith(words[0]) ? 6 : url.includes(`.${words[0]}`) || title.startsWith(words[0]) ? 3 : 0;
    const root = !/[/?#]./.test(url) ? 1.5 : 0;
    found.push([start + root + (place.favourite ? 4 : 0) + Math.log2(1 + (place.visits ?? 1)) * (1 / (1 + days / 14)), place]);
  }
  return found.sort((a, b) => b[0] - a[0]).slice(0, most).map(([, place]) => place);
}

/**
 * Yazılan, bilinen bir sitenin başıysa sitenin tamamı: "sou" -> { text: 'soundcloud.com', url }. Enter doğrudan
 * oraya gider. Bir kez uğranmış yer tamamlanmaz; yanlış yere götürmesin.
 */
export function complete(text, places) {
  const typed = text.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (!typed || /\s/.test(typed) || typed.includes('/')) return null;
  const best = new Map();
  for (const place of places) {
    const { url, visits = 1, favourite } = place, host = hostIn(place);
    if (!host.startsWith(typed)) continue;
    const one = best.get(host) ?? { text: host, url: `${url.split('://')[0]}://${parse(url).host}/`, weight: 0 };
    one.weight += favourite ? 6 : visits;
    best.set(host, one);
  }
  const [first] = [...best.values()].sort((a, b) => b.weight - a.weight);
  return first?.weight > 1 ? first : null;
}
