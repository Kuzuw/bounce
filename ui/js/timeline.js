/** Kesim listesi üzerinde saf işlemler. Hiçbiri verilen listeyi değiştirmez. */
import { clipLength, totalLength } from './audio.js';

const SHORTEST = 0.01;
export const whole = (seconds) => [{ start: 0, end: seconds, gain_db: 0, fade_in: 0, fade_out: 0 }];

/** Zaman çizgisindeki an -> hangi parça, kaynak dosyada hangi saniye. */
export function locate(clips, at) {
  let begin = 0;
  for (const [index, clip] of clips.entries()) {
    const length = clipLength(clip);
    if (at < begin + length || index === clips.length - 1) {
      return { index, begin, source: Math.min(clip.end, clip.start + Math.max(0, at - begin)) };
    }
    begin += length;
  }
}

/** Kaynaktaki saniyenin zaman çizgisindeki yeri; kesilip atıldıysa undefined. */
export function placeOf(clips, source) {
  let begin = 0;
  for (const clip of clips) {
    if (source >= clip.start - 1e-6 && source < clip.end) return begin + source - clip.start;
    begin += clipLength(clip);
  }
}

export function split(clips, at) {
  const total = totalLength(clips);
  if (at < SHORTEST || at > total - SHORTEST) return clips;
  const { index, begin, source } = locate(clips, at);
  const clip = clips[index];
  if (at - begin < SHORTEST || begin + clipLength(clip) - at < SHORTEST) return clips;
  return [...clips.slice(0, index), { ...clip, end: source, fade_out: 0 }, { ...clip, start: source, fade_in: 0 }, ...clips.slice(index + 1)];
}

/** [from, to) aralığını atar, sonrası öne kayar. */
export function remove(clips, from, to) {
  const cut = split(split(clips, from), to);
  let begin = 0;
  return cut.filter((clip) => {
    const middle = begin + clipLength(clip) / 2;
    begin += clipLength(clip);
    return middle < from || middle > to;
  });
}

export function keep(clips, from, to) {
  return remove(remove(clips, to, totalLength(clips)), 0, from);
}

/** Yalnızca kaynağın verilen bölgelerinde kalan kısımlar. */
export function intersect(clips, regions) {
  return clips.flatMap((clip) =>
    regions
      .map((region) => ({ ...clip, start: Math.max(clip.start, region.start), end: Math.min(clip.end, region.end) }))
      .filter((part) => clipLength(part) >= SHORTEST)
      .map((part) => ({
        ...part,
        fade_in: part.start === clip.start ? clip.fade_in : 0,
        fade_out: part.end === clip.end ? clip.fade_out : 0,
      })));
}

/** Kaynaktaki bu saniyelerden böler (bölüm sınırları). */
export function splitAtSources(clips, sources) {
  return sources.reduce((result, source) => {
    const at = placeOf(result, source);
    return at === undefined ? result : split(result, at);
  }, clips);
}

export function move(clips, index, step) {
  const to = index + step;
  if (to < 0 || to >= clips.length) return clips;
  const result = [...clips];
  [result[index], result[to]] = [result[to], result[index]];
  return result;
}

/** Susturulan yerin düzeyi: boyu kalır, sesi çıkmaz. */
export const MUTE = -120;
export const muted = (clip) => clip.gain_db <= -100;

/** [from, to) aralığına verilen değerleri yazar. */
export function adjust(clips, from, to, values) {
  let begin = 0;
  return split(split(clips, from), to).map((clip) => {
    const middle = begin + clipLength(clip) / 2;
    begin += clipLength(clip);
    return middle > from && middle < to ? { ...clip, ...values } : clip;
  });
}

/** [from, to) aralığını hemen arkasına bir kez daha koyar. */
export function repeat(clips, from, to) {
  const cut = split(split(clips, from), to), copy = keep(cut, from, to);
  let begin = 0;
  const after = cut.findIndex((clip) => {
    const middle = begin + clipLength(clip) / 2;
    begin += clipLength(clip);
    return middle > to;
  });
  const at = after < 0 ? cut.length : after;
  return [...cut.slice(0, at), ...copy, ...cut.slice(at)];
}
