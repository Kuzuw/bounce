/**
 * Uzun videodan çekim çıkarma. Film, dizi bölümü ya da hazır scenepack fark etmez:
 * içinden rastgele anlara bakılır; kesme sınırı, siyah kare, yazı kartı ve donuk
 * görüntü elenir, kalan en iyi anlar ayrı ayrı klip olur.
 */
import { tx } from '../words.js';
import * as reel from './reel.js';
import { workshop } from './tezgah.js';

export { LONG } from './atolye.js';

/** Kurgulanmış video mu? Kesmesiz çekimde false. */
export const edited = (path, stopped) => workshop('edited', path, {}, { stopped });

/** Videodan `want` tane çekim. `trim`: alttaki altyazıyı kırp. `calm`: durgun görüntü de olur. */
export async function split({ path, name }, { want = 40, trim = false, calm = false, seed = 1, progress, stopped } = {}) {
  const { crop, seconds, shots } = await workshop('split', path, { want, trim, calm, seed }, { progress, stopped });
  return shots.map(({ mini, ...segment }) => {
    const clip = clipOf({ path, name }, segment, crop, seconds);
    reel.shelve(clip.segments[0], async () => mini);
    return clip;
  });
}

const clipOf = ({ path, name }, segment, crop, seconds) => ({
  id: `${path}#${segment.start.toFixed(2)}`, path, name, shot: true, still: false, seconds, crop, segments: [segment],
});

/** Kaydedilecek hâli: kareler hariç her şey. */
export const packed = ({ crop, seconds, segments: [{ frames, ...segment }] }) => ({ crop, seconds, ...segment });

// --- Küçük karelerin saklandığı yer: uygulama açılınca film yeniden taranmaz ---
const opening = new Promise((resolve) => {
  const request = indexedDB.open('cekimler', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('kareler');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => resolve(null);
});
async function shelf(mode, run) {
  const db = await opening;
  if (!db) return undefined;
  return new Promise((resolve) => {
    const request = run(db.transaction('kareler', mode).objectStore('kareler'));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
}

/** Küçük videoyu asıl filmden yeniden çıkarır; eski sürümden kalan çekimler ilk gösterilişte böyle yenilenir. */
let line = Promise.resolve();
function remake(clip) {
  const [segment] = clip.segments;
  const mine = line.then(async () => {
    const made = await workshop('again', clip.path, { start: segment.start, length: segment.length, crop: clip.crop });
    if (!made) return null;
    const { first, mini, start, fps } = made;
    Object.assign(segment, { fps, count: mini.chunks.length, start });
    const card = await reel.postcard(first);
    first.close();
    await shelf('readwrite', (store) => store.put({ mini, ...card }, clip.id));
    return mini;
  });
  line = mine.catch(() => {});
  return mine;
}
const fromShelf = (clip) => async () => (await shelf('readonly', (store) => store.get(clip.id)))?.mini ?? remake(clip);
export async function keep(clip) {
  const [segment] = clip.segments;
  const mini = await reel.fetch(segment);
  if (!mini || !segment.frames?.length) return;
  const card = await reel.postcard(segment.frames[0]);
  await shelf('readwrite', (store) => store.put({ mini, ...card }, clip.id));
  reel.shelve(segment, fromShelf(clip));
}
export const forget = (clip) => shelf('readwrite', (store) => store.delete(clip.id));

/** Önizlemesi açılmamış kayıttan çekimin yeri; montaja göndermeye yeter. */
export const outline = (file, { crop, seconds, ...segment }) => clipOf(file, segment, crop, seconds);

/** Saklanan çekim: görüntüsü raftan, yoksa videodan yeniden. */
export async function restore(file, { crop, seconds, ...segment }) {
  const clip = clipOf(file, { ...segment, frames: [] }, crop, seconds);
  const kept = await shelf('readonly', (store) => store.get(clip.id));
  if (kept?.blob) {
    clip.segments[0].frames = [await reel.poster(kept)];
    reel.shelve(clip.segments[0], fromShelf(clip));
    return clip;
  }
  const mini = await remake(clip);
  if (!mini) throw tx('Bu sahne açılamadı');
  const again = await shelf('readonly', (store) => store.get(clip.id));
  clip.segments[0].frames = [await reel.poster(again)];
  reel.shelve(clip.segments[0], fromShelf(clip));
  return clip;
}
