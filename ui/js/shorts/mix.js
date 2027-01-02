/** Short'un sesi. Önizlemede çalan da dosyaya giren de buradan çıkan aynı sestir. */
import { tx } from '../words.js';

const RATE = 48000;
/** Uygulamaların çaldığı yükseklik ve sınırlayıcının bıraktığı en yüksek tepe. */
const [TARGET, CEILING] = [-14, 10 ** (-1 / 20)];

/** speed: hız (ses de incelir, kalınlaşır); bass, treble, level: dB; echo: 0-1; in, out: saniye; even: -14 LUFS'a eşitle. */
export const PLAIN = { speed: 1, bass: 0, treble: 0, echo: 0, tone: '', level: 0, in: 0, out: 0, even: false };
/** Hazır ses yalnızca bunları değiştirir; düzey ve geçişler kişinin bıraktığı gibi kalır. */
const COLOUR = ['speed', 'bass', 'treble', 'echo', 'tone'];
export const SOUNDS = [
  ['', tx('Olduğu gibi'), {}],
  ['yavas', tx('Yavaş ve yankılı'), { speed: 0.85, echo: 0.35 }],
  ['hizli', tx('Hızlandırılmış'), { speed: 1.2 }],
  ['bas', tx('Bas güçlü'), { bass: 6 }],
  ['oda', tx('Yan odadan'), { tone: 'oda', echo: 0.15 }],
  ['telefon', tx('Telefondan'), { tone: 'telefon' }],
].map(([id, name, values]) => [id, name, Object.fromEntries(COLOUR.map((key) => [key, values[key] ?? PLAIN[key]]))]);
export const soundOf = (mix) => SOUNDS.find(([, , values]) => COLOUR.every((key) => mix[key] === values[key]))?.[0];
export const isPlain = (mix) => Object.keys(PLAIN).every((key) => mix[key] === PLAIN[key]);

/** Yapımcı etiketi: verilen anlarda beat'in üstüne biner, beat o sırada biraz kısılır. */
export function layTag(ctx, target, volume, { buffer, times, gain = 1 }, length) {
  for (const at of times) {
    if (at + 0.2 > length) continue;
    const source = new AudioBufferSourceNode(ctx, { buffer });
    source.connect(new GainNode(ctx, { gain })).connect(target);
    source.start(at);
    volume.gain.setTargetAtTime(0.6, at, 0.03);
    volume.gain.setTargetAtTime(1, at + buffer.duration, 0.12);
  }
}

const TONES = {
  oda: [{ type: 'lowpass', frequency: 420, Q: 0.5 }, { type: 'lowpass', frequency: 900, Q: 0.5 }],
  telefon: [{ type: 'highpass', frequency: 450, Q: 0.8 }, { type: 'highpass', frequency: 300, Q: 0.7 }, { type: 'lowpass', frequency: 3200, Q: 0.8 }, { type: 'peaking', frequency: 1700, Q: 0.9, gain: 5 }],
};
const ECHO = 2.6;
/** Yankının geldiği oda. Rastgelelik sabittir: aynı ayar her seferinde aynı sesi verir. */
function room(ctx) {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: Math.round(ECHO * RATE), sampleRate: RATE });
  let seed = 7;
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let soft = 0;
    for (let i = Math.round(0.018 * RATE); i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      // Uzadıkça tizi azalır, gerçek odadaki gibi.
      const at = i / data.length, open = 0.55 - 0.45 * at;
      soft += (seed / 2 ** 31 - 1 - soft) * open;
      data[i] = soft * (1 - at) * Math.exp(-5 * at);
    }
  }
  return new ConvolverNode(ctx, { buffer });
}

/** ITU-R BS.1770; core/src/loudness.rs ile aynı hesap. Sessizse null. */
export function lufsOf(channels, rate) {
  const hop = Math.floor(rate * 0.1), energy = new Float64Array(Math.floor(channels[0].length / hop));
  const k1 = Math.tan((Math.PI * 1681.974450955533) / rate), q1 = 0.7071752369554196, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, n1 = 1 + k1 / q1 + k1 * k1;
  const k2 = Math.tan((Math.PI * 38.13547087602444) / rate), q2 = 0.5003270373238773, n2 = 1 + k2 / q2 + k2 * k2;
  const [b0, b1, b2] = [(vh + (vb * k1) / q1 + k1 * k1) / n1, (2 * (k1 * k1 - vh)) / n1, (vh - (vb * k1) / q1 + k1 * k1) / n1];
  const [a1, a2, c1, c2] = [(2 * (k1 * k1 - 1)) / n1, (1 - k1 / q1 + k1 * k1) / n1, (2 * (k2 * k2 - 1)) / n2, (1 - k2 / q2 + k2 * k2) / n2];
  for (const data of channels) {
    let s1 = 0, s2 = 0, h1 = 0, h2 = 0;
    for (let slot = 0, i = 0; slot < energy.length; slot++) {
      let sum = 0;
      for (const end = i + hop; i < end; i++) {
        const x = data[i], y = b0 * x + s1, z = y + h1;
        s1 = b1 * x - a1 * y + s2;
        s2 = b2 * x - a2 * y;
        h1 = -2 * y - c1 * z + h2;
        h2 = y - c2 * z;
        sum += z * z;
      }
      energy[slot] += sum;
    }
  }
  const lufs = (power) => -0.691 + 10 * Math.log10(power), mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const blocks = [];
  for (let i = 0; i + 4 <= energy.length; i++) { const power = (energy[i] + energy[i + 1] + energy[i + 2] + energy[i + 3]) / (4 * hop); if (power > 0 && lufs(power) > -70) blocks.push(power); }
  if (!blocks.length) return null;
  const gate = lufs(mean(blocks)) - 10;
  return lufs(mean(blocks.filter((power) => lufs(power) > gate)));
}

/** Tepe sınırını aşan yerleri, 5 ms önceden başlayıp yumuşakça kısar; ses patlamaz. Kısılan yer olduysa true. */
export function limit(channels, rate, ceiling = CEILING) {
  const size = channels[0].length, need = new Float32Array(size);
  let over = false;
  for (let i = 0; i < size; i++) {
    let peak = 0;
    for (const data of channels) peak = Math.max(peak, Math.abs(data[i]));
    need[i] = peak > ceiling ? ceiling / peak : 1;
    over ||= peak > ceiling;
  }
  if (!over) return false;
  const reach = Math.round(rate * 0.005), back = 1 - Math.exp(-1 / (rate * 0.08));
  // Önümüzdeki `reach` örneğin en düşüğü, sonra aynı boyda ortalama: kazanç sınıra hep zamanında iner.
  const queue = new Int32Array(size), held = new Float32Array(reach).fill(1);
  let head = 0, tail = 0, gain = 1, sum = reach;
  for (let next = 0, i = 0; i < size; i++) {
    for (const end = Math.min(size, i + reach); next < end; next++) { while (tail > head && need[queue[tail - 1]] >= need[next]) tail--; queue[tail++] = next; }
    while (queue[head] < i) head++;
    gain = Math.min(need[queue[head]], gain + (1 - gain) * back);
    sum += gain - held[i % reach];
    held[i % reach] = gain;
    for (const data of channels) data[i] = Math.max(-ceiling, Math.min(ceiling, (data[i] * sum) / reach));
  }
  return true;
}

/** Bölümün videoya girecek sesi. scene: { buffer, part, mix, fade, loop, tag } */
export async function mixdown({ buffer, part, tag, fade, loop, mix: wanted }) {
  const mix = { ...PLAIN, ...wanted };
  const length = part.end - part.start, frames = Math.ceil((length / mix.speed) * RATE);
  // Başa dönen videoda yankının kuyruğu başa eklenir, yoksa dönüşte yankı birden kesilir.
  const around = mix.echo > 0 && loop && !mix.in && !mix.out;
  const ctx = new OfflineAudioContext(2, frames + (around ? Math.round(ECHO * RATE) : 0), RATE);
  const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: mix.speed }), duck = new GainNode(ctx), sum = new GainNode(ctx);
  const filters = [
    mix.bass && { type: 'lowshelf', frequency: 120, gain: mix.bass },
    mix.treble && { type: 'highshelf', frequency: 5000, gain: mix.treble },
    ...(TONES[mix.tone] ?? []),
  ].filter(Boolean).map((values) => new BiquadFilterNode(ctx, values));
  const last = [duck, ...filters].reduce((from, to) => from.connect(to));
  source.connect(duck);
  last.connect(sum).connect(ctx.destination);
  if (mix.echo) last.connect(room(ctx)).connect(new GainNode(ctx, { gain: mix.echo * 1.6 })).connect(sum);
  if (tag) layTag(ctx, sum, duck, tag, length);
  source.start(0, part.start, length);
  const drawn = await ctx.startRendering();

  const sound = new AudioBuffer({ numberOfChannels: 2, length: frames, sampleRate: RATE });
  const channels = [0, 1].map((channel) => {
    const all = drawn.getChannelData(channel), data = sound.getChannelData(channel);
    data.set(all.subarray(0, frames));
    for (let i = frames; i < all.length; i++) data[(i - frames) % frames] += all[i];
    return data;
  });
  // Ayar yapılmadıysa şarkının kendisine dokunulmaz.
  if (!isPlain({ ...mix, in: 0, out: 0 })) {
    const raw = mix.even && channels.map((data) => data.slice()), aim = TARGET + mix.level, before = raw ? lufsOf(raw, RATE) : null;
    let gain = before === null ? mix.level : aim - before;
    // Tepeler tutulunca ses hedefin biraz altında kalır; kalan fark eklenip baştan denenir.
    for (let turn = 0; turn < 3; turn++) {
      const times = 10 ** (gain / 20);
      channels.forEach((data, channel) => { const from = raw ? raw[channel] : data; for (let i = 0; i < frames; i++) data[i] = from[i] * times; });
      const held = limit(channels, RATE);
      const left = before === null || !held ? 0 : aim - lufsOf(channels, RATE);
      if (left < 0.2) break;
      gain += left;
    }
  }
  // Şarkının ortasından başlayıp bittiği için uçlarda kısa geçiş; ilk vuruşun atağı yumuşamasın diye başta çok kısa.
  const ramp = (seconds) => Math.min(frames, Math.round(Math.max(0.004, seconds) * RATE));
  const rise = ramp(mix.in || (fade?.in ?? 0)), fall = ramp(mix.out || (fade?.out ?? 0.35));
  for (const data of channels) {
    for (let i = 0; i < rise; i++) data[i] *= i / rise;
    for (let i = 0; i < fall; i++) data[frames - 1 - i] *= i / fall;
  }
  return sound;
}
