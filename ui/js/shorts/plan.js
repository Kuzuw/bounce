import { tx } from '../words.js';
/** Kesim planı: hangi anda hangi klip. Çizim bilmez, aynı tohum hep aynı planı verir. */

export function random(seed) {
  let state = seed >>> 0 || 1;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return Object.assign(next, {
    pick: (list) => list[Math.floor(next() * list.length)],
    between: (low, high) => low + next() * (high - low),
  });
}

/** Bölümün içindeki vuruşlar, bölüm başına göre saniye. `bar`: ölçünün ilk vuruşu mu? */
export function beatsOf(analysis, part) {
  const length = part.end - part.start;
  const tempo = analysis?.tempo?.confidence > 0.25 ? analysis.tempo : null;
  // 170 BPM'de her vuruşta kesmek göz yorar; hızlı şarkıda yarı tempo sayılır.
  const beat = tempo ? (60 / tempo.bpm) * (tempo.bpm > 150 ? 2 : 1) : 0.5;
  const origin = (tempo?.first_bar ?? part.start) - part.start;
  const beats = [];
  for (let i = Math.ceil((-origin - 0.02) / beat); ; i++) {
    const at = origin + i * beat;
    if (at >= length - 0.05) break;
    beats.push({ at: Math.max(0, at), bar: ((i % 4) + 4) % 4 === 0 });
  }
  return { beat, beats };
}

const energyAt = (analysis, seconds) =>
  analysis?.sections?.find((section) => seconds >= section.start && seconds < section.end)?.energy ?? 0.7;

export const PACES = [
  ['karisik', tx('Rastgele'), tx('Her ölçüde başka bir kesme düzeni; hep duyulan vuruşa oturur')],
  ['davul', tx('Davula göre'), tx('Izgaraya değil şarkıdaki kick ve trampetlere keser')],
  ['akilli', tx('Akıllı'), tx('Sakin yerde uzun, güçlü yerde sık keser')],
  ['sabit', tx('Sabit'), tx('Her iki vuruşta bir')],
  ['yogun', tx('Yoğun'), tx('Her vuruşta, ölçü sonlarında daha da sık')],
  ['sakin', tx('Sakin'), tx('Dört ölçüde bir')],
];

/** Bir ölçünün (dört vuruş) bölünüşleri, vuruş cinsinden. Sakin yerden sert yere. */
const PATTERNS = [
  [[4], [4], [2, 2], [3, 1]],
  [[2, 2], [1, 1, 2], [2, 1, 1], [3, 1], [1, 2, 1], [1.5, 1.5, 1]],
  [[1, 1, 1, 1], [1, 1, 2], [0.5, 0.5, 1, 2], [1, 0.5, 0.5, 2], [1.5, 0.5, 1, 1], [2, 0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5, 2], [1, 1, 1, 0.5, 0.5]],
];
/** Dört ölçülük cümlenin sonu: ya makineli tüfek gibi biter ya da bir an nefes alır. */
const ENDINGS = [[1, 1, 0.5, 0.5, 0.5, 0.5], [2, 0.5, 0.5, 0.5, 0.5], [4], [1, 0.5, 0.5, 1, 0.5, 0.5]];

/** Kesim en çok bu kadar kayıp duyulan vuruşun başına oturur; bundan uzaktaki başka vuruştur. */
const REACH = 0.055;
/** `at` anının yakınındaki en yakışan vuruş; yoksa null. */
export function onHit(at, hits, reach = REACH) {
  let best = null, score = 0;
  for (const hit of hits) {
    const far = Math.abs(hit.at - at);
    const value = far > reach ? 0 : hit.force * (1 - (0.6 * far) / reach);
    if (value > score) [best, score] = [hit, value];
  }
  return best;
}
/** Bölüm vuruşla başlasın: yakındaki vuruşun birkaç milisaniye öncesi, atağı kesilmesin. */
export const startOn = (start, hits) => { const hit = onHit(0, hits.map((one) => ({ ...one, at: one.at - start }))); return hit ? Math.max(0, start + hit.at - 0.006) : start; };

/**
 * Kesimin yeri: duyulan vuruşun başı. Orada davul susuyorsa en yakın sert vuruşa gider; ses yokken kesmek göze
 * yanlış gelir. Ara vuruşta hiçbir şey yoksa kesim olmaz, tam vuruşta yakınlarda da ses yoksa ızgarada kalır.
 */
function placed(at, start, beat, hits) {
  const hit = onHit(at, hits), force = hit?.force ?? 0;
  if (force > 0.7) return hit.at;
  const steps = (at - start) / beat;
  // Ara vuruş zayıfsa kesmeye değmez.
  if (Math.abs(steps - Math.round(steps)) > 0.01) return !hits.length ? at : force > 0.5 ? hit.at : null;
  const harder = onHit(at, hits.filter((one) => one.force > force + 0.2 && one.force > 0.55), beat * 0.6);
  return harder?.at ?? hit?.at ?? at;
}

/**
 * Rastgele ama ritimli: her ölçü, davulların en çok uyduğu düzenlerden birini çeker, aynısı art arda gelmez.
 * Vuruş olmayan ara yere kesim konmaz.
 */
function shuffled({ analysis, part, hits }, rand) {
  const { beat, beats } = beatsOf(analysis, part);
  const length = part.end - part.start;
  const bars = beats.filter((one) => one.bar).map((one) => one.at);
  if (!bars.length) return beats.filter((_, i) => i % 2 === 0).map((one) => one.at);
  // İlk ölçü başından önce kalan parça da boş durmasın.
  if (bars[0] > beat * 0.6) bars.unshift(bars[0] - beat * 4);
  const places = (start, steps) => { let at = start; return steps.map((step) => { const place = at; at += step * beat; return place; }); };
  const fit = (start, steps) => {
    const inside = places(start, steps).slice(1).filter((at) => at > 0 && at < length);
    return inside.reduce((sum, at) => sum + (onHit(at, hits)?.force ?? 0), 0) / Math.max(1, inside.length);
  };
  const times = [];
  let last;
  bars.forEach((start, i) => {
    const energy = energyAt(analysis, part.start + Math.max(0, start) + 0.05);
    const level = energy > 0.8 ? 2 : energy > 0.45 ? 1 : 0;
    const wild = rand();
    const list = i % 4 === 3 && level && wild < 0.6 ? ENDINGS : PATTERNS[Math.min(2, Math.max(0, level + (wild > 0.88 ? 1 : wild < 0.1 ? -1 : 0)))];
    const choices = list.filter((one) => one !== last).map((one) => [one, fit(start, one) + rand() * 0.5]);
    last = choices.reduce((best, one) => (one[1] > best[1] ? one : best))[0];
    for (const at of places(start, last)) {
      const place = placed(at, start, beat, hits);
      if (place !== null) times.push(place);
    }
  });
  return times.filter((at) => at > 0.12 && at < length - 0.12);
}

/** Izgaraya bakmadan, davulun kendisi: sert vuruşlar, sakin yerde daha seyrek. */
function drummed({ analysis, part, hits }) {
  const times = [], length = part.end - part.start;
  let last = null;
  for (const hit of hits) {
    if (hit.force < 0.6 || hit.at < 0.2 || hit.at > length - 0.15) continue;
    const gap = energyAt(analysis, part.start + hit.at) > 0.6 ? 0.3 : 0.6;
    if (last && hit.at - last.at < gap) {
      // Aynı aralığa düşen iki vuruştan sert olanı kalır.
      if (hit.force > last.force + 0.15 && hit.at - (times.at(-2) ?? 0) >= gap) { times[times.length - 1] = hit.at; last = hit; }
      continue;
    }
    times.push(hit.at);
    last = hit;
  }
  return times;
}

/** Kesim anları; ilki hep 0. `song`: { analysis, part, hits } */
export function cutTimes(pace, song, rand) {
  const { analysis, part, hits = [], gap = 0.15 } = song;
  const { beat, beats } = beatsOf(analysis, part);
  const all = { analysis, part, hits };
  const settle = (list) => {
    const times = [0];
    // Üst üste binen iki kesme göz yakalamaz, titreme gibi durur.
    for (const at of list.map((at) => placed(at, at, beat, hits)).sort((a, b) => a - b)) if (at - times.at(-1) > gap) times.push(at);
    return times;
  };
  if (pace === 'davul' && hits.length) return settle(drummed(all));
  if (pace === 'karisik' || pace === 'davul') return settle(shuffled(all, rand));
  if (pace === 'sakin') return settle(beats.filter((one) => one.bar).map((one) => one.at).filter((at, i) => i % 4 === 0 && at > 1));
  const times = [];
  let wait = 0;
  beats.forEach(({ at, bar }, i) => {
    wait -= 1;
    if (wait > 0 && !(bar && wait > 2)) return;
    const energy = energyAt(analysis, part.start + at + 0.05);
    const step = {
      sabit: 2,
      yogun: 1,
      akilli: energy > 0.8 ? rand.pick([1, 1, 2, 2]) : energy > 0.45 ? rand.pick([2, 2, 4]) : 4,
    }[pace];
    wait = step;
    times.push(at);
    const lastOfPhrase = beats[i + 1]?.bar && rand() < 0.5;
    const burst = pace === 'yogun' || (pace === 'akilli' && energy > 0.8 && rand() < 0.5);
    const half = at + beat / 2;
    if (burst && lastOfPhrase && half < part.end - part.start && (!hits.length || onHit(half, hits))) times.push(half);
  });
  return settle(times);
}

/** Şarkıya oturan klip yalnızca çekildiği yerde kullanılabilir. */
export const covers = (clip, at, until) => !clip.span || (clip.span[0] <= at + 0.05 && clip.span[1] >= until - 0.05);

/**
 * Klip videoda saniyede kaç karesiyle akar? 24 ve 25 karelik film 30'a eşit bölünmez, her beşinci kare iki kez
 * görünüp takılır; sessiz görüntü bu yüzden 30 kareyle, biraz daha çabuk akıtılır.
 */
export function flow(fps) {
  if (!(fps > 1)) return 30;
  return [10, 15, 30, 60, 120, 240].reduce((best, one) => (Math.abs(Math.log(one / fps)) < Math.abs(Math.log(best / fps)) ? one : best));
}
/** Çekimin videoda kapladığı süre (saniye). */
export const lasting = (segment) => (segment.length ?? 3) * (segment.fps ? segment.fps / flow(segment.fps) : 1);

/** Aynı dosyanın birbirine yakın anları göz için aynı yerdir. Her çekime yerini yazar, kaç ayrı yer olduğunu döndürür. */
function settlePlaces(shots) {
  const files = new Map();
  for (const shot of shots) { const key = shot.clip.path ?? shot.clip.id; files.set(key, [...(files.get(key) ?? []), shot]); }
  let count = 0;
  for (const list of files.values()) {
    let last = -Infinity;
    for (const shot of list.sort((a, b) => (a.segment.start ?? 0) - (b.segment.start ?? 0))) {
      const start = shot.segment.start ?? 0;
      if (start - last > 10) count++;
      shot.place = count;
      last = start;
    }
  }
  return count;
}
/** Bu kliplerde birbirinden farklı kaç görüntü var? */
export const variety = (clips) => settlePlaces(clips.flatMap((clip) => clip.segments.map((segment) => ({ clip, segment }))));

const apart = (a, b) => { if (!a || !b) return 255; let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length; };

/**
 * Her kesime bir çekim. Paketteki bütün videolar birer kez görünmeden hiçbiri ikinci kez gelmez; mecbur kalınca
 * en eskisi, o da başka anından ve daha yakından gelir. Birbirine benzeyen iki görüntü art arda düşmez.
 * Hareketi ölçülmüş çekimlerde güçlü yere hareketli, sakin yere durgun görüntü düşer. `energy(saniye)`: 0-1.
 * `worn`: aynı anda üretilen öbür videoların kullandıkları; her video başka görüntüyle başlasın.
 */
export function fillCuts(times, clips, rand, length = Infinity, energy = () => 0.7, worn = new Map()) {
  if (!clips.length) return times.map((at) => ({ at, clip: null, segment: 0, flip: rand() < 0.2 }));
  const shots = clips.flatMap((clip) => clip.segments.map((segment, i) => ({ clip, segment, i, key: `${clip.id}#${i}`, uses: 0, seen: 0, luck: rand() })));
  const places = settlePlaces(shots);
  const motions = shots.map((shot) => shot.segment.motion).filter((motion) => motion !== undefined).sort((a, b) => a - b);
  const rank = (motion) => motions.findLastIndex((one) => one <= motion) / Math.max(1, motions.length - 1);
  const uses = new Map(), latest = new Map(), recent = [];
  return times.map((at, i) => {
    const until = Math.min(times[i + 1] ?? length, at + 60), need = until - at;
    const wanted = Math.min(1, Math.max(0, energy(at)));
    const rest = Math.max(3, places * 0.6);
    let best = null, least = Infinity;
    for (const shot of shots) {
      const { clip, segment } = shot;
      if (!covers(clip, at, until)) continue;
      const ago = latest.has(shot.place) ? i - latest.get(shot.place) : Infinity;
      let cost = (uses.get(shot.place) ?? 0) * 40 + shot.uses * 60 + (worn.get(shot.key) ?? 0) * 3 + (worn.get(`${i ? '' : 'ilk'}yer${shot.place}`) ?? 0) * (i ? 0.8 : 25) + shot.luck * 1.4 + rand() * 0.6;
      if (ago < rest) cost += (300 * (rest - ago)) / rest;
      if (segment.motion !== undefined) cost += Math.abs(rank(segment.motion) - wanted) * 1.6;
      // Aynı görünen iki çekim (aynı dosyanın kopyası, aynı mekânın devamı) tekrar gibi durur.
      recent.forEach((one, back) => { const gap = apart(one, segment.print); if (gap < 14) cost += (18 * (1 - gap / 14)) / (back + 1); });
      const lasts = lasting(segment) - shot.seen;
      if (!clip.still && !clip.scene && !clip.span && lasts < need) cost += Math.min(6, (need - lasts) * 4);
      if (cost < least) [best, least] = [shot, cost];
    }
    best ??= shots[0];
    const { clip, segment } = best, whole = lasting(segment), again = best.uses > 0;
    // İkinci gelişinde görülmemiş kısmı; o yetmiyorsa en hareketli anı.
    let shift = 0;
    if (!clip.still && !clip.span) {
      const room = Math.max(0, whole - need - 0.05), speed = segment.fps ? segment.fps / flow(segment.fps) : 1;
      if (again && best.seen + need <= whole) shift = best.seen;
      else if (segment.peak && rand() < 0.65) shift = Math.min(room, Math.max(0, segment.peak * speed - 0.12));
      else if (again) shift = room * rand();
    }
    best.uses++;
    best.seen = Math.max(best.seen, shift + need);
    uses.set(best.place, (uses.get(best.place) ?? 0) + 1);
    for (const key of [best.key, `yer${best.place}`, ...(i ? [] : [`ilkyer${best.place}`])]) worn.set(key, (worn.get(key) ?? 0) + 1);
    latest.set(best.place, i);
    recent.unshift(segment.print);
    recent.length = Math.min(recent.length, 4);
    // Yüzü tanınan kişi bir kesimde ters dönmesin diye şarkıyla çekilen klip aynalanmaz.
    return { at, clip: clip.id, segment: best.i, ...(shift && { shift }), ...(again && !clip.span && { near: 1.25 }), flip: !clip.span && (again ? best.uses % 2 === 0 : rand() < 0.2) };
  });
}

/** Var olan kesim anlarına çekim dağıtır. */
export const recast = (times, { analysis, part }, clips, rand, worn) =>
  fillCuts(times, clips, rand, part.end - part.start, (at) => energyAt(analysis, part.start + at + 0.05), worn);
/** Kesimlerin tamamı: anlar ve o anlara düşen çekimler. */
export const planCuts = (pace, song, clips, rand, worn) => recast(cutTimes(pace, song, rand), song, clips, rand, worn);

/** Bir video tek bir kaynaktan beslenir (senin kliplerin ya da bir paket); böylece havası bozulmaz. */
export function makeVersion(seed, { analysis, part, hits, gap, pools, captions, looks, framings, edits, paces, recipes = [{}], worn }) {
  const rand = random(seed);
  const { pace: wanted, ...recipe } = rand.pick(recipes);
  const pace = wanted ?? rand.pick(paces);
  const pool = rand.pick(pools);
  return {
    id: seed,
    seed,
    pool: pool.id,
    caption: rand.pick(captions),
    look: rand.pick(looks),
    framing: rand.pick(framings),
    edit: rand.pick(edits),
    pace,
    color: '',
    font: '',
    size: 1,
    height: 0.5,
    cuts: planCuts(pace, { analysis, part, hits, gap }, pool.clips, rand, worn),
    ...recipe,
  };
}

/** Duvarda yan yana aynı görünen video olmasın diye seçenekler sırayla dağıtılır. */
export function makeBatch(count, seed, options) {
  const rand = random(seed);
  const deck = (list) => {
    const cards = [];
    return () => {
      if (!cards.length) cards.push(...list.map((one) => [rand(), one]).sort((a, b) => a[0] - b[0]).map(([, one]) => one));
      return cards.pop();
    };
  };
  const next = Object.fromEntries(['captions', 'looks', 'framings', 'edits', 'paces', 'pools', 'recipes'].map((key) => [key, deck(options[key] ?? [{}])]));
  const worn = new Map();
  return Array.from({ length: count }, () => makeVersion(Math.floor(rand() * 2 ** 31), {
    ...options,
    worn,
    ...Object.fromEntries(Object.entries(next).map(([key, draw]) => [key, [draw()]])),
  }));
}

/** Sözü olmayan beat için yazılan metni vuruşlara dağıtır; bitince baştan başlar. */
export function placeText(text, { beat, beats }, length) {
  const lines = text.split('\n').map((line) => line.trim().split(/\s+/).filter(Boolean)).filter((line) => line.length);
  if (!lines.length || !beats.length) return [];
  const from = beats.find((one) => one.bar)?.at ?? beats[0].at;
  const placed = [];
  for (let at = from, i = 0; at < length - 0.1; i++) {
    const words = lines[i % lines.length].map((word, w) => ({ text: word, start: at + w * beat, end: at + (w + 0.92) * beat })).filter((word) => word.start < length - 0.1);
    if (words.length) placed.push(words);
    // Yeni satır hep çift vuruşta başlar.
    at += Math.ceil(lines[i % lines.length].length / 2) * 2 * beat;
  }
  return placed;
}

export function cutAt(cuts, t) {
  let index = 0;
  while (index + 1 < cuts.length && cuts[index + 1].at <= t + 1e-6) index++;
  return index;
}
