/** Söz stilleri. Yazı küçük ve ölçülü durur, bandın içine oturur. Ölçüler 1080 genişlik üzerinden. */
import { tx } from '../words.js';
import { bundledReady } from '../typefaces.js';
import { decay } from './look.js';

/**
 * font, size: harf boyu, tall: dikey uzatma, count: ekranda en çok kaç kelime,
 * place: tek (tek kelime), sol (sola yaslı büyüyen satırlar), yay (iki yana açılan), orta (tek satır), ink: renk
 */
const STYLES = {
  sade: { font: 'Inter', size: 66, tall: 1, place: 'orta', count: 6, gap: 0.26, ink: '#ffffff' },
  altyazi: { font: 'Inter', size: 58, tall: 1, place: 'orta', count: 7, gap: 0.26, ink: '#ffe45c', slant: 0.18, low: 0.32, reveal: 'satir' },
  damga: { font: 'Anton', size: 250, tall: 1.12, place: 'tek', upper: true, ink: '#d1121b' },
  uzun: { font: 'League Gothic', size: 300, tall: 2, place: 'tek', upper: true, ink: '#ffffff', mix: 'difference', fill: 0.84 },
  dev: { font: 'Six Caps', size: 620, tall: 1, place: 'tek', upper: true, ink: '#ffffff', fill: 0.96 },
  ince: { font: 'League Gothic', size: 190, tall: 1.45, place: 'tek', ink: '#ffffff' },
  satir: { font: 'Archivo Narrow', size: 108, tall: 1.06, place: 'sol', count: 6, gap: 0.62, leading: 1.62, ink: '#ffffff' },
  yayik: { font: 'Archivo Narrow', size: 104, tall: 1.06, place: 'yay', count: 5, leading: 1.75, ink: '#ffffff' },
  fisilti: { font: 'Archivo Narrow', size: 80, tall: 1.12, place: 'orta', count: 5, gap: 0.2, ink: '#ff5fe0', typed: true },
  italik: { font: 'Instrument Serif', size: 104, tall: 1, place: 'orta', count: 4, gap: 0.24, ink: '#ffffff' },
  gotik: { font: 'Pirata One', size: 150, tall: 1.1, place: 'orta', count: 2, gap: 0.26, ink: '#ffffff' },
  kamera: { font: 'VT323', size: 92, tall: 1, place: 'kose', count: 6, gap: 0.4, ink: '#ffffff', typed: true },
  flu: { font: 'Archivo Narrow', size: 150, tall: 1, place: 'orta', count: 4, gap: 0.24, ink: '#ffffff', blur: 7, reveal: 'satir' },
  plaka: { font: 'Archivo Narrow', size: 172, tall: 1, place: 'orta', count: 4, gap: 0.24, ink: '#000000', blur: 3, plate: '#e8e6df' },
  karaoke: { font: 'Inter', size: 90, tall: 1, place: 'orta', count: 6, gap: 0.26, ink: '#ffffff', reveal: 'satir', sung: '#ffe45c' },
  kutu: { font: 'Archivo Narrow', size: 118, tall: 1, place: 'orta', count: 3, gap: 0.34, ink: '#ffffff', upper: true, reveal: 'satir', box: '#ffe45c' },
  zipla: { font: 'Anton', size: 132, tall: 1.05, place: 'orta', count: 3, gap: 0.24, ink: '#ffffff', upper: true, jump: true },
  neon: { font: 'Inter', size: 92, tall: 1, place: 'orta', count: 4, gap: 0.26, ink: '#ffffff', glow: '#ff3fd0' },
  defter: { font: 'Caveat', size: 122, tall: 1, place: 'orta', count: 4, gap: 0.26, ink: '#ffffff' },
};
export const CAPTIONS = [
  ['sade', tx('Sade'), tx('Beyaz, ortada')], ['altyazi', tx('Altyazı'), tx('Sarı, eğik, altta')],
  ['karaoke', 'Karaoke', tx('Satır durur, söylenen kelime renge boyanır')], ['kutu', tx('Vurgulu kutu'), tx('Söylenen kelime renkli kutuya girer')], ['zipla', tx('Zıplayan'), tx('Kalın kelimeler birer birer zıplayıp oturur')], ['neon', 'Neon', tx('Renkli ışık saçan yazı')],
  ['damga', tx('Kırmızı damga'), tx('Tek kelime, kalın ve dar')], ['uzun', tx('Uzatılmış'), tx('Bandı boydan boya kaplayan, görüntüyü ters çeviren kelime')], ['dev', tx('Dev ince'), tx('Bandın tamamı kadar uzun harfler')],
  ['ince', tx('İnce kelime'), tx('Küçük harf, tek kelime')], ['satir', tx('Satır satır'), tx('Kelimeler sola yaslı birikir')], ['yayik', tx('Açık aralık'), tx('Kelimeler iki yana açılır')],
  ['fisilti', tx('Fısıltı'), tx('Minik pembe, harf harf')], ['italik', tx('İtalik'), tx('İnce tırnaklı yazı')], ['gotik', tx('Gotik'), tx('Eski harf')], ['kamera', tx('Kamera yazısı'), tx('Köşede, eski kamera harfleri')], ['defter', tx('Defter'), tx('El yazısı')], ['flu', tx('Flu'), tx('Netliği kaçmış, küçük harf')], ['plaka', tx('Düz zemin'), tx('Görüntü yok: düz renk üstünde siyah yazı. Renk seçersen zemin değişir')],
  ['yok', tx('Yazısız'), tx('Yalnızca görüntü')],
];
export const styleFont = (id) => STYLES[id]?.font;
/** Bandı kaplayan stiller yalnızca tek kelimeyle anlamlı. */
export const onlySingle = (id) => STYLES[id]?.place === 'tek';
export const revealOf = ({ caption, reveal }) => (onlySingle(caption) ? 'tek' : reveal || STYLES[caption]?.reveal || 'kelime');
export const REVEALS = [['satir', tx('Satır'), tx('Satır bir kerede çıkar')], ['kelime', tx('Kelime'), tx('Kelimeler söylendikçe birikir')], ['tek', tx('Tek'), tx('Ekranda hep tek kelime')]];
export const CASES = [['asil', 'Aa', tx('Yazıldığı gibi')], ['buyuk', 'AA', tx('Hepsi büyük')], ['kucuk', 'aa', tx('Hepsi küçük')]];
/** '' stilin kendi rengi, 'ters' arkasındaki görüntüyü ters çevirir. */
export const INKS = ['#ffffff', '#000000', '#ffd84d', '#ff9a3d', '#ff3b47', '#ff5fd0', '#3fe08a', '#4aa3ff', '#a98bff'];
/** Yazı tipleri uygulamayla gelir; ilk kare onlar yüklenmeden çizilirse yanlış harf görünür. */
export const fontsReady = bundledReady();

/** Tek kelimelik stillerde çok kısa kelimeler okunmaz; en az bu kadar sürene dek birleşir. */
const SHORTEST = 0.2;
const singles = (lines) => lines.flatMap((line) => line.reduce((groups, word, i) => {
  const last = groups.at(-1);
  const ends = line[i + 1]?.start ?? word.end;
  if (last && last.ends - last[0].start < SHORTEST) { last.push(word); last.ends = ends; } else groups.push(Object.assign([word], { ends }));
  return groups;
}, []));
const chunks = (lines, size) => lines.flatMap((line) => {
  const parts = Math.ceil(line.length / size);
  const each = Math.ceil(line.length / parts);
  return Array.from({ length: parts }, (_, i) => line.slice(i * each, (i + 1) * each)).filter((part) => part.length);
});

function current(groups, t) {
  const index = groups.findLastIndex((group) => group[0].start - 0.03 <= t);
  if (index < 0) return null;
  const group = groups[index];
  const next = groups[index + 1]?.[0].start ?? Infinity;
  return t < Math.min(next, group.at(-1).end + 0.55) ? group : null;
}

const bright = (color) => [1, 3, 5].reduce((sum, at, i) => sum + (parseInt(color.slice(at, at + 2), 16) / 255) * [0.3, 0.59, 0.11][i], 0) > 0.45;
/** Düz zeminli stilde seçilen renk zemindir, yazı ona göre siyah ya da beyaz olur. */
const plateOf = ({ color }, style) => style.plate && (/^#/.test(color) ? color : style.plate);
/** Kırmızı zeminde kırmızı yazı okunmaz. */
const inkOf = ({ color, look }, style) => (style.plate ? (bright(plateOf({ color }, style)) ? '#000000' : '#ffffff') : color === 'ters' ? '#ffffff' : color) || (look === 'kan' && style.ink === '#d1121b' ? '#ffffff' : look === 'termal' && style.ink !== '#ffffff' ? '#ffffff' : style.ink);

export function drawCaption(g, W, H, version, { lines, language }, t, band) {
  const style = STYLES[version.caption];
  if (!style) return;
  const plate = plateOf(version, style);
  if (plate) { g.fillStyle = plate; g.fillRect(...band); }
  if (!lines.length) return;
  const reveal = revealOf(version);
  const group = current(reveal === 'tek' ? singles(lines) : chunks(lines, style.count), t);
  if (!group) return;
  const k = (Math.min(W, H) / 1080) * version.size;
  const locale = language === 'tr' ? 'tr' : undefined;
  const label = ({ text }) => {
    const clean = text.replace(/[.,;:!?"“”…]+$/g, '').replace(/^["“”¿¡]+/g, '');
    const mode = version.caps || (style.upper ? 'buyuk' : 'kucuk');
    return mode === 'asil' ? clean : mode === 'buyuk' ? clean.toLocaleUpperCase(locale) : clean.toLocaleLowerCase(locale);
  };
  const mix = plate ? null : version.color === 'ters' ? 'difference' : version.color ? null : style.mix;
  const [x, y, width, height] = band;
  const middle = y + height * Math.min(0.98, version.height + (style.low ?? 0));
  const side = x + width / 2 + width * (version.side ?? 0);
  g.save();
  g.fillStyle = inkOf(version, style);
  g.font = `${style.size}px "${version.font || style.font}"`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  // Açık renk görüntüde de okunsun diye çok yumuşak gölge; ters çeviren stil gölgesiz.
  if (style.blur) g.filter = `blur(${style.blur * k}px)`;
  /** Vurgu rengi: karaoke, kutu ve neonda seçilen renk yazıya değil vurguya gider. */
  const accent = /^#/.test(version.color ?? '') ? version.color : style.sung ?? style.box ?? style.glow;
  if (style.sung || style.box || style.glow) g.fillStyle = style.ink;
  if (style.glow) Object.assign(g, { shadowColor: accent, shadowBlur: 44 * k });
  else if (!mix && !plate) Object.assign(g, { shadowColor: '#000c', shadowBlur: 26 * k });
  else if (mix) g.globalCompositeOperation = mix;

  if (reveal === 'tek') {
    const text = group.map(label).join(' ');
    const size = g.measureText(text);
    // İ'nin noktası, Ş'nin kuyruğu da bandın içinde kalsın diye kelimenin gerçek boyu ölçülür.
    const cap = style.fill ? size.actualBoundingBoxAscent + size.actualBoundingBoxDescent : g.measureText(style.upper ? 'H' : 'x').actualBoundingBoxAscent;
    const drop = style.fill ? size.actualBoundingBoxDescent : 0;
    // Satır için küçük olan harf, tek kelimede biraz büyür.
    const grow = style.place === 'tek' ? 1 : 1.35;
    let [sx, sy] = [k * grow, k * grow * style.tall];
    if (style.fill) sy = Math.min((height * style.fill * version.size) / cap, sx * style.tall * 2.2);
    const wide = size.width * sx;
    const most = width * 0.86;
    if (wide > most) { const by = most / wide; sx *= by; if (!style.fill) sy *= by; }
    // Yeni kelime bir an büyük gelir ve oturur.
    const pop = version.caption === 'damga' ? 1 + 0.06 * decay(t - group[0].start, 22) : 1;
    g.translate(side, middle + (cap / 2 - drop) * sy * pop);
    if (style.slant) g.transform(1, 0, -style.slant, 1, 0, 0);
    g.scale(sx * pop, sy * pop);
    if (version.caption === 'damga') {
      // Baskı kayması gibi: arkada koyu kırmızı ikinci kat.
      g.save();
      g.globalAlpha = 0.55;
      g.fillStyle = '#000';
      g.fillText(text, -size.width / 2 + 7, 5);
      g.restore();
    }
    g.fillText(text, -size.width / 2, 0);
    g.restore();
    return;
  }

  const words = group.map((word, i) => ({ ...word, label: label(word), wide: g.measureText(label(word)).width, next: group[i + 1]?.start ?? word.end + 0.4 }));
  const gap = style.size * (style.gap ?? 0.3);
  const limit = (width * { sol: 0.52, yay: 0.5, orta: 0.8, kose: 0.8 }[style.place]) / k;
  const rows = [[]];
  let used = 0;
  for (const word of words) {
    if (used && used + gap + word.wide > Math.max(limit, 0)) { rows.push([]); used = 0; }
    rows.at(-1).push({ ...word, x: used ? used + gap : 0 });
    used += (used ? gap : 0) + word.wide;
  }
  const leading = style.size * (style.leading ?? 1.15);
  const block = Math.max(...rows.map((row) => row.at(-1).x + row.at(-1).wide));
  const fit = Math.min(1, (width * 0.88) / (block * k), (height * 0.9) / (rows.length * leading * k));
  g.translate(side, middle);
  if (style.slant) g.transform(1, 0, -style.slant, 1, 0, 0);
  g.scale(k * fit, k * fit * style.tall);
  const left = style.place === 'kose' ? -width / 2 / (k * fit) + 60 : -Math.max(block, style.place === 'orta' ? 0 : limit * 0.8) / 2;
  const top = style.place === 'kose' ? height / 2 / (k * fit * style.tall) - rows.length * leading + style.size * 0.35 : (-rows.length * leading) / 2 + leading / 2 + style.size * 0.26;
  rows.forEach((row, r) => {
    const total = row.at(-1).x + row.at(-1).wide;
    row.forEach((word, i) => {
      const since = t - (reveal === 'satir' ? group[0].start : word.start) + 0.03;
      if (since < 0) return;
      let at = left + word.x;
      if (style.place === 'orta') at = -total / 2 + word.x;
      // Satırda birden çok kelime varsa ilki sola, sonuncusu sağa yaslanır.
      if (style.place === 'yay' && row.length > 1) at = left + word.x + ((Math.max(limit * 0.92, total) - total) * i) / (row.length - 1);
      const letters = [...word.label];
      const shown = style.typed ? letters.slice(0, Math.ceil(since / Math.min(0.035, (word.end - word.start) / letters.length))).join('') : word.label;
      g.globalAlpha = style.typed ? 1 : Math.min(1, since / 0.09);
      const y = top + r * leading, done = Math.min(1, Math.max(0, (t - word.start + 0.02) / Math.max(0.08, word.end - word.start))), now = done > 0 && t < word.next;
      if (style.sung) {
        const alpha = g.globalAlpha;
        g.globalAlpha = alpha * (done >= 1 ? 1 : 0.5);
        g.fillText(shown, at, y);
        if (done > 0) {
          // Kelime söylendikçe soldan sağa boyanır.
          g.save();
          g.globalAlpha = alpha;
          g.beginPath();
          g.rect(at - 20, y - style.size * 1.2, (word.wide + 24) * done + (done >= 1 ? 40 : 20), style.size * 1.7);
          g.clip();
          Object.assign(g, { fillStyle: accent, shadowBlur: 0 });
          g.fillText(shown, at, y);
          g.restore();
        }
        return;
      }
      if (style.box && now) {
        const bounce = 1 + 0.1 * decay(t - word.start, 16);
        g.save();
        g.translate(at + word.wide / 2, y - style.size * 0.34);
        g.scale(bounce, bounce);
        Object.assign(g, { fillStyle: accent, shadowBlur: 0 });
        g.beginPath();
        g.roundRect(-word.wide / 2 - style.size * 0.14, -style.size * 0.56, word.wide + style.size * 0.28, style.size * 1.12, style.size * 0.14);
        g.fill();
        g.fillStyle = bright(accent) ? '#101114' : '#ffffff';
        g.fillText(shown, -word.wide / 2, style.size * 0.34);
        g.restore();
        return;
      }
      if (style.jump) {
        // Alttan büyük gelir, hafifçe geri yaylanır.
        const up = Math.min(1, since / 0.22), spring = 1 + 0.55 * decay(since, 15) * Math.cos(since * 26);
        g.save();
        g.translate(at + word.wide / 2, y + (1 - up) * style.size * 0.25);
        g.scale(spring, spring);
        g.fillText(shown, -word.wide / 2, 0);
        g.restore();
        return;
      }
      g.fillText(shown, at, y);
    });
  });
  g.restore();
}

/** Bandın hemen üstünde duran sabit cümle. `hook`: videoya özel yazı, boy, renk, yer. */
export function drawLabel(g, W, H, shared, band, hook = {}) {
  const written = hook.text ?? shared;
  if (!written?.trim()) return;
  const text = hook.caps === 'buyuk' ? written.toLocaleUpperCase('tr') : hook.caps === 'kucuk' ? written.toLocaleLowerCase('tr') : written;
  const k = Math.min(W, H) / 1080;
  g.save();
  const size = 58 * k * (hook.size ?? 1);
  g.font = `${size}px "${hook.font || 'Inter'}"`;
  g.fillStyle = hook.color || '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  // Kullanıcının koyduğu satır sonları durur, uzun satırlar kendiliğinden bölünür.
  const rows = text.split('\n').flatMap((part) => {
    const total = g.measureText(part).width;
    const most = Math.max((total / Math.ceil(total / (W * 0.76))) * 1.18, 1);
    const out = [''];
    for (const word of part.trim().split(/\s+/)) {
      const longer = out.at(-1) ? `${out.at(-1)} ${word}` : word;
      if (out.at(-1) && g.measureText(longer).width > most) out.push(word);
      else out[out.length - 1] = longer;
    }
    return out;
  });
  const leading = size * 1.28;
  const free = band[1] > (rows.length * leading) + 90 * k;
  const bottom = hook.y !== undefined ? H * hook.y + (rows.length * leading) / 2 : free ? band[1] - 62 * k : 250 * k + rows.length * leading;
  if (!free || hook.y !== undefined) Object.assign(g, { shadowColor: '#000b', shadowBlur: 20 * k });
  rows.forEach((row, i) => g.fillText(row, W / 2, bottom - (rows.length - 1 - i) * leading));
  g.restore();
}

/** Beat videolarının altındaki küçük bilgi satırı: hız, ton, yapımcı. */
export function drawInfo(g, W, H, text, band) {
  if (!text) return;
  const k = Math.min(W, H) / 1080;
  g.save();
  g.font = `${34 * k}px Inter`;
  Object.assign(g, { fillStyle: '#ffffffd9', textAlign: 'center', textBaseline: 'alphabetic', letterSpacing: `${1.5 * k}px` });
  const below = band[1] + band[3] + 84 * k;
  if (below > H - 20 * k) Object.assign(g, { shadowColor: '#000c', shadowBlur: 16 * k });
  g.fillText(text, W / 2, below > H - 20 * k ? band[1] + band[3] - 56 * k : below, W * 0.9);
  g.restore();
}
