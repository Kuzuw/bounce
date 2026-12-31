/** Favoriler ve geçmiş. İkisi de bu bilgisayarda, okunabilir JSON olarak durur. */
import { call } from '../backend.js';
import { hostOf, teach } from './address.js';

const MOST = 4000;
export const books = { favourites: [], history: [], ready: null, first: false };
const hears = new Set();
export const onchange = hears;
const tell = () => { for (const run of hears) run(); };

const timers = {};
function save(name, value) {
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => call('data_save', { name, value: value() }).catch(() => {}), 1200);
}
/** Ayarlar, favoriler ve açık sekmeler aynı kayıtta. */
let kept = {};
export const setting = (name, usual) => kept[name] ?? usual;
export function set(values) { kept = { ...kept, ...values }; save('browser', () => ({ ...kept, favourites: books.favourites })); if (values.engines || values.words) teach(kept.engines, kept.words); tell(); }

/** İlk sürümdeki site sekmeleri favorilere dönüşür. */
const STARTERS = [['SoundCloud', 'https://soundcloud.com/discover'], ['YouTube', 'https://www.youtube.com/'], ['Spotify', 'https://open.spotify.com/'], ['Pinterest', 'https://www.pinterest.com/'], ['Twitter', 'https://x.com/home']];
books.ready = (async () => {
  const [saved, history] = await Promise.all([call('data_load', { name: 'browser' }).catch(() => null), call('data_load', { name: 'history' }).catch(() => null)]);
  kept = saved ?? {};
  books.first = !saved;
  teach(kept.engines, kept.words);
  if (saved?.favourites) books.favourites = saved.favourites;
  else {
    const sites = (await call('settings_get').catch(() => null))?.sites ?? [];
    const all = [...sites.map(({ title, url }) => [title, url]), ...STARTERS];
    books.favourites = all.filter(([, url], i) => all.findIndex(([, other]) => hostOf(other) === hostOf(url)) === i).slice(0, 10).map(([title, url]) => ({ title, url }));
    set({});
  }
  books.history = Array.isArray(history) ? history : [];
})();

const keepBooks = () => { set({}); };
export const favourite = (url) => books.favourites.find((one) => one.url === url);
export function addFavourite({ title, url, icon }) { if (!favourite(url)) { books.favourites.push({ title: title || hostOf(url), url, icon }); keepBooks(); } }
export function dropFavourite(url) { books.favourites = books.favourites.filter((one) => one.url !== url); keepBooks(); }
export function changeFavourite(old, values) { books.favourites = books.favourites.map((one) => (one === old ? { ...one, ...values } : one)); keepBooks(); }
export function moveFavourite(one, to) { const rest = books.favourites.filter((other) => other !== one); rest.splice(to, 0, one); books.favourites = rest; keepBooks(); }

/** Aynı adres bir satırda durur; her gidişte sayısı artar ve başa gelir. */
export function visited(url, title, icon) {
  const at = books.history.findIndex((one) => one.url === url), old = at >= 0 ? books.history.splice(at, 1)[0] : null;
  books.history.unshift({ url, title: title || old?.title || '', visits: (old?.visits ?? 0) + 1, at: Date.now() });
  books.history.length = Math.min(books.history.length, MOST);
  if (icon) remember(url, icon);
  save('history', () => books.history);
}
/** Başlık çoğu sitede sayfa açıldıktan sonra gelir. */
export function titled(url, title) {
  const one = books.history.slice(0, 12).find((other) => other.url === url);
  if (one && title && one.title !== title) { one.title = title; save('history', () => books.history); }
}
/** Favorinin simgesi, sitesine gidilince yenilenir. */
export function remember(url, icon) {
  const mine = books.favourites.filter((one) => one.icon !== icon && hostOf(one.url) === hostOf(url));
  if (!mine.length) return;
  for (const one of mine) one.icon = icon;
  keepBooks();
}
const asked = new Set();
/** Simge yeni sekmedeki kutucukta 24 nokta görünür; büyüğü saklanmaz. */
async function small(data) {
  const image = new Image();
  image.src = `data:image/x-icon;base64,${data.replaceAll('-', '+').replaceAll('_', '/')}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const pen = canvas.getContext('2d'), scale = 48 / Math.max(image.width, image.height);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(image, (48 - image.width * scale) / 2, (48 - image.height * scale) / 2, image.width * scale, image.height * scale);
  return canvas.toDataURL();
}
/** Hiç açılmamış favoriler harfle kalmasın: simgeleri kendi sitelerinden bir kez istenir. */
export async function dress(count) {
  const bare = books.favourites.slice(0, count).filter((one) => !one.icon && /^https:/.test(one.url) && !asked.has(hostOf(one.url)));
  for (const one of bare) asked.add(hostOf(one.url));
  // Sırayla: açılışta bir sürü istek birden başlamasın.
  for (const one of bare) {
    const icon = await call('site_icon', { host: new URL(one.url).hostname }).then((data) => data && small(data)).catch(() => null);
    if (icon) remember(one.url, icon);
  }
}
export function forget(which) {
  books.history = which ? books.history.filter((one) => !which(one)) : [];
  // Yeni tarayıcıya hazırlanan klasörde geçmişin kopyası vardır.
  if (!which) call('handover_clear').catch(() => {});
  save('history', () => books.history);
  tell();
}
