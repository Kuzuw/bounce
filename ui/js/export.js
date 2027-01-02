/** Dışa aktarma: MP3 (kapak, etiketler ve sözlerle) ya da WAV; tek şarkı ya da bir sürü. */
import { tx } from './words.js';
import { release } from './audio.js';
import { call } from './backend.js';
import { coverOf, setCover } from './covers.js';
import { attempt, baseName, choice, dialog, el, field, icon, keyName, keyOf, segments, toast } from './dom.js';
import { begin } from './jobs.js';
import { keyAt, PLAIN } from './sound.js';
import * as tags from './tags.js';
import { pickFile } from './theme.js';
import { placeOf } from './timeline.js';

const KINDS = [['320', 'MP3 320'], ['v0', 'MP3 V0'], ['192', 'MP3 192'], ['wav24', 'WAV 24 bit'], ['wav16', 'WAV 16 bit']];
const HINTS = { 320: tx('En yüksek MP3 kalitesi. Mağaza, DJ ve paylaşım için.'), v0: tx('320 kadar iyi duyulur, dosyası biraz daha küçük.'), 192: tx('Hızlı göndermek için küçük dosya.'), wav24: tx('Kayıpsız. Master ya da dağıtım için.'), wav16: tx('Kayıpsız, CD biçimi.') };
let kind = localStorage.getItem('cikti-bicimi') ?? '320';
const show = (path) => attempt(() => call('track_reveal', { path }));

/** Sözler, kesilmiş şarkıdaki yeni yerleriyle: [milisaniye, satır]. */
export const lyricLines = (project, clips) => (project?.lyrics?.lines ?? []).map((line) => [clips ? placeOf(clips, line[0].start) : line[0].start, line.map((word) => word.text).join(' ')])
  .filter(([at]) => at !== undefined).map(([at, text]) => [Math.round(at * 1000), text]);

const forEngine = (values, lines = []) => ({ ...values, bpm: Number(String(values.bpm).replace(',', '.')) || null, year: String(values.year ?? ''), lines });

/** Şarkının kapağını gösteren ve değiştiren kare. */
export function coverPicker(track, changed = () => {}) {
  const box = el('div.cover-pick');
  async function draw() {
    const image = await attempt(() => coverOf(track));
    box.replaceChildren(...[
      el('button.cover-face', { type: 'button', ariaLabel: tx('Kapak seç'), onclick: pick }, image ? el('img', { src: image, alt: tx('Kapak') }) : el('span.dim', {}, icon('cover'), tx('Kapak seç'))),
      image && el('button.quiet', { type: 'button', onclick: async () => { await attempt(() => setCover(track, null)); changed(null); draw(); } }, tx('Kapağı kaldır'))].filter(Boolean));
    changed(image);
  }
  async function pick() {
    const file = await pickFile('image/*');
    if (await attempt(() => setCover(track, file)) !== undefined) draw();
  }
  box.ondragover = (event) => event.preventDefault();
  draw();
  return box;
}

/** Hızı değişen şarkının adı, temposu ve tonu da değişir. */
function atSpeed(values, speed) {
  const bpm = Number(String(values.bpm).replace(',', '.')), key = keyOf(values.key);
  return {
    ...values,
    title: `${values.title} (${speed < 1 ? 'slowed' : 'sped up'})`,
    bpm: bpm ? String(Math.round(bpm * speed)) : values.bpm,
    key: key ? keyName(keyAt(key, speed)) : values.key,
  };
}

/** `clips`: editördeki kesimler; verilmezse şarkının tamamı. `sound`: editördeki ses ayarı. */
export async function openExport(tracks, { clips, project, sound } = {}) {
  await attempt(tags.ready);
  if (tracks.length > 1) return openMany(tracks);
  const [track] = tracks;
  const saved = project ?? await attempt(() => call('project_load', { path: track.path }));
  const speed = sound?.speed ?? PLAIN.speed;
  const lines = lyricLines(saved, clips).map(([at, text]) => [Math.round(at / speed), text]);
  const known = tags.of(track);
  let values = speed === 1 ? known : atSpeed(known, speed), withLyrics = true;
  const text = (name, key, props = {}) => field(name, el('input', { value: values[key] ?? '', maxLength: 200, oninput() { values = { ...values, [key]: this.value }; }, ...props }));
  const details = el('div.export-tags', {},
    coverPicker(track),
    el('div.fields', {},
      text(tx('Şarkı'), 'title'), text(tx('Sanatçı'), 'artist', { placeholder: tx('Sahne adın') }), text(tx('Albüm'), 'album'), text(tx('Tür'), 'genre', { placeholder: tx('Türkçe Rap') }),
      el('div.row.top', {}, text(tx('Yıl'), 'year', { inputMode: 'numeric' }), text('BPM', 'bpm', { inputMode: 'decimal' }), text(tx('Ton'), 'key')),
      el('details', {}, el('summary', {}, tx('ISRC ve not')), el('div.fields', {}, text('ISRC', 'isrc', { placeholder: tx('Dağıtıcının verdiği kod') }), text(tx('Not'), 'comment'))),
      lines.length > 0 && el('label.row', {}, el('input', { type: 'checkbox', checked: true, onchange() { withLyrics = this.checked; } }), tx`Sözleri de içine koy (${lines.length} satır)`)));
  const hint = el('p.dim');
  const tell = () => { hint.textContent = HINTS[kind]; details.hidden = kind.startsWith('wav'); };
  dialog('pick.wide', (close) => [
    el('h2', {}, tx('Dışa aktar')),
    segments(kind, KINDS, (id) => { kind = id; localStorage.setItem('cikti-bicimi', id); tell(); }, tx('Biçim')),
    hint, details,
    el('div.row', {}, el('span.grow'), el('button', { onclick: () => close() }, tx('Vazgeç')), el('button.main', { async onclick() {
      this.disabled = true;
      const mp3 = !kind.startsWith('wav');
      // Yavaş ya da hızlı sürümün adı, temposu ve tonu şarkının kendisine yazılmaz.
      if (mp3) attempt(() => tags.keep(track, speed === 1 ? values : { ...values, title: known.title, bpm: known.bpm, key: known.key }));
      const name = mp3 ? [values.artist.trim(), values.title.trim()].filter(Boolean).join(' - ') : `${baseName(track.name)}${speed !== 1 ? ` (${speed < 1 ? 'slowed' : 'sped up'})` : clips || sound ? tx(' (düzenlenmiş)') : ''}`;
      const job = begin(tx`${values.title} çıkarılıyor`);
      job.step(null);
      const path = await attempt(async () => call('track_export', { path: track.path, clips: clips ?? null, sound: sound ?? null, format: kind, name, tags: mp3 ? forEngine(values, withLyrics ? lines : []) : null, cover: mp3 ? await coverOf(track) : null, folder: null }));
      job.end();
      this.disabled = false;
      if (!path) return;
      close();
      toast(tx('Kaydedildi'), { action: tx('Klasörde göster'), run: () => show(path) });
    } }, tx('Kaydet')))]);
  tell();
}

function openMany(tracks) {
  let shared = { ...tags.base() };
  const text = (name, key, placeholder) => field(name, el('input', { value: shared[key] ?? '', maxLength: 200, placeholder, oninput() { shared = { ...shared, [key]: this.value }; } }));
  const fields = el('div.fields', {}, text(tx('Sanatçı'), 'artist', tx('Sahne adın')), text(tx('Albüm'), 'album'), text(tx('Tür'), 'genre'), text(tx('Yıl'), 'year'), el('p.dim', {}, tx('Ad, BPM, ton, kapak ve sözler her şarkının kendisinden alınır.')));
  const hint = el('p.dim');
  const tell = () => { hint.textContent = HINTS[kind]; fields.hidden = kind.startsWith('wav'); };
  dialog('pick.wide', (close) => [
    el('h2', {}, tx`${tracks.length} şarkıyı dışa aktar`),
    segments(kind, KINDS, (id) => { kind = id; localStorage.setItem('cikti-bicimi', id); tell(); }, tx('Biçim')), hint, fields,
    el('div.row', {}, el('span.grow'), el('button', { onclick: () => close() }, tx('Vazgeç')), el('button.main', { async onclick() {
      const folder = await attempt(() => call('folder_pick'));
      if (!folder) return;
      close();
      const mp3 = !kind.startsWith('wav'), format = kind;
      if (mp3) attempt(() => tags.keepBase(shared));
      let stopped = false, last, made = 0;
      const job = begin(tx`${tracks.length} şarkı çıkarılıyor`, () => { stopped = true; });
      for (const [i, track] of tracks.entries()) {
        if (stopped) break;
        job.step((i / tracks.length) * 100, `${i + 1}/${tracks.length} ${track.name}`);
        const values = { ...tags.of(track), ...Object.fromEntries(Object.entries(shared).filter(([, value]) => value)) };
        const path = await attempt(async () => call('track_export', { path: track.path, clips: null, format, name: mp3 ? [values.artist.trim(), values.title.trim()].filter(Boolean).join(' - ') : baseName(track.name), folder,
          tags: mp3 ? forEngine(values, lyricLines(await call('project_load', { path: track.path }))) : null, cover: mp3 ? await coverOf(track) : null }));
        if (path) { last = path; made++; }
      }
      job.end();
      release();
      if (last) toast(tx`${made} dosya hazır`, { action: tx('Klasörde göster'), run: () => show(last) });
    } }, tx('Klasör seç ve başlat')))]);
  tell();
}
