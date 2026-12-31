/** İndirici: bağlantıdan ses ya da video, dosyadan başka türe. Hepsi bu bilgisayarda olur. */
import { tx } from './words.js';
import { call, listen } from './backend.js';
import { attempt, choice, el, iconButton, segments, toast } from './dom.js';
import * as files from './browser/downloads.js';
import * as grab from './grab.js';
import { confirmDownload } from './storage.js';

const HEIGHTS = [['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']];
const LINK_KINDS = [['mp3', 'MP3'], ['wav', 'WAV'], ['mp4', 'MP4']];
const FILE_KINDS = [['mp3', 'MP3'], ['wav', 'WAV'], ['flac', 'FLAC'], ['m4a', 'M4A'], ['ogg', 'OGG'], ['mp4', 'MP4'], ['gif', 'GIF'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']];
const kept = (name, fallback, list) => { const value = localStorage.getItem(name); return list.some(([id]) => id === value) ? value : fallback; };

let onstep = () => {};
listen('media-step', (step) => onstep(step));

export function show(view, wanted) {
  let kind = kept('indir-tur', 'mp3', LINK_KINDS), height = kept('indir-boy', '1080', HEIGHTS), to = kept('cevir-tur', 'mp3', FILE_KINDS);
  /** Programlar yoksa boyutunu söyleyip indirir. */
  async function ready() {
    const now = await attempt(grab.status);
    if (!now) return false;
    if (now.ready) return true;
    if (!await confirmDownload(tx('İndirici kurulsun mu?'), now.megabytes, 400)) return false;
    const { begin } = await import('./jobs.js');
    const id = 'kurulum', job = begin(tx('İndirici kuruluyor'), () => call('media_stop').catch(() => {}));
    onstep = (step) => { if (step.id === id) job.step(step.percent); };
    go.disabled = pick.disabled = true;
    const done = await attempt(() => call('media_setup', { id }).then(() => true));
    go.disabled = pick.disabled = false;
    job.end();
    return Boolean(done);
  }

  const link = el('input.grow', { type: 'url', id: 'link', spellcheck: false, placeholder: 'YouTube, Instagram, Twitter, TikTok, SoundCloud…', ariaLabel: tx('Bağlantı'), value: typeof wanted === 'string' ? wanted : '' });
  const go = el('button.main', { type: 'submit' }, tx('İndir'));
  const size = choice(height, HEIGHTS, (id) => { height = id; localStorage.setItem('indir-boy', id); }, { ariaLabel: tx('Görüntü boyu'), hidden: kind !== 'mp4' });
  const form = el('form', { noValidate: true, async onsubmit(event) {
    event.preventDefault();
    const links = link.value.split(/\s+/).filter(Boolean).map((one) => (/^https?:\/\//.test(one) ? one : `https://${one}`)).filter((one) => { try { return new URL(one).hostname.includes('.'); } catch { return false; } });
    if (!links.length) { link.focus(); return toast(tx('Önce bir bağlantı yapıştır'), { error: true }); }
    if (!await ready()) return;
    for (const one of links) grab.add(one, kind, kind === 'mp4' ? Number(height) : undefined);
    link.value = '';
  } }, el('div.row', {}, link, go),
  el('div.row', {}, segments(kind, LINK_KINDS, (id) => { kind = id; size.hidden = id !== 'mp4'; localStorage.setItem('indir-tur', id); }, tx('Ne insin')), size));

  const pick = el('button', { async onclick() {
    if (!await ready()) return;
    for (const one of await attempt(() => call('media_choose')) ?? []) grab.add(one, to, to === 'mp4' ? 1080 : undefined);
  } }, tx('Dosya seç'));

  const list = el('div.grabs');
  function row(one) {
    const song = grab.SOUNDS.includes(one.kind);
    return el(`div.list-row.grab.${one.state}`, {}, el('div.grow', {}, el('b', {}, one.name),
      one.state === 'busy' && el('progress', { max: 100, ...(one.percent == null ? {} : { value: one.percent }) }),
      one.text && el(`div${one.state === 'bad' ? '.warn' : '.dim'}`, { role: 'status' }, one.percent != null && one.state === 'busy' ? tx`${one.text}, %${Math.round(one.percent)}` : one.text)),
    el('span.dim', {}, one.kind.toUpperCase()),
    one.state === 'done' && song && el('button', { onclick: () => files.keepSong(one.file) }, tx('Kütüphaneye al')),
    one.state === 'done' && el('button', { onclick: () => files.openFile(one.file) }, tx('Aç')),
    one.state === 'done' && iconButton('folder', tx('Klasörde göster'), () => files.showFile(one.file)),
    one.state === 'bad' && el('button', { onclick: () => grab.again(one) }, tx('Yeniden dene')),
    iconButton('close', one.state === 'busy' ? tx('Durdur') : tx('Listeden çıkar'), () => grab.stop(one)));
  }
  const draw = () => list.replaceChildren(...grab.queue.map(row));

  view.replaceChildren(el('section.page', {}, el('div.head', {}, el('h1', {}, tx('İndirici'))),
    el('div.scroll', {}, el('div.tool-grid.grab-grid', {},
      el('section', {}, el('h2', {}, tx('Bağlantıdan indir')), form, el('p.dim', {}, tx('Herkese açık gönderiler iner. Başkasının işini kullanacaksan izni senden sorulur.'))),
      el('section', {}, el('h2', {}, tx('Dosya dönüştür')), el('div.row', {}, pick, el('span', {}, tx('şuna çevir')), choice(to, FILE_KINDS, (id) => { to = id; localStorage.setItem('cevir-tur', id); }, { ariaLabel: tx('Çıkacak tür') })), el('p.dim', {}, tx('Ses, video ve görsel. Asıl dosyana dokunulmaz, yenisi İndirilenler\\Bounce klasörüne çıkar.')))),
    list)));
  draw();
  grab.onchange.add(draw);
  if (!link.value) link.focus();
  return () => grab.onchange.delete(draw);
}
