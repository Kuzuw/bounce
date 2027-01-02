/** Editör > Video: FilmCraft montaj masası. Kurgu burada, bitmiş videoyu çıkarmak bilgisayardaki motorda. */
import { tx, locale } from './words.js';
import { call, listen, saveFile, writeFile } from './backend.js';
import { stopAll } from './audio.js';
import { accent, attempt, el, toast } from './dom.js';
import { begin } from './jobs.js';
import { confirmDownload } from './storage.js';
import { deep } from './theme.js';
import { openVideo, closeVideo } from './shorts/footage.js';
import { makePiece, pieceKey } from './shorts/pieces.js';

const HOME = 'http://montaj.localhost';
const PIECE = 16 * 1024 * 1024;
/** Masanın zaman birimi: saniyede bu kadar. */
const TICKS = 254016000000;
/** Bundan büyüğü sayfaya taşınmaz; masada kendi menüsünden eklenebilir. */
const HEAVY = 900 * 1024 * 1024;
const box = document.getElementById('montage');

let frame = null, opening = null, asked = 0, dirty = false, watching = 0;
let project = { path: null, name: tx('Montaj') };
const waiting = new Map();
/** Masadaki dosya yolu -> bilgisayardaki gerçek yolu. */
const media = new Map();
/** Kendi istediğimiz kopyalar, kullanıcının kaydetmesiyle karışmasın. */
const snapshots = new Map();
let onReady = () => {}, onBroken = () => {};

const note = el('span.dim');
const say = (text) => { note.textContent = text; };
const title = el('input.title', { ariaLabel: tx('Projenin adı'), maxLength: 80, oninput() { project.name = this.value.trim() || tx('Montaj'); } });

addEventListener('message', ({ source, origin, data }) => {
  if (!frame || source !== frame.contentWindow || origin !== HOME || !data?.montaj) return;
  if (data.montaj === 'answer') {
    const reply = waiting.get(data.id);
    waiting.delete(data.id);
    if (reply) data.error === undefined ? reply.resolve(data.value) : reply.reject(data.error);
  } else if (data.montaj === 'ready') onReady();
  else if (data.montaj === 'broken') onBroken(data.text);
  else if (data.montaj === 'dirty') dirty = data.dirty;
  else if (data.montaj === 'save') received(data);
});
function ask(what, data = {}) {
  return new Promise((resolve, reject) => {
    waiting.set(++asked, { resolve, reject });
    frame.contentWindow.postMessage({ do: what, id: asked, ...data }, HOME);
  });
}
const run = (command, values) => ask('execute', { command, values });
const tryRun = (command, values) => run(command, values).catch((error) => { console.warn(command, error); return null; });

/** Masa kapalıysa açar; sekmeler arasında gezinirken açık kalır, iş kaybolmaz. */
function open() {
  opening ??= new Promise((resolve, reject) => {
    onReady = () => {
      // Çökünce ya da yenilenince masadaki dosyalar gider, eşleştirme de sıfırlanır.
      media.clear();
      for (const { reject: fail } of waiting.values()) fail(tx('Montaj masası yeniden açıldı'));
      waiting.clear();
      run('prefs.set', { key: 'appearance.highlightColor', value: deep(accent()) }).catch(() => {});
      resolve();
    };
    onBroken = (text) => { opening = null; reject(tx`Montaj masası açılamadı: ${text}`); };
    frame = el('iframe', { title: tx('Montaj masası'), allow: 'fullscreen; clipboard-read; clipboard-write; autoplay', src: `${HOME}/index.html?home=${encodeURIComponent(location.origin)}` });
    box.append(frame);
  });
  return opening;
}

async function fileOf({ path, name, size }) {
  const parts = [];
  for (let at = 0; at < size; at += PIECE) {
    parts.push(new Blob([await call('montage_read', { path, at, length: PIECE })]));
    if (size > PIECE * 3) say(tx`${name} masaya geliyor, %${Math.round((Math.min(size, at + PIECE) / size) * 100)}`);
  }
  // Aynı adlı iki dosya birbirinin üstüne binmesin.
  let own = name;
  for (let i = 2; media.has(`/files/${own}`) && media.get(`/files/${own}`) !== path; i++) own = name.replace(/(\.[^.]+)?$/, ` ${i}$1`);
  return new File(parts, own);
}
/** Bilgisayardaki dosyaları masaya koyar; yol -> { item, path } döndürür. `quiet`: alınamayanı çağıran halleder. */
async function bring(pieces, quiet = false) {
  const placed = new Map();
  for (const piece of pieces) {
    const known = [...media].find(([, real]) => real === piece.path);
    if (known && placed.has(piece.path)) continue;
    if (piece.size > HEAVY) { toast(tx`${piece.name} çok büyük, masaya alınmadı`, { error: true }); continue; }
    say(tx`${piece.name} masaya geliyor`);
    const file = await fileOf(piece);
    const { items, errors, paths } = await ask('import', { files: [file] });
    if (errors?.length && !quiet) toast(tx`${piece.name} açılamadı: ${errors[0]?.error ?? errors[0]?.message ?? errors[0]}`, { error: true });
    for (const path of paths ?? []) media.set(path, piece.path);
    placed.set(piece.path, { item: items?.[0], path: paths?.[0] });
  }
  say('');
  return placed;
}

// --- Kaydetme ---
const isProject = (name) => /\.fcproj$/i.test(name);
/** Projenin yazısı; dosya yolları bilgisayardaki gerçek yerlerini gösterir. */
async function realize(text) {
  const used = new Set([...text.matchAll(/"(\/files\/(?:[^"\\]|\\.)*)"/g)].map(([whole]) => JSON.parse(whole)));
  for (const path of used) {
    if (media.has(path)) continue;
    // Kullanıcının masaya kendi bıraktığı dosyanın yerini bilemeyiz; bir kopyası montaj klasöründe durur.
    const bytes = await ask('read', { path }).catch(() => null);
    if (!bytes) continue;
    say(tx`${path.split('/').at(-1)} projenin yanına kopyalanıyor`);
    media.set(path, await writeFile(await call('montage_folder', { inner: tx('Medya') }), path.split('/').at(-1), new Blob([bytes])));
  }
  let real = text;
  for (const [path, place] of media) real = real.replaceAll(JSON.stringify(path), JSON.stringify(place));
  say('');
  return real;
}
async function received({ name, bytes }) {
  const own = snapshots.get(name.split('/').at(-1));
  if (own) { snapshots.delete(name.split('/').at(-1)); return own(new TextDecoder().decode(bytes)); }
  if (isProject(name)) return keep(new TextDecoder().decode(bytes));
  // Kare, altyazı, ses gibi masanın kendi çıkardığı dosyalar.
  const path = await attempt(() => saveFile(name.split('/').at(-1), new Blob([bytes])));
  if (path) toast(tx('Kaydedildi'), { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path })) });
}
async function snapshot() {
  const name = `bounce-${++asked}.fcproj`;
  const text = new Promise((resolve) => snapshots.set(name, resolve));
  await run('file.saveCopy', { path: `/${name}` });
  return text;
}
async function keep(text) {
  const path = await attempt(async () => call('montage_save', { path: project.path, name: project.name, text: await realize(text) }));
  if (!path) return;
  project.path = path;
  dirty = false;
  toast(tx('Proje kaydedildi'), { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path })) });
}
const save = () => attempt(async () => keep(await snapshot()));

async function openProject() {
  const found = await attempt(() => call('montage_open', { path: null }));
  if (!found) return;
  await attempt(async () => {
    const paths = [...new Set([...found.text.matchAll(/"path":("(?:[A-Za-z]:|\\\\\\\\)(?:[^"\\]|\\.)*")/g)].map(([, path]) => JSON.parse(path)))];
    const pieces = await call('montage_media', { paths });
    await tryRun('file.newProject', { name: found.name });
    media.clear();
    await bring(pieces);
    let text = found.text;
    for (const [path, place] of media) text = text.replaceAll(JSON.stringify(place), JSON.stringify(path));
    await ask('open', { name: `${found.name}.fcproj`, bytes: new TextEncoder().encode(text).buffer });
    project = { path: found.path, name: found.name };
    title.value = found.name;
    if (pieces.length < paths.length) toast(tx`${paths.length - pieces.length} dosya eski yerinde yok, masada boş görünür`, { error: true });
  });
  say('');
}

// --- Videoyu çıkarma ---
const KINDS = [
  ['iyi', tx('Yüksek kalite (MP4)'), { format: 'h264', hardwareEncoding: 'auto', bitrateMode: 'vbr1Pass', bitrateKbps: 16000 }, 'mp4'],
  ['usta', tx('En yüksek kalite (MP4)'), { format: 'h264', hardwareEncoding: 'off', bitrateMode: 'crf', crf: 16 }, 'mp4'],
  ['kucuk', tx('Küçük dosya (MP4)'), { format: 'h264', hardwareEncoding: 'auto', bitrateMode: 'vbr1Pass', bitrateKbps: 6000 }, 'mp4'],
  ['prores', tx('Yeniden kurgulamak için (ProRes)'), { format: 'prores', proresProfile: 'hq' }, 'mov'],
  ['ses', tx('Yalnız ses (WAV)'), { format: 'wav' }, 'wav'],
];
const kind = el('select', { ariaLabel: tx('Çıkış biçimi'), onchange() { localStorage.setItem('montaj-bicim', this.value); } }, KINDS.map(([id, name]) => el('option', { value: id }, name)));
kind.value = localStorage.getItem('montaj-bicim') ?? 'iyi';
const exportButton = el('button.main', { onclick: exportVideo }, tx('Videoyu çıkar'));
let exporting = false;
listen('montage-progress', (mb) => { if (exporting) exporting(mb); });

async function exportVideo() {
  if (exporting) { call('lyrics_cancel'); return; }
  const [, , settings, extension] = KINDS.find(([id]) => id === kind.value) ?? KINDS[0];
  const began = performance.now();
  let written = 0;
  const job = begin(tx`${project.name} videosu`, () => call('lyrics_cancel'));
  const show = () => {
    const text = tx`Video hazırlanıyor, ${Math.round((performance.now() - began) / 1000)} sn${written ? `, ${written.toLocaleString(locale)} MB` : ''}`;
    say(text);
    job.step(null, text);
  };
  exporting = (mb) => { written = mb; show(); };
  exportButton.textContent = tx('Durdur');
  const clock = setInterval(show, 1000);
  show();
  await attempt(async () => {
    const text = await realize(await snapshot());
    const folder = await call('montage_folder', { inner: null });
    const stamp = new Date().toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/[^0-9]+/g, '-');
    const name = project.name.replace(/[\\/:*?"<>|]/g, '_');
    const path = await call('montage_export', { text, target: `${folder}\\${name} ${stamp}.${extension}`, settings });
    toast(tx`Video hazır, ${Math.round((performance.now() - began) / 1000)} saniye sürdü`, { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path })) });
  });
  clearInterval(clock);
  job.end();
  exporting = false;
  exportButton.textContent = tx('Videoyu çıkar');
  say('');
}
/** Masanın kendi "Dışa Aktar" penceresi H.264 yazamıyor; kullanıcı orada takılırsa doğru düğmeyi gösterir. */
const told = new Set();
async function watch() {
  const jobs = await tryRun('jobs.list');
  for (const job of jobs ?? []) {
    if (told.has(job.id) || !/thread pool|not available/i.test(JSON.stringify(job))) continue;
    told.add(job.id);
    toast(tx('Bitmiş video için üstteki “Videoyu çıkar” düğmesini kullan, ekran kartıyla çok daha hızlı'), { action: tx('Videoyu çıkar'), run: exportVideo });
  }
}

// --- Sayfa ---
let bar;
function drawBar() {
  bar ??= el('div.montage-bar');
  title.value = project.name;
  bar.replaceChildren(el('button', { onclick: async () => { const pieces = await attempt(() => call('montage_media', { paths: null })); if (pieces?.length) attempt(() => bring(pieces)); } }, tx('Dosya ekle')),
    el('button', { onclick: openProject }, tx('Proje aç')), el('button', { onclick: save }, tx('Kaydet')), title, note, el('span.grow'), kind, exportButton);
  if (!bar.isConnected) box.prepend(bar);
}

/** Masa inmemişse indirme teklifini `view` içine çizer. */
export function show(view) {
  let closed = false;
  stopAll();
  const start = async () => {
    if (closed) return;
    view.replaceChildren();
    drawBar();
    box.hidden = false;
    say(tx('Montaj masası açılıyor…'));
    const done = await attempt(async () => { await open(); return true; });
    say('');
    if (done && !closed) { clearInterval(watching); watching = setInterval(watch, 3000); pending?.(); }
    if (!done) { frame?.remove(); frame = null; }
  };
  const offer = (state) => {
    const meter = el('progress', { max: 100, value: 0 }), text = el('p.dim');
    const button = el('button.main', { async onclick() {
      if (!await confirmDownload(tx('Montaj masası'), state.megabytes, 240)) return;
      button.disabled = true;
      working.hidden = false;
      let live = true;
      const job = begin(tx('Montaj masası iniyor'), () => call('lyrics_cancel'));
      listen('lyrics-progress', ([step, percent]) => { if (!live) return; meter.value = percent; text.textContent = step === 'check' ? tx('İnen dosya doğrulanıyor…') : tx`İniyor, %${percent}`; job.step(percent, text.textContent); });
      const done = await attempt(async () => { await call('montage_download'); return true; });
      live = false;
      job.end();
      if (closed) return;
      button.disabled = false;
      working.hidden = true;
      if (done) start();
    } }, tx('İndir ve aç'));
    const working = el('div.panel', { hidden: true }, text, meter, el('div', {}, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur'))));
    view.replaceChildren(el('section.page', {}, el('div.empty', {}, el('h1', {}, tx('Montaj masası')),
      el('p.dim', {}, tx`Çok kanallı kurgu, geçişler, efektler, renk, yazı ve anahtar kareler. Açık kaynak FilmCraft’ın Türkçe hâli Bounce’un içinde çalışır; videoların bilgisayarından çıkmaz. Bir kez ${state.megabytes} MB iner, hangi diske ineceğini sen seçersin.`), button, working)));
  };
  (async () => {
    if (frame) return start();
    const state = await attempt(() => call('montage_status'));
    if (!state || closed) return;
    if (state.ready) start();
    else offer(state);
  })();
  return () => { closed = true; box.hidden = true; clearInterval(watching); };
}
/** Kaydedilmemiş iş varken Bounce kapanırsa diye: gizlenirken sessizce saklanır. */
export const isDirty = () => dirty;

// --- Shorts'tan gelen video ---
let pending = null;
const wait = (work) => { pending = () => { pending = null; work(); }; };

/**
 * Videoyu kesimleriyle birlikte masaya dizer: her kesim ayrı klip, şarkı kendi kanalında,
 * her söz satırı düzenlenebilir yazı. Sayfa Video'ya geçince başlar. `clips` sonradan gelecek bir liste de olabilir.
 */
export function send({ name, song, part, cuts, clips, lines, beats, size: [width, height] }) {
  wait(() => attempt(async () => {
    say(tx('Görüntüler hazırlanıyor'));
    const byId = new Map((await clips).map((clip) => [clip.id, clip]));
    // Masa kare kare çalışır; yan yana iki parça aynı kareyi istemesin diye her an kareye yuvarlanır.
    const even = (at) => Math.round(at * 30) / 30;
    const used = cuts.map((cut, i) => {
      const clip = byId.get(cut.clip), at = even(cut.at), end = even(cuts[i + 1]?.at ?? part.end - part.start);
      return { cut: { ...cut, at }, clip, length: Math.min(end - at, clip?.still || clip?.scene ? Infinity : clip?.seconds ?? 0) };
    }).filter(({ cut, clip, length }) => clip?.segments[cut.segment] && length > 0);
    const paths = [...new Set([song, ...used.map(({ clip }) => clip.path).filter(Boolean)])];
    // Masa dosyayı belleğe alır; sığmayan filmin yalnızca kullanılan çekimleri gider.
    let room = HEAVY;
    const pieces = (await call('montage_media', { paths })).filter(({ path, size }) => path === song || (size <= room && (room -= size, true)));
    if (!project.path && !dirty) project.name = name;
    title.value = project.name;
    const placed = await bring(pieces, true);
    const ready = await cutPieces(used.filter(({ clip }) => placed.get(clip.path)?.item === undefined), [width, height]);
    say(tx('Kesimler diziliyor'));
    await run('file.newSequence', { name, width, height, fps: 30, video: 3, audio: 2 });
    const sizes = new Map();
    for (const { clip } of used) {
      if (sizes.has(clip.path) || clip.still || placed.get(clip.path)?.item === undefined) continue;
      // Oynatıcının açamadığını masa açabilir; boyu bilinmeyen klip kareye sığdırılır.
      const video = await openVideo(clip.path).catch(() => null);
      sizes.set(clip.path, video && [video.videoWidth, video.videoHeight]);
      if (video) closeVideo(video);
    }
    /** Kesimin masadaki dosyası, içindeki başlangıcı, boyu ve kırpılacak yeri. */
    const sourceOf = ({ cut, clip, length }) => {
      const item = placed.get(clip.path)?.item, piece = ready.get(pieceKey(cut, clip));
      if (item === undefined) return piece && { item: piece.item, from: piece.from(cut), size: piece.size, crop: null };
      const { start, length: room } = clip.segments[cut.segment];
      const from = clip.still ? 0 : clip.span ? Math.max(0, cut.at - clip.span[0]) : start + Math.max(0, Math.min(cut.shift ?? 0, room - length));
      return { item, from, size: sizes.get(clip.path), crop: clip.crop };
    };
    // Komutlar sırayla işlenir; cevabı tek tek beklemeden yollanınca dizmesi on kat hızlı.
    const laid = await Promise.all(used.map(async (one) => {
      const { cut, length } = one, source = sourceOf(one);
      if (!source) return false;
      const done = await tryRun('timeline.place', { item: source.item, track: 'V1', seconds: cut.at, sourceIn: { seconds: source.from }, duration: { seconds: length }, audio: false });
      const id = done?.clips?.[0];
      if (id === undefined) return false;
      const [w, h] = source.size ?? [];
      if (!w) { await tryRun('clip.fitToFrame', { clips: [id] }); return true; }
      // Kareyi doldurur; filmin siyah şeritleri dışarıda kalır.
      const [x, y, cw, ch] = source.crop ?? [0, 0, 1, 1];
      const scale = Math.max(width / (w * cw), height / (h * ch));
      await Promise.all([
        tryRun('effects.setParam', { clip: id, effect: 'motion', param: 'scale', value: Math.round(scale * 1000) / 10 }),
        source.crop && tryRun('effects.setParam', { clip: id, effect: 'motion', param: 'position', value: [width / 2 + (0.5 - x - cw / 2) * w * scale, height / 2 + (0.5 - y - ch / 2) * h * scale] }),
      ]);
      return true;
    }));
    const music = placed.get(song)?.item;
    const sung = music !== undefined && await tryRun('timeline.place', { item: music, track: 'A1', seconds: 0, sourceIn: { seconds: part.start }, duration: { seconds: part.end - part.start }, video: false });
    const written = (await Promise.all(lines.map(async (line, i) => {
      const start = even(Math.max(0, line[0].start)), end = even(Math.min(part.end - part.start, lines[i + 1]?.[0].start ?? Infinity, line.at(-1).end + 0.35));
      if (end - start < 0.1) return false;
      const text = await tryRun('graphics.newText', { text: line.map((word) => word.text).join(' '), position: [width / 2, height * 0.56], size: Math.round(width / 13), font: 'Inter', fontStyle: 'Bold', seconds: end - start, track: 1, time: Math.round(start * TICKS), newClip: true });
      if (text) await tryRun('graphics.set', { clip: text.clip, layer: 0, props: { align: 'center', shadow: true } });
      return Boolean(text);
    }))).filter(Boolean).length;
    await Promise.all(beats.map((at) => tryRun('markers.add', { time: Math.round(at * TICKS), name: '' })));
    await tryRun('playhead.set', { seconds: 0 });
    // Bütün video zaman çizgisine sığsın.
    await ask('request', { method: 'ui.set', values: { timeline: { fit: true } } }).catch(() => {});
    const there = laid.filter(Boolean).length, empty = cuts.length - there;
    if (!sung) toast(tx('Şarkının dosyası masada açılamadı, sesi ayrıca eklemen gerek'), { error: true });
    if (!there) toast(tx('Görüntülerin hiçbiri açılamadı. Dosyaların yeri değişmiş ya da silinmiş olabilir.'), { error: true });
    else toast(tx`${there} kesim${sung ? tx(', şarkı') : ''}${written ? tx` ve ${written} söz satırı` : ''} masada.${empty ? tx` ${empty} kesimin görüntüsü açılamadı, yerleri boş.` : tx(' İstediğini kaydır, kırp, efekt ekle.')}`, { error: empty > 0 });
  }).then(() => say('')));
}

/** Masanın olduğu gibi alamadığı görüntülerin kullanılan çekimlerini ayrı klip yapıp masaya koyar; anahtar -> parça. */
async function cutPieces(uses, size) {
  const groups = Map.groupBy(uses, ({ cut, clip }) => pieceKey(cut, clip)), ready = new Map();
  let done = 0;
  for (const [key, mine] of groups) {
    say(tx`Görüntüler masaya hazırlanıyor, ${++done}/${groups.size}`);
    try {
      const { blob, kind, ...piece } = await makePiece(mine, size);
      const file = new File([blob], `${mine[0].clip.name.replace(/\.\w+$/, '').replace(/[\\/:*?"<>|]/g, '_')} ${done}.${kind}`);
      const { items, errors } = await ask('import', { files: [file] });
      if (items?.[0] === undefined) throw errors?.[0]?.error ?? errors?.[0];
      ready.set(key, { ...piece, item: items[0] });
    } catch (error) { console.warn(key, error); }
  }
  return ready;
}
