/**
 * Video dosyasını kare kare, sırasını bozmadan okur. Oynatıcıyı saniye saniye sarmak bazı kareleri iki kez
 * gösterip bazılarını atlıyordu; burada her kare dosyadaki yerinden gelir.
 */
import { tx } from '../words.js';
import { mediaUrl } from '../backend.js';
import { CustomSource, EncodedPacketSink, Input, MATROSKA, MP4, QTFF, VideoSampleSink, WEBM } from '../lib/mediabunny.js';

/** Atölye dosyanın adresini soramaz, işle birlikte alır. */
const addresses = new Map();
export const know = (path, url) => addresses.set(path, url);

/** Dosyanın tamamı belleğe alınmaz, gereken yeri okunur. */
function source(path) {
  const url = addresses.get(path) ?? mediaUrl(path);
  const ask = async (from, to) => {
    const reply = await fetch(url, { headers: { range: `bytes=${from}-${to - 1}` } });
    if (reply.status !== 206) throw new Error(tx`dosya okunamadı (${reply.status})`);
    return reply;
  };
  return new CustomSource({
    maxCacheSize: 16 << 20,
    prefetchProfile: 'fileSystem',
    getSize: async () => Number((await ask(0, 1)).headers.get('content-range').split('/')[1]),
    async read(from, to) {
      const out = new Uint8Array(to - from);
      // Uygulama bir istekte en çok 1 MB verir, kalanı yeniden istenir.
      for (let at = 0; at < out.length;) {
        const bytes = new Uint8Array(await (await ask(from + at, to)).arrayBuffer());
        if (!bytes.length) throw new Error(tx('dosya yarım'));
        out.set(bytes.subarray(0, out.length - at), at);
        at += bytes.length;
      }
      return out;
    },
  });
}

export async function readFilm(path) {
  const input = new Input({ source: source(path), formats: [MP4, QTFF, WEBM, MATROSKA] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error(tx('çözülemiyor'));
    const [{ averagePacketRate }, width, height, long] = await Promise.all([track.computePacketStats(120), track.getDisplayWidth(), track.getDisplayHeight(), track.getDurationFromMetadata()]);
    const seconds = long ?? await track.computeDuration();
    if (!(averagePacketRate > 0) || !(seconds > 0)) throw new Error(tx('kare hızı yok'));
    const sink = new VideoSampleSink(track), packets = new EncodedPacketSink(track), strands = new Set();
    return {
      path, fps: averagePacketRate, width, height, seconds,
      /** O andan önceki ilk tam kare. Okumaya oradan başlamak bedavadır; araya düşünce baştaki kareler boşuna çözülür. */
      async key(time) { return (await packets.getKeyPacket(time, { metadataOnly: true }).catch(() => null))?.timestamp ?? time; },
      /**
       * `start` saniyesinden akan kareler. İstekler sıraya girer; `use(kare)` dönene kadar kare yerindedir.
       * `frame(n)`: baştan n'inci kare. `at(saniye)`: o an ekranda olan kare. İleri gitmek ucuz, geri gitmek baştan açar.
       */
      strand(start) {
        let run = null, held = null, index = -1, over = false, queue = Promise.resolve(), shut = false;
        const drop = async () => { held?.close(); held = null; await run?.return(); run = null; };
        async function open(from) { await drop(); [run, index, over] = [sink.samples(Math.max(0, from) + 0.0005), -1, false]; }
        async function next() {
          const { value, done } = await run.next();
          if (done) { over = true; return; }
          held?.close();
          held = value;
          index++;
        }
        async function reach(n) {
          if (!run || n < index) await open(start);
          while (!shut && index < n && !over) await next();
        }
        async function reachTime(time) {
          if (!run || (held && time < held.timestamp - 0.0005)) await open(time);
          while (!shut && !over && (!held || held.timestamp + (held.duration || 1 / averagePacketRate) <= time + 0.0005)) await next();
        }
        const line = (move, use) => {
          const mine = queue.then(async () => { if (shut) return null; await move(); return held ? use(held, index) : null; });
          queue = mine.catch(() => {});
          return mine;
        };
        const strand = {
          frame: (n, use) => line(() => reach(n), use),
          at: (time, use) => line(() => reachTime(time), use),
          close() { shut = true; strands.delete(strand); queue = queue.then(drop, drop); return queue; },
        };
        strands.add(strand);
        return strand;
      },
      async close() {
        await Promise.allSettled([...strands].map((strand) => strand.close()));
        input.dispose();
      },
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

export async function openVideo(path) {
  const video = document.createElement('video');
  Object.assign(video, { crossOrigin: 'anonymous', muted: true, playsInline: true, preload: 'auto' });
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve;
    video.onerror = () => reject(tx('Bu dosya açılamadı. Telefondan çekilen HEVC videolarda olur; H.264 olarak kaydedip tekrar dene.'));
    video.src = mediaUrl(path);
  });
  return video;
}
export function closeVideo(video) {
  video.removeAttribute('src');
  video.load();
}
function seek(video, to) {
  const target = Math.min(Math.max(0, to), Math.max(0, video.duration - 0.02));
  if (Math.abs(video.currentTime - target) < 0.002) return Promise.resolve();
  return new Promise((resolve) => {
    // Bozuk bir kare bütün dışa aktarmayı kilitlemesin.
    const late = setTimeout(done, 4000);
    function done() { clearTimeout(late); video.onseeked = null; resolve(); }
    video.onseeked = done;
    video.currentTime = target;
  });
}
/** Dosya biçimi tanınmazsa: aynı işi tarayıcının oynatıcısı yapar. Yavaştır ama açar. */
async function playFilm(path) {
  const first = await openVideo(path), { videoWidth: width, videoHeight: height, duration: seconds } = first, fps = 30, all = new Set([first]);
  if (!width || !Number.isFinite(seconds)) { closeVideo(first); throw tx('Bu videoda görüntü bulunamadı'); }
  return {
    path, fps, width, height, seconds,
    async key(time) { return time; },
    strand(start) {
      let shut = false, queue = openVideo(path).then((video) => { all.add(video); return video; });
      const ask = (time, use, n) => {
        const mine = queue.then(async (video) => {
          if (shut) return null;
          await seek(video, time);
          return use({ timestamp: time, duration: 1 / fps, draw: (g, ...place) => g.drawImage(video, ...place) }, n);
        });
        queue = Promise.all([queue, mine.catch(() => {})]).then(([video]) => video);
        return mine;
      };
      return {
        frame: (n, use) => { const last = Math.max(0, Math.ceil((seconds - start) * fps) - 1); return ask(start + (Math.min(n, last) + 0.5) / fps, use, Math.min(n, last)); },
        at: (time, use) => ask(time + 0.001, use, 0),
        close() { shut = true; return queue.then((video) => { all.delete(video); closeVideo(video); }, () => {}); },
      };
    },
    async close() { all.forEach(closeVideo); },
  };
}
export const openFilm = (path) => readFilm(path).catch(() => playFilm(path));

/** Aynı filmi isteyenler tek açılışı paylaşır; kimse kalmayınca birazdan kapanır. */
const films = new Map();
export async function withFilm(path, use, open = openFilm) {
  let one = films.get(path);
  if (!one) films.set(path, one = { film: open(path), users: 0, timer: 0 });
  one.users++;
  clearTimeout(one.timer);
  try {
    return await use(await one.film);
  } finally {
    if (!--one.users) one.timer = setTimeout(() => { films.delete(path); one.film.then((film) => film.close(), () => {}); }, 4000);
  }
}
