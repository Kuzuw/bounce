/** Kodlanmış görüntü ve sesten MP4 dosyası yazar. Dizin başta durur, video inerken oynar. */

const text = (value) => new TextEncoder().encode(value);
const u8 = (...values) => new Uint8Array(values);
const u16 = (...values) => new Uint8Array(values.flatMap((v) => [(v >> 8) & 255, v & 255]));
const u32 = (...values) => new Uint8Array(values.flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]));
const zeros = (count) => new Uint8Array(count);

function join(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
const box = (type, ...parts) => {
  const body = join(parts);
  return join([u32(body.length + 8), text(type), body]);
};
const full = (type, flags, ...parts) => box(type, u32(flags), ...parts);
/** MPEG-4 tanımlayıcısı: etiket, uzunluk, içerik. */
const descriptor = (tag, ...parts) => { const body = join(parts); return join([u8(tag, 0x80, 0x80, 0x80, body.length), body]); };
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

function sampleTable(track, entry, firstChunk) {
  // Her örnek dizisi tek parça hâlinde durur, böylece tek konum yeter.
  const keys = track.samples.flatMap((sample, i) => (sample.key ? [i + 1] : []));
  const runs = [];
  for (const { duration } of track.samples) {
    if (runs.at(-1)?.[1] === duration) runs.at(-1)[0]++;
    else runs.push([1, duration]);
  }
  return box('stbl',
    full('stsd', 0, u32(1), entry),
    full('stts', 0, u32(runs.length), u32(...runs.flat())),
    ...(track.video ? [full('stss', 0, u32(keys.length), u32(...keys))] : []),
    full('stsc', 0, u32(1), u32(1, track.samples.length, 1)),
    full('stsz', 0, u32(0, track.samples.length), join(track.samples.map((sample) => u32(sample.size)))),
    full('stco', 0, u32(1), u32(firstChunk)));
}

function trackBox(track, id, movieScale, firstChunk) {
  const length = track.samples.reduce((sum, sample) => sum + sample.duration, 0);
  const inMovie = Math.round((length * movieScale) / track.scale);
  let entry;
  if (track.video) {
    const { width, height, description } = track.video;
    entry = box('avc1', zeros(6), u16(1), zeros(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zeros(32), u16(24), u16(0xffff),
      box('avcC', description), box('colr', text('nclx'), u16(1, 1, 1), u8(0)));
  } else {
    const { codec, channels, rate, description } = track.audio;
    const head = [zeros(6), u16(1), zeros(8), u16(channels, 16), zeros(4), u16(rate), u16(0)];
    if (codec === 'opus') {
      entry = box('Opus', ...head, box('dOps', u8(0, channels), u16(312), u32(rate), u16(0), u8(0)));
    } else {
      const config = descriptor(4, u8(0x40, 0x15, 0, 0, 0), u32(192000, 192000), descriptor(5, description));
      entry = box('mp4a', ...head, full('esds', 0, descriptor(3, u16(id), u8(0), config, descriptor(6, u8(2)))));
    }
  }
  return box('trak',
    full('tkhd', 3, u32(0, 0, id, 0, inMovie), zeros(8), u16(0, 0, track.video ? 0 : 0x100, 0), MATRIX, u32((track.video?.width ?? 0) * 65536, (track.video?.height ?? 0) * 65536)),
    box('mdia',
      full('mdhd', 0, u32(0, 0, track.scale, length), u16(0x55c4, 0)),
      full('hdlr', 0, u32(0), text(track.video ? 'vide' : 'soun'), zeros(12), text('Bounce\0')),
      box('minf',
        track.video ? full('vmhd', 1, zeros(8)) : full('smhd', 0, zeros(4)),
        box('dinf', full('dref', 0, u32(1), full('url ', 1))),
        sampleTable(track, entry, firstChunk))));
}

/** `tracks`: { scale, samples: [{ size, duration, key }], store: { parts, flush }, video | audio } */
export function writeMp4(tracks) {
  const scale = 1000;
  const longest = Math.max(...tracks.map((track) => track.samples.reduce((sum, one) => sum + one.duration, 0) / track.scale));
  const head = box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41'));
  const sizes = tracks.map((track) => track.samples.reduce((sum, sample) => sum + sample.size, 0));
  const build = (start) => {
    let at = start;
    const boxes = tracks.map((track, i) => {
      const made = trackBox(track, i + 1, scale, at);
      at += sizes[i];
      return made;
    });
    return box('moov', full('mvhd', 0, u32(0, 0, scale, Math.round(longest * scale), 0x10000), u16(0x100, 0), zeros(8), MATRIX, zeros(24), u32(tracks.length + 1)), ...boxes);
  };
  // Dizinin boyu konumlara bağlı değildir; önce ölçülür, sonra doğru konumla yazılır.
  const start = head.length + build(0).length + 8;
  const body = sizes.reduce((sum, size) => sum + size, 0);
  return new Blob([head, build(start), u32(body + 8), text('mdat'), ...tracks.flatMap((track) => { track.store.flush(); return track.store.parts; })], { type: 'video/mp4' });
}
