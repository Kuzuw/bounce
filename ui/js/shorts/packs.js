/**
 * Görüntü paketleri: hangileri var, hangileri açık, klipleri nereden gelir.
 * Sekme kapansa da sürer; arayüz `watch` ile haberdar olur.
 */
import { tx } from '../words.js';
import { call, listen } from '../backend.js';
import { attempt, toast } from '../dom.js';
import { begin } from '../jobs.js';
import { byTitle } from './archive.js';
import { closeVideo, dropClip, importClip, openVideo } from './footage.js';
import * as stock from './stock.js';
import { random } from './plan.js';
import { PACKS, sceneClip } from './scenes.js';
import * as shots from './shots.js';
import { FILMS, THEMES } from './sources.js';
import * as store from './store.js';

export const READY = PACKS.map(([id, name, scenes]) => ({ id, name, ready: true, clips: scenes.map(sceneClip) }));
export const LOOSE = 'kliplerim';
/** Bellekte aynı anda önizlemesi duran klip sayısı; fazlası diskte bekler. */
const MOST_CLIPS = 130;
/** Bir filmden kaç çekim alınır. */
const SHOTS = 40;
const THEME_CLIPS = 26;

const saved = JSON.parse(localStorage.getItem('shorts-paketler') ?? 'null') ?? (() => {
  // Önceki sürümün paketleri: kullanıcının kendi ekledikleri kalır, çizilmiş sahneler kapanır.
  const old = JSON.parse(localStorage.getItem('shorts2') ?? '{}');
  return { on: (old.options?.packs ?? []).filter((id) => !READY.some((pack) => pack.id === id)), packs: old.packs ?? [] };
})();
/** { id, name, clips, wanted }: `wanted` henüz açılmamış kliplerin kaydı. */
export let list = saved.packs.map(({ id, name, trim, files }) => ({ id, name, trim, clips: [], wanted: files }));
let on = saved.on;
/** Süren işler: id → { text, percent, stopped }. */
export const jobs = new Map();

let tell = () => {};
/** `change(tür)`: 'is' yalnızca ilerleme, 'klip' klipler değişti. */
export function watch(change) { tell = change; return () => { if (tell === change) tell = () => {}; }; }

const entry = (clip) => ({ path: clip.path, name: clip.name, credit: clip.credit, ...(clip.shot && { shot: shots.packed(clip) }) });
function remember() {
  localStorage.setItem('shorts-paketler', JSON.stringify({
    on, packs: list.map(({ id, name, trim, clips, wanted, opening }) => ({ id, name, trim, files: [...clips.map(entry), ...(opening ?? []), ...(wanted ?? [])] })),
  }));
}

export const isOn = (id) => on.includes(id);
export const find = (id) => list.find((pack) => pack.id === id) ?? READY.find((pack) => pack.id === id);
/** `opening`: o an açılmakta olan klipler; açılırken paket boş sayılmaz, kaydı da kaybolmaz. */
export const sizeOf = (pack) => pack.clips.length + (pack.wanted?.length ?? 0) + (pack.opening?.length ?? 0);
export const everyClip = () => [...new Map([...READY, ...list].flatMap((pack) => pack.clips).map((clip) => [clip.id, clip])).values()];
/**
 * Bu kliplerin hepsi, önizlemesi bellekte olmayanlar da: paket daha açılıyor ya da sırası gelmemiş olabilir.
 * Dosyası kalkmış olan listeye girmez.
 */
export async function gather(ids) {
  const found = new Map(everyClip().filter((clip) => ids.has(clip.id)).map((clip) => [clip.id, clip]));
  const waiting = list.flatMap((pack) => [...(pack.opening ?? []), ...(pack.wanted ?? [])])
    .map((file) => [file.shot ? shots.outline(file, file.shot).id : file.path, file]).filter(([id]) => ids.has(id) && !found.has(id));
  if (!waiting.length) return [...found.values()];
  const allowed = new Set(((await call('media_allow', { paths: [...new Set(waiting.map(([, { path }]) => path))] }).catch(() => [])) ?? []).map(({ path }) => path));
  for (const [id, file] of waiting) {
    if (!allowed.has(file.path) || found.has(id)) continue;
    const clip = file.shot ? shots.outline(file, file.shot) : await importClip(file).catch(() => null);
    if (!clip) continue;
    found.set(id, clip);
    // Yalnızca çekimlerin yeri gerekiyordu.
    if (!file.shot) dropClip(clip);
  }
  return [...found.values()];
}
/** Videoların beslendiği paketler; hiçbiri yoksa boş. */
export const pools = () => [...list, ...READY].filter((pack) => isOn(pack.id) && pack.clips.length);
export const usable = () => [...list, ...READY].filter((pack) => pack.clips.length && (!pack.ready || isOn(pack.id)));
export const poolOf = (version) => [...list, ...READY].find((pack) => pack.id === version.pool && pack.clips.length) ?? pools()[0] ?? READY[0];

function add(id, name) {
  let pack = list.find((one) => one.id === id);
  if (!pack) list = [pack = { id, name, clips: [] }, ...list];
  if (!isOn(id)) on = [...on, id];
  return pack;
}

/** Kapalı paketin önizlemeleri bellekten iner, kaydı kalır. */
function unload(pack) {
  pack.wanted = [...pack.clips.map(entry), ...(pack.wanted ?? [])];
  const { clips } = pack;
  pack.clips = [];
  clips.forEach(dropClip);
}
const guards = [];
const inUse = (id) => guards.some((check) => check(id));
/** `check(id)`: şu an ekrandaki videolar bu paketi kullanıyor mu? */
export const guard = (check) => { guards.push(check); };
function makeRoom(count, mine) {
  let open = list.reduce((sum, pack) => sum + pack.clips.length, 0);
  for (const pack of list) {
    if (open + count <= MOST_CLIPS) break;
    if (pack === mine || !pack.clips.length || isOn(pack.id) || inUse(pack.id)) continue;
    open -= pack.clips.length;
    unload(pack);
  }
  return Math.max(0, MOST_CLIPS - open);
}

/** İşi yürütür, ilerlemesini yazar, hatasını söyler. Aynı paket için ikinci iş başlamaz. `name` verilirse sol menüde de görünür. */
async function job(id, run, name) {
  if (jobs.has(id)) return;
  const state = { text: tx('Hazırlanıyor'), percent: 0, stopped: false }, bar = name && begin(name, () => cancel(id));
  jobs.set(id, state);
  tell('is');
  const say = (text, percent = state.percent) => { Object.assign(state, { text, percent }); bar?.step(percent, text); tell('is'); };
  try {
    await attempt(() => run(say, () => state.stopped));
  } finally {
    bar?.end();
    jobs.delete(id);
    remember();
    tell('klip');
  }
}
export function cancel(id) {
  const state = jobs.get(id);
  if (!state) return;
  state.stopped = true;
  call('clip_cancel');
}

let received = () => {};
listen('clip-progress', ([url, bytes]) => received(url, bytes));

async function measure(path) {
  const video = await openVideo(path);
  const { duration } = video;
  closeVideo(video);
  return duration;
}

const isImage = (name) => /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(name);
let songPath = () => null;
export const follow = (song) => { songPath = song; };

/** Uzun video bu şarkıyla mı çekilmiş? Öyleyse bütün hâli de gerekir; dudaklar sözle tutacak. */
async function isTake(path, seconds) {
  const song = songPath();
  if (!song || seconds > 420) return false;
  if (store.syncOf(song, path) === undefined) {
    const at = await call('take_sync', { path, song }).catch(() => null);
    store.setSync(song, path, typeof at === 'number' ? { at, nudge: 0 } : null);
  }
  return Boolean(store.syncOf(song, path));
}

/**
 * Dosyadan klip(ler): kısa video tek klip, uzun video sahnelerine bölünür. Şarkıyla çekilmiş video bütün kalır;
 * kurgulanmışsa (hazır müzik videosu) sahneleri de yanına eklenir.
 */
async function clipsFrom(file, many, { trim, seed, say, stopped }) {
  if (isImage(file.name)) return [await importClip(file)];
  const seconds = await measure(file.path);
  const long = seconds > shots.LONG, take = long && await isTake(file.path, seconds), whole = [];
  if (!long || take) {
    whole.push(await importClip(file, (done) => say(tx`${file.name} hazırlanıyor`, done * 100), many > 12 ? 1 : many > 6 ? 2 : 3));
    if (!long) return whole;
    if (!await shots.edited(file.path, stopped).catch(() => false)) {
      if (!stopped()) toast(tx`${file.name} bu şarkıyla kesmeden çekilmiş. Dudaklar sözle tutsun diye tek klip kaldı.`);
      return whole;
    }
  }
  const want = Math.round(Math.min(SHOTS, Math.max(6, seconds / 6)) / Math.max(1, Math.min(4, many / 2)));
  const found = await shots.split(file, { want, trim, seed, stopped, progress: (count) => say(tx`${file.name}: ${count} sahne bulundu`, (count / want) * 100) });
  if (!found.length && !take) toast(tx`${file.name} içinde kullanılabilir sahne bulamadım`);
  return [...whole, ...found];
}

/** Kullanıcının dosyaları pakete girer. */
export function fill(id, name, files, { trim = false, seed = Date.now() % 2 ** 31 } = {}) {
  return job(id, async (say, stopped) => {
    const pack = add(id, name);
    pack.trim = trim;
    const fresh = files.filter(({ path }) => ![...pack.clips, ...(pack.wanted ?? [])].some((clip) => clip.path === path));
    for (const file of fresh) {
      if (stopped()) break;
      say(tx`${file.name} açılıyor`, 0);
      const clips = await attempt(() => clipsFrom(file, fresh.length, { trim, seed, say, stopped }));
      if (!clips) continue;
      const room = makeRoom(clips.length, pack);
      if (clips.length > room) { toast(tx`Aynı anda en fazla ${MOST_CLIPS} klip açık durabilir. Kullanmadığın paketi kapatıp tekrar dene.`); clips.splice(room).forEach(dropClip); }
      pack.clips = [...pack.clips, ...clips.map((clip) => ({ ...clip, credit: file.credit }))];
      clips.filter((clip) => clip.shot).forEach(shots.keep);
      tell('klip');
      if (!room) break;
    }
    if (!sizeOf(pack)) drop(pack);
  }, name);
}

/** Paketin çekimlerini yenileriyle değiştirir; bütün duran klipler ve görseller kalır. */
function refill(pack, clips) {
  const old = pack.clips.filter((clip) => clip.shot), whole = pack.clips.filter((clip) => !clip.shot);
  const waiting = (pack.wanted ?? []).filter((file) => !file.shot);
  pack.wanted = waiting.length ? waiting : undefined;
  const room = makeRoom(clips.length, pack) + old.length;
  clips.splice(room).forEach(dropClip);
  pack.clips = [...whole, ...clips];
  clips.forEach(shots.keep);
  old.filter((clip) => !clips.some((one) => one.id === clip.id)).forEach((clip) => { if (clip.shot) shots.forget(clip); dropClip(clip); });
}

/** Kaynaktan indirilen dosyalar bölünür; bir dosya inmezse öbürleri sürer. */
async function bring(files, name, say, stopped, options) {
  const clips = [];
  let done = 0, down = 0;
  const total = files.reduce((sum, file) => sum + (file.mb ?? 0), 0);
  const progress = new Map();
  received = (url, bytes) => {
    if (!files.some((file) => file.url === url)) return;
    progress.set(url, bytes / 1e6);
    if (total) { const mb = [...progress.values()].reduce((sum, one) => sum + one, 0); say(tx`İniyor, ${Math.round(mb)} / ${total} MB`, (mb / total) * 70); }
  };
  const queue = [...files];
  const work = async () => {
    for (let file; (file = queue.shift()) && !stopped();) {
      const got = await call('clip_fetch', { url: file.url, name: file.name, credit: file.credit || tx('Kamu malı'), pack: name }).catch((error) => { if (!stopped()) options.failed = error; return null; });
      down++;
      if (!got || stopped()) continue;
      if (!total) say(tx`${down} / ${files.length} klip indi`, (down / files.length) * 70);
      const found = await shots.split(got, { ...options, stopped, progress: (count) => { if (files.length === 1) say(tx`${count} / ${options.want} sahne seçildi`, 70 + (count / options.want) * 30); } }).catch(() => []);
      clips.push(...found.map((clip) => ({ ...clip, credit: file.credit })));
      if (files.length > 1) say(tx`${++done} / ${files.length} klip hazır`, 30 + (done / files.length) * 70);
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, files.length) }, work));
  received = () => {};
  return clips;
}

/** Hazır filmlerden biri. Film bir kez iner; `seed` değişince içinden başka sahneler gelir. */
export function addFilm(film) {
  return job(`film:${film.id}`, async (say, stopped) => {
    say(tx('Film aranıyor'), 0);
    const known = await byTitle(film.files);
    const names = film.files.filter((file) => known.has(file));
    if (!names.length) throw tx('Bu film arşivden kalkmış. Başka bir tane dene.');
    const files = (film.all ? names : names.slice(0, 1)).map((file) => ({ ...known.get(file), name: file.replace(/\.\w+$/, '') }));
    const options = { want: Math.ceil(SHOTS / files.length), calm: film.calm, seed: Math.floor(Math.random() * 2 ** 31) };
    const clips = await bring(files, film.name, say, stopped, options);
    settle(`film:${film.id}`, film.name, clips, options, stopped());
  }, film.name);
}

/** Stok video teması; her basışta başka klipler. */
export function addTheme(theme) {
  return job(`tema:${theme.id}`, async (say, stopped) => {
    say(tx('Klipler aranıyor'), 0);
    const rand = random(Math.floor(Math.random() * 2 ** 31));
    const files = await stock.gather(theme, THEME_CLIPS, rand);
    if (!files.length) throw tx('Bu temada klip çıkmadı, birazdan tekrar dene');
    const options = { want: 2, calm: theme.calm, seed: Math.floor(rand() * 2 ** 31) };
    const clips = await bring(files, theme.name, say, stopped, options);
    settle(`tema:${theme.id}`, theme.name, clips, options, stopped());
  }, theme.name);
}

function settle(id, name, clips, { failed }, stopped) {
  if (stopped && clips.length < 6) return clips.forEach(dropClip);
  if (!clips.length) throw failed ?? tx('Bu kaynaktan kullanılabilir sahne çıkmadı');
  refill(add(id, name), clips);
}

export const sourceOf = (id) => {
  const [kind, name] = id.split(':');
  return kind === 'film' ? FILMS.find((film) => film.id === name) : kind === 'tema' ? THEMES.find((theme) => theme.id === name) : null;
};
/** Aynı paketten başka sahneler. */
export function again(pack) {
  const source = sourceOf(pack.id);
  if (source) return pack.id.startsWith('film:') ? addFilm(source) : addTheme(source);
  const files = [...new Map([...pack.clips, ...(pack.wanted ?? []).map((one) => ({ ...one, shot: one.shot }))].filter((clip) => clip.shot).map((clip) => [clip.path, { path: clip.path, name: clip.name }])).values()];
  return job(pack.id, async (say, stopped) => {
    const clips = [];
    for (const file of files) {
      const want = Math.ceil(SHOTS / files.length);
      clips.push(...await shots.split(file, { want, trim: pack.trim, seed: Math.floor(Math.random() * 2 ** 31), stopped, progress: (count) => say(tx`${count} / ${want} sahne seçildi`, (count / want) * 100) }));
    }
    if (clips.length) refill(pack, clips);
  }, pack.name);
}

function drop(pack) {
  list = list.filter((one) => one !== pack);
  on = on.filter((id) => id !== pack.id);
}
export function remove(pack) {
  drop(pack);
  pack.clips.forEach((clip) => { if (clip.shot) shots.forget(clip); dropClip(clip); });
  remember();
  tell('klip');
}
export function removeClip(pack, clip) {
  pack.clips = pack.clips.filter((one) => one !== clip);
  if (clip.shot) shots.forget(clip);
  dropClip(clip);
  if (!sizeOf(pack)) return remove(pack);
  remember();
  tell('klip');
}

/** Kaydı duran klipleri açar; taşınmış ya da silinmiş dosyalar sessizce düşer. */
export function load(pack) {
  const { wanted } = pack;
  if (!wanted?.length) return null;
  if (jobs.has(pack.id)) return null;
  return job(pack.id, async (say, stopped) => {
    pack.opening = wanted;
    pack.wanted = undefined;
    const room = makeRoom(wanted.length, pack);
    const allowed = new Set(((await call('media_allow', { paths: [...new Set(wanted.map(({ path }) => path))] }).catch(() => [])) ?? []).map(({ path }) => path));
    const files = wanted.filter(({ path }) => allowed.has(path));
    const open = files.slice(0, room), later = files.slice(room);
    const slots = new Array(open.length);
    let next = 0, done = 0;
    const work = async () => {
      while (next < open.length && !stopped()) {
        const i = next++;
        const file = open[i];
        slots[i] = await (file.shot ? shots.restore({ path: file.path, name: file.name }, file.shot) : importClip(file, undefined, open.length > 12 ? 1 : open.length > 6 ? 2 : 3)).catch(() => null);
        if (slots[i]) slots[i].credit = file.credit;
        say(tx`${++done} / ${open.length} klip açılıyor`, (done / open.length) * 100);
      }
    };
    await Promise.all(Array.from({ length: 3 }, work));
    pack.clips = [...pack.clips, ...slots.filter(Boolean)];
    pack.opening = undefined;
    // Durdurulunca sıra gelmeyenler kayıtta kalır.
    later.unshift(...open.filter((_, i) => slots[i] === undefined));
    if (later.length) pack.wanted = later;
    if (!sizeOf(pack)) drop(pack);
  });
}
/** Açılışta yalnızca açık paketler yüklenir. */
export const restore = () => Promise.all(list.filter((pack) => isOn(pack.id)).map(load));

export async function toggle(pack) {
  on = isOn(pack.id) ? on.filter((id) => id !== pack.id) : [...on, pack.id];
  remember();
  tell('klip');
  if (isOn(pack.id)) await load(pack);
}
