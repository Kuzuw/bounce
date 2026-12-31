import { tx } from './words.js';
import { call } from './backend.js';

let shared;
export function context() {
  shared ??= new AudioContext({ latencyHint: 'interactive' });
  if (shared.state === 'suspended') shared.resume();
  return shared;
}

/** Hoparlörden şu an duyulan an, ses saatiyle. Görüntü buna göre çizilir; yoksa ses hep biraz geriden gelir. */
export function heard(ctx) {
  const rough = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  const { contextTime, performanceTime } = ctx.getOutputTimestamp?.() ?? {};
  if (!(performanceTime > 0)) return rough;
  const fine = contextTime + (performance.now() - performanceTime) / 1000;
  // Bazı sürücüler bu saati yanlış söyler.
  return Math.abs(fine - rough) < 0.3 ? fine : rough;
}

/** Sonuncusu bellekte kalır; aynı şarkıyı editörde açmak yeniden yüklemesin. */
let last = {};
export async function load(track, { keep = true } = {}) {
  if (last.path === track.path && last.modified === track.modified) return last.buffer;
  const bytes = await call('track_audio', { path: track.path });
  const [rate, channels, frames] = bytes?.byteLength > 12 ? new Uint32Array(bytes, 0, 3) : [];
  // Baştaki sayılar gelen sesin boyunu tutmuyorsa ses yolda bozulmuştur.
  if (!frames || !channels || channels > 32 || bytes.byteLength !== 12 + channels * frames * 4) throw tx('Şarkının sesi bozuk geldi. Bounce’u kapatıp yeniden aç.');
  const buffer = new AudioBuffer({ sampleRate: rate, numberOfChannels: channels, length: frames });
  for (let channel = 0; channel < channels; channel++) {
    buffer.copyToChannel(new Float32Array(bytes, 12 + channel * frames * 4, frames), channel);
  }
  if (keep) last = { path: track.path, modified: track.modified, buffer };
  return buffer;
}

export function release() {
  last = {};
}

const DECLICK = 0.003;
export const clipLength = (clip) => clip.end - clip.start;
export const totalLength = (clips) => clips.reduce((sum, clip) => sum + clipLength(clip), 0);
const joined = (a, b) => a && b && Math.abs(a.end - b.start) < 1e-4 && Math.abs(a.gain_db - b.gain_db) < 0.01;

/** Aynı anda tek ses kaynağı çalar; yenisi başlayınca eskisi durur. */
let active;

/**
 * Kesim listesini `from` saniyesinden çalar. Geçişler core/src/render.rs ile
 * aynıdır, dışa aktarılan dosya burada duyulanla birebir olur.
 */
export function playClips(buffer, clips, from = 0, { onend, gain = 1 } = {}) {
  active?.stop();
  const ctx = context();
  const master = new GainNode(ctx, { gain });
  master.connect(ctx.destination);
  const start = ctx.currentTime + 0.03;
  const nodes = [];
  let at = 0;
  clips.forEach((clip, i) => {
    const length = clipLength(clip);
    const begin = at;
    at += length;
    if (at <= from || length <= 0) return;
    const skip = Math.max(0, from - begin);
    const when = start + begin + skip - from;
    const level = 10 ** (clip.gain_db / 20);
    const rise = joined(clips[i - 1], clip) ? clip.fade_in : Math.max(clip.fade_in, DECLICK);
    const fall = joined(clip, clips[i + 1]) ? clip.fade_out : Math.max(clip.fade_out, DECLICK);
    const volume = new GainNode(ctx, { gain: 0 });
    const envelope = (t) => level * Math.min(1, rise ? t / rise : 1) * Math.min(1, fall ? (length - t) / fall : 1);
    volume.gain.setValueAtTime(envelope(skip), when);
    for (const point of [rise, length - fall, length]) {
      if (point > skip) volume.gain.linearRampToValueAtTime(envelope(point), when + point - skip);
    }
    const source = new AudioBufferSourceNode(ctx, { buffer });
    source.connect(volume).connect(master);
    source.start(when, clip.start + skip, length - skip);
    nodes.push(source);
  });
  const total = at;
  const handle = {
    get position() {
      return Math.min(total, Math.max(from, from + heard(ctx) - start));
    },
    playing: nodes.length > 0,
    volume(value) { master.gain.setTargetAtTime(value, ctx.currentTime, 0.02); },
    stop(ended = false) {
      if (!handle.playing) return;
      handle.playing = false;
      if (active === handle) active = undefined;
      for (const node of nodes) { node.onended = null; node.stop(); }
      // Aniden kesilmesin diye kısa bir iniş.
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.004);
      setTimeout(() => master.disconnect(), 60);
      onend?.(ended);
    },
  };
  if (nodes.length) nodes.at(-1).onended = () => handle.stop(true);
  active = handle;
  return handle;
}

/** Karşılaştırma gibi kendi kaynağını kuranlar için aynı "tek ses" kuralı. */
export function takeOver(handle) {
  active?.stop();
  active = handle;
}

export function stopAll() {
  active?.stop();
}
