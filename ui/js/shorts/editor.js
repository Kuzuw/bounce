/** Tek videonun editörü: solda görüntü, sağda yazı, altta zaman çizelgesi. */
import { tx } from '../words.js';
import { attempt, el, icon, iconButton, menu, time, toast } from '../dom.js';
import { isFull, modeSwitch } from '../mode.js';
import { openTap } from '../tap.js';
import { fontAdd, fontSelect, myFonts, removeFont } from '../typefaces.js';
import { CAPTIONS, CASES, INKS, REVEALS, onlySingle, revealOf, styleFont } from './captions.js';
import { makeLanes } from './lanes.js';
import { BACKS, EDITS, FRAMINGS, FX, LOOKS, TUNE, stageFor } from './look.js';
import { PACES, covers, cutTimes, random, recast } from './plan.js';
import { soundChips, soundSliders } from './sound.js';
import { LAYOUTS, hookText } from './viral.js';
import { WAVE, WAVES } from './visual.js';

const STILL = { x: 0, y: 0, zoom: 1, turn: 0, split: 0, slide: 0, flash: 0 };
const MOST_UNDO = 120;
/** Uygulamaların videonun üstüne koyduğu düğme ve yazıların yaklaşık yeri; 1080 x 1920 üzerinden. */
const APPS = {
  yok: [tx('Yok')],
  tiktok: ['TikTok', { top: 160, right: 150, bottom: 400, buttons: 5, from: 880 }],
  reels: ['Instagram', { top: 210, right: 140, bottom: 390, buttons: 5, from: 1010 }],
  shorts: ['YouTube', { top: 170, right: 160, bottom: 330, buttons: 5, from: 930 }],
};
const SHAPES = { genis: [28, 16], orta: [24, 16], dort: [22, 16.5], kare: [18, 18], dar: [30, 13.5], dikey: [12, 21] };
// Sekmeler ve kip, video değiştirince yerinde kalsın.
const open = { video: 'goruntu', text: 'soz', app: 'yok', focus: false };

/** Videonun havasını veren, kesimlerden bağımsız ayarlar. */
const STYLE = ['caption', 'look', 'framing', 'edit', 'back', 'zoom', 'tune', 'fx', 'font', 'color', 'caps', 'reveal', 'size', 'height', 'side', 'hook', 'layout', 'card', 'count', 'progress', 'wave'];
const KEYS = [[tx('Boşluk'), tx('Çal, durdur')], ['S', tx('İmlecin olduğu yerden kes')], ['T', tx('Sözleri boşlukla oturt')], ['Delete', tx('Seçili kesimi ya da kelimeyi sil')], [tx('Sol, sağ ok'), tx('Bir kare geri, ileri')], [tx('Shift + ok'), tx('Bir saniye geri, ileri')], ['Ctrl + Z, Ctrl + Y', tx('Geri al, yinele')], ['Ctrl + D', tx('Videoyu çoğalt')], ['Ctrl + tekerlek', tx('Zaman çizelgesine yakınlaş')], [tx('Alt basılı sürükle'), tx('Vuruşa yapışmadan taşı')], [tx('Çift tık'), tx('Kelimeyi yaz; kesim noktasını sil; sürgüyü sıfırla')]];

/**
 * host: { stage, get(), update(version), lines(), setLines(lines), scene(), analysis, part, pools(), poolOf(version), clips(),
 *         shot(), preview(version, width), playButton, now(), playing(), seek(t), nudge(clip, saniye), save(), duplicate(), close(), reopen(), all(values), drawFont(ad), lyrics(),
 *         mix(), setMix(values), slow (yavaş çalan kaynak), live(lines | null), adopt(lines), typed() }
 */
export function openEditor(host) {
  const length = host.part.end - host.part.start;
  const version = () => host.get();

  // --- Geri alma ---
  const past = [], future = [];
  let lastTag, lastAt = 0;
  const snapshot = () => ({ version: version(), lines: host.lines(), mix: host.mix() });
  function note(tag) {
    const at = performance.now();
    const same = tag !== undefined && tag === lastTag && (typeof tag === 'symbol' || at - lastAt < 900);
    if (!same) { past.push(snapshot()); if (past.length > MOST_UNDO) past.shift(); }
    future.length = 0;
    [lastTag, lastAt] = [tag, at];
  }
  function change(values, tag) {
    note(tag);
    host.update({ ...version(), ...values });
    drawTools();
  }
  function step(from, to) {
    const last = from.pop();
    if (!last) return;
    to.push(snapshot());
    lastTag = undefined;
    host.setLines(last.lines);
    host.update(last.version);
    host.setMix(last.mix);
    lanes.unpick();
    title.value = last.version.name ?? '';
    drawAll();
  }

  // --- Parçalar ---
  const stills = new Map();
  /** Bir kesimin küçük resmi, videonun görünümüyle boyanmış. */
  function still(cut, look = version().look, time = 0) {
    const key = `${cut.clip}:${cut.segment}:${look}:${time}`;
    if (!stills.has(key)) {
      const image = host.still(cut);
      const drawn = image && stageFor(216).draw(image, 128, 72, { look, move: STILL, flip: false, frame: 3 });
      if (!drawn) return null;
      const canvas = new OffscreenCanvas(128, 72);
      canvas.getContext('2d').drawImage(drawn, 0, 0);
      stills.set(key, canvas);
    }
    return stills.get(key);
  }
  const shots = () => { const seen = new Set(); return host.pools().flatMap((pool) => pool.clips.flatMap((clip) => clip.segments.map((_, segment) => ({ clip: clip.id, segment })))).filter(({ clip, segment }) => { const key = `${clip}:${segment}`; if (seen.has(key)) return false; seen.add(key); return true; }); };
  const own = () => host.poolOf(version()).clips.flatMap((clip) => clip.segments.map((_, segment) => ({ clip: clip.id, segment })));
  const clipOf = (id) => host.clips().find((clip) => clip.id === id);
  /** Aynı paketten, o anda kullanılabilen başka bir görüntü. */
  function another(cut, at = cut.at) {
    const cuts = version().cuts;
    const until = cuts.find((one) => one.at > at)?.at ?? length;
    const list = own().filter((shot) => shot.clip === cut.clip && shot.segment === cut.segment || covers(clipOf(shot.clip) ?? {}, at, until));
    const index = list.findIndex((shot) => shot.clip === cut.clip && shot.segment === cut.segment);
    return { ...list[(index + 1) % Math.max(1, list.length)], shift: 0 };
  }

  const lanes = makeLanes({
    length, part: host.part, full: isFull(), still, another, seek: host.seek,
    beats: () => host.scene().beats, hits: () => (host.scene().hits ?? []).filter((hit) => hit.force > 0.45).map((hit) => hit.at), buffer: () => host.scene().buffer, cuts: () => version().cuts, lines: host.lines,
    setCuts(cuts, tag) { change({ cuts }, tag); lanes.refresh(); },
    setLines(lines, tag) { note(tag); host.setLines(lines); lanes.refresh(); drawTools(); },
    pick(what) { if (what?.kind === 'cut') open.video = isFull() ? 'goruntu' : open.video; if (what?.kind === 'word') open.text = 'soz'; drawVideo(); drawText(); drawTools(); },
    zoomed(value) { zoom.value = Math.log2(value); },
  });

  // --- Denetimler ---
  const pressed = (list, value, onpick, extra = '') => el(`div.chips${extra}`, {}, list.map(([id, name, hint]) => el('button', { ariaPressed: value === id, title: hint ?? null, onclick: () => onpick(id) }, name)));
  /** `path`: ['size'] ya da ['tune', 'exposure'] */
  function slider(name, path, min, max, grain, { base = 0, show = Math.round } = {}) {
    const read = () => path.reduce((value, key) => value?.[key], version()) ?? base;
    const out = el('output', {}, show(read()));
    const input = el('input', { type: 'range', min, max, step: grain, value: read(), oninput() {
      const value = Number(this.value);
      out.textContent = show(value);
      const [key, inside] = path;
      change({ [key]: inside ? { ...version()[key], [inside]: value } : value }, path.join('.'));
    } });
    // Çift tıklayınca ilk hâline döner.
    input.ondblclick = () => { input.value = base; input.oninput(); };
    return el('label.slider', {}, name, input, out);
  }
  const percent = (value) => Math.round(value * 100);
  const section = (name, ...children) => [el('h2', {}, name), ...children];
  const swatches = (value, list, onpick) => el('div.row.wrap.swatches', {},
    list.map(([id, name]) => { const button = el(`button.swatch${id === 'ters' ? '.inverse' : ''}`, { title: name, ariaLabel: name, ariaPressed: value === id, onclick: () => onpick(id) }, id ? '' : tx('Oto')); if (/^#/.test(id)) button.style.background = id; return button; }),
    el('input', { type: 'color', title: tx('Kendi rengin'), ariaLabel: tx('Kendi rengin'), value: /^#/.test(value) ? value : '#ffffff', oninput() { onpick(this.value, 'renk'); } }));
  const NAMES = [tx('Beyaz'), tx('Siyah'), tx('Sarı'), tx('Turuncu'), tx('Kırmızı'), tx('Pembe'), tx('Yeşil'), tx('Mavi'), tx('Mor')];
  const colors = INKS.map((color, i) => [color, NAMES[i]]);
  const tabbed = (key, tabs) => el('div.row.panel-tabs', { role: 'tablist' }, Object.entries(tabs).map(([id, [name]]) => el('button.quiet', { role: 'tab', ariaSelected: open[key] === id, ariaPressed: open[key] === id, onclick: () => { open[key] = id; key === 'video' ? drawVideo() : drawText(); } }, name)));

  // --- Görüntü tarafı ---
  function replaceCut(index, shot) {
    const { cuts } = version();
    const clip = clipOf(shot.clip);
    if (clip && !covers(clip, cuts[index].at, cuts[index + 1]?.at ?? length)) return toast(tx('Bu çekim şarkının o anını kapsamıyor'));
    change({ cuts: cuts.map((cut, i) => (i === index ? { ...cut, ...shot, shift: 0, flip: cut.flip && !clip?.span } : cut)) });
    lanes.refresh();
    if (isFull() && open.video === 'goruntu') drawVideo();
  }
  /** Küçük resmin üstünde durunca oynar; tıklayınca seçili kesime girer, şeride sürüklenir. */
  function shotButton(shot) {
    const canvas = el('canvas', { width: 128, height: 72 });
    const paint = (time) => { const image = time ? host.shot()({ ...shot, at: 0 }, time, time) : null; const drawn = image ? stageFor(216).draw(image, 128, 72, { look: version().look, move: STILL, flip: false, frame: 3 }) : still(shot); if (drawn) canvas.getContext('2d').drawImage(drawn, 0, 0); };
    paint(0);
    let timer;
    const clip = clipOf(shot.clip);
    const button = el('button', { title: tx`${clip?.name ?? ''}. Tıkla: seçili kesime koy. Sürükle: istediğin kesime.`, ariaLabel: clip?.name ?? tx('Görüntü') }, canvas, clip?.span && el('span.tag', {}, tx('şarkıyla')));
    button.onpointerenter = () => { const began = performance.now(); clearInterval(timer); timer = setInterval(() => (button.isConnected ? paint((performance.now() - began) / 1000) : clearInterval(timer)), 90); };
    button.onpointerleave = () => { clearInterval(timer); paint(0); };
    button.onpointerdown = (event) => {
      if (event.button) return;
      button.setPointerCapture(event.pointerId);
      let ghost = null;
      button.onpointermove = ({ clientX, clientY }) => {
        if (!ghost && Math.hypot(clientX - event.clientX, clientY - event.clientY) < 5) return;
        if (!ghost) { ghost = el('canvas.ghost', { width: 128, height: 72 }); ghost.getContext('2d').drawImage(canvas, 0, 0); document.body.append(ghost); }
        ghost.style.transform = `translate(${clientX - 50}px, ${clientY - 28}px)`;
        lanes.mark(lanes.cutUnder(clientX, clientY));
      };
      button.onpointerup = button.onpointercancel = ({ type, clientX, clientY }) => {
        button.onpointermove = button.onpointerup = button.onpointercancel = null;
        const under = lanes.cutUnder(clientX, clientY);
        ghost?.remove();
        lanes.mark(-1);
        if (type === 'pointercancel') return;
        if (ghost) { if (under >= 0) replaceCut(under, shot); return; }
        const { cuts } = version();
        replaceCut(lanes.picked?.kind === 'cut' ? lanes.picked.index : cuts.findLastIndex((cut) => cut.at <= host.now() + 1e-6), shot);
      };
    };
    // Klavyeyle de seçilebilsin.
    button.onclick = (event) => { if (!event.detail) replaceCut(lanes.picked?.kind === 'cut' ? lanes.picked.index : 0, shot); };
    return button;
  }
  function reshuffle(times = version().cuts.map((cut) => cut.at), values = {}, pool = host.poolOf({ ...version(), ...values })) {
    const rand = random(Math.floor(Math.random() * 2 ** 31));
    lanes.unpick();
    change({ ...values, cuts: recast(times, host, pool.clips, rand) });
    drawVideo();
    lanes.refresh();
  }
  const pace = () => pressed(PACES, version().pace, (id) => reshuffle(cutTimes(id, { analysis: host.analysis, part: host.part, hits: host.scene().hits, gap: host.gap?.() }, random(Math.floor(Math.random() * 2 ** 31))), { pace: id }));
  const packs = () => el('div.chips', {}, host.pools().map((pool) => el('button', { ariaPressed: host.poolOf(version()) === pool, onclick: () => reshuffle(undefined, { pool: pool.id }, pool) }, pool.name)));
  const set = (key, draw = drawVideo) => (value, tag) => { change({ [key]: value }, tag); if (tag === undefined) draw(); lanes.refresh(); };
  const framings = () => el('div.chips.shapes', {}, FRAMINGS.map(([id, name]) => {
    const shape = el('i');
    [shape.style.width, shape.style.height] = SHAPES[id].map((size) => `${size}px`);
    return el('button', { ariaPressed: version().framing === id, onclick: () => set('framing')(id) }, shape, name);
  }));
  const looks = () => {
    const cut = version().cuts[Math.max(0, version().cuts.findLastIndex((one) => one.at <= host.now() + 1e-6))];
    return el('div.looks', {}, LOOKS.map(([id, name, hint]) => {
      const canvas = el('canvas', { width: 128, height: 72 });
      const image = cut && still(cut, id);
      if (image) canvas.getContext('2d').drawImage(image, 0, 0);
      return el('button', { ariaPressed: version().look === id, title: hint, onclick: () => set('look')(id) }, canvas, el('span', {}, name));
    }));
  };
  const reset = (key) => el('button', { onclick: () => { change({ [key]: {} }); drawVideo(); } }, tx('Sıfırla'));

  const VIDEO = {
    goruntu: [tx('Görüntü'), () => {
      const { cuts } = version();
      const index = lanes.picked?.kind === 'cut' ? lanes.picked.index : -1;
      const cut = cuts[index];
      const clip = cut && clipOf(cut.clip);
      return [
        cut && el('div.card', {},
          el('div.row', {}, el('h2.grow', {}, tx`${index + 1}. kesim`), el('span.dim', {}, tx`${((cuts[index + 1]?.at ?? length) - cut.at).toFixed(2)} sn`)),
          el('div.row.wrap', {},
            el('button', { onclick: () => replaceCut(index, another(cut)), disabled: own().length < 2 }, tx('Başka görüntü')),
            el('button', { ariaPressed: Boolean(cut.flip), onclick: () => { change({ cuts: cuts.map((one, i) => (i === index ? { ...one, flip: !one.flip } : one)) }); drawVideo(); } }, tx('Aynala'))),
          clip && !clip.still && !clip.span && slideShot(index, clip.scene ? 20 : 3),
          clip?.span && lipShift(clip)),
        ...section(tx('Klipler'), el('p.dim.small', {}, cut ? tx('Tıkladığın görüntü seçili kesime girer.') : tx('Tıkla: imlecin olduğu kesime girer. Şeride de sürükleyebilirsin.')),
          el('div.shots', {}, shots().map(shotButton))),
        ...section(tx('Paket'), packs()),
        ...section(tx('Kesim hızı'), pace()),
      ];
    }],
    kadraj: [tx('Kadraj'), () => [
      ...section(tx('Oran'), framings()),
      ...section(tx('Ekranı böl'), pressed(LAYOUTS, version().layout ?? '', set('layout'))),
      ...section(tx('Boş kalan yer'), pressed(BACKS, version().back ?? 'siyah', set('back'))),
      ...section(tx('Yakınlık'), slider(tx('Boy'), ['zoom'], 0.5, 2.5, 0.05, { base: 1, show: percent })),
    ]],
    renk: [tx('Renk'), () => [
      ...section(tx('Hazır görünüm'), looks()),
      ...section(tx('Kendi ayarın'), slider(tx('Işık'), ['tune', 'exposure'], -100, 100, 1), slider(tx('Kontrast'), ['tune', 'contrast'], -100, 100, 1), slider(tx('Doygunluk'), ['tune', 'saturation'], -100, 100, 1), slider(tx('Sıcaklık'), ['tune', 'warmth'], -100, 100, 1), slider(tx('Renk tonu'), ['tune', 'hue'], -100, 100, 1), reset('tune')),
    ]],
    efekt: [tx('Efekt'), () => [
      ...section(tx('Kurgu tarzı'), pressed(EDITS, version().edit, set('edit'))),
      ...section(tx('Doku'), slider(tx('Gren'), ['tune', 'grain'], 0, 100, 1), slider(tx('Işık taşması'), ['tune', 'glow'], 0, 100, 1), slider(tx('Yumuşatma'), ['tune', 'soften'], 0, 100, 1), slider(tx('Kenar karartma'), ['tune', 'vignette'], 0, 100, 1), slider(tx('Ekran çizgisi'), ['tune', 'lines'], 0, 100, 1), reset('tune')),
      ...section(tx('Vuruşla hareket'), slider(tx('Yaklaşma'), ['fx', 'pulse'], 0, 100, 1), slider(tx('Titreme'), ['fx', 'shake'], 0, 100, 1), slider(tx('Renk ayrılması'), ['fx', 'split'], 0, 100, 1), slider(tx('Kesmede flaş'), ['fx', 'flash'], 0, 100, 1), reset('fx')),
    ]],
  };
  VIDEO.ekler = [tx('Ekler'), () => {
    const card = version().card ?? {}, wave = { ...WAVE, ...version().wave };
    const tick = (on, name, onchange, title = '') => el('label.row', { title }, el('input', { type: 'checkbox', checked: on, onchange() { onchange(this.checked); } }), name);
    const put = (values, tag) => { change({ card: { ...version().card, ...values } }, tag); if (tag === undefined) drawVideo(); };
    return [
      ...section(tx('Müzik kartı'), tick(Boolean(card.on), tx('Kapak, ad ve ilerleme çizgisi göster'), (on) => put({ on })),
        card.on && el('input', { value: card.title ?? '', placeholder: host.scene().song?.title ?? tx('Şarkının adı'), ariaLabel: tx('Karttaki şarkı adı'), maxLength: 60, oninput() { put({ title: this.value }, tx('kart adı')); } }),
        card.on && el('input', { value: card.artist ?? '', placeholder: host.scene().song?.artist || tx('Sanatçı'), ariaLabel: tx('Karttaki sanatçı'), maxLength: 60, oninput() { put({ artist: this.value }, tx('kart sanatçı')); } }),
        card.on && slider(tx('Boy'), ['card', 'size'], 0.6, 1.2, 0.02, { base: 1, show: percent }), card.on && slider(tx('Yukarı aşağı'), ['card', 'y'], 0.08, 0.92, 0.01, { base: 0.76, show: percent }),
        card.on && swatches(card.color ?? '#ffffff', colors, (color, tag) => put({ color }, tag))),
      ...section(tx('Drop’a geri sayım'), tick(Boolean(version().count), host.scene().drop ? tx`${host.scene().drop.toFixed(1)}. saniyeye kadar say, sonra patlat` : tx('Bu bölümde belirgin bir drop bulamadım'), (on) => { change({ count: on }); drawVideo(); }),
        version().count && el('input', { value: version().countText ?? '', placeholder: 'drop’a', ariaLabel: tx('Sayacın üstündeki yazı'), maxLength: 24, oninput() { change({ countText: this.value || undefined }, tx('sayaç')); } })),
      ...section(tx('İlerleme çizgisi'), pressed([['', tx('Yok')], ['ust', tx('Üstte')], ['alt', tx('Altta')]], version().progress ?? '', set('progress'))),
      ...section(tx('Ses dalgası'), pressed(WAVES, wave.kind, (kind) => { change({ wave: { ...wave, kind } }); drawVideo(); }),
        wave.kind && slider(tx('Boy'), ['wave', 'size'], 0.3, 2.5, 0.05, { base: 1, show: percent }), wave.kind && slider(tx('Yukarı aşağı'), ['wave', 'y'], 0.05, 0.98, 0.01, { base: 0.82, show: percent }),
        wave.kind && swatches(wave.color, colors, (color, tag) => { change({ wave: { ...wave, color } }, tag); if (tag === undefined) drawVideo(); })),
    ];
  }];
  /** Ses bütün videoların ortağıdır, ama burada da değişir ve geri alınır. */
  const sound = { ...host, length: () => length, setMix(values, tag) { note(tag); host.setMix(values); drawTools(); } };
  const shared = () => el('p.dim.small', {}, tx('Ses ayarı bu çalışmadaki bütün videolarda aynıdır.'));
  VIDEO.ses = [tx('Ses'), () => {
    const chips = soundChips(sound, drawVideo);
    return [...section(tx('Hazır ses'), chips), ...section(tx('Kendi ayarın'), ...soundSliders(sound, drawVideo, chips)), shared()];
  }];
  function slideShot(index, most) {
    const out = el('output', {}, (version().cuts[index].shift ?? 0).toFixed(1));
    return el('label.slider', {}, tx('Klibin neresi'), el('input', { type: 'range', min: 0, max: most, step: 0.1, value: version().cuts[index].shift ?? 0, oninput() {
      out.textContent = Number(this.value).toFixed(1);
      change({ cuts: version().cuts.map((cut, i) => (i === index ? { ...cut, shift: Number(this.value) } : cut)) }, `shift${index}`);
    } }), out);
  }

  /** Bluetooth kulaklık gibi gecikmelerde dudaklar sözden kayarsa elle düzeltilir. */
  function lipShift(clip) {
    const show = (value) => `${value > 0 ? '+' : ''}${Math.round(value * 1000)} ms`;
    const out = el('output', {}, show(host.nudge(clip)));
    return el('label.slider', { title: tx('Dudaklar geç kalıyorsa sola, erken geliyorsa sağa') }, tx('Dudak kayması'), el('input', { type: 'range', min: -0.4, max: 0.4, step: 0.01, value: host.nudge(clip), oninput() { out.textContent = show(Number(this.value)); host.nudge(clip, Number(this.value)); } }), out);
  }

  // --- Yazı tarafı ---
  const captions = () => el('div.styles', {}, CAPTIONS.map(([id, name, hint]) => {
    const button = el('button', { ariaPressed: version().caption === id, title: hint, onclick: () => set('caption', drawText)(id) }, name);
    if (styleFont(id)) button.style.fontFamily = `"${styleFont(id)}"`;
    return button;
  }));
  const fontField = (value, onpick) => fontSelect(value ?? '', onpick, { none: tx('Stilin kendi yazısı') });
  const caps = (value, onpick) => pressed(CASES, value ?? '', (id) => onpick(value === id ? '' : id));
  const fonts = () => [
    fontField(version().font, set('font', drawText)),
    el('div.row.wrap', {},
      fontAdd(set('font', drawText)),
      el('button', { onclick: () => host.drawFont(version().font) }, tx('Kendin çiz')),
      myFonts().includes(version().font) && el('button', { onclick: () => attempt(async () => { await removeFont(version().font); set('font', drawText)(''); }) }, tx('Bu yazıyı kaldır'))),
  ];
  function wordCard() {
    if (lanes.picked?.kind !== 'word') return null;
    const { l, w } = lanes.picked;
    const lines = host.lines();
    const word = lines[l]?.[w];
    if (!word) return null;
    const put = (next, tag) => { note(tag); host.setLines(next); lanes.refresh(); drawTools(); };
    return el('div.card', {},
      el('div.row', {}, el('h2.grow', {}, tx('Seçili kelime')), el('span.dim', {}, `${time(word.start, 2)}`)),
      el('input', { value: word.text, ariaLabel: tx('Kelime'), oninput() { if (this.value.trim()) put(lines.map((line, i) => (i === l ? line.map((one, k) => (k === w ? { ...one, text: this.value.trim() } : one)) : line)), tx`yazı${l}.${w}`); } }),
      el('div.row.wrap', {},
        w > 0 ? el('button', { onclick: () => { put(lines.flatMap((line, i) => (i === l ? [line.slice(0, w), line.slice(w)] : [line]))); lanes.unpick(); drawText(); } }, tx('Satırı buradan böl'))
          : l > 0 && el('button', { onclick: () => { put([...lines.slice(0, l - 1), [...lines[l - 1], ...lines[l]], ...lines.slice(l + 1)]); lanes.unpick(); drawText(); } }, tx('Önceki satıra ekle')),
        el('button', { onclick: lanes.removePicked }, tx('Sil'))));
  }
  const words = () => el('div.row.wrap', {},
    el('button', { onclick: () => { if (!lanes.addWord('kelime')) return toast(tx('Burada yer yok, imleci boş bir yere getir')); const { l, w } = lanes.picked; lanes.rewrite(l, w); } }, tx('Kelime ekle')),
    el('button', { onclick: host.lyrics }, host.scene().sung ? tx('Bütün sözler') : tx('Sözleri şarkıdan çıkar')));

  // --- Boşlukla oturtma: video yavaş akar, her sözde boşluğa basılır ---
  let tap = null;
  function openTapping() {
    if (tap) return;
    if (!host.scene().buffer) return toast(tx('Şarkı daha açılmadı, birazdan dene'));
    lanes.unpick();
    const { sung } = host.scene();
    // Vuruşlara dağıtılmış deneme yazısının zamanları söz sayılmaz.
    const before = sung || version().lines ? host.lines() : [];
    const text = before.length ? before.map((line) => line.map((word) => word.text).join(' ')).join('\n') : host.typed();
    const leave = () => { tap?.close(); tap = null; studio.classList.remove('tapping'); lower.replaceChildren(...table); drawAll(); };
    tap = openTap({
      player: host.slow, before, text, live: host.live, snap: host.snap, close: leave,
      done(lines) {
        if (!sung) { tap.close(); tap = null; host.adopt(lines); return toast(tx('Sözler oturdu, bu şarkının bütün videolarında geçerli')); }
        note();
        host.setLines(lines);
        leave();
        toast(tx('Sözler oturdu, bu şarkının bütün videolarında geçerli'), { action: tx('Geri al'), run: () => step(past, future) });
      },
    });
    studio.classList.add('tapping');
    lower.replaceChildren(tap.element);
  }
  const TEXT = {
    soz: [tx('Söz'), () => [
      wordCard(),
      ...section(tx('Nasıl çıksın'), el('div.chips', {}, REVEALS.map(([id, name, hint]) => el('button', { title: hint, ariaPressed: revealOf(version()) === id, disabled: onlySingle(version().caption) && id !== 'tek', onclick: () => set('reveal', drawText)(id) }, name)))),
      ...section(tx('Stil'), captions()),
      ...section(tx('Renk'), swatches(version().color, [['', tx('Stilin rengi')], ['ters', tx('Görüntüyü ters çevirir')], ...colors], set('color', drawText))),
      ...section(tx('Harfler'), caps(version().caps, set('caps', drawText)), ...fonts()),
      ...section(tx('Yer ve boy'), slider(tx('Boy'), ['size'], 0.4, 2, 0.05, { base: 1, show: percent }), slider(tx('Yukarı aşağı'), ['height'], 0.05, 0.95, 0.01, { base: 0.5, show: percent }), slider(tx('Sağa sola'), ['side'], -0.4, 0.4, 0.01, { show: percent })),
      ...section(tx('Kelimeler'), el('p.dim.small', {}, tx('Aşağıdaki şeritte kelimeyi sürükle, kenarından uzat, çift tıklayıp yaz.')), words()),
    ]],
    ust: [tx('Üst yazı'), () => {
      const hook = version().hook ?? {};
      const put = (values, tag) => { change({ hook: { ...version().hook, ...values } }, tag); if (tag === undefined) drawText(); };
      return [
        el('p.dim.small', {}, tx('Video boyunca duran cümle. İnsanı ilk saniyede durduran şey çoğu zaman budur.')),
        el('textarea', { rows: 3, value: hook.text ?? host.scene().label ?? '', placeholder: tx('mesela: şarkıyı duyan ilk 100 kişidensin'), ariaLabel: tx('Üst yazı'), oninput() { put({ text: this.value }, tx('üst yazı')); } }),
        el('button', { onclick: () => put({ text: hookText(Math.random, host.scene().song?.title) }) }, tx('Bana bir cümle bul')),
        ...section(tx('Renk'), swatches(hook.color ?? '#ffffff', colors, (color, tag) => put({ color }, tag))),
        ...section(tx('Harfler'), caps(hook.caps, (id) => put({ caps: id })), fontField(hook.font, (font) => put({ font }))),
        ...section(tx('Yer ve boy'), slider(tx('Boy'), ['hook', 'size'], 0.5, 2.5, 0.05, { base: 1, show: percent }), slider(tx('Yukarı aşağı'), ['hook', 'y'], 0.05, 0.95, 0.01, { base: 0.2, show: percent }),
          el('button', { onclick: () => { const { y, ...rest } = version().hook ?? {}; change({ hook: rest }); drawText(); } }, tx('Yerini Bounce seçsin'))),
      ];
    }],
  };
  /** Basit kip: yalnızca videonun havasını değiştiren seçimler. */
  const SIMPLE = {
    video: () => [...section(tx('Görünüm'), looks()), ...section(tx('Kadraj'), framings()), ...section(tx('Ekranı böl'), pressed(LAYOUTS, version().layout ?? '', set('layout'))), ...section(tx('Kurgu tarzı'), pressed(EDITS, version().edit, set('edit'))), ...section(tx('Görüntüler'), packs()), ...section(tx('Kesim hızı'), pace()), ...section(tx('Ses'), soundChips(sound, drawVideo), shared())],
    text: () => [wordCard(), ...section(tx('Söz stili'), captions()), ...section(tx('Renk'), swatches(version().color, [['', tx('Stilin rengi')], ['ters', tx('Görüntüyü ters çevirir')], ...colors], set('color', drawText))),
      ...section(tx('Üst yazı'), el('textarea', { rows: 2, value: version().hook?.text ?? host.scene().label ?? '', ariaLabel: tx('Üst yazı'), oninput() { change({ hook: { ...version().hook, text: this.value } }, tx('üst yazı')); } })), ...section(tx('Kelimeler'), words())],
  };

  const left = el('div.studio-panel'), right = el('div.studio-panel');
  function fill(panel, tabs, children) {
    const top = panel.lastChild?.scrollTop ?? 0;
    const same = panel.dataset.tab === tabs?.dataset?.tab;
    panel.replaceChildren(...[tabs, el('div.panel-body', {}, children.filter(Boolean))].filter(Boolean));
    if (same) panel.lastChild.scrollTop = top;
  }
  const typing = (panel) => panel.contains(document.activeElement) && document.activeElement.matches('input:not([type=range],[type=color]), textarea');
  function drawVideo() { fill(left, isFull() && tabbed('video', VIDEO), isFull() ? VIDEO[open.video][1]() : SIMPLE.video()); }
  function drawText() { if (typing(right)) return; fill(right, isFull() && tabbed('text', TEXT), isFull() ? TEXT[open.text][1]() : SIMPLE.text()); }

  // --- Orta ve üst ---
  const canvas = host.preview(version(), 540);
  const cover = el('div.app-cover');
  const phone = el('div.phone', {}, canvas, cover);
  function drawCover() {
    const shape = APPS[open.app][1];
    cover.replaceChildren();
    cover.hidden = !shape;
    if (!shape) return;
    const put = (left, top, width, height, round) => { const box = el('i'); Object.assign(box.style, { left: `${left / 10.8}%`, top: `${top / 19.2}%`, width: `${width / 10.8}%`, height: `${height / 19.2}%`, borderRadius: round ? '50%' : '4px' }); cover.append(box); };
    const zone = (left, top, width, height) => { const box = el('b'); Object.assign(box.style, { left: `${left / 10.8}%`, top: `${top / 19.2}%`, width: `${width / 10.8}%`, height: `${height / 19.2}%` }); cover.append(box); };
    zone(0, 0, 1080, shape.top);
    zone(0, 1920 - shape.bottom, 1080, shape.bottom);
    zone(1080 - shape.right, shape.from - 40, shape.right, 1920 - shape.bottom - shape.from + 40);
    put(390, shape.top - 70, 300, 26);
    for (let i = 0; i < shape.buttons; i++) put(1080 - shape.right + 34, shape.from + i * 128, 78, 78, true);
    put(40, 1960 - shape.bottom, 330, 34);
    put(40, 2020 - shape.bottom, 640, 28);
    put(40, 2070 - shape.bottom, 520, 28);
  }
  const title = el('input.title', { value: version().name ?? '', placeholder: tx('Videonun adı'), ariaLabel: tx('Videonun adı'), maxLength: 80, oninput() { change({ name: this.value }, 'ad'); } });
  const undo = iconButton('undo', tx('Geri al (Ctrl+Z)'), () => step(past, future)), redo = iconButton('redo', tx('Yinele (Ctrl+Y)'), () => step(future, past));
  const trash = iconButton('trash', tx('Seçileni sil (Delete)'), () => lanes.removePicked());
  const clock = el('span.clock');
  const zoom = el('input', { type: 'range', min: 0, max: 3, step: 0.1, value: 0, ariaLabel: tx('Zaman çizelgesi yakınlığı'), oninput() { lanes.setZoom(2 ** Number(this.value)); } });
  function drawTools() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
    trash.disabled = !(lanes.picked?.kind === 'word' || lanes.picked?.index > 0);
  }
  const mode = modeSwitch(host.reopen);
  const apps = el('select', { ariaLabel: tx('Uygulama görünümü'), title: tx('O uygulamanın düğmeleri videonun neresini kapatıyor? Kaydedilen dosyaya girmez.'), onchange() { open.app = this.value; drawCover(); } }, Object.entries(APPS).map(([id, [name]]) => el('option', { value: id, selected: id === open.app }, id === 'yok' ? tx('Uygulama görünümü yok') : tx`${name} üstünde`)));

  function showHelp() {
    const box = el('dialog.pick', { onclose: () => box.remove(), onclick(event) { if (event.target === box) box.close(); } },
      el('h2', {}, tx('Kısayollar')), el('dl.pairs', {}, KEYS.flatMap(([key, what]) => [el('dt', {}, key), el('dd', {}, what)])), el('div.row', {}, el('span.grow'), el('button.main', { onclick: () => box.close() }, tx('Tamam'))));
    document.body.append(box);
    box.showModal();
  }
  function shareStyle() {
    const own = version();
    host.all(Object.fromEntries(STYLE.map((key) => [key, structuredClone(own[key])])));
  }
  // Her videoda bir kez gereken işler; üst satırda yalnız kaydetmek durur.
  const more = [
    [tx('Görünümü hepsine ver'), shareStyle, null, tx('Yazı, renk, kadraj ve efektler bütün videolara geçer; kesimler ve görüntüler aynı kalır')],
    [tx('Çoğalt'), host.duplicate, null, tx('Aynısından bir tane daha (Ctrl+D)')],
    [tx('Montaja gönder'), host.montage, null, tx('Kesimler, şarkı ve sözler ayrı ayrı montaj masasına dizilir')],
  ];
  const table = [
    el('div.row', {}, host.playButton, clock, el('button', { onclick: openTapping, title: tx('Sözler uymuyorsa: video ağır akarken her yeni sözde boşluğa bas (T)') }, tx('Sözleri boşlukla oturt')), el('span.grow'), undo, redo, el('span.gap'),
      iconButton('split', tx('İmlecin olduğu yerden kes (S)'), () => lanes.splitAt(host.now())), trash, iconButton('dice', tx('Görüntüleri karıştır'), () => reshuffle()),
      isFull() && el('label.row', { title: tx('Sürüklerken vuruşlara oturur; Alt basılıyken oturmaz') }, el('input', { type: 'checkbox', checked: true, onchange() { lanes.snap = this.checked; } }), tx('Vuruşa yapış')), isFull() && zoom),
    lanes.element,
  ];
  const lower = el('div.studio-lanes', {}, table);
  const studio = el(`div.studio${open.focus ? '.focus' : ''}`, {},
    el('div.row.studio-top', {}, el('button', { onclick: host.close }, tx('Bütün videolar')), title, el('span.grow'),
      iconButton('help', tx('Kısayollar'), showHelp), iconButton('panels', tx('Panelleri gizle ya da göster'), () => { open.focus = studio.classList.toggle('focus'); }), mode,
      el('button.opens', { onclick() { menu(this, more); } }, tx('Diğer işlemler'), icon('down')), el('button.main', { onclick: host.save }, tx('Videoyu kaydet'))),
    left,
    el('div.studio-middle', {}, phone, el('div.row', {}, apps, iconButton('full', tx('Tam ekran'), () => attempt(() => (document.fullscreenElement ? document.exitFullscreen() : phone.requestFullscreen()))))),
    right,
    lower);
  host.stage.replaceChildren(studio);

  function drawAll() { drawVideo(); drawText(); drawTools(); lanes.refresh(); draw(host.now()); }
  function draw(t) {
    clock.textContent = `${time(t, 2)} / ${time(length, 2)}`;
    lanes.draw(t, host.playing());
  }
  const keys = (event) => {
    if (tap) return;
    const field = event.target.closest?.('input:not([type=checkbox],[type=range],[type=color]), textarea, select, [contenteditable]');
    const key = event.key.toLowerCase();
    if (event.ctrlKey && !field && ['z', 'y', 'd'].includes(key)) {
      event.preventDefault();
      if (key === 'd') return host.duplicate();
      return key === 'y' || event.shiftKey ? step(future, past) : step(past, future);
    }
    if (field || event.ctrlKey || event.altKey) return;
    if (key === 's') lanes.splitAt(host.now());
    else if (key === 't') openTapping();
    else if (key === 'delete' || key === 'backspace') lanes.removePicked();
    else if (key === 'arrowleft' || key === 'arrowright') host.seek(Math.min(length, Math.max(0, host.now() + (key === 'arrowleft' ? -1 : 1) * (event.shiftKey ? 1 : 1 / 30))));
    else return;
    event.preventDefault();
  };
  document.addEventListener('keydown', keys);
  drawCover();
  drawAll();
  return {
    draw, drawAll,
    close() { tap?.close(); document.removeEventListener('keydown', keys); lanes.close(); if (document.fullscreenElement) document.exitFullscreen(); },
  };
}
