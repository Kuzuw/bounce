/**
 * Önizleme görüntüleri. Her çekimin küçük ve sıkıştırılmış bir kopyası durur (300 KB kadar), kareleri
 * oynarken çözülür: duvardaki bütün videolar kaynağının kendi hızında, takılmadan akar.
 * Çekimin ilk karesi hep açıktır, küçük resim odur.
 */
export const TALL = 400;
/** Kopyada kaç karede bir baştan başlanabilir; geri sarmak en çok bu kadar kareyi yeniden çözer. */
const KEYS = 12;
const AHEAD = 6;
const MOST_BYTES = 90e6;
/** çekim -> { load, mini, coming, gone } */
const kept = new WeakMap();
const open = new Set();
let bytes = 0;
const listeners = new Set();
/** Yeni görüntü hazır olunca haber verir (duran önizleme yeniden çizilsin). */
export const listen = (run) => { listeners.add(run); return () => listeners.delete(run); };
const tell = () => { for (const run of listeners) run(); };

export const evenSize = (width, height, tall = TALL) => { const h = Math.min(tall, height); return [Math.max(2, Math.round((width / height) * h / 2) * 2), Math.max(2, Math.round(h / 2) * 2)]; };

/** Kareleri küçük bir videoya sıkıştırır. `frames`: sırayla kapatılacak VideoFrame'ler. */
export async function pack(frames, fps) {
  const { displayWidth: w, displayHeight: h } = frames[0];
  const chunks = [], keys = [];
  let failure;
  const encoder = new VideoEncoder({
    output(chunk) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      if (chunk.type === 'key') keys.push(chunks.length);
      chunks.push(data);
    },
    error(error) { failure = error; },
  });
  encoder.configure({ codec: 'vp8', width: w, height: h, framerate: Math.min(60, Math.max(1, fps)), bitrate: Math.round(w * h * Math.min(60, fps) * 0.16) });
  try {
    for (const [i, frame] of frames.entries()) {
      if (failure) break;
      encoder.encode(frame, { keyFrame: i % KEYS === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 12) await new Promise((resolve) => setTimeout(resolve));
    }
    if (!failure) await encoder.flush();
  } finally {
    frames.forEach((frame) => frame.close());
    if (encoder.state !== 'closed') encoder.close();
  }
  if (failure) throw failure;
  return { w, h, fps, chunks, keys, size: chunks.reduce((sum, one) => sum + one.length, 0) };
}

/** `load()` çekimin küçük videosunu verir; bellekten inip geri gelebilir. */
export function shelve(segment, load) { drop(segment, false); kept.set(segment, { load, mini: null, coming: false, gone: false }); }

export function miniOf(segment) {
  const one = kept.get(segment);
  if (!one) return null;
  if (one.mini) { open.delete(segment); open.add(segment); return one.mini; }
  if (!one.coming && !one.gone) bring(segment, one);
  return null;
}
async function bring(segment, one) {
  one.coming = true;
  try {
    const mini = await one.load();
    if (one.gone) return;
    // Raf boşsa çekim ilk karesiyle görünmeye devam eder.
    if (!mini?.chunks?.length) { one.gone = true; return; }
    one.mini = mini;
    bytes += mini.size;
    open.add(segment);
    trim(MOST_BYTES);
    tell();
  } catch { one.gone = true; } finally { one.coming = false; }
}

/** Küçük videoyu bekleyerek alır. */
export async function fetch(segment) { const one = kept.get(segment); return one ? one.mini ?? one.load() : null; }

/** Açık görüntüleri en eskisinden başlayarak bırakır. Sayfadan çıkarken `trim(0)`. */
export function trim(most) {
  for (const segment of open) {
    if (bytes <= most) return;
    const one = kept.get(segment);
    open.delete(segment);
    if (one?.mini) { bytes -= one.mini.size; one.mini = null; }
  }
}
export function drop(segment, frames = true) {
  const one = kept.get(segment);
  if (one) { one.gone = true; if (one.mini) { bytes -= one.mini.size; one.mini = null; } }
  open.delete(segment);
  if (frames) for (const frame of segment.frames ?? []) frame.close();
}

/** Saklanan çekimin küçük resmi. Eski sürümün saklama biçiminde kareler yan yana durur. */
export const poster = ({ blob, w, h }) => createImageBitmap(blob, 0, 0, w, h);
export async function postcard(frame) {
  const sheet = new OffscreenCanvas(frame.width, frame.height);
  sheet.getContext('2d').drawImage(frame, 0, 0);
  return { blob: await sheet.convertToBlob({ type: 'image/webp', quality: 0.82 }), w: frame.width, h: frame.height };
}

/** Tek ekranın oynatıcısı: sıradaki kareleri önceden çözer, aynı anda tek çekim tutar. */
export function makePlayer() {
  /** `stale`: başa sarılınca yenisi çözülene kadar görünen son kare. */
  let decoder = null, mini = null, sent = 0, low = 0, wanted = -1, stale = null;
  const ready = new Map();
  const clear = () => { for (const frame of ready.values()) frame.close(); ready.clear(); stale?.close(); stale = null; };
  function start(from, same) {
    const last = same ? ready.get(low) ?? stale : null;
    if (last === stale) stale = null; else ready.delete(low);
    clear();
    stale = last;
    if (!decoder || decoder.state === 'closed') {
      const made = new VideoDecoder({
        output(frame) {
          if (made !== decoder || !mini) { frame.close(); return; }
          const n = Math.round(frame.timestamp / 1000);
          if (n < low) { frame.close(); return; }
          ready.get(n)?.close();
          ready.set(n, frame);
          if (n === wanted) { wanted = -1; tell(); }
        },
        // Sürücü yenilenirse ya da tarayıcı çözücüyü geri alırsa sonraki karede yeniden kurulur.
        error() { if (made === decoder) decoder = null; },
      });
      decoder = made;
    } else decoder.reset();
    decoder.configure({ codec: 'vp8', codedWidth: mini.w, codedHeight: mini.h, optimizeForLatency: true });
    sent = mini.keys.findLast((key) => key <= from) ?? 0;
    low = from;
  }
  function feed(until) {
    for (; sent < Math.min(mini.chunks.length, until); sent++) {
      decoder.decode(new EncodedVideoChunk({ type: mini.keys.includes(sent) ? 'key' : 'delta', timestamp: sent * 1000, data: mini.chunks[sent] }));
    }
  }
  return {
    get mini() { return mini; },
    /** n'inci kare; daha çözülmediyse ondan önceki en yakını, o da yoksa null. */
    frame(next, n) {
      n = Math.max(0, Math.min(next.chunks.length - 1, n));
      if (next !== mini) { mini = next; start(n, false); }
      else if (!decoder || decoder.state === 'closed' || n < low || n > sent + KEYS * 2) start(n, true);
      feed(n + AHEAD);
      const exact = ready.get(n);
      if (exact) {
        for (const [i, frame] of ready) if (i < n) { frame.close(); ready.delete(i); }
        low = n;
        stale?.close();
        stale = null;
        return exact;
      }
      wanted = n;
      let near = null, best = -1;
      for (const [i, frame] of ready) if (i < n && i > best) [near, best] = [frame, i];
      return near ?? stale;
    },
    close() { clear(); if (decoder && decoder.state !== 'closed') decoder.close(); decoder = null; mini = null; },
  };
}
