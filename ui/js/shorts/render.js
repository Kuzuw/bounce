/** Bir sürümün tek karesi ve baştan sona MP4'ü. Önizleme ile dosya aynı çizimi kullanır. */
import { breathe } from '../breath.js';
import { drawExtras } from './visual.js';
import { drawCaption, drawInfo, drawLabel, fontsReady } from './captions.js';
import { LANES, fullShots } from './footage.js';
import { drawFootage, motion } from './look.js';
import { writeMp4 } from './mp4.js';
import { drawCard, drawCount } from './viral.js';

export const [WIDTH, HEIGHT, FPS] = [1080, 1920, 30];
const RATE = 48000;

/** Hazır sahnelerin çizildiği yükseklik: duvarda küçük, dosyada büyük. */
const [SMALL, LARGE] = [216, 540];

export function drawFrame(g, W, H, version, t, scene, shot, detail = SMALL) {
  const frame = Math.round(t * FPS);
  const move = motion(version, t, scene, frame);
  const band = drawFootage(g, W, H, version, move, shot, frame, detail);
  drawExtras(g, W, H, version, scene, t);
  drawCaption(g, W, H, version, version.lines ? { ...scene, lines: version.lines } : scene, t, band);
  if (version.card?.on) drawCard(g, W, H, version.card, scene, t);
  if (version.count) drawCount(g, W, H, scene, t, version);
  drawLabel(g, W, H, scene.label, band, version.hook);
  drawInfo(g, W, H, scene.info, band);
  return band;
}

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

/** Bitmiş sesi MP4'e girecek hâle getirir. */
export async function encodeSound(sound) {
  const rate = sound.sampleRate;
  const base = { sampleRate: rate, numberOfChannels: 2, bitrate: 192000 };
  const aac = { ...base, codec: 'mp4a.40.2' };
  const config = (await AudioEncoder.isConfigSupported(aac)).supported ? aac : { ...base, codec: 'opus' };
  const track = { scale: rate, samples: [], store: shelf(), audio: { codec: config.codec, channels: 2, rate } };
  let failure;
  const encoder = new AudioEncoder({
    output(chunk, meta) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      track.samples.push({ size: data.length, duration: config.codec === 'opus' ? 960 : 1024 });
      track.store.add(data);
      const description = meta?.decoderConfig?.description;
      if (description) track.audio.description = new Uint8Array(description.buffer ?? description);
    },
    error(error) { failure = error; },
  });
  encoder.configure(config);
  const step = Math.floor(rate / 10);
  for (let at = 0; at < sound.length; at += step) {
    const count = Math.min(step, sound.length - at);
    const data = new Float32Array(count * 2);
    data.set(sound.getChannelData(0).subarray(at, at + count), 0);
    data.set(sound.getChannelData(Math.min(1, sound.numberOfChannels - 1)).subarray(at, at + count), count);
    const piece = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: count, numberOfChannels: 2, timestamp: Math.round((at / rate) * 1e6), data });
    encoder.encode(piece);
    piece.close();
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  return track;
}


async function encodeAudio({ buffer, part, tag, fade }) {
  const length = part.end - part.start;
  const ctx = new OfflineAudioContext(2, Math.ceil(length * RATE), RATE);
  const volume = new GainNode(ctx, { gain: 0 });
  // Şarkının ortasından başlayıp bittiği için uçlarda kısa geçiş; ilk vuruşun atağı yumuşamasın diye başta çok kısa.
  const rise = Math.max(0.004, fade?.in ?? 0), fall = Math.max(0.004, fade?.out ?? 0.35);
  volume.gain.linearRampToValueAtTime(1, rise);
  volume.gain.setValueAtTime(1, Math.max(rise, length - fall));
  volume.gain.linearRampToValueAtTime(0, length);
  const source = new AudioBufferSourceNode(ctx, { buffer });
  const duck = new GainNode(ctx);
  source.connect(duck).connect(volume).connect(ctx.destination);
  if (tag) layTag(ctx, volume, duck, tag, length);
  source.start(0, part.start, length);
  return encodeSound(await ctx.startRendering());
}

/** Kodlanmış parçaları biriktirir; büyüyünce Blob'a çevirir, tarayıcı onu diske alabilir. */
export function shelf() {
  const parts = [];
  let waiting = [], size = 0;
  return {
    parts,
    add(data) {
      waiting.push(data);
      size += data.length;
      if (size > 8e6) this.flush();
    },
    flush() {
      if (waiting.length) parts.push(new Blob(waiting));
      [waiting, size] = [[], 0];
    },
  };
}

/** `signal` iptal edilince null döner. */
export async function exportVersion(original, scene, clips, { progress = () => {}, signal, size: [width, height] = [WIDTH, HEIGHT], bitrate, fps = FPS } = {}) {
  await fontsReady;
  const sound = await encodeAudio(scene);
  const total = Math.round((scene.part.end - scene.part.start) * fps);
  // Kesim tam bir karenin başına oturur, en yakınına; ses görüntüden önce gelirse göz fark eder, bu yüzden az erkene yuvarlanır.
  const version = { ...original, cuts: original.cuts.map((cut) => ({ ...cut, at: Math.max(0, Math.round(cut.at * fps - 0.15) / fps) })) };
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d', { alpha: false });
  const track = { scale: fps, samples: [], store: shelf(), video: { width, height } };
  let failure;
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      track.samples.push({ size: data.length, duration: 1, key: chunk.type === 'key' });
      track.store.add(data);
      const description = meta?.decoderConfig?.description;
      if (description) track.video.description = new Uint8Array(description.buffer ?? description);
    },
    error(error) { failure = error; },
  });
  // Büyük kareler H.264'ün daha yüksek düzeyini ister.
  const area = (width * height) / (1920 * 1080);
  const config = { codec: area > 1.05 ? 'avc1.640033' : fps > 30 ? 'avc1.64002a' : 'avc1.640028', width, height, framerate: fps, bitrate: bitrate ?? Math.round((total > 90 * fps ? 9_000_000 : 12_000_000) * area ** 0.8 * (fps > 30 ? 1.4 : 1)), avc: { format: 'avc' } };
  // Ekran kartı varsa o kodlar; yoksa ya da desteklemiyorsa işlemci.
  const fast = { ...config, hardwareAcceleration: 'prefer-hardware' };
  encoder.configure((await VideoEncoder.isConfigSupported(fast)).supported ? fast : config);
  const shots = fullShots(clips);
  /** Çizim ve kodlama sürerken sonraki karelerin görüntüsü arkadan hazırlanır. */
  const ahead = [];
  const ask = (i) => {
    const move = motion(version, i / fps, scene, i);
    const shot = shots.prepare(version.cuts[move.index], move.time, move.t, i % LANES);
    // Hata sırası gelince işlenir; önceden "yakalanmamış" sayılmasın.
    shot.catch(() => {});
    return shot;
  };
  try {
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) return null;
      if (failure) throw failure;
      while (ahead.length < LANES && i + ahead.length < total) ahead.push(ask(i + ahead.length));
      drawFrame(g, width, height, version, i / fps, scene, await ahead.shift(), LARGE);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      // Kodlayıcı geride kalırsa beklenir, kareler bellekte birikmez.
      while (encoder.encodeQueueSize > 6) await new Promise((resolve) => encoder.addEventListener('dequeue', resolve, { once: true }));
      if (i % 5 === 0) progress((i + 1) / total);
      // Klip yokken hiç beklenmez; arayüz donmasın diye ara verilir.
      if (i % 10 === 0) await breathe();
    }
    await encoder.flush();
    if (failure) throw failure;
    progress(1);
    return writeMp4([track, sound]);
  } finally {
    await Promise.allSettled(ahead);
    await shots.close();
    if (encoder.state !== 'closed') encoder.close();
  }
}
