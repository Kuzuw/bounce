/** Kısa videoda işe yarayan hazır tarifler: kanca cümleleri, geri sayım, müzik kartı, ekran bölme. */
import { tx } from '../words.js';
import { decay } from './look.js';

/** `values` doğrudan videonun ayarı olur; adı geçmeyenler kullanıcının seçtiklerinden gelir. */
export const RECIPES = [
  ['serbest', tx('Karışık'), tx('Aşağıda seçtiğin tarzlardan rastgele'), {}],
  ['karaoke', 'Karaoke', tx('Satır ekranda durur, söylenen kelime boyanır'), { caption: 'karaoke', framing: 'dikey', edit: 'vurus' }],
  ['vurgulu', tx('Vurgulu söz'), tx('Söylenen kelime renkli kutuya girer'), { caption: 'kutu', framing: 'dikey', look: 'canli', edit: 'punch' }],
  ['bekle', tx('Drop’u bekle'), tx('Üstte geri sayım; drop anında görüntü patlar'), { count: true, framing: 'dikey', edit: 'gecis', look: 'vurucu' }],
  ['kart', tx('Müzik kartı'), tx('Kapak, şarkı adı ve ilerleme çizgisi'), { card: { on: true }, framing: 'dikey', look: 'soguk', edit: 'sert' }],
  ['uclu', tx('Üçlü ekran'), tx('Aynı görüntü üst üste üç pencerede'), { layout: 'uclu', edit: 'punch', look: 'dv' }],
  ['ayna', tx('Ayna'), tx('Görüntü ortadan aynalanır'), { layout: 'ayna', framing: 'dikey', edit: 'vurus' }],
  ['phonk', 'Phonk edit', tx('Davula keser, sarsar, patlatır'), { pace: 'davul', edit: 'punch', look: 'vurucu', framing: 'dikey', caption: 'zipla', fx: { shake: 45, flash: 35, split: 25, pulse: 20 } }],
  ['temiz', tx('Sinematik'), tx('Az kesme, sakin yazı'), { pace: 'akilli', edit: 'sert', look: 'film', framing: 'dar', caption: 'italik' }],
];
export const LAYOUTS = [['', tx('Tek')], ['ikili', tx('İkili')], ['uclu', tx('Üçlü')], ['dortlu', tx('Dörtlü')], ['ayna', tx('Ayna')]];

/** İlk saniyede durduran cümleler. {ad}: şarkının adı. */
const HOOKS = [
  tx('bunu ilk duyan 100 kişidensin'), tx('bu şarkıyı daha kimse bilmiyor'), tx('kulaklığını tak, sonra dinle'), tx('gece 3’te çalan o şarkı'), tx('sonunu bekle'), tx('bunu ona gönder, bir şey yazma'), tx('bir kere dinle, diline takılır'),
  tx('pov: her şey bitti ama şarkı çalıyor'), tx('pov: arabada tek başınasın'), tx('bu kısmı herkes ezberleyecek'), tx('yayınlayayım mı, yayınlamayayım mı?'), tx('odamda yaptım, sen karar ver'), tx('{ad} çıkınca ilk sen hatırlarsın'), tx('bu şarkı kimi hatırlattı?'),
  tx('nakarata kadar dayan'), tx('sesi aç, yanındakiler alışır'), tx('bunu yazarken ağladım'), tx('bu beat’e kim girsin?'), tx('tek kelimeyle anlat'), tx('1 mi 2 mi? devamı profilde'),
];
export const hookText = (rand, name = '') => HOOKS[Math.floor(rand() * HOOKS.length)].replace('{ad}', name || tx('bu şarkı'));

/** Bölümün patladığı an, bölüm başına göre: enerjinin en çok sıçradığı yer, yoksa ortalardaki en sert kick. */
export function dropOf(analysis, part, hits) {
  const length = part.end - part.start, inside = (at) => at > length * 0.2 && at < length * 0.85;
  const sections = analysis?.sections ?? [];
  let best = null, jump = 0.12;
  sections.forEach((section, i) => {
    const at = section.start - part.start, rise = section.energy - (sections[i - 1]?.energy ?? section.energy);
    if (inside(at) && rise > jump) [best, jump] = [at, rise];
  });
  if (best !== null) return hits.reduce((near, hit) => (Math.abs(hit.at - best) < Math.abs(near - best) && Math.abs(hit.at - best) < 0.15 ? hit.at : near), best);
  const hard = hits.filter((hit) => hit.kind === 'kick' && hit.at > length * 0.35 && hit.at < length * 0.7).sort((a, b) => b.force - a.force)[0];
  return hard?.at ?? null;
}

/** Görüntüyü pencerelere böler. `drawn`: boyanmış tek kare, `band` yerinde. */
export function drawLayout(g, W, H, layout, drawn, since) {
  const [w, h] = [drawn.width, drawn.height];
  /** Karenin ortasından `zoom` kadar yakın parça, verilen pencereye. */
  const pane = (x, y, wide, tall, zoom = 1, flip = false, shift = 0) => {
    const scale = Math.max(wide / w, tall / h) * zoom, sw = wide / scale, sh = tall / scale;
    g.save();
    g.beginPath();
    g.rect(x, y, wide, tall);
    g.clip();
    if (flip) { g.translate(x * 2 + wide, 0); g.scale(-1, 1); }
    g.drawImage(drawn, (w - sw) / 2 + shift * (w - sw) / 2, (h - sh) / 2, sw, sh, x, y, wide, tall);
    g.restore();
  };
  const gap = Math.round(W / 90), kick = 1 + 0.12 * decay(since, 9);
  if (layout === 'ikili') { const tall = (H - gap) / 2; pane(0, 0, W, tall, kick); pane(0, tall + gap, W, tall, 1.6 * kick, true); }
  else if (layout === 'uclu') { const tall = (H - gap * 2) / 3; pane(0, 0, W, tall, 1.7 * kick, true, -0.4); pane(0, tall + gap, W, tall, kick); pane(0, (tall + gap) * 2, W, tall, 1.7 * kick, false, 0.4); }
  else if (layout === 'dortlu') { const wide = (W - gap) / 2, tall = (H - gap) / 2; pane(0, 0, wide, tall, kick); pane(wide + gap, 0, wide, tall, 1.4 * kick, true); pane(0, tall + gap, wide, tall, 1.4 * kick, true); pane(wide + gap, tall + gap, wide, tall, kick); }
  else if (layout === 'ayna') { const wide = Math.ceil(W / 2); pane(0, 0, wide, H, 1.05); pane(W - wide, 0, wide, H, 1.05, true); }
}

/** Drop'a geri sayım. */
export function drawCount(g, W, H, { drop }, t, { countText } = {}) {
  if (!(drop > 0) || t > drop + 0.35) return;
  const k = Math.min(W, H) / 1080, left = drop - t;
  g.save();
  Object.assign(g, { textAlign: 'center', textBaseline: 'alphabetic', shadowColor: '#000b', shadowBlur: 24 * k, fillStyle: '#fff' });
  if (left > 0) {
    // Her saniye başında rakam bir an büyür.
    const beat = 1 + 0.12 * decay(1 - (left % 1), 7);
    g.font = `${40 * k}px Inter`;
    g.fillText(countText ?? 'drop’a', W / 2, H * 0.115);
    g.translate(W / 2, H * 0.115 + 118 * k);
    g.scale(beat, beat);
    g.font = `${128 * k}px "League Gothic"`;
    g.fillText(left.toFixed(1), 0, 0);
  }
  g.restore();
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const cut = (g, text, most) => { if (g.measureText(text).width <= most) return text; let short = text; while (short && g.measureText(`${short}…`).width > most) short = short.slice(0, -1); return `${short}…`; };
/** Kapaklı müzik kartı. `scene.song`: { title, artist, cover, seconds } */
export function drawCard(g, W, H, card, scene, t) {
  const { title = '', artist = '', cover, seconds = 0 } = scene.song ?? {};
  const k = (Math.min(W, H) / 1080) * (card.size ?? 1), wide = 860 * k, tall = 236 * k, x = (W - wide) / 2, y = H * (card.y ?? 0.76) - tall / 2, pad = 28 * k;
  const side = tall - pad * 2, right = x + pad + side + 32 * k, room = x + wide - pad - right;
  g.save();
  Object.assign(g, { shadowColor: '#0009', shadowBlur: 40 * k, fillStyle: '#121317e6' });
  g.beginPath();
  g.roundRect(x, y, wide, tall, 30 * k);
  g.fill();
  g.shadowBlur = 0;
  g.save();
  g.beginPath();
  g.roundRect(x + pad, y + pad, side, side, 16 * k);
  g.clip();
  if (cover) { const from = Math.min(cover.width, cover.height); g.drawImage(cover, (cover.width - from) / 2, (cover.height - from) / 2, from, from, x + pad, y + pad, side, side); }
  else { const paint = g.createLinearGradient(x, y, x + side, y + side); paint.addColorStop(0, card.color || '#6a5cff'); paint.addColorStop(1, '#16171c'); g.fillStyle = paint; g.fillRect(x + pad, y + pad, side, side); }
  g.restore();
  Object.assign(g, { fillStyle: '#fff', textAlign: 'left', textBaseline: 'alphabetic', font: `600 ${50 * k}px Inter` });
  g.fillText(cut(g, card.title || title, room - 70 * k), right, y + pad + 50 * k);
  Object.assign(g, { fillStyle: '#ffffffa6', font: `${36 * k}px Inter` });
  g.fillText(cut(g, card.artist || artist, room - 70 * k), right, y + pad + 100 * k);
  // Çalarken oynayan üç çubuk, gerçek davulla.
  const pulse = (scene.pulses ?? scene.beats ?? []).findLast((one) => one.at <= t), hit = pulse ? decay(t - pulse.at, 6) : 0;
  g.fillStyle = card.color || '#fff';
  [0.35 + 0.65 * hit, 0.55 + 0.35 * Math.sin(t * 9) ** 2, 0.3 + 0.6 * hit * Math.cos(t * 5) ** 2].forEach((height, i) => { const tallest = 46 * k; g.beginPath(); g.roundRect(x + wide - pad - (54 - i * 20) * k, y + pad + 52 * k - tallest * height, 12 * k, tallest * height, 5 * k); g.fill(); });
  const now = (scene.part?.start ?? 0) + t, line = y + tall - pad - 34 * k, share = seconds ? Math.min(1, now / seconds) : t / Math.max(1, (scene.part?.end ?? 1) - (scene.part?.start ?? 0));
  g.fillStyle = '#ffffff38';
  g.beginPath(); g.roundRect(right, line, room, 7 * k, 4 * k); g.fill();
  g.fillStyle = card.color || '#fff';
  g.beginPath(); g.roundRect(right, line, Math.max(7 * k, room * share), 7 * k, 4 * k); g.fill();
  if (seconds) {
    Object.assign(g, { fillStyle: '#ffffff99', font: `${26 * k}px Inter` });
    g.fillText(clock(now), right, line + 38 * k);
    g.textAlign = 'right';
    g.fillText(clock(seconds), right + room, line + 38 * k);
  }
  g.restore();
}
