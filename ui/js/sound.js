/**
 * Şarkının genel sesi: bas, orta, tiz, reverb, düzey ve tavan. Ekran bilmez; çalarken ses işleyicisinde,
 * istenirse düz bir ses dizisi üstünde de çalışır. Dışa aktarma aynı hesabı core/src/sound.rs ile yapar:
 * burada bir sayı değişirse orada da değişmeli, core/tests/sound.rs ikisini karşılaştırır.
 */
export const PLAIN = Object.freeze({ bass: 0, mid: 0, treble: 0, reverb: 0, gain_db: 0, speed: 1 });
/** Hiçbir ayarı oynamamışsa null: ses olduğu gibi kalır. */
export const soundOf = (sound) => (sound && Object.keys(PLAIN).some((name) => (sound[name] ?? PLAIN[name]) !== PLAIN[name]) ? { ...PLAIN, ...sound } : null);
/** Hız değişince ton da kayar: 0.85 yaklaşık üç yarım ses aşağı. */
export const keyAt = (key, speed) => (key ? { ...key, tonic: (key.tonic + Math.round(12 * Math.log2(speed)) + 24) % 12 } : key);

/** Çıkan ses bunu geçmez; MP3'e çevrilirken taşmasın diye tavanın biraz altı. */
const CEILING = 10 ** (-1 / 20);
const LOOK = 0.005, RELEASE = 0.12;
const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617], PASSES = [556, 441, 341, 225], SPREAD = 23;
const ROOM = 0.86, DAMP = 0.35;
/** Yankının şarkı bittikten sonra sürdüğü süre. */
export const TAIL = 3;

/** RBJ süzgeçleri: [b0, b1, b2, a1, a2]. */
function filter(kind, hz, db, rate) {
  const a = 10 ** (db / 40), w = (2 * Math.PI * hz) / rate, cos = Math.cos(w);
  const q = kind === 'peak' ? 0.7 : Math.SQRT1_2, alpha = Math.sin(w) / (2 * q);
  if (kind === 'peak') {
    const a0 = 1 + alpha / a;
    return [(1 + alpha * a) / a0, (-2 * cos) / a0, (1 - alpha * a) / a0, (-2 * cos) / a0, (1 - alpha / a) / a0];
  }
  // Alçak ve yüksek raf aynı formüldür, yalnızca `side` işareti değişir.
  const side = kind === 'low' ? 1 : -1, root = 2 * Math.sqrt(a) * alpha, lean = (a - 1) * side * cos;
  const a0 = a + 1 + lean + root;
  return [(a * (a + 1 - lean + root)) / a0, (2 * a * side * (a - 1 - side * (a + 1) * cos)) / a0, (a * (a + 1 - lean - root)) / a0,
    (-2 * side * (a - 1 + side * (a + 1) * cos)) / a0, (a + 1 + lean - root) / a0];
}

const ring = (length) => ({ data: new Float64Array(length), at: 0, low: 0 });

export class Chain {
  constructor(rate, channels = 2) {
    this.rate = rate;
    this.size = Math.max(1, Math.round(rate * LOOK));
    const long = (samples) => Math.round((samples * rate) / 44100);
    this.sides = Array.from({ length: channels }, (_, side) => ({
      bands: [0, 1, 2].map(() => [0, 0]),
      combs: COMBS.map((n) => ring(long(n + side * SPREAD))),
      passes: PASSES.map((n) => ring(long(n + side * SPREAD))),
      wait: new Float64Array(this.size),
    }));
    this.release = 1 - Math.exp(-1 / (rate * RELEASE));
    this.cut = 1 - Math.exp((-2 * Math.PI * 180) / rate);
    this.rumble = 0;
    // Tavan: önündeki en yüksek yere göre önceden iner, sonra yavaşça geri çıkar.
    this.need = new Float64Array(this.size).fill(1);
    this.order = new Float64Array(this.size);
    this.head = this.count = 0;
    this.past = new Float64Array(this.size).fill(1);
    this.sum = this.size;
    this.level = 1;
    this.n = 0;
    this.set(null);
  }

  /** Ayarlar çalarken değişebilir. null: ses olduğu gibi geçer. */
  set(sound) {
    const { bass, mid, treble, reverb, gain_db } = { ...PLAIN, ...sound };
    this.bands = [['low', 120, bass], ['peak', 1000, mid], ['high', 6000, treble]].map(([kind, hz, db]) => (db ? filter(kind, hz, db, this.rate) : null));
    this.wet = reverb;
    this.gain = 10 ** (gain_db / 20);
    this.on = Boolean(soundOf(sound));
    return this;
  }

  /** Çıkan ses girenden bu kadar örnek geridedir. */
  get delay() { return this.size - 1; }

  /** `channels`: kanal başına bir Float32Array. Yerinde değiştirir. */
  process(channels) {
    const { sides, bands, size, wet, gain } = this, width = Math.min(channels.length, sides.length), length = channels[0]?.length ?? 0;
    const values = [0, 0];
    for (let i = 0; i < length; i++) {
      let sent = 0;
      for (let c = 0; c < width; c++) {
        let x = channels[c][i];
        for (let b = 0; b < 3; b++) {
          const k = bands[b];
          if (!k) continue;
          const z = sides[c].bands[b], y = k[0] * x + z[0];
          z[0] = k[1] * x - k[3] * y + z[1];
          z[1] = k[2] * x - k[4] * y;
          x = y;
        }
        values[c] = x;
        sent += x;
      }
      if (wet) {
        // Baslar yankıya girmez, yoksa altı çamurlaşır.
        sent = (sent / width) * 0.03;
        this.rumble += (sent - this.rumble) * this.cut + 1e-20;
        sent -= this.rumble;
        for (let c = 0; c < width; c++) {
          let out = 0;
          for (const comb of sides[c].combs) {
            const held = comb.data[comb.at];
            comb.low = held * (1 - DAMP) + comb.low * DAMP;
            comb.data[comb.at] = sent + comb.low * ROOM;
            if (++comb.at === comb.data.length) comb.at = 0;
            out += held;
          }
          for (const pass of sides[c].passes) {
            const held = pass.data[pass.at];
            pass.data[pass.at] = out + held * 0.5;
            if (++pass.at === pass.data.length) pass.at = 0;
            out = held - out;
          }
          values[c] = values[c] * (1 - wet * 0.3) + out * wet * 2;
        }
      }
      let peak = 0;
      for (let c = 0; c < width; c++) {
        values[c] *= gain;
        peak = Math.max(peak, Math.abs(values[c]));
      }
      const spot = this.n % size;
      const need = this.on && peak > CEILING ? CEILING / peak : 1;
      // Son `size` örneğin en küçüğü, artan bir sırayla tutulur.
      while (this.count && this.order[this.head] <= this.n - size) { this.head = (this.head + 1) % size; this.count--; }
      while (this.count && this.need[this.order[(this.head + this.count - 1) % size] % size] >= need) this.count--;
      this.need[spot] = need;
      this.order[(this.head + this.count++) % size] = this.n;
      const least = this.need[this.order[this.head] % size];
      this.level = Math.min(least, this.level + (least - this.level) * this.release);
      this.sum += this.level - this.past[spot];
      this.past[spot] = this.level;
      const turn = Math.min(1, this.sum / size), oldest = (this.n + 1) % size;
      for (let c = 0; c < width; c++) {
        const { wait } = sides[c];
        wait[spot] = values[c];
        channels[c][i] = wait[oldest] * turn;
      }
      this.n++;
    }
  }
}

const ready = new WeakMap(), able = new WeakSet();
/** Ses işleyicisini bir kez yükler. */
export function prepare(ctx) {
  if (!ready.has(ctx)) {
    const work = ctx.audioWorklet.addModule(new URL('./sound-worklet.js', import.meta.url)).then(() => { able.add(ctx); });
    work.catch(() => ready.delete(ctx));
    ready.set(ctx, work);
  }
  return ready.get(ctx);
}
/** Araya giren düğüm; `set` çalarken ayar değiştirir, `end` bırakır. Yüklenmediyse undefined. */
export function soundNode(ctx, sound) {
  if (!able.has(ctx)) return undefined;
  const node = new AudioWorkletNode(ctx, 'bounce-sound', { outputChannelCount: [2], processorOptions: { sound } });
  return { node, set: (next) => node.port.postMessage({ sound: next }), end: () => node.port.postMessage({ end: true }) };
}
