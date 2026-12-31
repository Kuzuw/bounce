/** SoundCloud'un akışını çalar: şarkı on saniyelik parçalar hâlinde gelir, diske yazılmaz. */
import { tx } from '../words.js';
import { call } from '../backend.js';
import { takeOver } from '../audio.js';
import { toast } from '../dom.js';
import { waveOf } from './api.js';

const AHEAD = 40, KIND = 'audio/mp4; codecs="mp4a.40.2"';

/** Çalma listesi -> { head, parts: [{ url, range, start, length }] } */
export function parse(list, base) {
  const parts = [];
  let length = 0, range = null, start = 0, head = null, last = 0, variant = false, choice = null;
  const bytes = (text) => { if (!text) return null; const [size, from] = text.split('@').map(Number); const at = from ?? last; last = at + size; return `${at}-${at + size - 1}`; };
  for (const raw of list.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-KEY') && !/METHOD=NONE/.test(line)) throw tx('Bu şarkı korumalı, yalnızca SoundCloud’un kendi sitesinde çalar');
    if (line.startsWith('#EXT-X-STREAM-INF')) variant = true;
    else if (line.startsWith('#EXT-X-MAP')) head = { url: new URL(/URI="([^"]+)"/.exec(line)[1], base).href, range: bytes(/BYTERANGE="([^"]+)"/.exec(line)?.[1]) };
    else if (line.startsWith('#EXTINF:')) length = parseFloat(line.slice(8));
    else if (line.startsWith('#EXT-X-BYTERANGE:')) range = bytes(line.slice(17));
    else if (line && !line.startsWith('#')) {
      const url = new URL(line, base).href;
      if (variant) { choice ??= url; variant = false; continue; }
      parts.push({ url, range, start, length });
      start += length;
      range = null;
    }
  }
  return { head, parts, choice };
}

async function listOf(urn) {
  const found = await call('sc_sound', { urn });
  if (found.kind === 'mp3') return { found };
  let made = parse(found.list, found.url);
  if (!made.parts.length && made.choice) made = parse(new TextDecoder().decode(await call('sc_bytes', { url: made.choice, range: null })), made.choice);
  if (!made.head || !made.parts.length) throw tx('Bu şarkının akışı Bounce’un tanıdığı biçimde değil');
  return { found, ...made };
}

export async function open(item) {
  waveOf(item);
  const { found, head, parts } = await listOf(item.urn);
  if (found.preview) toast(tx('Bu şarkının yalnızca kısa önizlemesi dinlenebiliyor'));
  const audio = new Audio();
  let closed = false, feed = () => {};
  if (found.kind === 'mp3') {
    audio.src = URL.createObjectURL(new Blob([await call('sc_bytes', { url: found.url, range: null })], { type: 'audio/mpeg' }));
    await new Promise((resolve, reject) => { audio.onloadedmetadata = resolve; audio.onerror = () => reject(tx('Önizleme açılamadı')); });
    item.analysis.seconds = audio.duration;
  } else {
    feed = await stream(audio, head, parts, item, () => closed);
  }
  let handle;
  return {
    get duration() { return parts ? parts.at(-1).start + parts.at(-1).length : audio.duration; },
    play(position, { gain, onend }) {
      audio.volume = gain;
      if (Math.abs(audio.currentTime - position) > 0.05) audio.currentTime = position;
      handle = {
        playing: true,
        get position() { return audio.currentTime; },
        volume(value) { audio.volume = value; },
        stop(ended = false) {
          if (!this.playing) return;
          this.playing = false;
          audio.pause();
          onend?.(ended);
        },
      };
      const mine = handle;
      audio.onended = () => mine.stop(true);
      takeOver(handle);
      feed();
      audio.play().catch((error) => { if (error.name !== 'AbortError') { mine.stop(); toast(tx('Şarkı başlatılamadı'), { error: true }); } });
      return handle;
    },
    close() { closed = true; handle?.stop(); URL.revokeObjectURL(audio.src); audio.removeAttribute('src'); audio.load(); },
  };
}

async function stream(audio, head, parts, item, closed) {
  const source = new MediaSource();
  audio.src = URL.createObjectURL(source);
  await new Promise((resolve) => source.addEventListener('sourceopen', resolve, { once: true }));
  source.duration = parts.at(-1).start + parts.at(-1).length;
  const buffer = source.addSourceBuffer(KIND);
  const settle = () => new Promise((resolve, reject) => {
    buffer.addEventListener('updateend', resolve, { once: true });
    buffer.addEventListener('error', () => reject(tx('Şarkının bir parçası çözülemedi')), { once: true });
  });
  const add = async (bytes) => {
    try { buffer.appendBuffer(bytes); } catch (error) {
      if (error.name !== 'QuotaExceededError') throw error;
      // Uzun mix'te dinlenmiş kısım bellekten atılır.
      buffer.remove(0, Math.max(0.1, audio.currentTime - 10));
      await settle();
      forget();
      buffer.appendBuffer(bytes);
    }
    await settle();
  };
  const inside = (at) => { for (let i = 0; i < buffer.buffered.length; i++) if (buffer.buffered.start(i) <= at && buffer.buffered.end(i) >= at) return true; return false; };
  /** Bellekten atılmış parçalar yeniden istenebilsin. */
  const forget = () => { for (const part of parts) if (part.given && !inside(part.start + part.length / 2)) part.given = false; };
  /** İmzalı adreslerin süresi dolar; uzun duraklamadan sonra liste yenilenir. */
  const bring = async (part) => {
    try { return await call('sc_bytes', { url: part.url, range: part.range }); } catch {
      const again = await listOf(item.urn);
      again.parts?.forEach((one, i) => { if (parts[i]) Object.assign(parts[i], { url: one.url, range: one.range }); });
      return call('sc_bytes', { url: part.url, range: part.range });
    }
  };
  await add(await call('sc_bytes', { url: head.url, range: head.range }));
  let busy = false;
  const feed = async () => {
    if (busy || closed()) return;
    busy = true;
    try {
      for (;;) {
        const at = audio.currentTime, part = parts.find((one) => !one.given && one.start + one.length > at + 0.05 && one.start < at + AHEAD);
        if (!part || closed()) break;
        const bytes = await bring(part);
        if (closed()) break;
        await add(bytes);
        part.given = true;
      }
      if (!closed() && source.readyState === 'open' && !buffer.updating && parts.at(-1).given) source.endOfStream();
    } catch (error) {
      if (!closed()) toast(typeof error === 'string' ? error : tx('Akış koptu, şarkıyı yeniden başlat'), { error: true });
    }
    busy = false;
  };
  audio.ontimeupdate = feed;
  audio.onseeking = () => { if (!inside(audio.currentTime)) forget(); feed(); };
  feed();
  return feed;
}
