/** Ücretsiz stok video: Pixabay, eski anahtarı olan için Pexels. Anahtar kullanıcınındır ve yalnızca bu bilgisayarda durur. */
import { call } from '../backend.js';

export const SITES = {
  pixabay: { name: 'Pixabay', page: 'pixabay-api', home: 'pixabay' },
  pexels: { name: 'Pexels', home: 'pexels' },
};
const read = (name) => localStorage.getItem(name) ?? '';
export const site = () => ['pixabay', 'pexels'].find((name) => read(name)) ?? null;
export const key = () => (site() ? read(site()) : '');
export function setKey(value) { localStorage.setItem('pixabay', value.trim()); }
export function dropKey() { for (const name of Object.keys(SITES)) localStorage.removeItem(name); }

const side = (file) => Math.min(file.width ?? 0, file.height ?? 0);
/** Ekranda en çok 1080 piksel görünecek; daha büyüğü boşuna iner. */
const best = (files) => [...files].sort((a, b) => Math.abs(side(a) - 720) - Math.abs(side(b) - 720))[0];

const readers = {
  pixabay: (found) => (found.hits ?? []).map((video) => {
    const file = best(Object.values(video.videos ?? {}).filter((one) => one.url?.startsWith('https://cdn.pixabay.com/video/') && one.size !== 0));
    return file && { id: `pixabay ${video.id}`, url: file.url.split('?')[0], seconds: video.duration, image: file.thumbnail, credit: `${video.user ?? 'Pixabay'}, Pixabay, ${video.pageURL}` };
  }),
  pexels: (found) => (found.videos ?? []).map((video) => {
    const file = best((video.video_files ?? []).filter((one) => one.file_type === 'video/mp4' && one.link?.startsWith('https://videos.pexels.com/')));
    return file && { id: `pexels ${video.id}`, url: file.link.split('?')[0], seconds: video.duration, image: `${video.image?.split('?')[0]}?auto=compress&cs=tinysrgb&w=320`, credit: `${video.user?.name ?? 'Pexels'}, Pexels, ${video.url}` };
  }),
};

const DAY = 864e5;
/** Aynı arama bir gün yeniden sorulmaz; siteler böyle istiyor, hem de daha hızlı. */
export async function search(query, page = 1, { from = site(), with: other } = {}) {
  const name = `${from}|${query}|${page}`;
  let kept = {};
  try { kept = JSON.parse(localStorage.getItem('stok') ?? '{}'); } catch { /* bozuk kayıt */ }
  if (!other && kept[name]?.at > Date.now() - DAY) return kept[name].list;
  const list = readers[from](await call('stock_search', { site: from, key: other ?? key(), query, page })).filter(Boolean);
  for (const [id, one] of Object.entries(kept)) if (one.at < Date.now() - DAY) delete kept[id];
  kept[name] = { at: Date.now(), list };
  try { localStorage.setItem('stok', JSON.stringify(kept)); } catch { localStorage.removeItem('stok'); }
  return list;
}

/** Temadan `count` klip; her seferinde sonuçların başka yerinden seçer. */
export async function gather(theme, count, rand) {
  const lists = await Promise.all(theme.words.map(async (words) => {
    const page = 1 + Math.floor(rand() * 2);
    const first = await search(words, page);
    // Az sonucu olan aramada ileri sayfa boş gelir.
    return first.length || page === 1 ? first : search(words, 1);
  }));
  const decks = lists.map((list) => list.map((video) => [rand(), video]).sort((a, b) => a[0] - b[0]).map(([, video]) => video));
  const found = new Map();
  while (found.size < count && decks.some((deck) => deck.length)) {
    for (const deck of decks) {
      const video = deck.pop();
      if (video && video.seconds >= 3 && video.seconds <= 60 && found.size < count) found.set(video.id, { url: video.url, name: video.id, image: video.image, credit: video.credit });
    }
  }
  return [...found.values()];
}

/** Kartın kapağı. */
export const cover = async (theme) => (await search(theme.words[0], 1))[0]?.image ?? null;
