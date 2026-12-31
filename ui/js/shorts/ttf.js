import { tx } from '../words.js';
/** Elle çizilen harflerden gerçek bir yazı tipi dosyası (TrueType) üretir. */

export const EM = 1000;
/** Çizim çizgileri: taban 0, küçük harf boyu, büyük harf boyu, kuyruk. */
export const GUIDES = { base: 0, small: 480, tall: 700, tail: -210 };
export const LETTERS = [
  [tx('Büyük harf'), [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']], [tx('Küçük harf'), [...'abcdefghıjklmnopqrstuvwxyz']], [tx('Rakam ve işaret'), [...'0123456789!?.,\'-&']],
];
/** Noktası, şapkası, kuyruğu kendiliğinden eklenen harfler: [asıl harf, işaret] */
const MARKED = { İ: ['I', 'dot'], i: ['ı', 'dot'], Ç: ['C', 'hook'], ç: ['c', 'hook'], Ş: ['S', 'hook'], ş: ['s', 'hook'], Ğ: ['G', 'bow'], ğ: ['g', 'bow'], Ö: ['O', 'dots'], ö: ['o', 'dots'], Ü: ['U', 'dots'], ü: ['u', 'dots'] };
const SIDE = 45;

/** Titrek fareyi yumuşatır, gereksiz noktaları atar. */
export function smooth(points) {
  if (points.length < 3) return points;
  const eased = points.map((point, i) => (i && i < points.length - 1 ? [0, 1].map((k) => (points[i - 1][k] + point[k] * 2 + points[i + 1][k]) / 4) : point));
  const thin = (from, to) => {
    const [[ax, ay], [bx, by]] = [eased[from], eased[to]];
    const long = Math.hypot(bx - ax, by - ay) || 1;
    let far = 0, at = -1;
    for (let i = from + 1; i < to; i++) {
      const away = Math.abs((bx - ax) * (ay - eased[i][1]) - (ax - eased[i][0]) * (by - ay)) / long;
      if (away > far) [far, at] = [away, i];
    }
    return far > 2.5 ? [...thin(from, at), ...thin(at, to)] : [eased[from]];
  };
  return [...thin(0, eased.length - 1), eased.at(-1)].map(([x, y]) => [Math.round(x), Math.round(y)]);
}

/** Çizginin her parçası, uçları yuvarlak bir kapsül olur; üst üste binenler tek şekil görünür. */
function outline(points, brush) {
  const r = brush / 2;
  const arc = (x, y, from) => Array.from({ length: 9 }, (_, i) => { const a = from - (i * Math.PI) / 8; return [Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r)]; });
  if (points.length === 1) return [[...arc(...points[0], 0).slice(0, -1), ...arc(...points[0], Math.PI).slice(0, -1)]];
  return points.slice(1).map(([bx, by], i) => {
    const [ax, ay] = points[i];
    const way = Math.atan2(by - ay, bx - ax);
    return [...arc(bx, by, way + Math.PI / 2), ...arc(ax, ay, way - Math.PI / 2)];
  });
}
const bounds = (strokes) => { const all = strokes.flat(); return { left: Math.min(...all.map(([x]) => x)), right: Math.max(...all.map(([x]) => x)), top: Math.max(...all.map(([, y]) => y)), bottom: Math.min(...all.map(([, y]) => y)) }; };

function mark(kind, strokes, brush) {
  const { left, right, top, bottom } = bounds(strokes);
  const middle = (left + right) / 2;
  const up = top + brush * 0.9 + 60;
  if (kind === 'dot') return [[[middle, up]]];
  if (kind === 'dots') return [[[middle - 95, up]], [[middle + 95, up]]];
  if (kind === 'bow') return [Array.from({ length: 9 }, (_, i) => { const a = Math.PI + (i * Math.PI) / 8; return [middle + Math.cos(a) * 95, up + 45 + Math.sin(a) * 75]; })];
  return [[[middle, bottom], [middle + 10, bottom - 55], [middle + 40, bottom - 95], [middle + 5, bottom - 130], [middle - 50, bottom - 120]]];
}

/** Harf -> çizgiler. Eksikler tamamlanır: küçük yoksa büyüğü, işaretliler asıl harften. */
export function complete(drawn, brush) {
  const has = (letter) => drawn[letter]?.length > 0;
  const upper = (letter) => (letter === 'ı' ? 'I' : letter.toLocaleUpperCase('en'));
  const lower = (letter) => (letter === 'I' ? 'ı' : letter.toLocaleLowerCase('en'));
  const all = {};
  for (const letter of LETTERS.flatMap(([, list]) => list)) {
    const from = [letter, upper(letter), lower(letter)].find(has);
    if (from) all[letter] = drawn[from];
  }
  for (const [letter, [base, kind]] of Object.entries(MARKED)) if (all[base]) all[letter] = [...all[base], ...mark(kind, all[base], brush)];
  return all;
}

// --- Dosya ---
const u16 = (...values) => values.flatMap((v) => [(v >> 8) & 255, v & 255]);
const u32 = (...values) => values.flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const pad = (bytes) => { while (bytes.length % 4) bytes.push(0); return bytes; };
const sumOf = (bytes) => { let sum = 0; for (let i = 0; i < bytes.length; i += 4) sum = (sum + ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3])) >>> 0; return sum; };

function glyphBytes(contours) {
  if (!contours.length) return [];
  const points = contours.flat();
  const [xs, ys] = [0, 1].map((k) => points.map((point) => point[k]));
  let end = -1;
  const ends = contours.map((contour) => (end += contour.length));
  const steps = (list) => list.map((value, i) => value - (list[i - 1] ?? 0));
  return pad([
    ...u16(contours.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)), ...u16(...ends), ...u16(0),
    // 0x40: üst üste binen şekiller olduğu baştan söylenir.
    ...points.map((_, i) => (i ? 1 : 0x41)), ...u16(...steps(xs)), ...u16(...steps(ys)),
  ]);
}

function cmap(codes) {
  // Her harf kendi aralığı: az harfte yeterince küçük, yazması kolay.
  const count = codes.length + 1;
  const power = 2 ** Math.floor(Math.log2(count));
  const table = [
    ...u16(count * 2, power * 2, Math.log2(power), (count - power) * 2),
    ...u16(...codes, 0xffff), ...u16(0), ...u16(...codes, 0xffff), ...u16(...codes.map((code, i) => (i + 1 - code) & 0xffff), 1), ...u16(...Array(count).fill(0)),
  ];
  return [...u16(0, 1, 3, 1), ...u32(12), ...u16(4, table.length + 6, 0), ...table];
}

function names(family) {
  const id = family.normalize('NFKD').replace(/ı/g, 'i').replace(/[^A-Za-z0-9]/g, '') || 'BounceYazi';
  const rows = [[1, family], [2, 'Regular'], [3, `Bounce ${id}`], [4, family], [5, 'Version 1.0'], [6, id]];
  const text = rows.map(([, value]) => [...Array(value.length).keys()].flatMap((i) => u16(value.charCodeAt(i))));
  let at = 0;
  return [...u16(0, rows.length, 6 + rows.length * 12), ...rows.flatMap(([key], i) => { const row = u16(3, 1, 0x409, key, text[i].length, at); at += text[i].length; return row; }), ...text.flat()];
}

/** `drawn`: { A: [[[x, y], ...], ...] }, taban çizgisi y = 0, yukarı artı. Uint8Array döndürür. */
export function makeFont(family, drawn, brush) {
  const letters = Object.entries(complete(drawn, brush)).map(([letter, strokes]) => {
    const { left, right } = bounds(strokes);
    const shift = SIDE + brush / 2 - left;
    return { code: letter.codePointAt(0), wide: Math.round(right - left + brush + SIDE * 2), contours: strokes.flatMap((stroke) => outline(stroke.map(([x, y]) => [x + shift, y]), brush)) };
  });
  letters.push({ code: 32, wide: 300, contours: [] });
  letters.sort((a, b) => a.code - b.code);
  const glyphs = [{ wide: 500, contours: [] }, ...letters];
  const shapes = glyphs.map((glyph) => glyphBytes(glyph.contours));
  let at = 0;
  const loca = [0, ...shapes.map((shape) => (at += shape.length))];
  const every = glyphs.flatMap((glyph) => glyph.contours.flat());
  const box = every.length ? [Math.min(...every.map(([x]) => x)), Math.min(...every.map(([, y]) => y)), Math.max(...every.map(([x]) => x)), Math.max(...every.map(([, y]) => y))] : [0, 0, 0, 0];
  const most = (pick) => Math.max(...glyphs.map(pick));
  const [ascent, descent] = [Math.max(900, box[3]), Math.min(-260, box[1])];
  const tables = {
    'OS/2': [
      ...u16(4, 500, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 250, 0), ...Array(10).fill(0), ...u32(5, 0, 0, 0), ...[...'BNCE'].map((c) => c.charCodeAt(0)),
      ...u16(0x40, letters[0].code, letters.at(-1).code, ascent, descent, 0, ascent, -descent), ...u32(0x11, 0), ...u16(GUIDES.small, GUIDES.tall, 0, 32, 1),
    ],
    cmap: cmap(letters.map((letter) => letter.code)),
    glyf: shapes.flat(),
    head: [...u32(0x10000, 0x10000, 0, 0x5f0f3cf5), ...u16(11, EM), ...u32(0, 0, 0, 0), ...u16(...box, 0, 8, 2, 1, 0)],
    hhea: [...u32(0x10000), ...u16(ascent, descent, 0, most((glyph) => glyph.wide), 0, 0, box[2], 1, 0, 0, 0, 0, 0, 0, 0, glyphs.length)],
    hmtx: glyphs.flatMap((glyph) => u16(glyph.wide, glyph.contours.length ? Math.min(...glyph.contours.flat().map(([x]) => x)) : 0)),
    loca: u32(...loca),
    maxp: [...u32(0x10000), ...u16(glyphs.length, most((glyph) => glyph.contours.flat().length), most((glyph) => glyph.contours.length), 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)],
    name: names(family),
    post: [...u32(0x30000, 0), ...u16(-100, 50), ...u32(0, 0, 0, 0, 0)],
  };
  const list = Object.entries(tables).map(([tag, bytes]) => ({ tag, length: bytes.length, bytes: pad([...bytes]) }));
  const power = 2 ** Math.floor(Math.log2(list.length));
  let start = 12 + list.length * 16;
  const head = [...u32(0x10000), ...u16(list.length, power * 16, Math.log2(power), (list.length - power) * 16)];
  for (const table of list) {
    head.push(...[...table.tag].map((c) => c.charCodeAt(0)), ...u32(sumOf(table.bytes), start, table.length));
    table.start = start;
    start += table.bytes.length;
  }
  const file = Uint8Array.from([...head, ...list.flatMap((table) => table.bytes)]);
  // Bütün dosyanın sağlaması `head` tablosuna yazılır.
  new DataView(file.buffer).setUint32(list.find((table) => table.tag === 'head').start + 8, (0xb1b0afba - sumOf(file)) >>> 0);
  return file;
}
