/**
 * Şarkıdaki gerçek davul vuruşları. Izgara vuruşun nerede olması gerektiğini söyler, burası
 * nerede olduğunu: kesim ve hareketler duyulan vuruşun tam başına oturur.
 */
const HOP = 64;

/** İkinci derece süzgeç, yerinde değil yeni dizide. */
function filter(data, rate, kind, hz) {
  const w = (2 * Math.PI * hz) / rate, cos = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2;
  const top = kind === 'alt' ? 1 - cos : 1 + cos;
  const a0 = 1 + alpha, b0 = top / 2 / a0, b1 = (kind === 'alt' ? top : -top) / a0, a1 = (-2 * cos) / a0, a2 = (1 - alpha) / a0;
  const out = new Float32Array(data.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i], y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    out[i] = y;
  }
  return out;
}

/** Güç eğrisi, `HOP` örnekte bir. */
function level(data) {
  const out = new Float32Array(Math.floor(data.length / HOP));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let k = i * HOP; k < (i + 1) * HOP; k++) sum += data[k] * data[k];
    out[i] = Math.sqrt(sum / HOP);
  }
  return out;
}

/** Sesin `span` kare içinde ne kadar arttığı; yalnızca yükselişler. */
function rise(curve, span) {
  const out = new Float32Array(curve.length);
  let now = 0, before = 0;
  for (let i = 0; i < curve.length; i++) {
    now += curve[i] - (curve[i - span] ?? 0);
    before += (curve[i - span] ?? 0) - (curve[i - span * 2] ?? 0);
    out[i] = Math.max(0, now - before) / span;
  }
  return out;
}
const top = (curve, share) => { const sorted = Float32Array.from(curve).sort(); return sorted[Math.floor((sorted.length - 1) * share)] || 1e-9; };

/**
 * `data`: tek kanal ses. Dönen: [{ at, force, kind }], `at` verilen parçanın başına göre saniye,
 * `force` 0-1, `kind`: 'kick' | 'clap'. Aralarında en az `gap` saniye olur.
 */
export function findHits(data, rate, gap = 0.07) {
  const fps = rate / HOP, ms = (value) => Math.max(1, Math.round((value / 1000) * fps));
  const low = rise(level(filter(filter(data, rate, 'alt', 140), rate, 'alt', 140)), ms(9));
  const high = filter(filter(data, rate, 'ust', 1500), rate, 'alt', 7000);
  const snap = rise(level(high), ms(4)), body = rise(level(filter(filter(data, rate, 'ust', 160), rate, 'alt', 900)), ms(6));
  const [lowTop, snapTop, bodyTop] = [low, snap, body].map((curve) => top(curve, 0.997));
  // Zil tek başına vuruş sayılmaz: el çırpma ve trampetin gövdesi de olur.
  const count = low.length, score = new Float32Array(count), kick = new Uint8Array(count);
  const reach = ms(14);
  for (let i = 0; i < count; i++) {
    let deep = 0, full = 0;
    // Bas ve gövde, süzgeçler yüzünden tizden biraz sonra yükselir.
    for (let k = i; k <= Math.min(count - 1, i + reach); k++) { deep = Math.max(deep, low[k]); full = Math.max(full, body[k]); }
    const [a, b, c] = [Math.min(1.2, deep / lowTop), Math.min(1.2, snap[i] / snapTop), Math.min(1.2, full / bodyTop)];
    const drum = a * 0.7 + b * 0.3, slap = b * 0.62 + c * 0.38 * Math.min(1, b * 2.5);
    score[i] = Math.max(drum, slap);
    kick[i] = drum >= slap ? 1 : 0;
  }
  const near = ms(gap * 1000), found = [];
  for (let i = 1; i < count - 1; i++) {
    if (score[i] < 0.3) continue;
    let best = true;
    for (let k = Math.max(0, i - near); k <= Math.min(count - 1, i + near) && best; k++) best = score[k] < score[i] || (score[k] === score[i] && k >= i);
    if (!best) continue;
    // Atağın başı: sesin yükselmeye başladığı yer. Kesim bunun önüne ya da üstüne düşmeli, arkasına değil.
    const curve = kick[i] && snap[i] / snapTop < 0.12 ? low : snap, peak = curve[i];
    let from = i;
    while (from > 0 && i - from < reach && curve[from - 1] > peak * 0.25) from--;
    const span = curve === low ? ms(9) : ms(4);
    found.push({ at: Math.max(0, (from - span * 0.5) / fps), force: Math.min(1, score[i]), kind: kick[i] ? 'kick' : 'clap' });
  }
  return found;
}

const known = new WeakMap();
/** Bölümün vuruşları, bölüm başına göre; ses açılmadıysa boş. Şarkı bir kez dinlenir. */
export function hitsIn(buffer, { start, end }) {
  if (!buffer) return [];
  if (!known.has(buffer)) known.set(buffer, wholeSong(buffer));
  return known.get(buffer).filter((hit) => hit.at > start - 0.03 && hit.at < end).map((hit) => ({ ...hit, at: Math.max(0, hit.at - start) }));
}
/** Hareketlerin izleyeceği vuruşlar: sert ve aralıklı olanlar. */
export function pulsesOf(hits) {
  const out = [];
  for (const hit of hits) {
    if (hit.force < 0.6) continue;
    const pulse = { at: hit.at, force: hit.force, kind: hit.kind, bar: hit.kind === 'kick' && hit.force > 0.8 };
    if (out.length && hit.at - out.at(-1).at < 0.22) { if (hit.force > out.at(-1).force) out[out.length - 1] = pulse; } else out.push(pulse);
  }
  return out;
}
function wholeSong(buffer) {
  const { sampleRate: rate, numberOfChannels: channels } = buffer;
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < channels; c++) { const side = buffer.getChannelData(c); for (let i = 0; i < mono.length; i++) mono[i] += side[i] / channels; }
  return findHits(mono, rate);
}
