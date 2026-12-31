/** Kadrajlar ve kurgu tarzları. Zemin hep siyah, görüntü ortadaki bantta durur. */
import { tx } from '../words.js';
import { makeStage } from './gl.js';
import { cutAt, random } from './plan.js';
import { drawLayout } from './viral.js';

export { LOOKS, TUNE } from './gl.js';
export const BACKS = [['siyah', tx('Siyah')], ['bulanik', tx('Bulanık')]];
/** Kurgudan bağımsız, sürgüyle açılan hareketler. */
export const FX = { split: 0, shake: 0, flash: 0, pulse: 0 };
export const FRAMINGS = [
  ['genis', tx('Geniş 16:9')], ['orta', tx('Orta 3:2')], ['dort', tx('Eski TV 4:3')], ['kare', tx('Kare')], ['dar', tx('Sinema')], ['dikey', tx('Tam ekran')],
];
const SHAPE = { genis: 16 / 9, orta: 3 / 2, dort: 4 / 3, kare: 1, dar: 2.2, dikey: 9 / 16 };
export const EDITS = [
  ['sert', tx('Sert kesme'), tx('Yalnızca vuruşta kesme, süs yok')],
  ['vurus', tx('Vuruşta yaklaş'), tx('Her vuruşta hafifçe içeri girer')],
  ['punch', tx('Kick ve clap'), tx('Kick’te içeri vurur, clap’te sarsılır')],
  ['gecis', tx('Zoom geçişi'), tx('Klip büyüyerek çıkar, öbürü büyükten oturur')],
  ['don', tx('Dönerek'), tx('Yeni klip dönerek yerine oturur')],
  ['strob', tx('Flaş'), tx('Sert vuruşlarda ışık patlar')],
  ['adim', tx('Kare kare'), tx('Bilerek takılır: saniyede 8 kare')],
  ['tekrar', tx('Başa sar'), tx('Her vuruşta aynı an yeniden başlar')],
  ['hiz', tx('Hız rampası'), tx('Hızlı girer, normale düşer')],
  ['nefes', tx('Karartma'), tx('Kesmeden önce bir an kararır')],
  ['savur', tx('Savurma'), tx('Klip yana doğru bulanık girer')],
  ['bozul', tx('Bozulma'), tx('Kesmede renkler ayrılır')],
];

export const decay = (since, speed) => (since < 0 ? 0 : Math.exp(-since * speed));

/** O karenin hareketi. x, y ve kaymalar görüntünün genişliğine oranla. */
export function motion(version, t, { beats, pulses = beats, drop }, frame) {
  const index = cutAt(version.cuts, t);
  const since = t - version.cuts[index].at;
  // Hareketler ızgaraya değil duyulan davula uyar; duyulan davul bilinmiyorsa vuruş sayılır.
  const beat = pulses.findLast((one) => one.at <= t + 1e-6);
  const sinceBeat = beat ? t - beat.at : 9;
  const rand = random(version.seed + index * 101);
  const way = rand() < 0.5 ? -1 : 1;
  const first = index === 0;
  // Elde tutulan kamera gibi çok hafif salınım.
  const move = {
    index, since, t, time: since, zoom: 1.04 + 0.012 * since, turn: 0.004 * Math.sin(t * 0.9 + version.seed),
    x: 0.004 * Math.sin(t * 1.3 + index), y: 0.004 * Math.sin(t * 1.7 + index * 2), split: 0, slide: 0, flash: 0, dark: 0,
  };
  switch (version.edit) {
    case 'vurus':
      move.zoom = 1.03 + (beat?.bar ? 0.085 : 0.04) * decay(sinceBeat, 7);
      break;
    case 'adim':
      move.time = Math.floor(since * 8) / 8;
      move.t = Math.floor(t * 8) / 8;
      move.zoom = 1.04;
      break;
    case 'tekrar':
      move.time = Math.min(since, t - (beats.findLast((one) => one.at <= t + 1e-6)?.at ?? -9));
      move.zoom = 1.04 + 0.02 * decay(sinceBeat, 10);
      break;
    case 'hiz':
      // Başta 2,6 kat hızlı, 0,35 saniyede normale iner. Yavaşlatılmaz: kareler ikişer görünüp takılırdı.
      move.time = since < 0.35 ? since * 2.6 - since * since * (1.6 / 0.7) : 0.63 + (since - 0.35);
      move.zoom = 1.03 + 0.07 * decay(since, 6);
      break;
    case 'punch': {
      const last = (kind) => { const one = pulses.findLast((pulse) => pulse.at <= t + 1e-6 && pulse.kind === kind); return one ? one.force * decay(t - one.at, 8) : 0; };
      const [kick, clap] = [pulses[0]?.kind ? last('kick') : decay(sinceBeat, 8), last('clap')];
      const side = Math.floor(t * 3) % 2 ? 1 : -1;
      Object.assign(move, { zoom: 1.05 + 0.13 * kick, turn: move.turn + side * 0.035 * clap, x: move.x + side * 0.018 * clap });
      break;
    }
    case 'gecis': {
      const left = (version.cuts[index + 1]?.at ?? Infinity) - t, out = left < 0.12 ? (1 - left / 0.12) ** 2 : 0, into = first ? 0 : decay(since, 16);
      Object.assign(move, { zoom: move.zoom * (1 + 0.45 * out + 0.4 * into), slide: 0.05 * Math.max(out, into) });
      break;
    }
    case 'don': {
      const into = first ? 0 : decay(since, 12);
      Object.assign(move, { turn: move.turn + way * 0.55 * into, zoom: move.zoom * (1 + 0.5 * into), slide: 0.06 * into });
      break;
    }
    case 'strob':
      move.flash = beat && sinceBeat < 0.14 && Math.floor(sinceBeat * 30) % 2 === 0 ? 0.8 * (beat.force ?? 1) : 0;
      move.zoom = 1.04 + 0.05 * decay(sinceBeat, 9);
      break;
    case 'nefes': {
      const next = version.cuts[index + 1]?.at ?? Infinity;
      move.dark = next - t < 0.085 ? 1 : 0;
      break;
    }
    case 'savur': {
      const slide = first ? 0 : decay(since, 13);
      Object.assign(move, { slide: 0.28 * slide, x: move.x + way * 0.22 * slide, zoom: move.zoom + 0.06 * slide });
      break;
    }
    case 'bozul': {
      const hit = first ? 0 : decay(since, 11);
      const shake = random(version.seed + frame);
      Object.assign(move, { split: 0.022 * hit + 0.004 * decay(sinceBeat, 12), x: move.x + (shake() - 0.5) * 0.05 * hit, y: move.y + (shake() - 0.5) * 0.05 * hit, slide: 0.05 * hit });
      break;
    }
  }
  const fx = version.fx ?? FX;
  if (fx.split) move.split += (fx.split / 100) * (0.012 + 0.02 * decay(sinceBeat, 9));
  if (fx.pulse) move.zoom += (fx.pulse / 100) * 0.16 * decay(sinceBeat, 7);
  if (fx.flash && !first) move.flash = Math.max(move.flash, (fx.flash / 100) * decay(since, 12));
  if (fx.shake) {
    const shake = random(version.seed + Math.floor(frame / 2) * 13);
    const force = (fx.shake / 100) * (0.012 + 0.03 * decay(sinceBeat, 8));
    move.x += (shake() - 0.5) * force;
    move.y += (shake() - 0.5) * force;
  }
  // Geri sayım bitince görüntü patlar.
  if (version.count && drop > 0 && t >= drop) { const burst = decay(t - drop, 5); move.zoom *= 1 + 0.35 * burst; move.flash = Math.max(move.flash, 0.9 * decay(t - drop, 14)); move.split += 0.02 * burst; }
  if (version.zoom > 1) move.zoom *= version.zoom;
  // Aynı çekim ikinci kez geldiyse daha yakından görünür.
  if (version.cuts[index].near) move.zoom *= version.cuts[index].near;
  return move;
}

/** Bandın tuvaldeki yeri: [x, y, genişlik, yükseklik] */
export function bandOf({ framing, zoom = 1 }, W, H) {
  const shape = W > H && framing === 'dikey' ? W / H : SHAPE[framing];
  const height = Math.min(H, Math.round(W / shape / 2) * 2);
  const width = Math.min(W, Math.round((height * shape) / 2) * 2);
  // 1'den küçük yakınlık, görüntüyü çerçevenin içinde küçültür.
  const [w, h] = zoom < 1 ? [width, height].map((size) => Math.round((size * zoom) / 2) * 2) : [width, height];
  return [Math.round((W - w) / 2), Math.round((H - h) / 2), w, h];
}

const stages = {};
/** Ekran kartı bağlantısı bir kez kurulur; sürücü yenilenip koparsa yeniden kurulur. */
export function stageFor(detail) {
  if (!stages[detail] || stages[detail].lost) stages[detail] = makeStage(detail);
  return stages[detail];
}

/** `shot(kesim, saniye)`: o kesimin o anki görüntüsü. Çizdiği bandı döndürür. */
export function drawFootage(g, W, H, version, move, shot, frame, detail) {
  const band = bandOf(version, W, H);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const cut = version.cuts[move.index];
  const image = move.dark ? null : shot(cut, move.time, move.t);
  // Adım adım kurguda gren de görüntüyle birlikte takılır.
  const held = version.edit === 'adim' ? Math.floor(frame / 4) : frame;
  const paint = { look: version.look, move, flip: cut.flip, frame: held, tune: version.tune };
  if (image && version.back === 'bulanik' && (band[2] < W || band[3] < H)) {
    // Küçücük çizilip büyütülen kopya: tam boyda bulanıklaştırmaktan onlarca kat ucuz.
    const back = stageFor(detail).draw(image, 36, Math.round((36 * H) / W), { ...paint, move: { ...move, zoom: move.zoom * 1.25, split: 0 } });
    if (back) {
      g.save();
      g.imageSmoothingQuality = 'high';
      g.filter = `blur(${Math.round(W / 40)}px) brightness(0.5)`;
      g.drawImage(back, -W * 0.08, -H * 0.08, W * 1.16, H * 1.16);
      g.restore();
    }
  }
  if (version.layout) {
    // Pencerelerin hepsi aynı boyanmış kareden çıkar, ekran kartı bir kez çalışır.
    const upright = version.layout === 'ayna', [w, h] = upright ? [W / 2, H] : [W, (W * 9) / 16], drawn = image && stageFor(detail).draw(image, Math.round(w / 2) * 2, Math.round(h / 2) * 2, paint);
    if (drawn) drawLayout(g, W, H, version.layout, drawn, move.since);
    return [0, 0, W, H];
  }
  const drawn = image && stageFor(detail).draw(image, band[2], band[3], paint);
  if (drawn) g.drawImage(drawn, band[0], band[1]);
  return band;
}
