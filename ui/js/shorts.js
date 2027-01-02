import { tx, locale } from './words.js';
import { context, heard, load, release, takeOver } from './audio.js';
import { call, listen, writeFile } from './backend.js';
import { accent, attempt, baseName, clearToast, drawOverview, el, icon, iconButton, time, toast } from './dom.js';
import { begin } from './jobs.js';
import * as library from './library.js';
import * as lyrics from './lyrics.js';
import * as montage from './montage.js';
import * as player from './player.js';
import { TOPICS, search } from './shorts/archive.js';
import { openCamera } from './shorts/camera.js';
import { CAPTIONS, fontsReady } from './shorts/captions.js';
import { openEditor } from './shorts/editor.js';
import { openFontMaker } from './shorts/fontmaker.js';
import { sign } from './shorts/eye.js';
import { filmOf, makeTheatre } from './shorts/footage.js';
import { hitsIn, pulsesOf } from './shorts/hits.js';
import * as reel from './shorts/reel.js';
import { EDITS, FRAMINGS, LOOKS, stageFor } from './shorts/look.js';
import { PLAIN, isPlain, mixdown } from './shorts/mix.js';
import * as packs from './shorts/packs.js';
import { PACES, beatsOf, makeBatch, placeText, planCuts, random, startOn, variety } from './shorts/plan.js';
import { drawFrame, exportVersion } from './shorts/render.js';
import * as ranges from './shorts/range.js';
import { soundChips, soundSliders } from './shorts/sound.js';
import * as store from './shorts/store.js';
import { RECIPES, dropOf, hookText } from './shorts/viral.js';
import { openWall } from './shorts/wall.js';
import { playSlow } from './stretch.js';
import { loadFonts } from './typefaces.js';

const GROUPS = [
  ['captions', tx('Söz stili'), CAPTIONS], ['looks', tx('Görünüm'), LOOKS], ['framings', tx('Kadraj'), FRAMINGS], ['edits', tx('Kurgu'), EDITS], ['paces', tx('Kesim hızı'), PACES],
];
const DEFAULTS = {
  captions: ['karaoke', 'kutu', 'zipla', 'damga', 'uzun', 'satir', 'yayik'], looks: ['dv', 'gumus', 'termal', 'soguk', 'film', 'vurucu'],
  framings: ['genis', 'orta', 'dikey', 'kare'], edits: ['sert', 'vurus', 'punch', 'gecis', 'hiz', 'savur'], paces: ['karisik'], count: 8, seconds: 15, text: '',
  recipes: ['serbest'], hooks: false, loop: true, gap: 0.15, fps: 30,
};

// Sekme değişince iş kaybolmasın diye modülde yaşar.
const saved = JSON.parse(localStorage.getItem('shorts2') ?? '{}');
let options = { ...DEFAULTS, ...saved.options };
// Rastgele kesim sonradan geldi; eski seçimin yerine geçer.
if (!saved.kesim) options.paces = DEFAULTS.paces;
// Görüntüyü bilerek takan tarzlar artık kendiliğinden seçili gelmez; isteyen yine açar.
if (!saved.akici) options = { ...options, edits: [...new Set([...options.edits.filter((id) => id !== 'adim' && id !== 'nefes'), 'punch', 'gecis'])], captions: [...new Set([...options.captions, 'karaoke', 'kutu', 'zipla'])] };
let versions = [], track, part, project, label = '', editing = null, seed = 1;
/** Açık çalışma: { id, name }. Videolar üretildiği andan beri kendiliğinden saklanır. */
let work = null;
/** Ses ayarı çalışmanındır: bütün videolar aynı sesi kullanır. */
let mix = PLAIN;
/** Bölümün süresi elle ayarlandı; ölçüye yuvarlanmaz. */
let byHand = false;
const chosen = new Set();
/** Kaydedilen videoların işi; sayfadan çıkınca da sürer. */
let saving = null;
let addDropped = () => {};
listen('tauri://drag-drop', ({ paths }) => addDropped(paths));

const remember = () => localStorage.setItem('shorts2', JSON.stringify({ options, kesim: 1, akici: 1 }));
const { everyClip, pools, poolOf } = packs;
packs.guard((id) => versions.some((version) => version.pool === id));
packs.follow(() => track?.path ?? null);

export function show(view, picked, navigate = () => {}) {
  player.dismiss();
  let buffer, closed = false, playing = null, position = 0, frame, drawnAt = 0, cost = 0;
  let scene = { beats: [], lines: [], label: '', part: null, buffer: null };
  const side = el('aside'), stage = el('div.shorts-main'), wave = el('canvas');
  const cards = new Map();
  const theatre = makeTheatre();
  /** Klipler değişti, önizleme salonu yenilerini öğrensin. */
  let stale = true;
  const screen = (id) => { if (stale) { theatre.stock(everyClip()); stale = false; } return theatre.room(id); };

  // --- Şarkı ---
  const songs = () => library.all().filter((one) => one.analysis?.audible);
  async function choose(next) {
    stop();
    leaveLyrics();
    [track, project, buffer] = [next, null, undefined];
    label = '';
    versions = [];
    work = null;
    mix = PLAIN;
    byHand = false;
    chosen.clear();
    editing = null;
    setPart(next.analysis.highlight_15?.start ?? 0);
    drawSide();
    drawStage();
    await loadSong();
    matchClips();
  }
  /** Müzik kartındaki kapak. */
  let art = null;
  async function loadArt(mine) {
    const bytes = mine.cover ? await call('cover_load', { path: mine.path }).catch(() => null) : null;
    const image = bytes?.byteLength ? await createImageBitmap(new Blob([bytes])).catch(() => null) : null;
    if (mine !== track || closed) return;
    art = image;
    if (scene.song) { scene.song.cover = art; if (!playing) drawAll(); }
  }
  async function loadSong() {
    const mine = track;
    art = null;
    loadArt(mine);
    const loaded = await attempt(() => Promise.all([load(mine), call('project_load', { path: mine.path })]));
    if (closed || !loaded || mine !== track) return;
    [buffer, project] = [loaded[0], loaded[1] ?? {}];
    // Ses açılınca bölüm duyulan vuruşa oturur; kayıtlı çalışmanın yeri değişmez.
    if (!versions.length) setPart(part.start); else refreshScene();
    drawSide();
    drawAll();
  }
  function setPart(start) {
    const { seconds } = track.analysis;
    const { beat } = beatsOf(track.analysis, { start: 0, end: 4 }), bar = beat * 4;
    // Döngü: bölüm tam ölçü sayısı kadar sürer, video başa dönünce şarkı kesilmeden akar.
    // Seçilen süre videonundur; yavaşlatılan videoya şarkının daha azı sığar.
    const wanted = options.seconds * mix.speed;
    const whole = options.loop && !byHand && track.analysis.tempo?.confidence > 0.25 ? Math.max(1, Math.round(wanted / bar)) * bar : wanted;
    const length = Math.min(whole <= seconds ? whole : wanted, seconds);
    const near = buffer && !byHand ? startOn(start, hitsIn(buffer, { start: 0, end: seconds })) : start;
    part = { start: Math.min(Math.max(0, near), seconds - length), end: 0 };
    part.end = part.start + length;
    refreshScene();
  }
  /** Kenarları elle verilen bölüm; süresi sonraki değişikliklerde de korunur. */
  function setEdges(next) {
    part = { start: next.start, end: next.end };
    byHand = true;
    options = { ...options, seconds: (part.end - part.start) / mix.speed };
    refreshScene();
  }
  /** Bölüm tam ölçü sayısı kadar mı? Değilse video başa dönünce şarkı atlar. */
  function onBar() {
    if (!(track?.analysis.tempo?.confidence > 0.25)) return true;
    const bars = (part.end - part.start) / (beatsOf(track.analysis, { start: 0, end: 4 }).beat * 4);
    return Math.round(bars) > 0 && Math.abs(bars - Math.round(bars)) < 0.01;
  }
  const looping = () => options.loop && (!byHand || onBar());
  /** Seçilen bölüm değişince kesimler de yeni vuruşlara göre yapılır. */
  /** `which`: hangi videolar yeniden kesilsin; elle düzenlenene yalnızca klibi eksildiyse dokunulur. */
  function recut(which = () => true) {
    versions = versions.map((version) => {
      if (!which(version)) return version;
      const rand = random(version.seed);
      // Elle taşınan kelimeler eski bölüme aitti.
      const { lines, ...rest } = version;
      return { ...rest, pool: poolOf(version).id, cuts: planCuts(version.pace, { analysis: track.analysis, part, hits: scene.hits, gap: options.gap }, signed(poolOf(version)), rand) };
    });
    keep();
  }
  /** Benzer görüntüler art arda düşmesin diye her çekime bir kez bakılır. */
  const signed = (pool) => { pool.clips.forEach((clip) => { if (!clip.scene) clip.segments.forEach(sign); }); return pool.clips; };
  function keep() {
    if (!work || !versions.length) return;
    store.keepWork({ ...work, path: track.path, song: track.name, part, label, text: options.text, seconds: options.seconds, mix, versions });
  }
  function refreshScene() {
    const rhythm = track ? beatsOf(track.analysis, part) : { beat: 0.5, beats: [] };
    const sung = track ? linesIn(part.start, part.end) : [];
    const hits = part ? hitsIn(buffer, part) : [];
    scene = {
      part, buffer, label, mix, loop: looping(), sung: sung.length > 0, beats: rhythm.beats, hits, ...(hits.length && { pulses: pulsesOf(hits) }), drop: track && part ? dropOf(track.analysis, part, hits) : null,
      ...(looping() && { fade: { in: 0, out: 0.006 } }), ...(buffer && { sound: { data: buffer.getChannelData(0), rate: buffer.sampleRate } }),
      song: { title: track ? baseName(track.name) : '', artist: options.artist ?? '', cover: art, seconds: track?.analysis?.seconds ?? 0 },
      language: sung.length ? project.lyrics.language : 'tr',
      lines: sung.length || !part || emptied ? sung : placeText(options.text, rhythm, part.end - part.start),
    };
  }
  const inPart = (word) => word.start >= part.start - 0.05 && word.start < part.end - 0.05;
  /** Şarkının sözlerinin verilen aralığa düşenleri, aralığın başına göre saniyeyle. */
  const linesIn = (from, to, base = from) => (project?.lyrics?.lines ?? [])
    .map((line) => line.filter((word) => word.start >= from - 0.05 && word.start < to - 0.05).map((word) => ({ ...word, start: word.start - base, end: Math.min(word.end, to) - base })))
    .filter((line) => line.length);
  /** Editörde bölümün bütün kelimeleri silinirse yerine deneme yazısı gelmesin. */
  let emptied = false;
  let savingProject;
  function saveProject() {
    clearTimeout(savingProject);
    const [{ path }, value] = [track, { clips: [{ start: 0, end: track.analysis.seconds, gain_db: 0, fade_in: 0, fade_out: 0 }], ...project }];
    savingProject = setTimeout(() => attempt(() => call('project_save', { path, project: value })), 400);
  }
  /** Söz şarkınındır: bir videoda düzeltilen kelime bütün videolarda düzelir. */
  function setSongLines(lines) {
    const others = project.lyrics.lines.map((line) => line.filter((word) => !inPart(word))).filter((line) => line.length);
    const mine = lines.map((line) => line.map((word) => ({ ...word, start: word.start + part.start, end: word.end + part.start })));
    project = { ...project, lyrics: { ...project.lyrics, lines: [...others, ...mine].sort((a, b) => a[0].start - b[0].start) } };
    emptied = !lines.length;
    saveProject();
    refreshScene();
  }

  // --- Çalma: bütün videolar aynı anı gösterir ---
  /** Çalınacak ses, dosyaya girecek olanın kendisidir; ayar ya da bölüm değişince yeniden hazırlanır. */
  let mixed = {}, wish = 0;
  const mixKey = () => JSON.stringify([track.path, part, mix, options.loop]);
  function mixing() {
    const key = mixKey();
    if (mixed.key !== key) {
      const mine = mixed = { key };
      mine.ready = mixdown(scene).then((sound) => { mine.sound = sound; return true; }, (error) => { if (mixed === mine) mixed = {}; throw error; });
    }
    return mixed.ready;
  }
  async function start() {
    if (!buffer || playing) return;
    const mine = ++wish;
    if (mixed.key !== mixKey() || !mixed.sound) {
      if (await attempt(mixing) && mine === wish && !closed) start();
      return;
    }
    const ctx = context(), { speed } = mix;
    const source = new AudioBufferSourceNode(ctx, { buffer: mixed.sound });
    const volume = new GainNode(ctx);
    source.connect(volume).connect(ctx.destination);
    const length = part.end - part.start;
    if (position >= length - 0.05) position = 0;
    const begun = ctx.currentTime + 0.04 - position / speed;
    source.start(ctx.currentTime + 0.04, position / speed);
    const handle = {
      // Görüntü ekrana bir kare sonra düşer.
      get now() { return Math.min(length, Math.max(0, (heard(ctx) - begun + 0.008) * speed)); },
      stop() {
        if (playing !== handle) return;
        position = handle.now;
        playing = null;
        volume.gain.setTargetAtTime(0, ctx.currentTime, 0.005);
        source.stop(ctx.currentTime + 0.05);
        drawToggle();
      },
    };
    takeOver(handle);
    playing = handle;
    drawToggle();
    frame = requestAnimationFrame(tick);
  }
  /** Seçili bölümü görüntüsüyle birlikte `speed` hızında çalar; sona gelince başa dönmez. */
  const slow = {
    ready: Promise.resolve(),
    get length() { return part.end - part.start; },
    play(from, speed, onend) {
      stop();
      const sound = playSlow(context(), buffer, { from: part.start + from, to: part.end, speed, onend: () => { if (playing === handle) { handle.stop(); onend(false); } } });
      const handle = {
        once: true,
        get now() { return Math.max(0, sound.now - part.start); },
        stop() {
          if (playing !== handle) return;
          position = handle.now;
          playing = null;
          sound.stop();
          drawToggle();
        },
      };
      takeOver({ stop() { if (playing === handle) { handle.stop(); onend(true); } } });
      playing = handle;
      drawToggle();
      frame = requestAnimationFrame(tick);
      return handle;
    },
  };
  const stop = () => { wish++; playing?.stop(); };
  const sounding = {
    mix: () => mix, length: () => part.end - part.start,
    setMix(values) {
      const next = { ...mix, ...values };
      if (Object.keys(next).every((key) => next[key] === mix[key])) return;
      const paced = next.speed !== mix.speed;
      mix = next;
      // Video üretildiyse bölüm yerinde kalır, kesimler ve sözler bozulmaz.
      if (paced && !versions.length) { setPart(part.start); drawWave(); showRange(); } else scene = { ...scene, mix };
      keep();
      clearTimeout(sounding.later);
      // Çalarken değişen ayar, yeni ses hazır olunca kaldığı yerden duyulur.
      sounding.later = setTimeout(async () => {
        if (!playing || playing.once || closed || !await attempt(mixing)) return;
        if (playing && !playing.once && !closed) { stop(); start(); }
      }, 120);
    },
  };
  const toggle = () => (playing ? stop() : start());
  function tick(at) {
    if (!playing || closed) return;
    drawNeedle(playing.now);
    if (!playing.once && playing.now >= part.end - part.start - 0.01) { stop(); position = 0; start(); return; }
    // Duvarda saniyede 30, tek düzenlemede her kare. Çizim ağır gelirse arayüz donmasın diye seyrekleşir.
    if (at - drawnAt > Math.max(editing ? 0 : 28, cost * 1.5)) {
      drawnAt = at;
      const began = performance.now();
      drawAll();
      cost = performance.now() - began;
    }
    frame = requestAnimationFrame(tick);
  }
  const playButton = el('button.play', { onclick: toggle, ariaLabel: tx('Çal veya duraklat') });
  /** Seçilen bölümü, daha video üretmeden de dinletir. */
  const listenButton = el('button.play.small', { onclick: toggle });
  const needle = el('i.needle', { hidden: true });
  const drawNeedle = (t = playing?.now ?? position) => {
    needle.hidden = !part || !(playing || t > 0);
    if (!needle.hidden) needle.style.left = `${((part.start + t) / track.analysis.seconds) * 100}%`;
  };
  const drawToggle = () => {
    playButton.replaceChildren(icon(playing ? 'pause' : 'play'));
    listenButton.replaceChildren(icon(playing ? 'pause' : 'play'));
    listenButton.title = listenButton.ariaLabel = playing ? tx('Durdur') : tx('Seçtiğin yeri dinle');
    listenButton.disabled = !buffer;
    drawNeedle();
  };
  drawToggle();

  const visible = new Set();
  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) isIntersecting ? visible.add(target) : visible.delete(target);
    theatre.only([...cards].filter(([, canvas]) => visible.has(canvas)).map(([id]) => id));
    drawAll();
  });
  /** Boşlukla oturturken, basıldıkça beliren sözler. */
  let liveLines = null;
  const captionFor = (i = 0) => { const styles = options.captions.filter((id) => id !== 'yok'); return styles[i % styles.length] ?? 'yok'; };
  const showing = (version) => (liveLines ? { ...version, lines: liveLines, caption: version.caption === 'yok' ? captionFor() : version.caption } : version);
  /** Söz yokken üretilen videolar yazısız kalmıştı; şarkının sözü gelince yazı stilini de alırlar. */
  function dress() {
    versions = versions.map(({ lines, ...rest }, i) => ({ ...rest, caption: rest.caption === 'yok' ? captionFor(i) : rest.caption }));
    keep();
  }
  function drawAll() {
    if (!track) return;
    const t = playing?.now ?? position;
    for (const version of editing ? [current()] : versions) {
      const canvas = cards.get(version?.id);
      if (!canvas || !visible.has(canvas)) continue;
      const shot = screen(version.id);
      drawFrame(canvas.getContext('2d'), canvas.width, canvas.height, showing(version), t, scene, shot);
      const next = playing && version.cuts.find((cut) => cut.at > t);
      if (next && next.at < t + 0.5) shot.warm(next);
    }
    studio?.draw(t);
  }
  // Duran önizlemede kareler sonradan açılınca doğru an çizilir; çalarken zaten sürekli çizilir.
  const unlisten = reel.listen(() => { if (!playing && !closed) { clearTimeout(drawAll.later); drawAll.later = setTimeout(drawAll, 30); } });
  function preview(version, width) {
    const canvas = el('canvas', { width, height: (width * 16) / 9, ariaLabel: tx('Video önizlemesi') });
    cards.set(version.id, canvas);
    watch.observe(canvas);
    return canvas;
  }

  // --- Klipler ---
  const status = el('span.dim');
  let known = new Set();
  const unwatch = packs.watch((kind) => {
    if (closed) return;
    const busy = [...packs.jobs.values()].at(-1);
    status.textContent = busy?.text ?? '';
    wall?.draw(kind);
    if (kind !== 'klip') return;
    stale = true;
    drawSide();
    // Klip silindiyse ya da yenilendiyse onu kullanan videolar yeniden kesilir.
    const now = new Set(everyClip().map((clip) => clip.id));
    const lost = (version) => version.cuts.some((cut) => known.has(cut.clip) && !now.has(cut.clip));
    if (versions.some(lost)) recut(lost);
    known = now;
    if (studio) studio.drawAll();
    drawAll();
    matchClips();
  });
  /**
   * Klibin sesinde bu şarkı çalıyorsa yeri bulunur: dudaklar sözle tutar.
   * Bir kez bakılan klibe bir daha bakılmaz.
   */
  let matching = null;
  async function matchClips() {
    if (matching) { matching.again = true; return; }
    const job = matching = { again: false };
    let found = 0;
    const list = packs.list.filter((pack) => pack.id !== 'arsiv').flatMap((pack) => pack.clips).filter((clip) => !clip.still && !clip.shot);
    for (const clip of list) {
      const song = track.path;
      if (closed) break;
      if (store.syncOf(song, clip.path) === undefined) {
        status.textContent = tx`${clip.name} bu şarkıyla mı çekilmiş, bakıyorum`;
        const at = await call('take_sync', { path: clip.path, song }).catch(() => null);
        if (track.path !== song) { job.again = true; break; }
        store.setSync(song, clip.path, typeof at === 'number' ? { at, nudge: 0 } : null);
        if (typeof at === 'number') found++;
      }
      await placeClip(clip);
    }
    status.textContent = '';
    matching = null;
    if (closed) return;
    if (found) toast(tx`${found} klip bu şarkıyla çekilmiş, dudaklar sözle tutacak`);
    if (found) { drawSide(); if (versions.length && !work?.restored) recut((version) => !version.edited); }
    studio?.drawAll();
    drawAll();
    if (job.again) matchClips();
  }
  /** Şarkıyla çekilmiş klibin bu bölümdeki yeri ve önizleme kareleri. */
  async function placeClip(clip) {
    const sync = store.syncOf(track.path, clip.path);
    const old = clip.film;
    if (!sync) { delete clip.span; delete clip.film; if (old) reel.drop(old); return; }
    const start = sync.at + sync.nudge - part.start;
    const length = part.end - part.start;
    const wanted = [start, start + clip.seconds];
    if (old && clip.span?.[0] === wanted[0] && clip.filmed === length) return;
    clip.span = wanted;
    const film = wanted[1] > 0 && wanted[0] < length ? await filmOf(clip, length, (done) => { status.textContent = tx`${clip.name} hazırlanıyor, %${Math.round(done * 100)}`; }, () => closed || clip.span !== wanted).catch(() => null) : null;
    if (clip.span !== wanted) { if (film) reel.drop(film); return; }
    Object.assign(clip, { film, filmed: length });
    if (old) reel.drop(old);
  }
  function nudge(clip, value) {
    store.setSync(track.path, clip.path, { ...store.syncOf(track.path, clip.path), nudge: value });
    clearTimeout(nudge.timer);
    nudge.timer = setTimeout(async () => { await placeClip(clip); status.textContent = ''; drawAll(); }, 250);
  }
  const pickClips = async () => { const files = await attempt(() => call('media_pick')); if (files?.length) addFiles(files); };
  const pickFolder = async () => {
    const folder = await attempt(() => call('media_folder'));
    if (!folder) return;
    if (!folder.files.length) return toast(tx('Bu klasörde video ya da görsel yok'));
    packs.fill(folder.path, folder.name, folder.files, { trim: wall?.trim });
  };
  /** Tek uzun video kendi adıyla paket olur; kısa klipler tek pakette toplanır. */
  const addFiles = (files) => (files.length === 1 && !/\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(files[0].name)
    ? packs.fill(files[0].path, baseName(files[0].name), files, { trim: wall?.trim })
    : packs.fill(packs.LOOSE, tx('Kliplerim'), files, { trim: wall?.trim }));
  addDropped = async (paths) => { const files = await attempt(() => call('media_allow', { paths })); if (files?.length) addFiles(files); };
  /** Çekimin hemen elde olan ilk karesi. */
  const stillOf = ({ clip: id, segment = 0, at = 0 }) => { const clip = everyClip().find((one) => one.id === id); return !clip ? null : clip.scene ? { scene: clip.scene, seed: clip.segments[segment].seed, time: at * 1.7 } : clip.segments[segment]?.frames[0] ?? null; };
  /** Küçük kare: hazır sahnede sahnenin kendisi, dosyada ilk görüntü. */
  function thumb(clip, look = 'sade', width = 96, height = 64) {
    const canvas = el('canvas', { width, height });
    const image = clip.scene ? { scene: clip.scene, seed: 0, time: 1.7 } : clip.segments[0].frames[0];
    const still = { x: 0, y: 0, zoom: 1, turn: 0, split: 0, slide: 0, flash: 0 };
    const drawn = stageFor(216).draw(image, width * 2, height * 2, { look, move: still, flip: false, frame: 3 });
    if (drawn) canvas.getContext('2d').drawImage(drawn, 0, 0, width, height);
    return canvas;
  }
  const packRow = (pack) => el('div.pack', {},
    el('button.pack-main', { ariaPressed: packs.isOn(pack.id), onclick: () => packs.toggle(pack) },
      el('span.row', {}, el('span.grow', {}, pack.name), el('span.dim', {}, packs.jobs.get(pack.id)?.text ?? `${packs.sizeOf(pack)} ${pack.ready ? tx('sahne') : tx('klip')}`)),
      el('span.strip', {}, (pack.ready ? pack.clips : pack.clips.slice(0, 4)).map((clip) => thumb(clip)))),
    !pack.ready && pack.clips.length > 0 && el('details', {}, el('summary', {}, tx('Klipleri göster')),
      el('div.thumbs', {}, pack.clips.map((clip) => el('button', { title: tx`${clip.name}, kaldırmak için tıkla`, ariaLabel: tx`${clip.name} klibini kaldır`, onclick: () => packs.removeClip(pack, clip) }, thumb(clip), icon('close')))),
      el('div.row.wrap', {}, pack.clips.some((clip) => clip.shot) && el('button', { onclick: () => packs.again(pack) }, tx('Başka sahneler getir')), el('button', { onclick: () => packs.remove(pack) }, tx('Paketi kaldır')))));

  // --- Ücretsiz arşiv ---
  function drawArchive() {
    editing = null;
    watch.disconnect();
    visible.clear();
    closeStudio();
    let next = 0, words = '';
    const list = el('div.archive-list'), note = el('p.dim'), more = el('button', { hidden: true, onclick: () => find(words, next) }, tx('Daha fazla'));
    const field = el('input', { type: 'search', placeholder: tx('İngilizce ararsan daha çok çıkar'), ariaLabel: tx('Arşivde ara') });
    async function find(text, offset = 0) {
      words = text;
      if (!offset) list.replaceChildren();
      note.textContent = tx('Aranıyor…');
      const answer = await attempt(() => search(text, offset));
      if (closed || words !== text) return;
      note.textContent = answer?.found.length || list.children.length ? '' : answer ? tx('Bir şey çıkmadı, başka kelime dene') : '';
      next = answer?.next ?? null;
      more.hidden = !next;
      list.append(...(answer?.found ?? []).map((one) => el('button', { async onclick() {
        if (this.dataset.state) return;
        this.dataset.state = 'iniyor';
        const file = await attempt(() => call('clip_fetch', { url: one.url, name: one.name, credit: one.credit }));
        this.dataset.state = file ? 'eklendi' : '';
        if (file) packs.fill('arsiv', tx('Arşivden'), [{ ...file, credit: one.free ? '' : one.credit }]);
      } }, el('img', { src: one.thumb, alt: '', loading: 'lazy' }), el('span', {}, one.name), el('span.dim', {}, `${time(one.seconds)}, ${one.free ? tx('tamamen serbest') : tx('isim yazman gerek')}`))));
    }
    stage.replaceChildren(el('div.archive', {},
      el('div.row', {}, el('button', { onclick: () => drawStage() }, versions.length ? tx('Videolara dön') : tx('Geri')), el('form.row.grow', { onsubmit(event) { event.preventDefault(); if (field.value.trim()) find(field.value.trim()); } }, field, el('button', { type: 'submit' }, tx('Ara')))),
      el('div.chips', {}, TOPICS.map(([name, query]) => el('button', { onclick: () => { field.value = query; find(query); } }, name))),
      el('p.dim', {}, tx('Wikimedia Commons arşivi. “İsim yazman gerek” diyen klipleri kullanırsan, kaydederken yanına hazır bir kaynak yazısı koyarım; onu videonun açıklamasına yapıştır.')),
      note, list, more));
    find(TOPICS[0][1]);
  }

  // --- Paket duvarı ---
  let wall = null;
  function drawWall() {
    editing = null;
    watch.disconnect();
    visible.clear();
    closeStudio();
    wall = openWall({ stage, thumb, pickClips, pickFolder, archive: drawArchive, back: versions.length ? tx('Videolara dön') : tx('Geri'), close: drawStage });
  }

  // --- Kamera ---
  function drawCamera() {
    editing = null;
    stop();
    closeStudio();
    watch.disconnect();
    visible.clear();
    leaveScreen = openCamera({
      stage, track, part, buffer, lines: (from, to) => linesIn(from, to, 0),
      close: drawStage,
      done(file, at) {
        store.setSync(track.path, file.path, { at, nudge: 0 });
        packs.fill('cekim', tx('Çekimlerim'), [file]);
      },
    });
  }
  let leaveScreen = () => {};

  // --- Üretme ve kaydetme ---
  let waitingPacks = false;
  async function produce() {
    // Seçili paket daha açılıyorsa beklenir; başka paket seçtirmek yanlış olur.
    if (!pools().length && packs.list.some((pack) => packs.isOn(pack.id) && packs.sizeOf(pack))) {
      if (waitingPacks) return;
      waitingPacks = true;
      toast(tx('Paketin açılıyor, videolar hemen arkasından gelecek'));
      for (let i = 0; i < 300 && !closed && !pools().length && (packs.jobs.size || i < 10); i++) await new Promise((resolve) => setTimeout(resolve, 200));
      waitingPacks = false;
      if (closed) return;
    }
    if (!pools().length) { drawWall(); return toast(tx('Önce bir paket seç, videolar onunla kesilecek')); }
    seed = Math.floor(Math.random() * 2 ** 31);
    const picked = { ...options, captions: scene.lines.length ? options.captions : ['yok'] };
    versions = makeBatch(options.count, seed, { ...picked, recipes: RECIPES.filter(([id]) => options.recipes.includes(id)).map(([, , , values]) => values), analysis: track.analysis, part, hits: scene.hits, gap: options.gap, pools: pools().map((pool) => ({ ...pool, clips: signed(pool) })) });
    if (options.hooks) { const rand = random(seed + 1), used = new Set(); for (const version of versions) { let text; for (let i = 0; i < 12 && (!text || used.has(text)); i++) text = hookText(rand, baseName(track.name)); used.add(text); version.hook = { text, ...(['ikili', 'uclu', 'dortlu'].includes(version.layout) || version.framing === 'dikey' ? { y: version.count ? 0.3 : 0.17 } : {}) }; } }
    // Görüntü az, kesim çoksa tekrar kaçınılmaz olur; sebebi baştan bilinsin.
    const poor = pools().map((pool) => [pool, variety(pool.clips), Math.max(0, ...versions.filter((version) => version.pool === pool.id).map((version) => version.cuts.length))]).find(([pool, have, need]) => !pool.ready && have < need);
    if (poor) toast(tx`${poor[0].name} paketinde ${poor[1]} ayrı görüntü var, bir video ${poor[2]} kesim istiyor. Birkaçı yakından ikinci kez görünür.`, { action: tx('Görüntü ekle'), run: () => { stop(); drawWall(); } });
    chosen.clear();
    for (const version of versions) chosen.add(version.id);
    editing = null;
    work = { id: crypto.randomUUID(), name: work && !work.restored ? work.name : `${baseName(track.name)}, ${new Date().toLocaleDateString(locale, { day: 'numeric', month: 'long' })}` };
    keep();
    remember();
    drawSide();
    drawStage();
    if (!playing) { position = 0; start(); }
  }

  async function saveAll(list) {
    if (saving) return toast(tx('Önce süren iş bitsin'));
    const folder = await attempt(() => call('folder_pick'));
    if (!folder || saving) return;
    stop();
    const control = new AbortController(), { signal } = control;
    const bar = saving = begin(tx`${list.length} short kaydediliyor`, () => control.abort());
    stage.prepend(bar.view());
    // Kaydederken başka şarkıya geçilebilir; iş başladığı andaki şarkıyla sürer.
    const [shown, clips, every, song] = [scene, everyClip(), versions, baseName(track.name)];
    const { fps } = options;
    let done = 0;
    const files = [];
    const began = performance.now();
    for (const version of list) {
      const step = (value) => bar.step(((done + value) / list.length) * 100, tx`${done + 1}/${list.length} video hazırlanıyor`);
      step(0);
      const blob = await attempt(() => exportVersion(version, shown, clips, { signal, fps, progress: step }));
      if (!blob) break;
      const name = version.name?.trim() || `${song} - short ${every.indexOf(version) + 1 || done + 1}`;
      const path = await attempt(() => writeFile(folder, `${name}.mp4`, blob));
      if (!path) break;
      files.push({ name, path });
      done++;
    }
    // İsim yazılması gereken klipler kullanıldıysa açıklamaya yapıştırılacak yazı da hazır olsun.
    const used = new Set(list.slice(0, done).flatMap((version) => version.cuts.map((cut) => cut.clip)));
    const credits = clips.filter((clip) => clip.credit && used.has(clip.id)).map((clip) => clip.credit);
    if (credits.length) {
      await attempt(() => writeFile(folder, tx`${song} - görüntü kaynakları.txt`, tx`Görüntüler: ${credits.join('; ')}\r\n`));
    }
    bar.end();
    saving = null;
    const seconds = Math.round((performance.now() - began) / 1000);
    if (done && !closed) offerPlan(files, seconds);
    else if (done) toast(tx`${done} video kaydedildi, ${seconds} saniye sürdü`, { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path: files.at(-1).path })) });
    else if (signal.aborted) toast(tx('Kaydetme durduruldu'));
  }
  /** Kaydedilenleri günlere dağıtma satırı; görmezden gelinirse yalnızca bilgi olarak durur. */
  function offerPlan(files, seconds) {
    stage.querySelector('.exported')?.remove();
    const first = new Date();
    if (first.getHours() >= 19) first.setDate(first.getDate() + 1);
    first.setHours(20, 0, 0, 0);
    const start = el('input', { type: 'datetime-local', value: new Date(first - first.getTimezoneOffset() * 60000).toISOString().slice(0, 16), ariaLabel: tx('İlk yayın') });
    const pace = el('select', { ariaLabel: tx('Sıklık') }, [['1', tx('günde bir')], ['2', tx('günde iki')], ['3', tx('günde üç')], ['0.5', tx('iki günde bir')]].map(([value, name]) => el('option', { value }, name)));
    const bar = el('div.exporting.exported', {},
      el('span', {}, tx`${files.length} video kaydedildi, ${seconds} saniye sürdü`), el('button', { onclick: () => attempt(() => call('track_reveal', { path: files.at(-1).path })) }, tx('Klasörde göster')),
      el('span.grow'), el('span.dim', {}, tx('Takvime dağıt:')), start, pace,
      el('button', { onclick() {
        if (!start.value) return;
        store.spread(files, start.value, Number(pace.value));
        bar.remove();
        toast(tx`${files.length} video takvimde, zamanı gelince haber veririm`, { action: tx('Takvimi aç'), run: () => navigate('beat', 'takvim') });
      } }, tx('Ekle')), iconButton('close', tx('Kapat'), () => bar.remove()));
    stage.prepend(bar);
  }

  // --- Sol panel ---
  const chips = (key, list) => el('div.chips', {}, list.map(([id, name, hint]) => el('button', {
    ariaPressed: options[key].includes(id), title: hint ?? null,
    onclick() {
      const next = options[key].includes(id) ? options[key].filter((one) => one !== id) : [...options[key], id];
      if (!next.length) return toast(tx('En az biri seçili kalmalı'));
      options = { ...options, [key]: next };
      this.setAttribute('aria-pressed', next.includes(id));
      remember();
    },
  }, name)));

  function drawWave() {
    if (!track) return;
    drawOverview(wave, track.analysis.overview, 0, track.analysis.key);
    const g = wave.getContext('2d');
    const { clientWidth: W, clientHeight: H } = wave;
    const [a, b] = [part.start, part.end].map((at) => (at / track.analysis.seconds) * W);
    g.fillStyle = '#14151ac0';
    g.fillRect(0, 0, a, H);
    g.fillRect(b, 0, W - b, H);
    g.strokeStyle = accent();
    g.lineWidth = 2;
    g.strokeRect(a + 1, 1, Math.max(2, b - a - 2), H - 2);
    // Kenarlardaki tutamaklar.
    const grip = Math.min(5, (b - a) / 3);
    g.fillStyle = accent();
    g.fillRect(a, 0, grip, H);
    g.fillRect(b - grip, 0, grip, H);
  }
  const edgesOnWave = () => [part.start, part.end].map((at) => (at / track.analysis.seconds) * wave.clientWidth);
  const point = (grip) => { wave.style.cursor = grip === 'start' || grip === 'end' ? 'ew-resize' : ''; };
  wave.onpointermove = ({ offsetX }) => { if (part) point(ranges.gripAt(offsetX, ...edgesOnWave())); };
  /** Bölüm değişti: kesimler, sözler ve önizleme yenilenir. */
  function settled() {
    position = 0;
    recut();
    remember();
    drawSide();
    studio?.drawAll();
    drawAll();
    matchClips();
  }
  wave.onpointerdown = (event) => {
    if (!part || event.button) return;
    wave.setPointerCapture(event.pointerId);
    const listening = Boolean(playing), hover = wave.onpointermove, total = track.analysis.seconds;
    const { beats, beat } = beatsOf(track.analysis, { start: 0, end: total });
    const sure = track.analysis.tempo?.confidence > 0.25;
    const perPixel = total / wave.clientWidth, from = { ...part }, began = event.offsetX;
    const grip = ranges.gripAt(began, ...edgesOnWave());
    let changed = false;
    stop();
    position = 0;
    const move = ({ offsetX }) => {
      if (!changed && grip && Math.abs(offsetX - began) < 2) return;
      changed = true;
      const moved = (offsetX - began) * perPixel;
      if (grip === 'start' || grip === 'end') {
        // Bir pikselden ince ayar zaten seçilemez; o aralıkta vuruş varsa bölüm ona oturur.
        setEdges(ranges.stretch(from, grip, from[grip] + moved, total, { beat: sure ? beat : 0, slack: perPixel * 0.75 }));
      } else {
        const wanted = grip ? from.start + moved : offsetX * perPixel - (from.end - from.start) / 2;
        // Bölüm bir ölçünün başından başlasın.
        const near = beats.filter((one) => one.bar).reduce((best, one) => (Math.abs(one.at - wanted) < Math.abs(best - wanted) ? one.at : best), 0);
        const start = Math.abs(near - wanted) < beat * 2 ? near : wanted;
        if (byHand) setEdges(ranges.slide(from, start, total)); else setPart(start);
      }
      drawWave();
      drawNeedle();
      showRange();
    };
    point(grip);
    if (!grip) move(event);
    wave.onpointermove = move;
    wave.onpointerup = wave.onpointercancel = () => {
      wave.onpointermove = hover;
      wave.onpointerup = wave.onpointercancel = null;
      if (changed) settled(); else drawNeedle();
      if (listening) start();
    };
  };

  // Başlangıç, bitiş ve süre yazarak da ayarlanır; dalgada bir piksel yarım saniyeyi geçebilir.
  const edgeInput = (edge, name) => el('input', {
    ariaLabel: name, title: tx('İstediğin saniyeyi yaz, mesela 0:56.3'), spellcheck: false,
    onfocus() { this.select(); },
    onkeydown({ key }) { if (key === 'Enter') this.blur(); },
    onchange() {
      const at = ranges.seconds(this.value), total = track?.analysis.seconds;
      if (!part || at === null) return showRange();
      stop();
      // Bitişten sonrası yazılırsa bölüm süresiyle birlikte oraya gider.
      setEdges(edge === 'start' && at > part.end - ranges.SHORTEST ? ranges.slide(part, at, total) : ranges.stretch(part, edge, at, total));
      settled();
    },
  });
  const edges = { start: edgeInput('start', tx('Bölümün başlangıcı')), end: edgeInput('end', tx('Bölümün bitişi')) };
  const range = el('span.part-range', {}, edges.start, '–', edges.end);
  const LENGTHS = [8, 10, 15, 20, 30, 45, 60];
  const lengthSelect = el('select', { ariaLabel: tx('Video süresi'), onchange() { stop(); byHand = false; options = { ...options, seconds: Number(this.value) }; setPart(part.start); settled(); } });
  function showRange() {
    for (const edge of ['start', 'end']) edges[edge].value = part ? time(part[edge], 1) : '';
    const { seconds } = options, listed = LENGTHS.includes(seconds);
    lengthSelect.replaceChildren(...[...(listed ? [] : [seconds]), ...LENGTHS].map((value) => el('option', { value, selected: value === seconds },
      value === 8 ? tx('8 sn (Spotify Canvas)') : tx`${value.toLocaleString(locale, { maximumFractionDigits: 1 })} sn`)));
  }

  let styling = false, tuning = false;
  function drawSide() {
    if (closed) return;
    const list = songs();
    const words = scene.lines.flat().length;
    showRange();
    const top = side.scrollTop, sounds = soundChips(sounding, drawSide);
    side.replaceChildren(...[
      el('h1', {}, 'Shorts'),
      el('h2', {}, tx('1. Şarkı')),
      el('select', { ariaLabel: tx('Şarkı'), onchange() { choose(library.find(this.value)); } }, list.map((one) => el('option', { value: one.path, selected: one.path === track?.path }, one.name))),
      el('div.wave-box', {}, wave, needle),
      el('div.row', {}, listenButton, range, lengthSelect),
      el('h2', {}, tx('2. Görüntüler')),
      ...[...packs.list, ...packs.READY.filter((pack) => packs.isOn(pack.id))].map(packRow),
      el('div.row.wrap.even', {}, el('button', { className: packs.list.length ? '' : 'main', onclick: () => { stop(); drawWall(); } }, tx('Paket seç')), el('button', { onclick: pickClips }, tx('Video ekle')), el('button', { disabled: !buffer, onclick: drawCamera }, tx('Kamerayla çek'))),
      status,
      el('h2', {}, tx('3. Sözler')),
      el('div.row', {}, el('span.dim.grow', {}, scene.sung ? tx`Bu bölümde ${words} kelime var` : project ? tx('Bu bölüm için söz yok') : tx('Yükleniyor…')),
        el('button', { disabled: !project, onclick: () => { stop(); drawLyrics(); } }, scene.sung ? tx('Düzelt') : tx('Şarkıdan çıkar'))),
      project && !scene.sung && el('textarea', { rows: 3, value: options.text, placeholder: tx('Ya da buraya yaz, vuruşlara dağıtayım. Her satır ayrı çıkar.'), ariaLabel: tx('Vuruşlara dağıtılacak yazı'), oninput() { options = { ...options, text: this.value }; refreshScene(); remember(); if (!playing) drawAll(); } }),
      el('h2', {}, tx('4. Tarif')),
      chips('recipes', RECIPES),
      el('details', { open: styling, ontoggle() { styling = this.open; } }, el('summary', {}, tx('Tarz, üst yazı ve ince ayar')), el('div.styles', {},
      el('label.row', { title: tx('Her videoya başka bir dikkat çekici cümle; editörde değiştirirsin') }, el('input', { type: 'checkbox', checked: options.hooks, onchange() { options = { ...options, hooks: this.checked }; remember(); } }), tx('Her videoya kanca cümlesi yaz')),
      el('label.row', { title: tx('Bölüm tam ölçüde biter; video başa dönünce şarkı kesilmeden sürer') }, el('input', { type: 'checkbox', checked: looping(), onchange() { byHand = false; options = { ...options, loop: this.checked }; remember(); setPart(part.start); recut(); drawSide(); drawAll(); } }), tx('Kusursuz döngü')),
      el('label.row', { title: tx('Hareketler ve yazı daha akıcı olur, kaydetmesi iki kat sürer') }, el('input', { type: 'checkbox', checked: options.fps === 60, onchange() { options = { ...options, fps: this.checked ? 60 : 30 }; remember(); } }), tx('Saniyede 60 kare kaydet')),
      el('label.slider', { title: tx('Kesimler birbirine bundan yakın olmaz') }, tx('En kısa kesim'), el('input', { type: 'range', min: 0.15, max: 1.5, step: 0.05, value: options.gap, oninput() { this.nextSibling.textContent = tx`${Number(this.value).toFixed(2)} sn`; }, onchange() { options = { ...options, gap: Number(this.value) }; remember(); if (versions.length) { recut((version) => !version.edited); drawAll(); } } }), el('output', {}, tx`${options.gap.toFixed(2)} sn`)),
      el('input', { value: options.artist ?? '', placeholder: tx('Sanatçı adın (müzik kartında görünür)'), ariaLabel: tx('Sanatçı adı'), maxLength: 40, oninput() { options = { ...options, artist: this.value }; scene.song.artist = this.value; remember(); if (!playing) drawAll(); } }),
      el('input', { value: label, placeholder: tx('Görüntünün üstünde sabit cümle'), ariaLabel: tx('Üstte sabit yazı'), maxLength: 90, oninput() { label = this.value; scene.label = label; keep(); if (!playing) drawAll(); } }),
      ...GROUPS.flatMap(([key, name, all]) => [el('h2', {}, name), chips(key, all)]))),
      el('h2', {}, tx('5. Ses')),
      sounds,
      el('details', { open: tuning, ontoggle() { tuning = this.open; } }, el('summary', {}, tx('Ses ayarları')), el('div.styles', {}, soundSliders(sounding, drawSide, sounds))),
      el('div.produce', {}, el('label.slider', {}, tx('Kaç video'), el('input', { type: 'range', min: 1, max: 24, value: options.count, oninput() { options = { ...options, count: Number(this.value) }; this.nextSibling.textContent = this.value; } }), el('output', {}, options.count)),
        el(versions.length ? 'button' : 'button.main', { onclick: produce, disabled: !buffer }, versions.length ? tx('Baştan üret') : tx('Videoları üret'))),
    ].filter(Boolean));
    side.scrollTop = top;
    drawToggle();
    requestAnimationFrame(drawWave);
  }

  // --- Sağ taraf ---
  const current = () => versions.find((version) => version.id === editing);
  /** Açık editör; yokken null. */
  let studio = null;
  function closeStudio() {
    wall?.stop();
    wall = null;
    studio?.close();
    studio = null;
    leaveScreen();
    leaveScreen = () => {};
    view.querySelector('.shorts')?.classList.remove('wide');
  }
  function seek(to) {
    const was = playing;
    stop();
    position = Math.min(part.end - part.start, Math.max(0, to));
    if (was) start();
    else drawAll();
  }

  function drawStage() {
    if (closed) return;
    paintStage();
    if (saving) stage.prepend(saving.view());
  }
  function paintStage() {
    watch.disconnect();
    visible.clear();
    cards.clear();
    closeStudio();
    clearToast();
    if (editing && current()) return drawEditor(current());
    if (!versions.length) {
      const works = store.data.works;
      stage.replaceChildren(el(`div.empty${works.length ? '.with-works' : ''}`, {},
        el('h1', {}, tx('Bir şarkıdan bir sürü short')),
        el('p.dim', {}, tx('Şarkıyı ve görüntü paketini seç. Bounce klipleri vuruşa göre rastgele keser, sözleri zamanında yazar ve her biri başka havada videolar çıkarır. Hepsi bu bilgisayarda olur.')),
        el('button.main', { onclick: drawWall }, packs.list.length ? tx('Paketlere bak') : tx('Paket seç')),
        works.length > 0 && el('div.works', {}, el('h2', {}, tx('Kaldığın çalışmalar')), works.map((one) => el('div.list-row', {},
          el('button.quiet.grow', { onclick: () => openWork(one) }, one.name), el('span.dim', {}, tx`${one.versions.length} video, ${new Date(one.at).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`),
          iconButton('copy', tx`${one.name} çalışmasını çoğalt`, () => { store.keepWork({ ...structuredClone(one), id: crypto.randomUUID(), name: tx`${one.name} kopya` }); drawStage(); }),
          iconButton('trash', tx`${one.name} çalışmasını sil`, () => { store.dropWork(one.id); drawStage(); toast(tx('Çalışma silindi'), { action: tx('Geri al'), run: () => { store.keepWork(one); if (!versions.length) drawStage(); } }); }))))));
      return;
    }
    const save = el('button.main');
    const count = () => { save.textContent = tx`${chosen.size} videoyu kaydet`; save.disabled = !chosen.size; };
    save.onclick = () => saveAll(versions.filter((version) => chosen.has(version.id)));
    count();
    stage.replaceChildren(
      el('div.row.wall-head', {}, playButton,
        el('input.title', { value: work?.name ?? '', ariaLabel: tx('Çalışmanın adı'), title: tx('Çalışmanın adı'), maxLength: 80, oninput() { if (work) { work.name = this.value; keep(); } } }),
        el('span.dim', {}, tx('Beğenmediklerinin işaretini kaldır, birini açıp düzenle.')), el('span.grow'),
        el('button', { onclick: () => { stop(); versions = []; work = null; drawSide(); drawStage(); } }, tx('Çalışmalar')), save),
      el('div.wall', {}, versions.map((version) => el('figure', {},
        el('button', { onclick: () => { editing = version.id; drawStage(); }, ariaLabel: tx('Bu videoyu düzenle') }, preview(version, 324)),
        el('figcaption.row', {},
          el('input', { type: 'checkbox', checked: chosen.has(version.id), ariaLabel: tx('Kaydedilecek'), onchange() { this.checked ? chosen.add(version.id) : chosen.delete(version.id); count(); } }),
          el('span.dim', {}, version.name || describe(version)))))));
    drawAll();
  }
  const nameIn = (list, id) => list.find(([one]) => one === id)?.[1] ?? '';
  const describe = (version) => [nameIn(LOOKS, version.look), version.caption !== 'yok' && nameIn(CAPTIONS, version.caption), poolOf(version).name].filter(Boolean).join(', ');

  async function openWork(one) {
    const song = library.find(one.path) ?? songs().find((other) => other.name === one.song);
    if (!song?.analysis) return toast(tx`${one.song} kütüphanede yok, klasörünü ekleyip tekrar dene`);
    stop();
    options = { ...options, seconds: one.seconds ?? options.seconds, text: one.text ?? options.text };
    await choose(song);
    if (closed || track !== song) return;
    mix = { ...PLAIN, ...one.mix };
    setPart(one.part.start);
    part = { ...one.part };
    byHand = !LENGTHS.includes(options.seconds);
    label = one.label ?? '';
    versions = structuredClone(one.versions);
    work = { id: one.id, name: one.name, restored: true };
    for (const version of versions) chosen.add(version.id);
    // Bu videoların paketi kapalıysa da klipleri açılır.
    for (const pack of packs.list) if (versions.some((version) => version.pool === pack.id)) packs.load(pack);
    refreshScene();
    drawSide();
    drawStage();
    matchClips();
  }

  function drawEditor(version) {
    view.querySelector('.shorts').classList.add('wide');
    const fromSong = scene.sung;
    const replace = (next) => {
      versions = versions.map((one) => (one.id === next.id ? { ...next, edited: true } : one));
      keep();
      if (!playing) drawAll();
    };
    studio = openEditor({
      ...sounding, stage, part, analysis: track.analysis, gap: () => options.gap, playButton, seek,
      get: current, update: replace, scene: () => scene, clips: everyClip, poolOf,
      lines: () => (fromSong ? scene.lines : current().lines ?? scene.lines),
      setLines(lines) { if (fromSong) setSongLines(lines); else replace({ ...current(), lines }); if (!playing) drawAll(); },
      pools: packs.usable,
      shot: () => screen('kucuk'), still: (cut) => stillOf(cut),
      preview, now: () => playing?.now ?? position, playing: () => Boolean(playing),
      nudge: (clip, value) => (value === undefined ? store.syncOf(track.path, clip.path)?.nudge ?? 0 : nudge(clip, value)),
      save: () => saveAll([current()]),
      montage() {
        const { cuts, name } = current();
        stop();
        // Önizlemesi açılmamış klibin şarkıdaki yeri de bilinsin, dudaklar masada da sözle tutar.
        const placed = (clip) => { const sync = !clip.span && !clip.shot && !clip.still && !clip.scene && store.syncOf(track.path, clip.path), from = sync && sync.at + sync.nudge - part.start; return sync ? { ...clip, span: [from, from + clip.seconds] } : clip; };
        const clips = packs.gather(new Set(cuts.map((cut) => cut.clip))).then((found) => found.map(placed));
        montage.send({
          name: name || `${baseName(track.name)} short`, song: track.path, part, cuts, clips, size: [1080, 1920],
          lines: current().caption === 'yok' ? [] : fromSong ? scene.lines : current().lines ?? scene.lines, beats: scene.beats.filter((beat) => beat.bar).map((beat) => beat.at),
        });
        navigate('montage');
        if (!isPlain(mix)) toast(tx('Ses ayarları montaja geçmez, şarkı olduğu gibi gider'));
      },
      duplicate() {
        const copy = { ...structuredClone(current()), id: Math.floor(Math.random() * 2 ** 31), name: tx`${current().name || `short ${versions.indexOf(current()) + 1}`} kopya` };
        versions = versions.toSpliced(versions.indexOf(current()) + 1, 0, copy);
        chosen.add(copy.id);
        editing = copy.id;
        keep();
        drawStage();
        toast(tx('Kopyasını düzenliyorsun'));
      },
      all(values) {
        const before = versions;
        versions = versions.map((one) => (one.id === editing ? one : { ...one, ...values, edited: true }));
        keep();
        toast(tx`Görünüm ${versions.length - 1} videoya geçti`, { action: tx('Geri al'), run: () => { const now = current(); versions = before.map((one) => (one.id === now?.id ? now : one)); keep(); drawAll(); } });
      },
      close() { editing = null; drawStage(); },
      reopen: drawStage, slow, typed: () => options.text,
      live(lines) { liveLines = lines; if (!playing) drawAll(); },
      /** Sözü olmayan şarkının ilk sözleri. */
      adopt(lines) {
        project = { ...project, lyrics: { language: 'tr', lines: [], ...project?.lyrics } };
        setSongLines(lines);
        dress();
        drawSide();
        drawStage();
      },
      /** Editörün saati videonunkidir, vokalinki şarkınınki. */
      async snap(lines, reach) {
        const { start } = part;
        const found = await lyrics.snap(track.path, lyrics.moved(lines, start), reach);
        return found && lyrics.moved(found, -start);
      },
      lyrics: () => { stop(); drawLyrics(); },
      async drawFont(font) {
        stop();
        closeStudio();
        view.querySelector('.shorts').classList.add('wide');
        leaveScreen = await openFontMaker(stage, font, (made) => { leaveScreen = () => {}; replace({ ...current(), font: made }); drawStage(); }, () => { leaveScreen = () => {}; drawStage(); });
      },
    });
    requestAnimationFrame(drawAll);
  }

  function setLyrics(value) {
    project = { ...project, lyrics: { ...value, lines: [...value.lines].sort((a, b) => a[0].start - b[0].start) } };
    emptied = false;
    saveProject();
    const { sung } = scene;
    refreshScene();
    if (!sung && scene.sung) dress();
  }
  /** Arkada çıkan sözler açık şarkınınsa hemen görünür. */
  const letGo = lyrics.hold({ get path() { return project && track?.path; }, take(value) { setLyrics(value); drawSide(); drawAll(); } });

  function drawLyrics() {
    editing = null;
    closeStudio();
    watch.disconnect();
    visible.clear();
    const clip = { start: part.start, end: part.end, gain_db: 0, fade_in: 0, fade_out: 0 };
    const words = lyrics.panel({
      track, clips: [clip], onlyPlaced: true,
      get value() { return project.lyrics; },
      set: setLyrics,
      seek() {},
    });
    leaveLyrics = () => { words.close(); leaveLyrics = () => {}; };
    words.refresh();
    stage.replaceChildren(el('div.row', {}, el('button', { onclick() { leaveLyrics(); drawSide(); drawStage(); } }, tx('Videolara dön'))), words.element);
  }
  let leaveLyrics = () => {};

  const keys = (event) => {
    if (event.key !== ' ' || event.target.closest('input:not([type=checkbox],[type=range]), textarea, select, [contenteditable]')) return;
    event.preventDefault();
    toggle();
  };
  document.addEventListener('keydown', keys);
  const resize = new ResizeObserver(() => { drawWave(); drawAll(); });
  resize.observe(side);

  // --- Açılış ---
  const first = picked ?? track ?? songs()[0];
  if (!first?.analysis?.audible) {
    view.replaceChildren(el('section.page', {}, el('div.empty', {}, el('h1', {}, tx('Önce bir şarkı lazım')), el('p.dim', {}, tx('Kütüphaneye bir şarkı ekle, sonra buraya dön.')))));
  } else {
    view.replaceChildren(el('section.shorts', {}, side, stage));
    if (first.path !== track?.path) choose(first);
    else { refreshScene(); drawSide(); drawStage(); loadSong(); }
    known = new Set(everyClip().map((clip) => clip.id));
    packs.restore().then(matchClips);
    store.ready().then(() => { if (!versions.length && !closed && stage.querySelector('.empty')) drawStage(); });
    Promise.all([fontsReady, loadFonts()]).then(() => { if (!closed) { studio?.drawAll(); drawAll(); } });
  }

  return () => {
    closed = true;
    letGo();
    stop();
    closeStudio();
    store.flush();
    leaveLyrics();
    cancelAnimationFrame(frame);
    watch.disconnect();
    resize.disconnect();
    document.removeEventListener('keydown', keys);
    addDropped = () => {};
    unwatch();
    unlisten();
    // Başka sayfadayken önizleme kareleri bellekte (ve ekran kartında) durmaz.
    theatre.close();
    reel.trim(0);
    release();
  };
}
