/** İndirici: bağlantıdan ses ya da video, dosyadan başka türe. Hepsi bu bilgisayarda olur. */
import { tx, heard } from './words.js';
import { call, listen } from './backend.js';
import { attempt, choice, el, iconButton, segments, time, toast } from './dom.js';
import * as files from './browser/downloads.js';
import * as grab from './grab.js';
import { confirmDownload } from './storage.js';

const HEIGHTS = [['720', '720p'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K']];
const LINK_KINDS = [['mp3', 'MP3'], ['wav', 'WAV'], ['mp4', 'MP4']];
const FILE_KINDS = [['mp3', 'MP3'], ['wav', 'WAV'], ['flac', 'FLAC'], ['m4a', 'M4A'], ['ogg', 'OGG'], ['mp4', 'MP4'], ['gif', 'GIF'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']];
const kept = (name, fallback, list) => { const value = localStorage.getItem(name); return list.some(([id]) => id === value) ? value : fallback; };

/** "1:05" ya da "65,5" saniyeye çevrilir; boşsa null, okunamazsa NaN. */
export const clock = (text) => {
  const typed = text.trim().replace(',', '.');
  if (!typed) return null;
  return /^(\d+:){0,2}\d+(\.\d+)?$/.test(typed) ? typed.split(':').reduce((all, part) => all * 60 + Number(part), 0) : NaN;
};
const linksIn = (text) => text.split(/\s+/).filter(Boolean).map((one) => (/^https?:\/\//.test(one) ? one : `https://${one}`)).filter((one) => { try { return new URL(one).hostname.includes('.'); } catch { return false; } });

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

  /** Bağlantıda ne var: { url, page }. Tek parçaysa aralığı, listeyse içindekiler seçilir. */
  let seen = null, turn = 0, timer, picked = new Set();
  const card = el('div.look', { hidden: true });
  const name = (one) => one.title || tx`${one.item}. parça`;
  const from = el('input', { id: 'bas', placeholder: '0:00', size: 6, autocomplete: 'off', ariaLabel: tx('Başı') }), until = el('input', { id: 'son', placeholder: tx('sonu'), size: 6, autocomplete: 'off', ariaLabel: tx('Sonu') });
  const label = () => { go.textContent = seen?.page.items.length ? tx`${picked.size} parçayı indir` : tx('İndir'); go.disabled = Boolean(seen?.page.items.length) && !picked.size; };
  function forget() { turn++; clearTimeout(timer); seen = null; picked = new Set(); from.value = until.value = ''; card.hidden = true; label(); }
  function picture() {
    const { title, by, seconds, items } = seen.page;
    const head = el('div', {}, el('b', {}, title || tx('Adsız')), el('div.dim', {}, [by, seconds && time(seconds), items.length && tx`${items.length} parça`].filter(Boolean).join(', ')));
    if (!items.length) return card.replaceChildren(head, el('div.row', {}, el('span', {}, tx('Yalnızca şu aralık')), from, el('span.dim', {}, '–'), until));
    const boxes = items.map((one) => el('input', { type: 'checkbox', checked: picked.has(one), onchange() { if (this.checked) picked.add(one); else picked.delete(one); all.checked = picked.size === items.length; label(); } }));
    const all = el('input', { type: 'checkbox', checked: picked.size === items.length, onchange() { picked = new Set(this.checked ? items : []); for (const box of boxes) box.checked = this.checked; label(); } });
    card.replaceChildren(head, el('label.row', {}, all, tx('Hepsi')), el('div.look-list', {}, items.map((one, i) => el('label.row', {}, boxes[i], el('span.grow', {}, name(one)), one.seconds && el('span.dim', {}, time(one.seconds))))));
  }
  /** Programlar kuruluysa bağlantıya bakar. */
  async function peek(url) {
    forget();
    const mine = turn;
    const now = await grab.status().catch(() => null);
    if (!now?.ready || mine !== turn) return;
    card.hidden = false;
    card.replaceChildren(el('div.dim', { role: 'status' }, tx('Bakılıyor')));
    try {
      const page = await grab.look(url);
      if (mine !== turn) return;
      seen = { url, page };
      picked = new Set(page.items);
      picture();
      label();
    } catch (error) {
      if (mine === turn) card.replaceChildren(el('div.warn', { role: 'status' }, heard(typeof error === 'string' ? error : error?.message ?? tx('Olmadı'))));
    }
  }
  function typed() {
    const links = linksIn(link.value);
    if (links.length === 1 && links[0] === seen?.url) return;
    forget();
    if (links.length === 1) timer = setTimeout(() => peek(links[0]), 500);
  }

  const link = el('input.grow', { type: 'url', id: 'link', spellcheck: false, placeholder: 'YouTube, Instagram, Twitter, TikTok, SoundCloud…', ariaLabel: tx('Bağlantı'), value: typeof wanted === 'string' ? wanted : '', oninput: () => typed() });
  const go = el('button.main', { type: 'submit' }, tx('İndir'));
  const size = choice(height, HEIGHTS, (id) => { height = id; localStorage.setItem('indir-boy', id); }, { ariaLabel: tx('Görüntü boyu'), hidden: kind !== 'mp4' });
  const form = el('form', { noValidate: true, async onsubmit(event) {
    event.preventDefault();
    const links = linksIn(link.value);
    if (!links.length) { link.focus(); return toast(tx('Önce bir bağlantı yapıştır'), { error: true }); }
    if (!await ready()) return;
    const tall = kind === 'mp4' ? Number(height) : undefined, here = links.length === 1 && seen?.url === links[0] ? seen.page : null;
    // Listenin hepsi sormadan inmesin: önce içindekiler görünür.
    if (!here && links.length === 1 && grab.isList(links[0])) return peek(links[0]);
    if (here?.items.length) for (const one of here.items.filter((each) => picked.has(each))) grab.add(one.url ?? links[0], kind, tall, { item: one.url ? null : one.item, name: name(one) });
    else {
      const [start, end] = here ? [clock(from.value), clock(until.value)] : [null, null];
      if (Number.isNaN(start) || Number.isNaN(end)) return toast(tx('Aralığı 1:05 gibi yaz'), { error: true });
      if (end !== null && end <= (start ?? 0)) return toast(tx('Aralığın sonu başından büyük olmalı'), { error: true });
      const cut = start || end !== null ? [start ?? 0, end] : null;
      for (const one of links) grab.add(one, kind, tall, { cut, name: here?.title });
    }
    link.value = '';
    forget();
  } }, el('div.row', {}, link, go),
  el('div.row', {}, segments(kind, LINK_KINDS, (id) => { kind = id; size.hidden = id !== 'mp4'; localStorage.setItem('indir-tur', id); }, tx('Ne insin')), size), card,
  el('label.row', {}, el('input', { type: 'checkbox', checked: grab.keeps.on, onchange() { grab.keeps.on = this.checked; } }), tx('Biten şarkıyı kütüphaneye de al')));

  const pick = el('button', { async onclick() {
    if (!await ready()) return;
    for (const one of await attempt(() => call('media_choose')) ?? []) grab.add(one, to, to === 'mp4' ? 1080 : undefined);
  } }, tx('Dosya seç'));

  const list = el('div.grabs');
  function row(one) {
    const song = grab.SOUNDS.includes(one.kind);
    return el(`div.list-row.grab.${one.state}`, {}, el('div.grow', {}, el('b', {}, one.name),
      one.cut && el('div.dim', {}, `${time(one.cut[0])} – ${one.cut[1] == null ? tx('sonu') : time(one.cut[1])}`),
      one.more > 0 && el('div.dim', {}, tx`Yanında ${one.more} dosya daha indi`),
      one.state === 'busy' && el('progress', { max: 100, ...(one.percent == null ? {} : { value: one.percent }) }),
      one.text && el(`div${one.state === 'bad' ? '.warn' : '.dim'}`, { role: 'status' }, one.percent != null && one.state === 'busy' ? tx`${one.text}, %${Math.round(one.percent)}` : one.text)),
    one.facts && el('span', {}, one.facts),
    el('span.dim', {}, one.kind.toUpperCase()),
    one.state === 'done' && song && (one.file.kept ? el('span.dim', {}, tx('Kütüphanede')) : el('button', { onclick: async () => { await files.keepSong(one.file); draw(); } }, tx('Kütüphaneye al'))),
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
  if (link.value) typed(); else link.focus();
  return () => { forget(); grab.onchange.delete(draw); };
}
