/**
 * Montaj masasının olduğu gibi alamadığı görüntüler için küçük, hazır klipler: kocaman film, masanın açamadığı biçim,
 * Bounce'un çizdiği sahne. Yalnızca kullanılan çekim yazılır; görünüm ve hareket katılmaz, onlar masada verilir.
 */
import { breathe } from '../breath.js';
import { tx } from '../words.js';
import { fullShots } from './footage.js';
import { stageFor } from './look.js';
import { writeMp4 } from './mp4.js';
import { lasting } from './plan.js';
import { shelf } from './render.js';

const FPS = 30;
const STILL = { x: 0, y: 0, zoom: 1, turn: 0, split: 0, slide: 0, flash: 0 };
const even = (size) => Math.max(2, Math.round(size / 2) * 2);

/** `draw(g, w, h, i)` her kareyi çizer. Sessiz MP4 döndürür. */
async function film(width, height, count, draw) {
  const canvas = new OffscreenCanvas(width, height), g = canvas.getContext('2d', { alpha: false });
  const track = { scale: FPS, samples: [], store: shelf(), video: { width, height } };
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
  const area = (width * height) / (1920 * 1080);
  const config = { codec: area > 1.05 ? 'avc1.640033' : 'avc1.640028', width, height, framerate: FPS, bitrate: Math.round(16e6 * Math.max(0.2, area) ** 0.8), avc: { format: 'avc' } };
  const fast = { ...config, hardwareAcceleration: 'prefer-hardware' };
  try {
    encoder.configure((await VideoEncoder.isConfigSupported(fast)).supported ? fast : config);
    for (let i = 0; i < count; i++) {
      if (failure) throw failure;
      await draw(g, i);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      // Sık tam kare: masada ileri geri sararken beklenmez.
      encoder.encode(frame, { keyFrame: i % 15 === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 6) await new Promise((resolve) => encoder.addEventListener('dequeue', resolve, { once: true }));
    }
    await encoder.flush();
    if (failure) throw failure;
    return writeMp4([track]);
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}

/** Aynı çekimi kullanan kesimler tek dosyayı paylaşır; sahne ve şarkıyla çekilmiş klip her kesimde başka yerindedir. */
export const pieceKey = (cut, clip) => (clip.still ? clip.id : clip.scene || clip.span ? `${clip.id}@${cut.at}` : `${clip.id}#${cut.segment}`);

/**
 * `uses`: aynı parçayı isteyen { cut, clip, length } listesi. { blob, kind, size, from } döndürür; `from(cut)` kesimin
 * parçanın kaçıncı saniyesinden başladığıdır.
 */
export async function makePiece(uses, [W, H]) {
  const [{ cut, clip }] = uses, shots = fullShots([clip]);
  try {
    if (clip.still) {
      const image = (await shots.prepare(cut, 0, 0, 0))(), canvas = new OffscreenCanvas(image.width, image.height);
      canvas.getContext('2d').drawImage(image, 0, 0);
      return { blob: await canvas.convertToBlob({ type: 'image/png' }), kind: 'png', size: [image.width, image.height], from: () => 0 };
    }
    const fixed = clip.scene || clip.span;
    const from = (one) => (fixed ? 0 : one.shift ?? 0);
    const need = Math.max(...uses.map((one) => from(one.cut) + one.length));
    // Çekimin kalanı da gelir, kesim masada uzatılabilsin.
    const seconds = clip.scene ? need + 1 : clip.span ? Math.max(need, Math.min(need + 1, clip.span[1] - cut.at)) : Math.max(need, lasting(clip.segments[cut.segment]));
    const count = Math.max(1, Math.ceil(seconds * FPS - 1e-3)), plain = fixed ? cut : { ...cut, shift: 0 };
    const ask = async (i) => (await shots.prepare(plain, i / FPS, cut.at + i / FPS, 0))();
    const first = clip.scene ? null : await ask(0);
    if (!clip.scene && !first) throw tx('Bu videoda görüntü bulunamadı');
    // Kareyi dolduracak kadarı yeter, daha büyüğü masayı ağırlaştırır.
    const scale = first ? Math.min(1, Math.max(W / first.width, H / first.height)) : 1;
    const size = first ? [even(first.width * scale), even(first.height * scale)] : [W, H];
    const blob = await film(...size, count, async (g, i) => {
      const image = await ask(i);
      const drawn = clip.scene ? stageFor(540).draw(image, ...size, { look: 'sade', move: STILL, flip: false, frame: i }) : image;
      if (drawn) g.drawImage(drawn, 0, 0, ...size);
      if (i % 10 === 0) await breathe();
    });
    return { blob, kind: 'mp4', size, from };
  } finally {
    await shots.close();
  }
}
