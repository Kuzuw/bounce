/**
 * Visualizer: Signalform (github.com/Kuzuw/signalform, MIT) burada çalışır. Basit kipte görünüm, renk ve tepki
 * bu panelden seçilir; gelişmiş kipte Signalform'un kendi masası bütünüyle açılır.
 */
import { tx } from './words.js';
import { load, stopAll } from './audio.js';
import { call, saveFile, writeFile } from './backend.js';
import { wavOf } from './beat/video.js';
import { attempt, baseName, el, icon, iconButton, toast } from './dom.js';
import { begin } from './jobs.js';
import * as library from './library.js';
import { isFull, modeSwitch } from './mode.js';
import * as player from './player.js';
import { hitsIn } from './shorts/hits.js';
import { writeMp4 } from './shorts/mp4.js';
import * as packs from './shorts/packs.js';
import { startOn } from './shorts/plan.js';
import { encodeSound, shelf } from './shorts/render.js';

/** [kimlik, ad, ne yapar]; kimlikler Signalform'un modülleri. */
const LOOKS = [
  ['aura', 'Aura', tx('Nefes alan ışık halkası')], ['tunnel', tx('Tünel'), tx('Her vuruş üstüne gelen halkalar')], ['oscillon', 'Oscillon', tx('Fosfor ışığından dönen kabuk')], ['ferro', 'Ferro', tx('Kick’te birleşen siyah sıvı')],
  ['discharge', tx('Şimşek'), tx('Kick yırtar, trampet ark atar')], ['horizon', tx('Ufuk'), tx('Spektrumdan dağlar, batan güneş')], ['familiar', tx('Yaratık'), tx('Yüz bin ışık noktası')], ['halo', tx('Hale'), tx('Her vuruşta bir halka fırlar')],
  ['oscilloscope', tx('Osiloskop'), tx('Gerçek ışınlı tüp')], ['spectre', tx('Spektrum'), tx('Prizma renginde çizgiler')], ['waveform', tx('Dalga'), tx('Akan kalın dalga formu')], ['cells', tx('Hücreler'), tx('Kıpırdayan vitray')],
  ['flowfield', tx('Akıntı'), tx('Rüzgârla akan parçacıklar')], ['strings', tx('Teller'), tx('Vuruşta çekilen teller')], ['stroke', tx('Işık kalemi'), tx('Uzun pozlama çizgisi')], ['fractal', tx('Fraktal'), tx('Kendini tekrar eden ağ')],
  ['lissajous', 'Lissajous', tx('Perdeyi izleyen düğüm')], ['grain', tx('Toz'), tx('Bas salladıkça dağılan toz')], ['trace', tx('İz'), tx('Sesin ham çizgisi')], ['ascii', 'ASCII', tx('Terminal harfleri')],
];
/** Birkaç modülden kurulu hazır sahneler; anahtarlar Signalform'daki adları. */
const SCENES = {
  'Phosphor Room': tx('Fosfor oda'), 'Three Cards': tx('Üç kart'), 'Storm Shell': tx('Fırtına'), 'Long Exposure': tx('Uzun pozlama'), Magnetic: tx('Manyetik'), Paper: tx('Kâğıt'), 'Vertical Story': tx('Dikey hikâye'),
  Hyperspace: tx('Hiperuzay'), 'Sunset Run': tx('Gün batımı yolu'), 'Late Night TV': tx('Gece TV’si'), 'Kaleido Club': tx('Kaleydoskop'), 'Stained Glass': tx('Vitray'),
};
const COLORS = [tx('Fosfor'), tx('Kor'), tx('Buz'), 'Neon', tx('Gün batımı'), tx('Altın'), 'Pastel', tx('Tek renk')];
const LENGTHS = [['tam', tx('Bütün şarkı')], ['30', tx('En iyi 30 sn')], ['15', tx('En iyi 15 sn')]];
const saved = JSON.parse(localStorage.getItem('visual') ?? '{}');
let options = { look: 'aura', color: -1, react: 1, glow: 0, aspect: '9:16', length: '15', fps: 60, ...saved };
const remember = () => localStorage.setItem('visual', JSON.stringify(options));
let track = null;

/** Signalform'un dosya kapısı. Kayıtları Bounce'un verisinde, videoları kullanıcının seçtiği klasörde durur. */
let kept = null, writing;
const store = {
  async get(name) { kept ??= (await call('data_load', { name: 'visual' }).catch(() => null)) ?? {}; return kept[name] ?? null; },
  async set(name, data) { kept = { ...kept, [name]: data }; clearTimeout(writing); writing = setTimeout(() => call('data_save', { name: 'visual', value: kept }).catch(() => {}), 500); return true; },
};
/** Videonun gideceği klasör sorusu. */
export const where = { pick: () => call('folder_pick') };
const jobs = new Map();
/** Sayfanın yeri. Çerçeve yerinden oynarsa baştan açılır; video çıkarken sayfa burada gizlenir, silinmez. */
const host = document.getElementById('visual');
/** Gizlenmiş ama videosu süren sayfaya dönüş. */
let parked = null;
let serial = 0;
const clean = (name) => name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Visualizer';
function bridge(simple, onsaved, { started, progress, folderOf }) {
  const style = getComputedStyle(document.documentElement), color = (name) => style.getPropertyValue(name).trim();
  return {
    native: true, simple,
    colors: { '--bg': color('--ink'), '--panel': color('--ink'), '--panel-2': color('--raised'), '--panel-3': color('--hover'), '--line': color('--line'), '--line-2': color('--line'), '--fg': color('--text'), '--muted': color('--dim'), '--on': color('--lime'), '--on-ink': color('--on'), '--accent': color('--lime'), '--ui': '"Instrument Sans", "Segoe UI", sans-serif' },
    info: async () => ({ version: '2.3.0', platform: 'win32' }),
    requestMic: async () => true,
    store,
    file: { saveText: (text, name, kind, ext) => attempt(() => saveFile(`${clean(name)}.${ext}`, text)), pathFor: () => '', readAudio: async () => null },
    scene: {
      export: (scene) => attempt(() => saveFile(`${clean(scene.name || 'Sahne')}.sfscene`, JSON.stringify(scene, null, 2))),
      import: () => new Promise((resolve) => el('input', { type: 'file', accept: '.sfscene,.json', async onchange() { try { resolve(JSON.parse(await this.files[0].text())); } catch { resolve({ error: tx('Bu dosya bir Signalform sahnesi değil.') }); } } }).click()),
    },
    rec: {
      async begin({ ext }) { const id = `r${++serial}`; jobs.set(id, { ext, parts: [] }); return { id, finalExt: ext }; },
      async chunk(id, bytes) { jobs.get(id)?.parts.push(new Blob([bytes])); return true; },
      async end(id, name) {
        const one = jobs.get(id);
        jobs.delete(id);
        const folder = one && await attempt(() => where.pick());
        return folder ? attempt(() => writeFile(folder, `${clean(name)}.${one.ext}`, new Blob(one.parts))) : null;
      },
      async abort(id) { jobs.delete(id); return true; },
      reveal: (path) => attempt(() => call('track_reveal', { path })),
    },
    render: {
      mp4: true, started, progress,
      async begin({ fps, rate, channels, samples }) { const id = `v${++serial}`; jobs.set(id, { rate, channels, samples, sound: [], track: { scale: fps, samples: [], store: shelf(), video: {} } }); return { id }; },
      chunk(id, data, key, meta, width, height) {
        const one = jobs.get(id);
        if (!one) return;
        one.track.samples.push({ size: data.length, duration: 1, key });
        one.track.store.add(data);
        const own = meta?.decoderConfig?.description;
        Object.assign(one.track.video, { width, height, ...(own && { description: new Uint8Array(own.buffer ?? own).slice() }) });
      },
      video: async () => true,
      async audio(id, bytes) { jobs.get(id)?.sound.push(new Float32Array(bytes)); return true; },
      async end(id, name) {
        const one = jobs.get(id);
        jobs.delete(id);
        if (!one?.track.samples.length) return { error: tx('Video hazırlanamadı') };
        const tracks = [one.track], length = one.sound.reduce((sum, part) => sum + part.length / one.channels, 0);
        if (length) {
          const sound = new AudioBuffer({ length, sampleRate: one.rate, numberOfChannels: one.channels });
          let at = 0;
          for (const part of one.sound) { for (let c = 0; c < one.channels; c++) { const out = sound.getChannelData(c); for (let i = c, k = at; i < part.length; i += one.channels, k++) out[k] = part[i]; } at += part.length / one.channels; }
          tracks.push(await encodeSound(sound));
        }
        const folder = await folderOf();
        if (!folder) return { path: null };
        const path = await writeFile(folder, `${clean(name.replace(' · Signalform', ' - visualizer'))}.mp4`, writeMp4(tracks));
        onsaved(path);
        return { path };
      },
      async abort(id) { jobs.delete(id); return true; },
    },
    output: { backends: async () => [], start: async () => ({ ok: false, errors: [], active: [] }), stop: async () => true, frame: () => {} },
    onMenu: () => {}, onRecStatus: () => {},
  };
}

export function show(view, navigate) {
  player.dismiss();
  stopAll();
  if (parked) return parked();
  /** `live`: çıkan video, { job, bar }. `aim`: gideceği klasör, baştan seçildiyse. */
  let closed = false, desk = null, ready = null, live = null, asking = false, aim = null, meters;
  const side = el('aside'), stage = el('div.visual-stage'), page = el('section.shorts.visual', {}, side, stage);
  const songs = () => library.all().filter((one) => one.analysis?.audible);
  track = songs().find((one) => one.path === track?.path) ?? player.chosen() ?? songs()[0] ?? null;
  if (track && !track.analysis?.audible) track = songs()[0] ?? null;

  function onsaved(path) {
    toast(tx('Video kaydedildi'), { action: tx('Shorts’ta kullan'), run: async () => {
      const files = await attempt(() => call('media_allow', { paths: [path] }));
      if (!files?.length) return;
      packs.fill('gorsel', 'Visualizer', files);
      navigate('shorts', track);
    } });
  }

  // --- Çıkan video: sayfadan çıkılsa da sürer ---
  function started(job) {
    live = { job, bar: begin(track ? tx`${baseName(track.name)} videosu` : 'Visualizer', () => job.cancel()) };
    const mine = live;
    drawSide();
    job.result.catch(() => {}).finally(() => { if (live === mine) finished(); });
  }
  const progress = ({ p, eta, saving }) => live?.bar.step(p * 100, saving ? tx('Dosya yazılıyor') : tx`%${Math.round(p * 100)}${eta > 1 ? tx`, ${Math.ceil(eta)} sn kaldı` : ''}`);
  function finished() {
    live?.bar.end();
    live = aim = null;
    asking = false;
    if (parked === enter) { parked = null; dispose(); } else drawSide();
  }

  // --- Masa ---
  function openDesk() {
    // Çerçeve gidince içindeki iş de yarım kalır.
    if (live) { live.job.cancel(); finished(); }
    window.__gorsel = bridge(!isFull(), onsaved, { started, progress, folderOf: () => aim ?? where.pick() });
    const frame = el('iframe', { src: '/signalform/index.html', title: 'Visualizer', allow: 'autoplay; microphone; display-capture; fullscreen' });
    stage.replaceChildren(frame);
    desk = null;
    ready = new Promise((resolve, reject) => {
      const began = performance.now();
      const look = () => {
        if (closed || !frame.isConnected) return;
        const inside = frame.contentWindow;
        if (inside?.__ready && inside.signalform?.stage) { desk = { app: inside.signalform, ...inside.masa }; resolve(desk); } else if (performance.now() - began > 20000) reject(tx('Visualizer açılamadı. Sayfadan çıkıp yeniden gir.'));
        else setTimeout(look, 60);
      };
      look();
    });
    attempt(async () => { await ready; if (!isFull()) dress(); await loadSong(); });
  }

  /** Seçilen bölümün başı ve sonu. */
  function partOf(buffer) {
    const { seconds, highlight_15: short, highlight_30: long } = track.analysis;
    if (options.length === 'tam' || seconds <= Number(options.length)) return { start: 0, end: seconds };
    const best = options.length === '15' ? short : long, length = Number(options.length);
    const start = startOn(best?.start ?? 0, hitsIn(buffer, { start: 0, end: seconds }));
    return { start: Math.max(0, Math.min(start, seconds - length)), end: Math.min(seconds, Math.max(0, start) + length) };
  }
  let loading = 0;
  async function loadSong() {
    if (!desk) return;
    if (!track) return desk.app.audio.useDemo();
    const mine = ++loading, { app } = desk;
    const buffer = await attempt(() => load(track));
    if (closed || !buffer || mine !== loading) return;
    const { start, end } = partOf(buffer), rate = buffer.sampleRate, from = Math.floor(start * rate), count = Math.max(1, Math.floor(end * rate) - from);
    const piece = new AudioBuffer({ length: count, sampleRate: rate, numberOfChannels: Math.min(2, buffer.numberOfChannels) });
    for (let c = 0; c < piece.numberOfChannels; c++) piece.copyToChannel(buffer.getChannelData(c).subarray(from, from + count), c);
    await app.audio.useFile(new File([wavOf(piece)], `${baseName(track.name)}.wav`, { type: 'audio/wav' }));
    if (closed) return app.audio.media?.pause();
    app.audio.media.loop = true;
    drawSide();
  }

  // --- Basit kip: tek görünüm, renk, tepki ---
  function dress() {
    if (!desk) return;
    const { app, byId, PALETTES, applyPalette, STARTERS } = desk;
    const starter = STARTERS.find(({ name }) => name === options.look);
    const scene = starter ? structuredClone(starter.scene) : { widgets: [{ module: options.look, rect: { x: 0, y: 0, w: 1, h: 1 }, opacity: 1, blend: 'normal', visible: true, bg: { mode: 'solid', tone: 'dark' }, radius: 0, params: {} }] };
    app.stage.setScene({ ...scene, name: starter?.name ?? options.look, aspect: options.aspect });
    for (const one of app.stage.widgets) if (options.color >= 0) applyPalette(byId[one.module], one.params, PALETTES[options.color]);
    tune();
  }
  function tune() {
    if (!desk) return;
    for (const one of desk.app.stage.widgets) Object.assign(one.fx, { react: options.react, glow: options.glow });
    desk.app.stage.changed(true);
  }
  function shuffle() {
    if (!desk) return;
    for (const one of desk.app.stage.widgets) desk.randomize(desk.byId[one.module], one.params);
    desk.app.stage.changed(true);
  }
  const pick = (values, run) => { options = { ...options, ...values }; remember(); run?.(); drawSide(); };

  // --- Video çıkarma ---
  async function save() {
    if (!desk || live || asking) return;
    asking = true;
    // Yer baştan sorulur; video biterken başka sayfada olunabilir.
    aim = await attempt(() => where.pick()) ?? null;
    if (aim && !closed) {
      await attempt(async () => (await desk.renderExact(desk.app, { source: 'stage', height: 1080, fps: options.fps, audio: true }, () => {})).result);
    }
    asking = false;
    aim = null;
  }

  const playing = () => Boolean(desk?.app.audio.playing);
  const toggle = () => { const media = desk?.app.audio.media; if (!media) return; if (media.paused) { stopAll(); desk.app.audio.resume(); media.play(); } else media.pause(); setTimeout(drawPlay, 60); };
  const playButton = el('button.play', { onclick: toggle, ariaLabel: tx('Çal veya duraklat') });
  const drawPlay = () => playButton.replaceChildren(icon(playing() ? 'pause' : 'play'));
  const chips = (key, list, run) => el('div.chips', {}, list.map(([value, name, hint]) => el('button', { title: hint ?? null, ariaPressed: options[key] === value, onclick: () => pick({ [key]: value }, run) }, name)));
  function drawSide() {
    if (closed) return;
    const top = side.scrollTop, list = songs();
    page.classList.toggle('wide', isFull());
    const slider = (key, name, [min, max, step], show) => el('label.slider', {}, name, el('input', { type: 'range', min, max, step, value: options[key], oninput() { options = { ...options, [key]: Number(this.value) }; this.nextElementSibling.textContent = show(options[key]); remember(); tune(); } }), el('output', {}, show(options[key])));
    const percent = (value) => tx`%${Math.round(value * 100)}`;
    side.replaceChildren(...[
      el('div.row', {}, el('h1.grow', {}, 'Visualizer'), modeSwitch(() => { drawSide(); openDesk(); })),
      el('h2', {}, tx('Şarkı')),
      list.length ? el('div.row', {}, playButton, el('select.grow', { ariaLabel: tx('Şarkı'), onchange() { track = library.find(this.value); loadSong(); } }, list.map((one) => el('option', { value: one.path, selected: one.path === track?.path }, one.name)))) : el('p.dim', {}, tx('Kütüphanede şarkı yok, örnek beat çalıyor.')),
      track && chips('length', LENGTHS, loadSong),
      ...(isFull() ? [] : [
        el('h2', {}, tx('Görünüm')),
        el('div.visual-looks', {}, LOOKS.map(([id, name, hint]) => el('button', { title: hint, ariaPressed: options.look === id, onclick: () => pick({ look: id }, dress) }, el('img', { src: `gorsel/${id}.jpg`, alt: '', loading: 'lazy' }), el('span', {}, name)))),
        desk && el('details', { open: desk.STARTERS.some(({ name }) => name === options.look) }, el('summary', {}, tx('Hazır sahneler')), el('div.chips', {}, desk.STARTERS.map(({ name }) => el('button', { ariaPressed: options.look === name, onclick: () => pick({ look: name }, dress) }, SCENES[name] ?? name)))),
        el('h2', {}, tx('Renk')),
        el('div.row.wrap.visual-colors', {}, el('button', { ariaPressed: options.color < 0, onclick: () => pick({ color: -1 }, dress) }, tx('Kendi rengi')), (desk?.PALETTES ?? []).map(({ colors }, i) => { const button = el('button.swatch', { title: COLORS[i], ariaLabel: COLORS[i], ariaPressed: options.color === i, onclick: () => pick({ color: i }, dress) }); button.style.background = `linear-gradient(135deg, ${colors.slice(0, 3).join(', ')})`; return button; }), iconButton('dice', tx('Ayarları karıştır'), shuffle)),
        slider('react', tx('Müziğe tepki'), [0, 2, 0.05], percent), slider('glow', tx('Parıltı'), [0, 1, 0.05], percent),
        el('h2', {}, tx('Boyut')),
        chips('aspect', [['9:16', tx('Dikey')], ['1:1', tx('Kare')], ['16:9', tx('Yatay')]], () => desk?.app.stage.setAspect(options.aspect)),
        chips('fps', [[60, '60 kare'], [30, '30 kare']]),
        el('div.produce', {}, live ? live.bar.view() : el('button.main', { onclick: save, disabled: !desk || !track }, tx('Videoyu kaydet'))),
      ]),
    ].flat().filter(Boolean));
    side.scrollTop = top;
    drawPlay();
  }

  const keys = (event) => { if (event.key !== ' ' || event.target.closest?.('input, textarea, select, button')) return; event.preventDefault(); toggle(); };
  function dispose() {
    closed = true;
    stage.replaceChildren();
    page.remove();
    delete window.__gorsel;
  }
  /** Sayfayı gösterir, çıkarken çağrılacak işlevi döndürür. */
  function enter() {
    parked = null;
    view.replaceChildren();
    host.hidden = false;
    drawSide();
    meters = setInterval(drawPlay, 700);
    document.addEventListener('keydown', keys);
    return () => {
      host.hidden = true;
      clearInterval(meters);
      document.removeEventListener('keydown', keys);
      desk?.app.audio.media?.pause();
      if (live) parked = enter; else dispose();
    };
  }
  host.replaceChildren(page);
  const leave = enter();
  openDesk();
  return leave;
}
