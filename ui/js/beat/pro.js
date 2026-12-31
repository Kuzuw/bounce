/** Beat videosunun gelişmiş ayarları. Her şey `beat.pro` içinde durur; boş kalan alanda basit ayar geçerlidir. */
import { tx, locale } from '../words.js';
import { call, mediaUrl } from '../backend.js';
import { attempt, el, toast } from '../dom.js';
import { CASES, CAPTIONS, INKS } from '../shorts/captions.js';
import { BACKS, EDITS, FRAMINGS, FX, LOOKS, TUNE, stageFor } from '../shorts/look.js';
import * as packs from '../shorts/packs.js';
import { PACES } from '../shorts/plan.js';
import { COVER, SHAPES, WAVE, WAVES } from '../shorts/visual.js';
import { slider } from '../theme.js';
import { fontSelect } from '../typefaces.js';

export const PRO = {
  packs: [], skip: [], pace: 'sakin', shortPace: 'akilli', shortFraming: 'genis', back: 'siyah', zoom: 1, tune: {}, fx: {},
  text: { mode: 'hep', seconds: 6, words: '', color: '', font: '', caps: '', size: 1, height: 0.5, side: 0 },
  info: { on: true, text: '' }, hook: { on: true, text: '', size: 1 },
  wave: WAVE, cover: COVER, progress: '', short: { seconds: 30, start: null }, fade: { in: 0, out: 0.35 }, tag: { on: true, every: 0, gain: 0 }, quality: '1080',
};
export const SIZES = { 1080: [1920, 1080], 1440: [2560, 1440], 2160: [3840, 2160] };
/** Eksik alanları tamamlar; sonradan eklenen ayar eski kaydı bozmaz. */
export const proOf = (beat) => Object.fromEntries(Object.entries(PRO).map(([key, usual]) => [key, usual && typeof usual === 'object' && !Array.isArray(usual) ? { ...usual, ...beat.pro?.[key] } : beat.pro?.[key] ?? usual]));

const shotKey = (clip, segment) => `${clip.id}:${segment}`;
/** Seçilen paketlerin klipleri; çıkarılan görüntüler düşer. */
export async function packClips(pro) {
  const chosen = pro.packs.map(packs.find).filter(Boolean);
  for (const pack of chosen) if (!pack.ready && !pack.clips.length) await packs.load(pack);
  const out = new Set(pro.skip);
  return chosen.flatMap((pack) => pack.clips).filter((clip) => clip.segments.some((_, i) => !out.has(shotKey(clip, i))));
}
const covers = new Map();
export async function coverImage({ on, path }) {
  if (!on || !path) return null;
  if (!covers.has(path)) {
    const [allowed] = await call('media_allow', { paths: [path] });
    if (!allowed) throw tx('Kapak görseli bulunamadı, taşınmış olabilir');
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = mediaUrl(path);
    await image.decode();
    covers.set(path, await createImageBitmap(image));
  }
  return covers.get(path);
}

let tab = 'goruntu';
/** `change(alanlar)`: beat.pro'yu değiştirir ve önizlemeyi yeniler. `replan`: kesimler de yeniden dağıtılır. */
export function advanced({ beat, profile, simple, change, clips, montage, applyAll, saveStyle, styles, redraw }) {
  const pro = proOf(beat);
  const put = (key, values) => { pro[key] = values && typeof values === 'object' && !Array.isArray(values) ? { ...pro[key], ...values } : values; change({ pro: { ...beat.pro, [key]: pro[key] } }); };
  const chips = (list, value, pick) => el('div.chips', {}, list.map(([id, name, hint]) => el('button', { ariaPressed: value === id, title: hint ?? null, onclick: () => { pick(id); redraw(); } }, name)));
  const percent = (value) => tx`%${Math.round(value * 100)}`;
  const plain = (value) => `${Math.round(value)}`;
  const slide = (name, key, field, range, say = percent) => slider(name, pro[key][field] ?? 0, range, say, (value) => put(key, { [field]: value }));
  const check = (name, value, set) => el('label.row', {}, el('input', { type: 'checkbox', checked: value, onchange() { set(this.checked); redraw(); } }), name);
  const color = (name, value, set) => el('div.row', {}, el('span.grow.dim', {}, name), INKS.slice(0, 7).map((ink) => { const button = el('button.swatch.mini', { ariaLabel: ink, ariaPressed: value === ink, onclick: () => { set(ink); redraw(); } }); button.style.background = ink; return button; }), el('input', { type: 'color', value: /^#/.test(value) ? value : '#ffffff', ariaLabel: name, oninput() { set(this.value); } }));
  const pick = (value, list, set) => el('select', { onchange() { set(this.value); } }, list.map(([id, name]) => el('option', { value: id, selected: id === value }, name)));
  const field = (name, input) => el('label.field', {}, name, input);
  const heading = (name) => el('h2', {}, name);

  const thumb = (clip, segment) => {
    const canvas = el('canvas', { width: 96, height: 54 });
    const image = clip.scene ? { scene: clip.scene, seed: 0, time: 1.7 } : clip.segments[segment].frames?.[0];
    const drawn = image && stageFor(216).draw(image, 192, 108, { look: beat.look, move: { x: 0, y: 0, zoom: 1, turn: 0, split: 0, slide: 0, flash: 0 }, flip: false, frame: 3 });
    if (drawn) canvas.getContext('2d').drawImage(drawn, 0, 0, 96, 54);
    return canvas;
  };
  const TABS = {
    goruntu: [tx('Görüntü'), () => {
      const all = [...packs.list, ...packs.READY];
      const out = new Set(pro.skip);
      const shown = clips().filter((clip) => clip.path || clip.scene);
      const chosen = all.filter((pack) => pro.packs.includes(pack.id)).flatMap((pack) => pack.clips);
      return [
        heading(tx('Paketler')), el('p.dim', {}, tx('Bir ya da birkaç paket seç; hiçbiri seçili değilse basit ayardaki görüntü kullanılır. Yeni paketleri Shorts’tan indirirsin.')),
        el('div.chips', {}, all.map((pack) => el('button', { ariaPressed: pro.packs.includes(pack.id), async onclick() { put('packs', pro.packs.includes(pack.id) ? pro.packs.filter((id) => id !== pack.id) : [...pro.packs, pack.id]); redraw(); } }, `${pack.name} (${packs.sizeOf(pack)})`))),
        el('div.row.wrap', {}, el('button', { onclick: async () => {
          const files = await attempt(() => call('media_pick'));
          if (files?.length) { change({ source: 'benim', media: [...beat.media, ...files], pro: { ...beat.pro, packs: [] } }); redraw(); }
        } }, tx('Kendi dosyalarını ekle')), beat.media.length > 0 && beat.source === 'benim' && el('button', { onclick: () => { change({ media: [], source: 'gece' }); redraw(); } }, tx`${beat.media.length} dosyayı çıkar`)),
        (chosen.length || shown.length) > 0 && heading(tx('Hangi görüntüler kullanılsın?')),
        chosen.length > 0 && el('p.dim', {}, tx('Tıkladığın görüntü videodan çıkar, tekrar tıklayınca geri gelir.')),
        chosen.length > 0 && el('div.thumbs.wide', {}, chosen.flatMap((clip) => clip.segments.map((_, i) => {
          const key = shotKey(clip, i);
          return el('button', { title: clip.name, ariaPressed: !out.has(key), onclick: () => { put('skip', out.has(key) ? pro.skip.filter((one) => one !== key) : [...pro.skip, key]); redraw(); } }, thumb(clip, i));
        }))),
        !chosen.length && shown.length > 0 && el('div.thumbs.wide', {}, shown.slice(0, 40).map((clip) => el('button', { title: clip.name, disabled: true }, thumb(clip, 0)))),
        heading(tx('YouTube videosunda kadraj')), chips(FRAMINGS, beat.framing, (framing) => change({ framing })),
        heading(tx('Kısa videoda kadraj')), chips(FRAMINGS, pro.shortFraming, (framing) => put('shortFraming', framing)),
        field(tx('Boş kalan yer'), pick(pro.back, BACKS, (back) => put('back', back))),
        slider(tx('Yakınlık'), pro.zoom, [0.5, 2.5, 0.05], percent, (zoom) => put('zoom', zoom)),
      ];
    }],
    kesim: [tx('Kesim'), () => [
      heading(tx('YouTube videosunun temposu')), chips(PACES, pro.pace, (pace) => put('pace', pace)),
      heading(tx('Kısa videonun temposu')), chips(PACES, pro.shortPace, (pace) => put('shortPace', pace)),
      heading(tx('Kurgu tarzı')), chips(EDITS, beat.edit, (edit) => change({ edit })),
      heading(tx('Kısa video')), field(tx('Süre'), pick(String(pro.short.seconds), ['15', '20', '30', '45', '60'].map((one) => [one, tx`${one} saniye`]), (value) => put('short', { seconds: Number(value) }))),
      check(tx('Bölümü Bounce seçsin (en vurucu yer)'), pro.short.start === null, (on) => put('short', { start: on ? null : 0 })),
      pro.short.start !== null && slider(tx('Başlangıç'), pro.short.start, [0, Math.max(1, simple.seconds - pro.short.seconds), 0.5], (value) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`, (start) => put('short', { start })),
      el('div.row.wrap', {}, el('button', { onclick: () => change({ seed: beat.seed + 1 }) }, tx('Başka dizilim dene')), el('button', { onclick: () => montage(false) }, tx('Montaja gönder')), el('button', { onclick: () => montage(true) }, tx('Kısasını montaja gönder'))),
      el('p.dim', {}, tx('Tek tek kesim oynamak için montaj masasına gönder: her kesim ayrı klip olur.')),
    ]],
    renk: [tx('Renk'), () => [
      heading(tx('Hazır görünüm')), chips(LOOKS, beat.look, (look) => change({ look })),
      heading(tx('İnce ayar')), ...[[tx('Işık'), 'exposure', -100], [tx('Kontrast'), 'contrast', -100], [tx('Doygunluk'), 'saturation', -100], [tx('Sıcaklık'), 'warmth', -100], [tx('Renk kayması'), 'hue', -180]].map(([name, key, low]) => slide(name, 'tune', key, [low, -low, 1], plain)),
      el('button', { onclick: () => { put('tune', { ...TUNE }); redraw(); } }, tx('Sıfırla')),
    ]],
    efekt: [tx('Efekt'), () => [
      heading(tx('Doku')), ...[[tx('Gren'), 'grain'], [tx('Işık taşması'), 'glow'], [tx('Yumuşatma'), 'soften'], [tx('Kenar karartma'), 'vignette'], [tx('Ekran çizgisi'), 'lines']].map(([name, key]) => slide(name, 'tune', key, [0, 100, 1], plain)),
      heading(tx('Vuruşla hareket')), ...[[tx('Yaklaşma'), 'pulse'], [tx('Titreme'), 'shake'], [tx('Renk ayrılması'), 'split'], [tx('Kesmede flaş'), 'flash']].map(([name, key]) => slide(name, 'fx', key, [0, 100, 1], plain)),
      el('button', { onclick: () => { put('tune', { grain: 0, glow: 0, soften: 0, vignette: 0, lines: 0 }); put('fx', { ...FX }); redraw(); } }, tx('Sıfırla')),
    ]],
    yazi: [tx('Yazı'), () => [
      heading(tx('Beat adı')), chips([['hep', tx('Hep görünsün')], ['bas', tx('Başta görünsün')], ['yok', tx('Görünmesin')]], pro.text.mode, (mode) => put('text', { mode })),
      pro.text.mode === 'bas' && slide(tx('Kaç saniye'), 'text', 'seconds', [2, 30, 1], (value) => tx`${value} sn`),
      field(tx('Yazı'), el('input', { value: pro.text.words, placeholder: beat.name, oninput() { put('text', { words: this.value }); } })),
      field(tx('Stil'), pick(beat.caption, CAPTIONS, (caption) => change({ caption }))),
      field(tx('Yazı tipi'), fontSelect(pro.text.font, (font) => put('text', { font }), { none: tx('Stilin kendi yazısı') })),
      chips(CASES, pro.text.caps, (caps) => put('text', { caps: pro.text.caps === caps ? '' : caps })),
      color(tx('Renk'), pro.text.color, (ink) => put('text', { color: ink })),
      slide(tx('Boy'), 'text', 'size', [0.3, 2.5, 0.05]), slide(tx('Yukarı aşağı'), 'text', 'height', [0.05, 0.95, 0.01]), slide(tx('Sağa sola'), 'text', 'side', [-0.4, 0.4, 0.01]),
      heading(tx('Alt bilgi satırı')), check(tx('Göster'), pro.info.on, (on) => put('info', { on })),
      pro.info.on && el('input', { value: pro.info.text, placeholder: profile.info, ariaLabel: tx('Alt bilgi satırı'), title: tx('Boş bırakırsan ayarlardaki şablon kullanılır. {bpm}, {key} gibi alanlar çalışır.'), oninput() { put('info', { text: this.value }); } }),
      heading(tx('Kısa videonun üst yazısı')), check(tx('Göster'), pro.hook.on, (on) => put('hook', { on })),
      pro.hook.on && el('input', { value: pro.hook.text, placeholder: '{type} type beat', ariaLabel: tx('Kısa videonun üst yazısı'), oninput() { put('hook', { text: this.value }); } }),
      pro.hook.on && slide(tx('Boy'), 'hook', 'size', [0.5, 2.5, 0.05]),
    ]],
    dalga: [tx('Dalga ve kapak'), () => [
      heading(tx('Ses dalgası')), chips(WAVES, pro.wave.kind, (kind) => put('wave', { kind })),
      pro.wave.kind && color(tx('Renk'), pro.wave.color, (ink) => put('wave', { color: ink })),
      pro.wave.kind && slide(tx('Yükseklik'), 'wave', 'size', [0.3, 3, 0.05]),
      pro.wave.kind && pro.wave.kind !== 'halka' && slide(tx('Genişlik'), 'wave', 'width', [0.2, 1, 0.01]),
      pro.wave.kind && pro.wave.kind !== 'halka' && slide(tx('Yukarı aşağı'), 'wave', 'y', [0.1, 0.98, 0.01]),
      pro.wave.kind && pro.wave.kind !== 'cizgi' && slide(tx('Çubuk sayısı'), 'wave', 'count', [16, 96, 4], plain),
      heading(tx('Ortada kapak')), el('div.row.wrap', {}, el('button', { onclick: async () => {
        const files = await attempt(() => call('media_pick'));
        const image = files?.find((file) => /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(file.name));
        if (files?.length && !image) return toast(tx('Kapak için bir görsel seç'));
        if (!image) return;
        // İlk kapakta beat adı kapağın üstüne binmesin.
        if (!pro.cover.path && pro.text.height === 0.5) put('text', { height: 0.8 });
        put('cover', { on: true, path: image.path });
        redraw();
      } }, pro.cover.path ? tx('Başka görsel') : tx('Kapak görseli seç')), pro.cover.path && check(tx('Göster'), pro.cover.on, (on) => put('cover', { on }))),
      ...(pro.cover.on && pro.cover.path ? [chips(SHAPES, pro.cover.shape, (shape) => put('cover', { shape })), check(tx('Dönsün'), pro.cover.spin, (spin) => put('cover', { spin })), check(tx('Basla nabız gibi atsın'), pro.cover.pulse, (pulse) => put('cover', { pulse })),
        slide(tx('Boy'), 'cover', 'size', [0.15, 0.9, 0.01]), slide(tx('Yukarı aşağı'), 'cover', 'y', [0.15, 0.85, 0.01])] : []),
      heading(tx('İlerleme çizgisi')), chips([['', tx('Yok')], ['alt', tx('Altta')], ['ust', tx('Üstte')]], pro.progress, (progress) => put('progress', progress)),
    ]],
    cikis: [tx('Ses ve çıkış'), () => [
      heading(tx('Yapımcı etiketi')), profile.tag ? check(tx('Bu beatte duyulsun'), pro.tag.on, (on) => put('tag', { on })) : el('p.dim', {}, tx('Etiket sesini Beat > Ayarlar’dan seçersin.')),
      profile.tag && pro.tag.on && field(tx('Kaç ölçüde bir'), pick(String(pro.tag.every), [['0', tx`Ayardaki gibi (${profile.tagEvery})`], ...['2', '4', '8', '16', '32', '64'].map((one) => [one, one])], (value) => put('tag', { every: Number(value) }))),
      profile.tag && pro.tag.on && slider(tx('Etiket sesi'), pro.tag.gain || profile.tagGain, [0.2, 1.5, 0.05], percent, (gain) => put('tag', { gain })),
      heading(tx('Geçiş')), slide(tx('Yumuşak giriş'), 'fade', 'in', [0, 5, 0.1], (value) => tx`${value.toLocaleString(locale)} sn`), slide(tx('Yumuşak bitiş'), 'fade', 'out', [0, 10, 0.1], (value) => tx`${value.toLocaleString(locale)} sn`),
      heading(tx('Video boyutu')), chips([['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']], pro.quality, (quality) => put('quality', quality)),
      pro.quality !== '1080' && el('p.dim', {}, tx('YouTube büyük videoyu daha az sıkıştırır, ama hazırlaması daha uzun sürer. Kısa video hep 1080×1920 çıkar.')),
      heading(tx('Bu stili sakla')), styles.length > 0 && el('div.chips', {}, styles.map((style) => el('button', { onclick: () => { change({ ...style.values }); redraw(); toast(tx`${style.name} uygulandı`); } }, style.name))),
      el('div.row.wrap', {}, el('button', { onclick: saveStyle }, tx('Stil olarak kaydet')), el('button', { onclick: applyAll }, tx('Bütün beatlere uygula'))),
    ]],
  };
  const body = () => TABS[tab][1]().flat().filter(Boolean);
  const inside = el('div.pro-body', {}, body());
  return el('div.pro', {}, el('div.chips', {}, Object.entries(TABS).map(([id, [name]]) => el('button', { ariaPressed: tab === id, onclick: () => { tab = id; redraw(); } }, name))), inside);
}
