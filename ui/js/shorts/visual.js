import { tx } from '../words.js';
/** Beat videosunun üstüne çizilenler: ses dalgası, ortadaki kapak, ilerleme çizgisi. */
const SIZE = 2048;
const HANN = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
const COS = Float32Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
const SIN = Float32Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));
const FLIP = Uint16Array.from({ length: SIZE }, (_, i) => { let out = 0; for (let bit = 1; bit < SIZE; bit <<= 1) out = (out << 1) | (i & bit ? 1 : 0); return out; });
const [re, im] = [new Float32Array(SIZE), new Float32Array(SIZE)];

/** `at` örneğinde biten pencerenin frekans büyüklükleri, re içine. */
function spectrum(data, at) {
  for (let i = 0; i < SIZE; i++) { re[FLIP[i]] = (data[at - SIZE + i] ?? 0) * HANN[i]; im[i] = 0; }
  for (let half = 1; half < SIZE; half <<= 1) {
    const step = SIZE / 2 / half;
    for (let start = 0; start < SIZE; start += half * 2) {
      for (let k = 0; k < half; k++) {
        const a = start + k, b = a + half, c = COS[k * step], s = SIN[k * step];
        const x = re[b] * c + im[b] * s, y = im[b] * c - re[b] * s;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
  for (let i = 0; i < SIZE / 2; i++) re[i] = Math.hypot(re[i], im[i]);
}
/** 35 Hz ile 12 kHz arası `count` bandın gücü, 0-1. Aynı an hep aynı sonucu verir; önizleme ve dosya tutar. */
export function bands(data, rate, seconds, count) {
  const out = new Float32Array(count);
  const edge = (i) => Math.max(1, Math.min(SIZE / 2 - 1, (35 * (12000 / 35) ** (i / count) * SIZE) / rate));
  // Son üç kare karıştırılır; çubuk vuruşta fırlar, yavaş iner.
  for (const [back, share] of [[0, 1], [0.035, 0.72], [0.075, 0.5]]) {
    spectrum(data, Math.floor((seconds - back) * rate) + SIZE / 2);
    for (let i = 0; i < count; i++) {
      let peak = 0;
      for (let bin = Math.floor(edge(i)); bin <= Math.max(edge(i), Math.floor(edge(i + 1)) - 1); bin++) peak = Math.max(peak, re[bin]);
      // Tiz doğal olarak zayıftır; göze eşit gelsin diye yukarı doğru açılır.
      const level = 20 * Math.log10(peak / 260 + 1e-6) + (i / count) * 16;
      out[i] = Math.max(out[i], Math.min(1, Math.max(0, (level + 46) / 46)) * share);
    }
  }
  return out;
}

export const WAVES = [['', tx('Yok')], ['cubuk', tx('Çubuk')], ['ayna', tx('Aynalı çubuk')], ['cizgi', tx('Çizgi')], ['nokta', tx('Nokta')], ['halka', tx('Halka')]];
export const SHAPES = [['kare', tx('Kare')], ['yuvarlak', tx('Yuvarlak')], ['plak', tx('Plak')]];
export const WAVE = { kind: '', color: '#ffffff', size: 1, width: 0.7, y: 0.82, count: 48 };
export const COVER = { on: false, path: '', size: 0.42, shape: 'kare', spin: false, pulse: true, y: 0.44 };

function coverAt(W, H, cover, bass) {
  const side = Math.min(W, H) * cover.size * (cover.pulse ? 1 + bass * 0.05 : 1);
  return [W / 2, H * cover.y, side / 2];
}

/** `scene.sound`: { data, rate }; yoksa dalga çizilmez. `scene.cover`: kapak görseli. */
export function drawExtras(g, W, H, version, scene, t) {
  const { wave, cover, progress } = version;
  if (!wave?.kind && !cover?.on && !progress) return;
  const k = Math.min(W, H) / 1080, at = scene.part.start + t;
  const sound = scene.sound;
  const levels = sound && (wave?.kind || cover?.pulse) ? bands(sound.data, sound.rate, at, wave?.count ?? 48) : null;
  const bass = levels ? (levels[1] + levels[2] + levels[3]) / 3 : 0;
  g.save();
  const place = cover?.on && scene.cover ? coverAt(W, H, cover, bass) : [W / 2, H * (wave?.y ?? 0.5), Math.min(W, H) * 0.18];
  if (wave?.kind && levels) drawWave(g, W, H, k, wave, levels, sound, at, place);
  if (cover?.on && scene.cover) {
    const [x, y, r] = place;
    const image = scene.cover, from = Math.min(image.width, image.height);
    g.save();
    g.translate(x, y);
    if (cover.spin) g.rotate((t * Math.PI * 2) / (cover.shape === 'plak' ? 1.8 : 12));
    g.shadowColor = '#000a';
    g.shadowBlur = 40 * k;
    g.beginPath();
    cover.shape === 'kare' ? g.roundRect(-r, -r, r * 2, r * 2, 14 * k) : g.arc(0, 0, r, 0, Math.PI * 2);
    g.fillStyle = '#0c0c0d';
    g.fill();
    g.shadowBlur = 0;
    g.clip();
    const inner = cover.shape === 'plak' ? r * 0.5 : r;
    if (cover.shape === 'plak') {
      g.strokeStyle = '#ffffff12';
      g.lineWidth = 1.5 * k;
      for (let ring = r * 0.56; ring < r; ring += 7 * k) { g.beginPath(); g.arc(0, 0, ring, 0, Math.PI * 2); g.stroke(); }
      g.beginPath();
      g.arc(0, 0, inner, 0, Math.PI * 2);
      g.clip();
    }
    g.drawImage(image, (image.width - from) / 2, (image.height - from) / 2, from, from, -inner, -inner, inner * 2, inner * 2);
    if (cover.shape === 'plak') { g.beginPath(); g.arc(0, 0, r * 0.035, 0, Math.PI * 2); g.fillStyle = '#0c0c0d'; g.fill(); }
    g.restore();
  }
  if (progress) {
    const height = 6 * k, y = progress === 'ust' ? 0 : H - height;
    g.fillStyle = '#ffffff30';
    g.fillRect(0, y, W, height);
    g.fillStyle = wave?.color || '#ffffff';
    g.fillRect(0, y, (W * t) / (scene.part.end - scene.part.start), height);
  }
  g.restore();
}

function drawWave(g, W, H, k, wave, levels, sound, at, [cx, cy, r]) {
  const count = levels.length, width = W * wave.width, left = (W - width) / 2, y = H * wave.y, tall = 170 * k * wave.size;
  Object.assign(g, { fillStyle: wave.color, strokeStyle: wave.color, shadowColor: '#0008', shadowBlur: 14 * k, lineCap: 'round', lineJoin: 'round' });
  const step = width / count, thick = Math.max(2, step * 0.62);
  if (wave.kind === 'halka') {
    g.lineWidth = Math.max(2, ((Math.PI * 2 * r) / (count * 2)) * 0.6);
    g.beginPath();
    for (let i = 0; i < count * 2; i++) {
      // İki yarı aynalanır, halka başladığı yerde kapanır.
      const level = levels[i < count ? i : count * 2 - 1 - i], angle = (i / (count * 2)) * Math.PI * 2 - Math.PI / 2;
      const [from, to] = [r + 14 * k, r + 18 * k + level * tall * 0.8];
      g.moveTo(cx + Math.cos(angle) * from, cy + Math.sin(angle) * from);
      g.lineTo(cx + Math.cos(angle) * to, cy + Math.sin(angle) * to);
    }
    g.stroke();
  } else if (wave.kind === 'cizgi') {
    const points = 240, span = Math.floor(sound.rate * 0.045), start = Math.floor(at * sound.rate);
    // Sıfır geçişinden başlayınca çizgi yerinde titremez.
    let from = start;
    for (let i = 0; i < span; i++) if (sound.data[start + i] <= 0 && sound.data[start + i + 1] > 0) { from = start + i; break; }
    g.lineWidth = 5 * k;
    g.beginPath();
    for (let i = 0; i <= points; i++) {
      const edge = Math.sin((i / points) * Math.PI) ** 0.6;
      g.lineTo(left + (i / points) * width, y - (sound.data[from + Math.floor((i / points) * span)] ?? 0) * tall * edge);
    }
    g.stroke();
  } else {
    for (let i = 0; i < count; i++) {
      const x = left + i * step + (step - thick) / 2, size = Math.max(thick, levels[i] * tall);
      g.beginPath();
      if (wave.kind === 'nokta') { const n = Math.max(1, Math.round((levels[i] * tall) / (thick * 1.5))); for (let d = 0; d < n; d++) { g.moveTo(x + thick, y - d * thick * 1.5); g.arc(x + thick / 2, y - d * thick * 1.5, thick / 2, 0, Math.PI * 2); } }
      else g.roundRect(x, wave.kind === 'ayna' ? y - size / 2 : y - size, thick, size, thick / 2);
      g.fill();
    }
  }
}
