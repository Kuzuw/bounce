/** Klipler: önizleme için küçük videolar, dışa aktarma için asıl dosyanın kareleri. */
import { tx } from '../words.js';
import { mediaUrl } from '../backend.js';
import { withFilm } from './film.js';
import { flow } from './plan.js';
import * as reel from './reel.js';
import { songTime } from './atolye.js';
import { workshop } from './tezgah.js';

export { closeVideo, openVideo } from './film.js';
const LENGTH = 3; // Bir kesim bundan uzun sürmez; sürerse görüntü geri sarar.
const PARTS = 3;
/** Aynı anda hazırlanan kare sayısı. */
export const LANES = 3;

async function openImage(path) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(tx('Bu görsel açılamadı')); image.src = mediaUrl(path); });
  return image;
}
const shrink = (source, width, height) => { const [resizeWidth, resizeHeight] = reel.evenSize(width, height); return createImageBitmap(source, { resizeWidth, resizeHeight, resizeQuality: 'medium' }); };

export async function importClip({ path, name }, progress = () => {}, parts = PARTS) {
  const id = path;
  if (/\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(name)) {
    const image = await openImage(path);
    const frame = await shrink(image, image.naturalWidth, image.naturalHeight);
    return { id, path, name, still: true, seconds: Infinity, segments: [{ start: 0, length: LENGTH, frames: [frame] }] };
  }
  const { seconds, segments } = await workshop('parts', path, { parts, length: LENGTH }, { progress });
  return {
    id, path, name, still: false, seconds,
    segments: segments.map(({ mini, ...segment }) => { reel.shelve(segment, async () => mini); return segment; }),
  };
}

export function dropClip(clip) {
  if (clip.film) reel.drop(clip.film);
  clip.segments.forEach((segment) => reel.drop(segment));
}

/**
 * Şarkı eşliğinde çekilmiş klip: `span` klibin videodaki başı ve sonu (saniye).
 * Kesim ne zaman gelirse gelsin o anın görüntüsü çıkar, dudaklar sözle tutar.
 */
const filmTime = ({ span }, t) => songTime(span, t);

/** Şarkıya oturan klibin önizlemesi, videonun başından sonuna. */
export async function filmOf(clip, length, progress, stopped) {
  const holder = {}, mini = await workshop('song', clip.path, { span: clip.span, length }, { progress, stopped });
  reel.shelve(holder, async () => mini);
  return holder;
}

/** Sona gelince geri sarar, böylece görüntü hiç donmaz. */
function bounce(n, count) {
  if (count < 2) return 0;
  const turn = Math.max(0, n) % (count * 2 - 2);
  return turn < count ? turn : count * 2 - 2 - turn;
}
/** Kesimin `seconds` anında çekimin kaçıncı karesi görünür? Önizleme ile dosya aynı kareyi seçer. */
const frameNo = (seconds, fps, count) => bounce(Math.floor(seconds * flow(fps) + 1e-3), count);

/** Hazır sahnede dosya yok; çizilecek sahnenin adı ve anı yeter. Her kesim sahnenin başka yerinden başlar. */
const sceneAt = (clip, cut, time) => ({ scene: clip.scene, seed: clip.segments[cut.segment].seed, time: time + cut.at * 1.7 + (cut.shift ?? 0) });

/** Bütün önizleme ekranları. Her ekranın iki oynatıcısı var: biri oynarken öbürü sıradaki kesimi hazırlar. */
export function makeTheatre() {
  let byId = new Map();
  const rooms = new Map();
  function room(id) {
    if (rooms.has(id)) return rooms.get(id);
    const players = [reel.makePlayer(), reel.makePlayer()];
    let turn = 0;
    const play = (mini, n) => {
      if (players[turn].mini !== mini) turn = 1 - turn;
      return players[turn].frame(mini, n);
    };
    const parts = (cut, time, t) => {
      const clip = byId.get(cut.clip), segment = clip?.segments[cut.segment];
      if (!segment || clip.scene || clip.still) return { clip, segment };
      if (clip.span && clip.film) { const mini = reel.miniOf(clip.film); return { clip, segment, mini, n: mini && Math.floor(t * mini.fps + 1e-3) }; }
      const mini = reel.miniOf(segment);
      return { clip, segment, mini, n: mini && frameNo(time + (cut.shift ?? 0), segment.fps ?? mini.fps, mini.chunks.length) };
    };
    const shot = (cut, time, t = 0) => {
      const { clip, segment, mini, n } = parts(cut, time, t);
      if (!segment) return null;
      if (clip.scene) return sceneAt(clip, cut, time);
      return (mini && play(mini, n)) || segment.frames[0] || null;
    };
    /** Birazdan görünecek kesimin ilk kareleri önceden çözülür. */
    shot.warm = (cut) => { const { mini, n } = parts(cut, 0, cut.at); if (mini && players[turn].mini !== mini) players[1 - turn].frame(mini, n); };
    shot.close = () => { players.forEach((player) => player.close()); rooms.delete(id); };
    rooms.set(id, shot);
    return shot;
  }
  return {
    stock(clips) { byId = new Map(clips.map((clip) => [clip.id, clip])); return this; },
    room,
    /** Listede olmayan ekranlar kapanır. */
    only(ids) { const wanted = new Set(ids); for (const [id, shot] of rooms) if (!wanted.has(id)) shot.close(); },
    close() { for (const shot of [...rooms.values()]) shot.close(); },
  };
}
/** Tek ekranlık önizleme. */
export const previewShot = (clips) => makeTheatre().stock(clips).room('tek');

/** Dışa aktarma: gereken kareyi asıl çözünürlükte hazırlar. */
export function fullShots(clips) {
  const byId = new Map(clips.map((clip) => [clip.id, clip]));
  /** Kesim başına bir okuma hattı; eskiler kapanır. */
  const lines = new Map(), stills = new Map(), papers = new Map();
  let done = () => {};
  const over = new Promise((resolve) => { done = resolve; });
  const borrowed = [];
  const filmFor = (path) => new Promise((resolve, reject) => {
    borrowed.push(withFilm(path, (film) => { resolve(film); return over; }).catch(reject));
  });
  const films = new Map();
  const film = (path) => { if (!films.has(path)) films.set(path, filmFor(path)); return films.get(path); };
  function lineOf(cut, clip) {
    const key = `${cut.at}`;
    if (!lines.has(key)) {
      const { start } = clip.segments[cut.segment];
      lines.set(key, film(clip.path).then((one) => ({ film: one, strand: one.strand(clip.span ? filmTime(clip, cut.at) : start) })));
      if (lines.size > 4) { const [oldest, line] = lines.entries().next().value; lines.delete(oldest); line.then(({ strand }) => strand.close(), () => {}); }
    }
    return lines.get(key);
  }
  const paper = (lane, w, h) => {
    let one = papers.get(lane);
    if (!one) { const canvas = new OffscreenCanvas(w, h); papers.set(lane, one = { canvas, g: canvas.getContext('2d', { alpha: false }) }); }
    if (one.canvas.width !== w || one.canvas.height !== h) Object.assign(one.canvas, { width: w, height: h });
    return one;
  };
  return {
    /** `lane`: aynı şeritte bir sonraki kare, öncekisi çizilmeden istenmemeli. */
    async prepare(cut, time, t, lane) {
      const clip = byId.get(cut.clip);
      if (!clip) return () => null;
      if (clip.scene) { const scene = sceneAt(clip, cut, time); return () => scene; }
      if (clip.still) {
        if (!stills.has(clip.id)) stills.set(clip.id, openImage(clip.path).then((image) => createImageBitmap(image)));
        const image = await stills.get(clip.id);
        return () => image;
      }
      const { film: source, strand } = await lineOf(cut, clip);
      const [x, y, w, h] = (clip.crop ?? [0, 0, 1, 1]).map((part, i) => Math.round(part * (i % 2 ? source.height : source.width)));
      const { canvas, g } = paper(lane, w, h);
      const draw = (sample) => { sample.draw(g, x, y, w, h, 0, 0, w, h); };
      const segment = clip.segments[cut.segment], fps = segment.fps ?? source.fps;
      if (clip.span) await strand.at(filmTime(clip, t), draw);
      else await strand.frame(frameNo(time + (cut.shift ?? 0), fps, segment.count ?? Math.max(1, Math.round(segment.length * fps))), draw);
      return () => canvas;
    },
    async close() {
      await Promise.allSettled([...lines.values()].map((line) => line.then(({ strand }) => strand.close())));
      done();
      await Promise.allSettled(borrowed);
      for (const image of stills.values()) image.then((one) => one.close(), () => {});
      lines.clear();
    },
  };
}
