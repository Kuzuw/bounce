import { tx } from '../words.js';
/**
 * Ücretsiz klip arşivi: Wikimedia Commons. Hesap ya da anahtar istemez.
 * Yalnızca serbest (kamu malı, CC0) ve tek şartı isim yazmak olan (CC BY) videolar gösterilir.
 */
const API = 'https://commons.wikimedia.org/w/api.php';
export const TOPICS = [
  [tx('Gece şehri'), 'city night timelapse'], [tx('Yol'), 'driving road night'], [tx('Tren'), 'train ride window'], [tx('Deniz'), 'sea waves beach'], [tx('Yağmur'), 'rain window'], [tx('Kuşlar'), 'birds flying flock'],
  [tx('Çiçek'), 'flowers wind field'], [tx('Balık'), 'fish aquarium jellyfish'], [tx('Kalabalık'), 'crowd street walking'], [tx('Dans'), 'dance'], [tx('Bulut'), 'clouds timelapse'], [tx('Ateş'), 'fire flames'], [tx('Uzay'), 'space earth ISS'], [tx('Eski film'), 'silent film 1920s'],
];

const plainText = (html = '') => new DOMParser().parseFromString(html, 'text/html').body.textContent.trim().replace(/\s+/g, ' ');

function license({ LicenseShortName, License } = {}) {
  const name = LicenseShortName?.value ?? '';
  if (/^(public domain|cc0|cc-zero|pd\b)/i.test(name) || /^(pd|cc0|cc-zero)/i.test(License?.value ?? '')) return { free: true, name };
  // SA, NC ve ND olanlar videonu da aynı şarta bağlar ya da kesmene izin vermez.
  return /^cc by \d/i.test(name) ? { free: false, name } : null;
}

function read({ videoinfo, title, pageid }) {
  const info = videoinfo?.[0];
  const terms = license(info?.extmetadata);
  if (!info || !terms || !(info.duration > 2 && info.duration < 900)) return null;
  const small = (info.derivatives ?? []).filter(({ type, src }) => /^video\/webm/.test(type) && src.endsWith('.webm')).sort((a, b) => a.height - b.height);
  const best = small.findLast(({ height }) => height <= 480) ?? small[0];
  const original = /\.(webm|mp4)$/i.test(info.url.split('?')[0]) && info.size < 60e6 ? info.url.split('?')[0] : null;
  const url = best?.src ?? original;
  if (!url) return null;
  const name = title.replace(/^File:/, '').replace(/\.\w+$/, '');
  const author = plainText(info.extmetadata.Artist?.value).slice(0, 80) || 'bilinmiyor';
  return { id: pageid, name, url, thumb: info.thumburl, seconds: info.duration, free: terms.free, author, credit: `${name}, ${author}, ${terms.name}, ${info.descriptionurl}` };
}

/** Uzun filmde boyut, kısa klipte kalite önemlidir. */
function bestOf({ derivatives = [], url, size, duration }) {
  const files = derivatives.filter(({ type, src }) => /^video\/webm/.test(type) && src.endsWith('.webm'))
    .map(({ src, height, bandwidth }) => ({ url: src, height, mb: Math.round((bandwidth * duration) / 8e6) })).filter(({ mb }) => mb > 0).sort((a, b) => b.height - a.height);
  const sharp = files.filter(({ height }) => height >= 340 && height <= 1080);
  const best = sharp.find(({ mb }) => mb <= 260) ?? sharp.filter(({ mb }) => mb <= 700).at(-1) ?? files.find(({ mb }) => mb <= 700);
  if (best) return best;
  return /\.webm$/i.test(url.split('?')[0]) && size < 7e8 ? { url: url.split('?')[0], mb: Math.max(1, Math.round(size / 1e6)) } : null;
}

/** Adı bilinen dosyalar: ad → { url, mb, thumb, credit }. Lisansı artık uymayan listeden düşer. */
export async function byTitle(titles) {
  const query = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, origin: '*', titles: titles.map((title) => `File:${title}`).join('|'),
    prop: 'videoinfo', viprop: 'url|size|extmetadata|derivatives', viurlwidth: 320, viextmetadatafilter: 'LicenseShortName|License|Artist',
  });
  let answer;
  try {
    answer = await (await fetch(`${API}?${query}`)).json();
  } catch {
    throw tx('Film arşivine ulaşılamadı. İnternetini kontrol edip tekrar dene.');
  }
  const found = new Map();
  for (const { title, videoinfo } of answer.query?.pages ?? []) {
    const info = videoinfo?.[0];
    const terms = license(info?.extmetadata);
    const file = info && terms && bestOf(info);
    if (!file) continue;
    const name = title.replace(/^File:/, '');
    const author = plainText(info.extmetadata.Artist?.value).slice(0, 80) || 'bilinmiyor';
    found.set(name, { ...file, thumb: info.thumburl, credit: terms.free ? '' : `${name.replace(/\.\w+$/, '')}, ${author}, ${terms.name}, ${info.descriptionurl}` });
  }
  return found;
}

/** Lisansı uymayanlar elenir; az sonuç kalırsa bir sonraki sayfaya da bakılır. */
export async function search(words, offset = 0) {
  const first = await page(words, offset);
  if (first.found.length >= 8 || !first.next) return first;
  const second = await page(words, first.next);
  return { found: [...first.found, ...second.found], next: second.next };
}

async function page(words, offset) {
  const query = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, origin: '*', generator: 'search', gsrnamespace: 6, gsrlimit: 50, gsroffset: offset,
    gsrsearch: `filetype:video ${words}`, prop: 'videoinfo', viprop: 'url|size|extmetadata|derivatives', viurlwidth: 320, viextmetadatafilter: 'LicenseShortName|License|Artist',
  });
  let answer;
  try {
    answer = await (await fetch(`${API}?${query}`)).json();
  } catch {
    throw tx('Arşive ulaşılamadı. İnternetini kontrol edip tekrar dene.');
  }
  if (answer.error) throw tx('Arşiv şu an çok yoğun. Birazdan tekrar dene.');
  const pages = (answer.query?.pages ?? []).sort((a, b) => a.index - b.index);
  return { found: pages.map(read).filter(Boolean), next: answer.continue?.gsroffset ?? null };
}
