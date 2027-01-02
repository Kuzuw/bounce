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
/** Biten şarkının süren yankısını susturur. */
let ringing;

/**
 * Kesim listesini `from` saniyesinden çalar. Geçişler core/src/render.rs ile
 * aynıdır, dışa aktarılan dosya burada duyulanla birebir olur.
 * `loop`: [baş, son] arası ara vermeden döner. `speed`: 0.85 daha yavaş ve kalın.
 * `through`: sesin içinden geçtiği { node, end } (sound.js); `tail`: şarkı bitince yankının süreceği saniye.
 */
export function playClips(buffer, clips, from = 0, { onend, gain = 1, speed = 1, loop, through, tail = 0 } = {}) {
  active?.stop();
  ringing?.();
  const ctx = context();
  const master = new GainNode(ctx, { gain });
  master.connect(ctx.destination);
  if (through) through.node.connect(master);
  const start = ctx.currentTime + 0.03;
  const nodes = new Set();
  const total = totalLength(clips);
  const turns = loop && loop[1] - loop[0] >= 0.05 && from < loop[1];

  /** [a, b) arasını `at` anında başlatır, son düğümü döndürür. */
  function schedule(a, b, at) {
    let begin = 0, last;
    clips.forEach((clip, i) => {
      const length = clipLength(clip), head = begin;
      begin += length;
      const skip = Math.max(0, a - head), stop = Math.min(length, b - head);
      if (length <= 0 || stop - skip <= 0) return;
      const when = at + (head + skip - a) / speed;
      const level = 10 ** (clip.gain_db / 20);
      const rise = joined(clips[i - 1], clip) ? clip.fade_in : Math.max(clip.fade_in, DECLICK);
      const fall = joined(clip, clips[i + 1]) ? clip.fade_out : Math.max(clip.fade_out, DECLICK);
      const envelope = (t) => level * Math.min(1, rise ? t / rise : 1) * Math.min(1, fall ? (length - t) / fall : 1);
      // Döngünün ucu parçanın ortasına gelirse orada da kısa bir geçiş olur, tık sesi çıkmaz.
      const cut = stop < length - 1e-6, whole = cut ? stop - Math.min(DECLICK, (stop - skip) / 2) : stop;
      const volume = new GainNode(ctx, { gain: 0 });
      volume.gain.setValueAtTime(envelope(skip), when);
      for (const point of [rise, length - fall, whole]) {
        if (point > skip && point <= whole) volume.gain.linearRampToValueAtTime(envelope(point), when + (point - skip) / speed);
      }
      if (cut) volume.gain.linearRampToValueAtTime(0, when + (stop - skip) / speed);
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: speed });
      source.connect(volume).connect(through?.node ?? master);
      source.start(when, clip.start + skip, stop - skip);
      source.onended = () => nodes.delete(source);
      nodes.add(source);
      last = source;
    });
    return last;
  }

  const first = (turns ? loop[1] : total) - from, round = turns ? loop[1] - loop[0] : 0;
  let booked = first;
  /** Döngünün sıradaki turları, bitmeden önce yerlerine konur. */
  function book() {
    if (!handle.playing) return;
    const ahead = Math.max(1, round / speed);
    while (start + booked / speed < ctx.currentTime + ahead) {
      watch(schedule(...loop, start + booked / speed));
      booked += round;
    }
  }
  function watch(source) {
    source?.addEventListener('ended', book);
  }

  const handle = {
    get position() {
      const passed = Math.max(0, heard(ctx) - start) * speed;
      if (turns && passed >= first) return loop[0] + ((passed - first) % round);
      return Math.min(total, from + passed);
    },
    playing: false,
    volume(value) { master.gain.setTargetAtTime(value, ctx.currentTime, 0.02); },
    stop(ended = false) {
      if (!handle.playing) return;
      handle.playing = false;
      if (active === handle) active = undefined;
      for (const node of nodes) { node.onended = null; node.stop(); }
      const quiet = () => {
        // Aniden kesilmesin diye kısa bir iniş.
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.004);
        setTimeout(() => { master.disconnect(); through?.node.disconnect(); through?.end(); }, 60);
      };
      if (ended && tail) {
        const timer = setTimeout(() => ringing?.(), tail * 1000);
        ringing = () => { clearTimeout(timer); ringing = undefined; quiet(); };
      } else quiet();
      onend?.(ended);
    },
  };
  const last = schedule(from, from + first, start);
  handle.playing = Boolean(last);
  if (turns) { watch(last); book(); }
  else if (last) last.onended = () => handle.stop(true);
  active = handle;
  return handle;
}

/** Karşılaştırma gibi kendi kaynağını kuranlar için aynı "tek ses" kuralı. */
export function takeOver(handle) {
  stopAll();
  active = handle;
}

export function stopAll() {
  active?.stop();
  ringing?.();
}
