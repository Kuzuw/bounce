/** Fikir defteri: sesli not al, yaz, etiketle; mırıldandığın ezgiyi MIDI yap, uyan şarkını bul. */
import { stopAll } from './audio.js';
import { call, writeFile } from './backend.js';
import { songTile } from './covers.js';
import { ago, attempt, bpmName, choice, drawOverview, el, icon, iconButton, keyName, menu, surface, accent, time, toast } from './dom.js';
import { record } from './ideas/recorder.js';
import { drawNotes, playNotes } from './ideas/roll.js';
import * as library from './library.js';
import * as player from './player.js';
import { drift, friends } from './tools.js';

let ideas, openId = null, search = '', only = '', timer;
const GRIDS = [['0.25', '1/16'], ['0.5', '1/8'], ['1', '1/4'], ['0', 'Serbest']];
const mic = { device: localStorage.getItem('mikrofon') ?? '', click: Number(localStorage.getItem('metronom') ?? 0) };

const restore = async () => { ideas ??= (await call('data_load', { name: 'ideas' }))?.list ?? []; };
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => attempt(() => call('data_save', { name: 'ideas', value: { list: ideas } })), 400);
}
/** Çalar ve kare aynı bilgiyi bekler. */
const asTrack = (idea) => ({ path: idea.file, name: idea.name, folder: 'Fikir', modified: idea.at, analysis: idea.analysis });
const stamp = (at) => new Date(at).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }).replace(':', '.');
const words = (text) => text.toLocaleLowerCase('tr');

let stopTake = null;
/** Kısayola ikinci basış kaydı bitirir. Süren kayıt yoksa false. */
export function finishTake() { const on = stopTake; on?.(); return Boolean(on); }

/** Dışarıdan gelen bağlantıyı yeni bir nota yazar. */
export async function jot(name, text) {
  await restore();
  const idea = { id: crypto.randomUUID(), at: Date.now(), name, text, tags: [], file: null, seconds: 0, analysis: null, bpm: null, song: null, midi: null };
  ideas = [idea, ...ideas];
  openId = idea.id;
  save();
}

export function show(view, navigate, wanted) {
  let closed = false, running = null, roll = null;
  const head = el('div.head'), live = el('div.recording', { hidden: true }), list = el('div.scroll.idea-list'), detail = el('div.scroll.idea-detail');
  const board = el('div.idea-grid', {}, list, detail);
  const page = el('section.page', {}, head, live, board);
  view.replaceChildren(page);

  // --- Kayıt ---
  async function start() {
    if (running) return finish();
    stopAll();
    const canvas = el('canvas'), clock = el('span.clock', {}, '0:00.0'), peaks = [];
    let loudest = 0;
    const paint = () => {
      const { g, width, height } = surface(canvas), bars = Math.floor(width / 4);
      g.fillStyle = accent();
      peaks.slice(-bars).forEach((peak, i) => { const size = Math.max(2, Math.sqrt(peak) * height); g.fillRect(i * 4, (height - size) / 2, 3, size); });
    };
    running = 'açılıyor';
    const made = await attempt(() => record({ deviceId: mic.device, click: mic.click, heard(peak) {
      peaks.push(peak);
      if (peaks.length > 4000) peaks.splice(0, 2000);
      loudest = Math.max(loudest, peak);
      clock.textContent = time(running?.seconds?.() ?? 0, 1);
      if (!document.hidden) paint();
    } }));
    if (!made || closed) { made?.stop(); running = null; return drawHead(); }
    running = made;
    stopTake = finish;
    running.loudest = () => loudest;
    localStorage.setItem('mikrofon', made.device ?? '');
    live.hidden = false;
    live.replaceChildren(el('button.play.stop', { ariaLabel: 'Kaydı bitir', title: 'Boşluk', onclick: finish }, icon('stop')), clock, canvas,
      made.devices.length > 1 && choice(made.device, made.devices.map((one, i) => [one.deviceId, one.label || `Mikrofon ${i + 1}`]), (id) => { mic.device = id; localStorage.setItem('mikrofon', id); running.stop(); running = stopTake = null; start(); }, { ariaLabel: 'Mikrofon' }),
      el('button.quiet', { onclick() { running?.stop(); running = stopTake = null; live.hidden = true; draw(); } }, 'Vazgeç'));
    drawHead();
    if (!ideas.length) drawDetail();
  }
  async function finish() {
    const taken = running?.stop?.(), loudest = running?.loudest?.() ?? 0;
    running = stopTake = null;
    live.hidden = true;
    drawHead();
    if (!taken || taken.seconds < 0.4) return draw();
    if (loudest < 0.002) toast('Mikrofondan ses gelmedi. Kapalı ya da kısık olabilir, başka mikrofon seçmeyi dene.', { error: true });
    const at = Date.now();
    const file = await attempt(async () => writeFile(await call('ideas_folder'), `Fikir ${stamp(at)}.wav`, taken.blob));
    if (!file) return;
    const idea = { id: crypto.randomUUID(), at, name: `Fikir ${ideas.filter((one) => one.file).length + 1}`, text: '', tags: [], file, seconds: taken.seconds, analysis: null, bpm: mic.click || null, song: null, midi: null };
    ideas = [idea, ...ideas];
    openId = idea.id;
    save();
    draw();
    idea.analysis = (await attempt(() => call('track_analyze', { path: file })))?.analysis ?? null;
    save();
    if (!closed) draw();
  }

  // --- Üst satır ---
  function drawHead() {
    const box = head.querySelector('input[type=search]') ?? el('input', { type: 'search', placeholder: 'Fikirlerde ara', ariaLabel: 'Fikirlerde ara', oninput() { search = this.value; drawList(); } });
    const beat = el('button', { title: 'Kayıt sırasında kulaklıkta çalar', onclick: (event) => menu(event.currentTarget, [['Metronom kapalı', () => tempo(0)], ...[70, 80, 90, 100, 110, 120, 130, 140, 150, 160].map((bpm) => [`${bpm} BPM`, () => tempo(bpm)])]) }, mic.click ? `Metronom ${mic.click}` : 'Metronom');
    const tempo = (bpm) => { mic.click = bpm; localStorage.setItem('metronom', bpm); drawHead(); };
    head.replaceChildren(el('h1', {}, 'Fikirler'), el('span.dim', {}, ideas?.length ? `${ideas.length} fikir` : ''), el('span.grow'), el('label.search', {}, icon('search'), box), beat,
      el('button', { onclick() { const idea = { id: crypto.randomUUID(), at: Date.now(), name: 'Yeni not', text: '', tags: [], file: null, seconds: 0, analysis: null, bpm: null, song: null, midi: null }; ideas = [idea, ...ideas]; openId = idea.id; save(); draw(); detail.querySelector('textarea')?.focus(); } }, 'Yazı ekle'),
      el('button.main.record', { disabled: Boolean(running), onclick: start }, icon('dot'), 'Kaydet'));
  }

  // --- Liste ---
  const matching = () => ideas.filter((idea) => (!only || idea.tags.includes(only)) && words(search).split(/\s+/).every((word) => words([idea.name, idea.text, ...idea.tags].join(' ')).includes(word)));
  const dayOf = (at) => { const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return days < 1 ? 'Bugün' : days < 2 ? 'Dün' : days < 7 ? 'Bu hafta' : new Date(at).toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }); };
  function drawList() {
    const found = matching(), tags = [...new Set(ideas.flatMap((idea) => idea.tags))].sort((a, b) => a.localeCompare(b, 'tr'));
    let day;
    list.replaceChildren(...[
      tags.length > 0 && el('div.chips', {}, tags.map((tag) => el('button', { ariaPressed: only === tag, onclick() { only = only === tag ? '' : tag; drawList(); } }, tag))),
      ...found.flatMap((idea) => {
        const name = dayOf(idea.at), first = name !== day;
        day = name;
        return [first && el('h2.dim', {}, name), row(idea)];
      }),
      !found.length && el('p.dim', {}, ideas.length ? 'Aramana uyan fikir yok.' : ''),
    ].filter(Boolean));
    mark();
  }
  function row(idea) {
    const line = el('div.idea-row', { ariaCurrent: idea.id === openId ? 'true' : null }, idea.file ? songTile(asTrack(idea), () => play(idea)) : el('span.song-tile.note', {}, icon('notes')),
      el('button.quiet', { onclick: () => { openId = idea.id; draw(); } }, el('span', {}, idea.name), el('span.dim', {}, [idea.file && time(idea.seconds), idea.text.split('\n')[0] || idea.tags.join(', ') || ago(idea.at)].filter(Boolean).join(', '))));
    line.dataset.path = idea.file ?? '';
    return line;
  }
  const play = (idea) => player.play(asTrack(idea), matching().filter((one) => one.file).map(asTrack));
  function mark() {
    const now = player.current();
    for (const line of page.querySelectorAll('[data-path]')) line.querySelector('.song-tile')?.playing?.(Boolean(now) && line.dataset.path === now);
  }

  // --- Ayrıntı ---
  function drawDetail() {
    roll?.stop();
    const idea = ideas.find((one) => one.id === openId) ?? matching()[0];
    openId = idea?.id ?? null;
    board.classList.toggle('blank', !ideas.length);
    if (!idea) {
      if (running) return detail.replaceChildren();
      detail.replaceChildren(el('div.empty', {}, el('h1', {}, 'Aklına gelen kaybolmasın'), el('p.dim', {}, 'Ezgiyi mırıldan, sözü oku ya da ritmi masada çal. Bounce tonunu ve temposunu bulur, mırıldandığını FL Studio’ya atabileceğin MIDI’ye çevirir. Başka programdayken Ctrl + Alt + F ile de kaydı başlatabilirsin.'), el('button.main.record', { onclick: start }, icon('dot'), 'İlk fikrini kaydet')));
      return;
    }
    const set = (values) => { Object.assign(idea, values); save(); };
    const wave = el('canvas.idea-wave', { onclick(event) { if (player.chosen()?.path !== idea.file) play(idea); player.seek((event.offsetX / this.clientWidth) * idea.seconds); } });
    const { tempo, key } = idea.analysis ?? {};
    const bpm = idea.bpm ?? (tempo?.confidence > 0.25 ? tempo.bpm : null);
    const tagBox = el('input', { value: idea.tags.join(', '), placeholder: 'nakarat, drill, hüzünlü', oninput() { set({ tags: [...new Set(this.value.split(',').map((one) => one.trim()).filter(Boolean))] }); }, onchange: drawList });
    const text = el('textarea', { rows: 6, value: idea.text, placeholder: 'Sözler, akorlar, ne düşündüğün…', oninput() { set({ text: this.value }); clearTimeout(text.later); text.later = setTimeout(drawList, 500); } });
    detail.replaceChildren(...[
      el('div.head', {}, el('input.title', { value: idea.name, ariaLabel: 'Fikrin adı', maxLength: 80, oninput() { set({ name: this.value }); }, onchange: drawList }), el('span.grow'), el('span.dim', { title: new Date(idea.at).toLocaleString('tr-TR') }, ago(idea.at)),
        idea.file && iconButton('folder', 'Klasörde göster; FL Studio’ya oradan sürükle', () => attempt(() => call('track_reveal', { path: idea.file }))), iconButton('trash', 'Fikri sil', () => remove(idea))),
      idea.file && el('div.row', { 'data-path': idea.file }, songTile(asTrack(idea), () => play(idea)), wave),
      idea.file && el('div.row.wrap', {}, el('span.dim', {}, 'Ton'), el('b', {}, idea.analysis ? keyName(key) : 'ölçülüyor'), el('span.dim', {}, 'Tempo'), el('input.short', { value: bpm ?? '', placeholder: bpmName(tempo), inputMode: 'decimal', ariaLabel: 'BPM', onchange() { set({ bpm: Number(this.value.replace(',', '.')) || null }); drawDetail(); } }), el('span.dim', {}, 'Süre'), el('b', {}, time(idea.seconds, 1)),
        el('span.grow'), el('button', { onclick: (event) => hear(idea, event.currentTarget) }, 'Söylediğimi yaz')),
      el('label.field', {}, 'Not', text),
      el('label.field', {}, 'Etiketler (virgülle)', tagBox),
      ...(idea.file ? melody(idea, bpm, set) : []),
      ...matches(idea, bpm, key, set),
    ].filter(Boolean));
    if (idea.file) { drawOverview(wave, idea.analysis?.overview, 0, key); detail.wave = [wave, idea]; }
    mark();
  }
  function melody(idea, bpm, set) {
    let grid = idea.midi?.grid ?? '0.25';
    const canvas = el('canvas.roll', { hidden: !idea.midi });
    const make = async () => {
      const found = await attempt(() => call('idea_midi', { path: idea.file, bpm: bpm ?? 140, grid: Number(grid) }));
      if (!found) return;
      set({ midi: { ...found, grid, bpm: bpm ?? 140 } });
      toast(`${found.notes.length} nota bulundu, MIDI kaydın yanında`, { action: 'Klasörde göster', run: () => attempt(() => call('track_reveal', { path: found.file })) });
      if (!closed) drawDetail();
    };
    const notes = idea.midi?.notes, listen = el('button', { onclick() { if (roll?.playing) return roll.stop(); player.dismiss(); roll = playNotes(notes, (at) => { drawNotes(canvas, notes, idea.analysis?.key, at); listen.textContent = at < 0 ? 'Notaları dinle' : 'Durdur'; }); } }, 'Notaları dinle');
    if (notes) requestAnimationFrame(() => drawNotes(canvas, notes, idea.analysis?.key));
    return [el('h2', {}, 'Mırıldandığın ezgi'), canvas,
      el('div.row.wrap', {}, el('button', { className: notes ? '' : 'main', onclick: make }, notes ? 'Yeniden çıkar' : 'MIDI’ye çevir'), choice(grid, GRIDS, (value) => { grid = value; }, { ariaLabel: 'Notaların oturacağı ızgara' }), notes && listen, notes && el('button', { onclick: () => attempt(() => call('track_reveal', { path: idea.midi.file })) }, 'MIDI dosyasını göster'), !notes && el('span.dim', {}, `Tek sesle mırıldan ya da ıslık çal. ${bpm ? `${Math.round(bpm)} BPM’e` : '140 BPM’e'} oturtulur.`))];
  }
  function matches(idea, bpm, key, set) {
    const songs = library.all().filter((track) => track.analysis?.audible);
    const near = key ? friends(key) : [];
    const fit = songs.map((track) => ({ track, away: bpm && track.analysis.tempo ? drift(bpm, track.analysis.tempo.bpm) : null }))
      .filter(({ track, away }) => near.some((one) => one.tonic === track.analysis.key?.tonic && one.minor === track.analysis.key?.minor) && (away === null || Math.abs(away) < 8))
      .sort((a, b) => Math.abs(a.away ?? 9) - Math.abs(b.away ?? 9)).slice(0, 5);
    return [el('h2', {}, 'Hangi şarkının?'),
      el('div.row.wrap', {}, choice(idea.song ?? '', [['', 'Bir şarkıya bağlı değil'], ...songs.map((track) => [track.path, track.name])], (path) => { set({ song: path || null }); drawDetail(); }, { ariaLabel: 'Bağlı şarkı' }),
        idea.song && library.find(idea.song) && el('button', { onclick: () => navigate('editor', library.find(idea.song)) }, 'Editörde aç')),
      fit.length > 0 && el('p.dim', {}, 'Tonu ve temposu bu fikre uyan şarkıların:'),
      ...fit.map(({ track, away }) => { const line = el('div.idea-row', {}, songTile(track, () => player.play(track)), el('button.quiet', { onclick: () => { set({ song: track.path }); drawDetail(); } }, el('span', {}, track.name), el('span.dim', {}, `${keyName(track.analysis.key)}, ${bpmName(track.analysis.tempo)} BPM${away ? `, ${Math.abs(away) < 0.05 ? 'aynı tempo' : `tempo farkı %${Math.abs(away).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`}` : ''}`))); line.dataset.path = track.path; return line; })];
  }
  /** Konuşulan ya da söylenen söz, bilgisayardaki söz modeliyle yazıya dökülür. */
  async function hear(idea, button) {
    const ready = (await attempt(() => call('lyrics_status')))?.find((one) => !['ayirma', 'zaman'].includes(one.id) && one.works);
    if (!ready) return toast('Önce bir söz modeli inmeli', { action: 'Modelleri aç', run: () => navigate('gorunum', 'depolama') });
    const before = button.textContent;
    Object.assign(button, { disabled: true, textContent: 'Dinleniyor…' });
    const found = await attempt(() => call('lyrics_start', { path: idea.file, quality: ready.id, language: 'tr', text: '' }));
    Object.assign(button, { disabled: false, textContent: before });
    if (!found) return;
    const said = found.lines.map((line) => line.map((word) => word.text).join(' ')).join('\n');
    if (!said) return toast('Kayıtta söz duyulmadı');
    idea.text = [idea.text.trim(), said].filter(Boolean).join('\n');
    save();
    if (!closed) draw();
  }
  async function remove(idea) {
    if (idea.file && player.chosen()?.path === idea.file) player.dismiss();
    if (idea.file && await attempt(async () => { await call('idea_remove', { path: idea.file }); return true; }) !== true) return;
    ideas = ideas.filter((one) => one !== idea);
    openId = null;
    save();
    draw();
    toast(idea.file ? 'Fikir silindi, kaydı Geri Dönüşüm Kutusu’nda' : 'Not silindi');
  }

  function draw() { if (closed) return; drawHead(); drawList(); drawDetail(); }
  let frame = 0;
  const follow = () => {
    cancelAnimationFrame(frame);
    mark();
    const run = () => {
      const [wave, idea] = detail.wave ?? [];
      if (closed || !wave?.isConnected || player.current() !== idea.file) return;
      drawOverview(wave, idea.analysis?.overview, player.at() / idea.seconds, idea.analysis?.key);
      frame = requestAnimationFrame(run);
    };
    run();
  };
  player.onchange.add(follow);
  const keys = (event) => { if (event.key === ' ' && running?.stop && !event.target.closest('input, textarea')) { event.preventDefault(); event.stopImmediatePropagation(); finish(); } };
  document.addEventListener('keydown', keys, true);
  attempt(restore).then(() => { ideas ??= []; draw(); if (wanted === 'kayit') start(); });
  return () => {
    if (running?.stop) finish();
    closed = true;
    roll?.stop();
    player.onchange.delete(follow);
    cancelAnimationFrame(frame);
    document.removeEventListener('keydown', keys, true);
  };
}
