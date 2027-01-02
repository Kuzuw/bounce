/**
 * Videoyu tarayıp küçük kopya çıkaran ağır işler. Sayfa donmasın diye `isci.js` içinde, ayrı bir iş parçacığında
 * çalışır. Her iş açık filmi alır, düz veri döndürür; sayfaya, belgeye dokunmaz.
 */
import { tx } from '../words.js';
import { difference, lightOf, look, luma, printOf } from './eye.js';
import { random } from './plan.js';
import * as reel from './reel.js';

/** Bundan uzun video tek klip değil, çekim kaynağı sayılır. */
export const LONG = 25;
const LENGTH = 2.2;
const SHORTEST = 1;
/** İyi çekim yetmezse: bundan uzun parça, bu kadar az kıpırdayan görüntü de yedek olur. */
const BRIEF = 0.4, STILL = 0.12;
const LIVELY = 0.5;
/** Aynı yerde çekilmiş iki parça en az bu kadar saniye arayla alınır. */
const SAME = 4;
const LANES = (navigator.hardwareConcurrency ?? 4) > 4 ? 3 : 2;
/** Kararlar saniyede bu kadar kareye bakılarak verilir. */
const RATE = 7;

/** Hangi adımlarda kesme var? Kesmede kare bir anda bambaşka olur; hızlı kamera hareketi ise bütün adımlara yayılır. */
function cutsIn(steps) {
  const middle = [...steps].sort((a, b) => a - b)[steps.length >> 1];
  return steps.map((step) => step > 24 && step > middle * 2.6);
}

/**
 * Küçük kareler dizisinden kullanılabilir en uzun parça: { from, to, motion, light, peak }.
 * `times`: karelerin videodaki gerçek saniyeleri; yavaş bilgisayarda araları açılabilir.
 * `shortest`: en kısa parça, `least`: en az hareket. Kullanılacak yer yoksa null. Yalnızca sayılarla çalışır.
 */
export function judge(frames, times, { shortest = SHORTEST, least = LIVELY } = {}) {
  if (frames.length < 3) return null;
  const steps = frames.slice(1).map((frame, i) => difference(frames[i], frame));
  const cuts = cutsIn(steps);
  let [from, to] = [0, 0];
  for (let i = 0, begun = 0; i <= cuts.length; i++) {
    if (i < cuts.length && !cuts[i]) continue;
    if (times[i] - times[begun] > times[to] - times[from]) [from, to] = [begun, i];
    begun = i + 1;
  }
  if (times[to] - times[from] < shortest) return null;
  const inside = steps.slice(from, to);
  const motion = inside.reduce((sum, step) => sum + step, 0) / inside.length;
  const lights = frames.slice(from, to + 1).map(lightOf);
  const average = (key) => lights.reduce((sum, light) => sum + light[key], 0) / lights.length;
  const [light, spread, dark, white] = ['mean', 'spread', 'dark', 'white'].map(average);
  const card = dark + white > 0.9 && motion < 3;
  if (light < 9 || light > 244 || dark > 0.86 || spread < 9 || card || motion < least) return null;
  const peak = from + inside.indexOf(Math.max(...inside));
  return { from, to, motion, light, peak: (times[peak] + times[peak + 1]) / 2 - times[from] };
}

/** Kareler hep işlemcide okunduğu için tuval de orada durur; ekran kartına gidip gelmek zayıf kartta her şeyi donduruyor. */
function paper(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  return { canvas, g: canvas.getContext('2d', { alpha: false, willReadFrequently: true }) };
}

/**
 * `from`dan başlayan bütün kareler, küçültülmüş; en çok `count` tane. `line`: aynı filmde ileri giden okuma hattı
 * { strand, start, next }; verilirse kaldığı yerden sürer. `fine(ilk kare)` yanlışsa gerisine hiç bakılmaz.
 */
async function record(film, from, count, [x, y, w, h] = [0, 0, 1, 1], { line, fine } = {}) {
  const box = [x * film.width, y * film.height, Math.max(2, w * film.width), Math.max(2, h * film.height)].map(Math.round);
  const [width, height] = reel.evenSize(box[2], box[3], reel.TALL);
  const { canvas, g } = paper(width, height);
  const frames = [], times = [], own = line ?? { strand: film.strand(from), start: from };
  const first = line ? Math.max(own.next ?? 0, Math.round((from - own.start) * film.fps)) : 0;
  try {
    for (let n = 0; n < count; n++) {
      const got = await own.strand.frame(first + n, (sample, index) => {
        if (index !== first + n) return false;
        sample.draw(g, ...box, 0, 0, width, height);
        frames.push(new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / film.fps) }));
        times.push(sample.timestamp);
        return true;
      });
      if (!got) break;
      own.next = first + n + 1;
      if (!n && fine && !fine(look(frames[0]))) { frames.pop().close(); times.pop(); break; }
    }
  } finally {
    if (!line) own.strand.close();
  }
  return { frames, times };
}

/** Kaydedilen karelerin ilki küçük resim olur, hepsi küçük videoya sıkışır. */
async function develop(frames, fps) {
  const first = await createImageBitmap(frames[0]);
  return { first, mini: await reel.pack(frames, fps) };
}

/** Üst alt (ya da yan) siyah şeritler: görüntünün gerçek yeri, 0-1 arası [x, y, en, boy]. */
async function barsOf(film) {
  const [w, h] = [160, 90];
  const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  const rows = new Float32Array(h), columns = new Float32Array(w);
  let seen = 0;
  for (let i = 1; i <= 14 && seen < 6; i++) {
    const at = await film.key((film.seconds * i) / 15), strand = film.strand(at);
    const drawn = await strand.at(at, (sample) => { sample.draw(g, 0, 0, w, h); return true; });
    strand.close();
    if (!drawn) continue;
    const { data } = g.getImageData(0, 0, w, h);
    if (lightOf(data).mean < 26) continue;
    seen++;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const value = luma(data, (y * w + x) * 4);
      if (value > rows[y]) rows[y] = value;
      if (value > columns[x]) columns[x] = value;
    }
  }
  if (!seen) return [0, 0, 1, 1];
  const edge = (list) => {
    const first = list.findIndex((value) => value > 30), last = list.findLastIndex((value) => value > 30);
    const near = list.length * 0.4;
    // Kenarda tek satırlık karanlık şerit sayılmaz; görüntünün yarısı kesiliyorsa da yanlıştır.
    return first < 0 || first > near || list.length - last > near ? [0, 1]
      : [first < 2 ? 0 : (first + 0.6) / list.length, last > list.length - 3 ? 1 : (last + 0.4) / list.length];
  };
  const [[left, right], [top, bottom]] = [edge(columns), edge(rows)];
  return [left, top, right - left, bottom - top];
}

const alike = (a, b) => difference(a.view, b.view) < 8;
const apart = (a, b) => Math.abs(a.start - b.start);

/**
 * Videodan `want` tane çekim. `trim`: alttaki altyazıyı kırp. `calm`: durgun görüntü de olur.
 * Her `seed` filmin başka anlarını getirir. Uzun videoda birbirinden farklı yeterince çekim yoksa (tek mekân, çok hızlı
 * kesme, durgun görüntü) kalanı yedeklerden, videoya yayılarak tamamlanır.
 */
async function split(film, { want, trim, calm, seed }, progress, stopped) {
  const { seconds: duration, fps } = film;
  const crop = await barsOf(film);
  if (trim) crop[3] *= 0.84;
  const rand = random(seed);
  // Uzun filmin başındaki yazılar ve sonundaki jenerik hiç denenmez.
  const long = duration > 170;
  const [first, last] = [long ? duration * 0.02 : 0, long ? duration * 0.92 : Math.max(0.01, duration - SHORTEST)];
  const count = Math.min(Math.ceil(want * 3), Math.max(1, Math.floor((last - first) / 1.6)));
  const spots = Array.from({ length: count }, (_, i) => first + ((i + rand() * 0.9) * (last - first)) / count);
  for (let i = spots.length - 1; i > 0; i--) { const k = Math.floor(rand() * (i + 1)); [spots[i], spots[k]] = [spots[k], spots[i]]; }
  const taken = [], spares = [], every = Math.max(1, Math.round(fps / RATE));
  let failure;
  /** Kapkara, bembeyaz ya da yazı kartı olan yerin gerisi çözülmez. */
  const fine = (view) => { const { mean, dark, white, spread } = lightOf(view); return mean > 6 && mean < 248 && dark < 0.92 && dark + white < 0.97 && spread > 5; };
  /**
   * Kısa filmde aranan yerler sıktır: film bir baştan bir başa okunur. Uzun filmde seyrektir: her yer en yakın tam
   * kareye kayar. İkisinde de araya düşüp yüzlerce kareyi boşuna çözmek yoktur.
   */
  const dense = ((last - first) / count) * fps < 130;
  const seen = new Set();
  /** Sıradaki iş: art arda gezilecek yerler. Yeterince çekim çıkmazsa kalan yerlerden yeni sıra kurulur. */
  const rounds = [];
  function deal() {
    const some = spots.splice(0, Math.max(LANES, Math.ceil((want - taken.length) * 1.4))).sort((a, b) => a - b);
    const part = Math.ceil(some.length / LANES);
    for (let i = 0; i < some.length; i += part) rounds.push(some.slice(i, i + part));
  }
  const work = async () => {
    while (taken.length < want && !stopped()) {
      if (!rounds.length) deal();
      const round = rounds.pop();
      if (!round) return;
      if (dense) {
        const line = { strand: film.strand(round[0]), start: round[0] };
        try { for (const at of round) { if (taken.length >= want || stopped()) break; await visit(at, line); } } finally { line.strand.close(); }
      } else for (const near of round) {
        if (taken.length >= want || stopped()) break;
        const at = await film.key(near);
        if (at < first || seen.has(at)) continue;
        seen.add(at);
        await visit(at);
      }
    }
  };
  async function visit(at, line) {
    const { frames, times } = await record(film, at, Math.min(200, Math.round(Math.min(LENGTH, duration - at - 0.05) * fps)), crop, { line, fine });
    const marks = frames.map((_, i) => i).filter((i) => i % every === 0), views = marks.map((i) => look(frames[i]));
    // Kesme sınırının iki yanı da işe yarıyorsa ikisi de alınır.
    const parts = [[0, marks.length]], good = [];
    while (parts.length && taken.length < want) {
      const [a, b] = parts.pop();
      const found = judge(views.slice(a, b), marks.slice(a, b).map((i) => times[i]), { shortest: BRIEF, least: STILL });
      if (!found) continue;
      const [first, last] = [a + found.from, a + found.to];
      if (first - a > 2) parts.push([a, first]);
      if (b - last - 1 > 2) parts.push([last + 1, b]);
      const [from, to] = [marks[first], marks[last]], start = times[from];
      const { motion, light, peak } = found;
      const shot = { view: views[first], start, length: times[to] - start, fps, count: to - from + 1, print: printOf(views[first]), motion, light, peak };
      if (shot.length < SHORTEST || motion < (calm ? STILL : LIVELY) || taken.some((one) => alike(one, shot) || apart(one, shot) < 1)) { spares.push(shot); continue; }
      taken.push(shot);
      good.push([shot, from, to]);
    }
    frames.forEach((frame, i) => { if (!good.some(([, from, to]) => i >= from && i <= to)) frame.close(); });
    for (const [shot, from, to] of good) await finish(shot, frames.slice(from, to + 1));
  }
  async function finish(shot, frames) {
    try {
      const { first: poster, mini } = await develop(frames, fps);
      Object.assign(shot, { frames: [poster], mini });
    } catch (error) { failure = error; taken.splice(taken.indexOf(shot), 1); }
    progress(taken.length, want);
  }
  /** Sıradaki yedek: alınanlara en uzak olan; uzun ve hareketli parça öne geçer. */
  function spare() {
    let best = null, most = -Infinity;
    for (const shot of spares) {
      const near = Math.min(...taken.map((one) => apart(one, shot) - (alike(one, shot) ? SAME : 1)));
      if (near < 0) continue;
      const value = Math.min(near, 12) + (shot.length >= SHORTEST ? 6 : 0) + (shot.motion >= LIVELY ? 4 : 0);
      if (value > most) [best, most] = [shot, value];
    }
    if (best) { spares.splice(spares.indexOf(best), 1); taken.push(best); }
    return best;
  }
  /** Yedeğin kareleri bellekte tutulmamıştı, yerinden yeniden okunur. */
  const fill = async () => {
    for (let shot; taken.length < want && !stopped() && (shot = spare());) {
      const { frames } = await record(film, shot.start, shot.count, crop);
      if (frames.length) await finish(shot, frames); else taken.splice(taken.indexOf(shot), 1);
    }
  };
  await Promise.all(Array.from({ length: Math.min(LANES, Math.ceil(want / 4)) }, work));
  // Kısa stok klipten aynı görüntüyü iki kez almanın anlamı yok.
  if (duration > LONG) await Promise.all(Array.from({ length: LANES }, fill));
  if (!taken.length && failure) throw failure;
  taken.sort((a, b) => a.start - b.start);
  return { crop, seconds: duration, shots: taken.map(({ view, ...shot }) => shot) };
}

/** Video kurgulanmış mı, yoksa kamera hiç kesmeden mi çekmiş? Birkaç yerine kısaca bakılır. */
async function edited(film, _, progress, stopped) {
  const WINDOWS = 10, g = paper(64, 36);
  let seen = 0;
  for (let i = 0; i < WINDOWS && seen < 2 && !stopped(); i++) {
    const start = await film.key((film.seconds * (i + 0.5)) / WINDOWS), strand = film.strand(start), views = [];
    try {
      for (let n = 0; n < RATE * 3; n++) {
        const at = start + n / RATE;
        if (at >= film.seconds - 0.05) break;
        await strand.at(at, (sample) => { sample.draw(g.g, 0, 0, 64, 36); views.push(look(g.canvas)); });
      }
    } finally { strand.close(); }
    const cuts = cutsIn(views.slice(1).map((view, n) => difference(views[n], view)));
    // Patlayan ışık bir an sonra eski hâline döner, kesme dönmez.
    seen += cuts.some((cut, n) => cut && views[n + 3] && difference(views[n], views[n + 3]) > 24);
    progress((i + 1) / WINDOWS);
  }
  return seen >= 2;
}

/** Kısa videonun birkaç yerinden parça. */
async function parts(film, { parts, length: most }, progress) {
  const { seconds, fps } = film;
  const count = Math.min(parts, Math.max(1, Math.floor(seconds / most)));
  const length = Math.min(most, seconds), segments = [];
  for (let i = 0; i < count; i++) {
    const from = count > 1 ? (i * (seconds - length)) / (count - 1) : 0;
    const { frames, times } = await record(film, from, Math.max(1, Math.min(240, Math.round(length * fps))));
    if (!frames.length) continue;
    const every = Math.max(1, Math.round(fps / RATE)), marks = frames.map((_, n) => n).filter((n) => n % every === 0), views = marks.map((n) => look(frames[n]));
    const steps = views.slice(1).map((view, n) => difference(views[n], view)), top = steps.indexOf(Math.max(...steps));
    const { first, mini } = await develop(frames, fps);
    segments.push({
      start: times[0], length: mini.chunks.length / fps, fps, count: mini.chunks.length, frames: [first], mini, print: printOf(views[0]), light: lightOf(views[0]).mean,
      ...(steps.length > 2 && { motion: steps.reduce((sum, step) => sum + step, 0) / steps.length, peak: (marks[top] + every / 2) / fps }),
    });
    progress((i + 1) / count);
  }
  if (!segments.length) throw tx('Bu videoda görüntü bulunamadı');
  return { seconds, segments };
}

const SUNG = 30;
/** Şarkının `t` anında, `span` aralığına oturan klibin kaçıncı saniyesi? */
export const songTime = ([from, to], t) => Math.min(to - from - 0.05, Math.max(0, t - from));
/** Şarkı eşliğinde çekilmiş klibin baştan sona küçük kopyası. */
async function song(film, { span, length }, progress, stopped) {
  const [w, h] = reel.evenSize(film.width, film.height), { canvas, g } = paper(w, h);
  const strand = film.strand(songTime(span, 0)), count = Math.ceil(length * SUNG);
  const mini = { w, h, fps: SUNG, chunks: [], keys: [], size: 0 };
  try {
    // Uzun bölümün bütün kareleri birden bellekte durmasın diye ikişer saniye sıkıştırılır.
    for (let from = 0; from < count && !stopped(); from += 60) {
      const frames = [];
      for (let i = from; i < Math.min(count, from + 60); i++) {
        await strand.at(songTime(span, i / SUNG), (sample) => { sample.draw(g, 0, 0, w, h); });
        frames.push(new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / SUNG) }));
      }
      const one = await reel.pack(frames, SUNG);
      mini.keys.push(...one.keys.map((key) => key + mini.chunks.length));
      mini.chunks.push(...one.chunks);
      mini.size += one.size;
      progress(Math.min(count, from + 60) / count);
    }
  } finally {
    strand.close();
  }
  return mini;
}

/** Bilinen bir çekimin küçük kopyası, asıl filmden yeniden. */
async function again(film, { start, length, crop }) {
  const { frames, times } = await record(film, start, Math.max(2, Math.min(200, Math.round(length * film.fps) + 1)), crop);
  if (!frames.length) return null;
  return { ...(await develop(frames, film.fps)), start: times[0], fps: film.fps };
}

export const JOBS = { split, edited, parts, song, again };
