/** SoundCloud ile konuşma. İstekler Rust'tan geçer; giriş anahtarı bu sayfaya hiç gelmez. */
import { call } from '../backend.js';
import { keyOf } from '../dom.js';

const ask = (method, path, query, body, next = null) => call('sc_call', { method, path, query: Object.entries(query).map(([name, value]) => [name, String(value)]), body, next });
export const get = (path, query = {}) => ask('GET', path, query, null);
export const send = (method, path, body = null) => ask(method, path, {}, body);
/** Listenin SoundCloud'un gösterdiği devamı. */
export const more = (next) => ask('GET', '/', {}, null, next);

const picture = (url, size) => url?.replace(/-(large|t\d+x\d+|crop|badge|small|tiny|mini|original)\./, `-${size}.`) ?? '';
/** Uygulamanın her yerindeki şarkı biçimi; çalar ve kare bunu bekler. */
export function song(track, extra = {}) {
  const art = track.artwork_url || track.user?.avatar_url;
  return {
    stream: true, path: track.urn, urn: track.urn, name: track.title, artist: track.metadata_artist || track.user?.username || '', user: track.user, link: track.permalink_url,
    art: picture(art, 't120x120') || null, big: picture(art, 't500x500') || null, own: Boolean(track.artwork_url),
    analysis: { seconds: (track.duration ?? 0) / 1000, key: keyOf(track.key_signature), tempo: track.bpm ? { bpm: track.bpm, confidence: 1 } : null, overview: null, loudness: { lufs: null, clips: 0 } },
    plays: track.playback_count, likes: track.favoritings_count, reposts: track.reposts_count, comments: track.comment_count, downloads: track.download_count,
    liked: Boolean(track.user_favorite), access: track.access, wave: track.waveform_url, at: track.created_at, genre: track.genre, text: track.description, sharing: track.sharing, tags: track.tag_list, ...extra,
  };
}
export const person = (user) => ({ urn: user.urn, name: user.username, art: picture(user.avatar_url, 't120x120'), big: picture(user.avatar_url, 't500x500'), link: user.permalink_url, followers: user.followers_count, tracks: user.track_count, text: user.description, city: [user.city, user.country].filter(Boolean).join(', ') });
export const playlist = (one) => ({ urn: one.urn, name: one.title, art: picture(one.artwork_url || one.tracks?.[0]?.artwork_url, 't300x300'), link: one.permalink_url, count: one.track_count, by: one.user?.username, sharing: one.sharing, seconds: (one.duration ?? 0) / 1000 });

/** Liste cevabı: düz dizi de olabilir, `collection` da. Akışta şarkı `origin` içindedir. */
export function songsOf(answer) {
  const list = Array.isArray(answer) ? answer : answer?.collection ?? [];
  const songs = list.map((one) => (one.origin ? { track: one.origin, repost: one.type?.includes('repost'), when: one.created_at } : { track: one })).filter(({ track }) => track?.kind === 'track' || track?.urn?.includes(':tracks:'));
  return { songs: songs.map(({ track, ...extra }) => song(track, extra)), next: Array.isArray(answer) ? null : answer?.next_href ?? null };
}

const waves = new Map();
/** Dalga formu, 0-255 tepe değerleri. SoundCloud resim ya da JSON verir, ikisi de okunur. */
export function waveOf(item) {
  if (!item.wave) return Promise.resolve(null);
  if (!waves.has(item.wave)) waves.set(item.wave, readWave(item.wave).catch(() => null));
  return waves.get(item.wave).then((overview) => { item.analysis.overview = overview; return overview; });
}
async function readWave(url) {
  const bytes = await call('sc_bytes', { url, range: null });
  const first = new Uint8Array(bytes, 0, 1)[0];
  if (first === 0x7b) {
    const { samples, height } = JSON.parse(new TextDecoder().decode(bytes));
    return samples.map((value) => Math.sqrt(value / (height || 140)) * 255);
  }
  const image = await createImageBitmap(new Blob([bytes])), columns = 300, tall = 100;
  const canvas = new OffscreenCanvas(columns, tall), g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, columns, tall);
  image.close();
  const { data } = g.getImageData(0, 0, columns, tall);
  // Dalga saydam mı dolu mu fark etmez: üst köşenin değiştiği yer dalganın tepesidir.
  return Array.from({ length: columns }, (_, x) => {
    const top = data[x * 4 + 3];
    let y = 0;
    while (y < tall / 2 && Math.abs(data[(y * columns + x) * 4 + 3] - top) < 60) y++;
    return Math.sqrt(1 - y / (tall / 2)) * 255;
  });
}
