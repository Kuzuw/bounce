import { tx } from './words.js';
import { call, listen } from './backend.js';
import * as covers from './covers.js';
import { attempt, baseName, bpmName, drawOverview, el, icon, iconButton, keyName, lufsName, menu, time, toast } from './dom.js';
import { openExport } from './export.js';
import * as player from './player.js';

const PAGE = 60;
let tracks = [], folders = [], filter = '', shown = PAGE, loaded = false, only = '', order = localStorage.getItem('siralama') ?? 'yeni';
const fresh = new Set(), chosen = new Set(), failed = new Map();
/** Sağdaki panelde açık olan şarkının yolu. */
let focus = null;
let page, body, actions, summary, open, growing, side;

const fifths = ({ analysis }) => { const key = analysis?.key; return key ? (((key.minor ? key.tonic + 3 : key.tonic) * 7) % 12) * 2 + (key.minor ? 1 : 0) : 99; };
const byName = new Intl.Collator('tr', { numeric: true }).compare;
const ORDERS = {
  yeni: [tx('En yeni'), (a, b) => b.modified - a.modified],
  ad: [tx('Ad'), (a, b) => byName(a.name, b.name)],
  bpm: ['BPM', (a, b) => (a.analysis?.tempo?.bpm ?? 999) - (b.analysis?.tempo?.bpm ?? 999)],
  ton: [tx('Ton (uyanlar yan yana)'), (a, b) => fifths(a) - fifths(b)],
  ses: [tx('Ses yüksekliği'), (a, b) => (b.analysis?.loudness.lufs ?? -99) - (a.analysis?.loudness.lufs ?? -99)],
};

export function setup(navigate) {
  open = navigate;
  listen('track-ready', (track) => {
    const known = tracks.some((other) => other.path === track.path);
    tracks = [track, ...tracks.filter((other) => other.path !== track.path)];
    fresh.add(track.path);
    render();
    toast(`${track.name} ${known ? tx('güncellendi') : tx('kütüphanede')}`, { action: tx('Aç'), run: () => open('editor', track) });
  });
  listen('track-removed', (path) => {
    tracks = tracks.filter((track) => track.path !== path);
    chosen.delete(path);
    if (focus === path) focus = null;
    render();
  });
  player.onchange.add(markPlaying);
  covers.onchange.add((track) => { const mine = find(track.path); if (mine) mine.cover = track.cover; updateRow(track.path); if (focus === track.path) drawSide(); });
}

/** Editör gibi sayfalar en güncel bilgiyi buradan alır. */
export const find = (path) => tracks.find((track) => track.path === path);
export const all = () => tracks;
/** Liste diskten okununca haber verir. */
export const onload = new Set();

let reading = null;
/** Kütüphane sayfası hiç açılmasa da şarkılar bilinsin. */
export const read = (again = false) => (reading = again || !reading ? refresh() : reading);
async function refresh() {
  const settings = await attempt(() => call('settings_get'));
  folders = settings?.folders ?? [];
  tracks = (await attempt(() => call('tracks_list'))) ?? [];
  loaded = true;
  render();
  for (const run of onload) run();
  analyzeAll();
}

/** Ölçülmekte olan şarkılar. Dört çekirdekten azında tek tek, yoksa ikişer ikişer ölçülür. */
const measuring = new Set(), LANES = navigator.hardwareConcurrency >= 4 ? 2 : 1;
let lanes = 0;
function analyzeAll() {
  while (lanes < LANES) { lanes++; analyzeNext().finally(() => { lanes--; }); }
}
async function analyzeNext() {
  for (;;) {
    const next = tracks.find((track) => !track.analysis && !failed.has(track.path) && !measuring.has(track.path));
    if (!next) return;
    measuring.add(next.path);
    try {
      const done = await call('track_analyze', { path: next.path });
      const at = tracks.findIndex((track) => track.path === next.path);
      if (at >= 0) tracks[at] = done;
    } catch (error) {
      failed.set(next.path, String(error));
    } finally {
      measuring.delete(next.path);
    }
    updateRow(next.path);
    if (focus === next.path) drawSide();
    showSummary();
  }
}

const nameOf = (path) => path.split(/[\\/]/).filter(Boolean).pop();
async function addFolder() {
  if (await attempt(() => call('folder_add'))) await refresh();
}

async function removeFolder(path) {
  await attempt(() => call('folder_remove', { path }));
  if (only === path) only = '';
  await refresh();
}

const drawn = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    drawn.unobserve(target);
    const analysis = find(target.dataset.path)?.analysis;
    drawOverview(target, analysis?.overview, 0, analysis?.key);
  }
}, { rootMargin: '200px' });
// Menü daralınca dalgalar da yeni genişliğe göre çizilir.
const resized = new ResizeObserver(() => {
  clearTimeout(resized.later);
  resized.later = setTimeout(() => { for (const canvas of body?.querySelectorAll('canvas[data-path]') ?? []) drawn.observe(canvas); }, 80);
});

/** Şarkıyla yapılabilecek her şey: sağdaki panel ve sağ tık. */
function choices(track) {
  return [
    [tx('Kes ve sözlerini düzenle'), () => open('editor', track), 'editor'],
    [tx('Short videosu yap'), () => open('shorts', track), 'shorts'],
    [tx('Beat olarak yayına hazırla'), () => open('beat', { track }), 'beat'],
    [tx('MP3 ya da WAV çıkar'), () => openExport([track]), 'export'],
    [tx('SoundCloud’a yükle'), async () => (await import('./stream/upload.js')).openUpload(track, open), 'stream'],
    null,
    [tx('Kapağını değiştir'), async () => { const { pickFile } = await import('./theme.js'); const file = await pickFile('image/*'); attempt(() => covers.setCover(track, file)); }, 'cover'],
    [tx('Klasörde göster'), () => attempt(() => call('track_reveal', { path: track.path })), 'folder'],
  ];
}

/** Seçili şarkı: ne olduğu ve onunla ne yapılabileceği tek yerde. */
function drawSide() {
  const track = focus && find(focus);
  for (const line of body?.children ?? []) line.classList.toggle('focus', line.dataset.path === focus);
  if (!side) return;
  side.hidden = !track;
  if (!track) return side.replaceChildren();
  const a = track.analysis, facts = !a ? [] : [['BPM', bpmName(a.tempo)], [tx('Ton'), keyName(a.key)], [tx('Süre'), time(a.seconds)], ['LUFS', lufsName(a.loudness)]];
  side.replaceChildren(...[
    el('div.row.top', {}, el('div.grow', {}, el('h2', { title: track.name }, baseName(track.name)), el('div.dim', {}, track.folder)), iconButton('close', tx('Paneli kapat'), () => { focus = null; drawSide(); })),
    failed.has(track.path) ? el('p.warn', {}, failed.get(track.path)) : a ? el('dl.song-facts', {}, facts.map(([name, value]) => el('div', {}, el('dt', {}, name), el('dd', {}, value)))) : el('p.dim', {}, tx('Ölçülüyor…')),
    a?.loudness.clips > 0 && el('p.warn', {}, tx`${a.loudness.clips} yerde patlama var`),
    el('div.song-acts', {}, choices(track).map((one, i) => (one ? el(i === 0 ? 'button.main' : 'button.quiet', { onclick: one[1] }, icon(one[2]), one[0]) : el('hr'))))].filter(Boolean));
}

function row(track) {
  const a = track.analysis;
  const error = failed.get(track.path);
  const canvas = el('canvas');
  canvas.dataset.path = track.path;
  drawn.observe(canvas);
  const check = el('input', {
    type: 'checkbox', checked: chosen.has(track.path), ariaLabel: tx`${track.name} dosyasını seç`,
    onchange() {
      if (check.checked) chosen.add(track.path);
      else chosen.delete(track.path);
      showActions();
    },
  });
  const tile = covers.songTile(track, () => player.play(track, sorted()));
  const line = el('tr', { onclick(event) { if (!event.target.closest('button, input')) { focus = track.path; drawSide(); } }, ondblclick: () => open('editor', track), oncontextmenu(event) { event.preventDefault(); menu(event, choices(track)); } },
    el('td.pick', {}, check),
    el('td.face', {}, tile),
    el('td.name', { title: track.path }, el('div', {}, track.name, fresh.has(track.path) && el('span.new', {}, tx('yeni'))), el('div.dim', {}, track.folder)),
    error ? el('td.warn', { colSpan: 3, title: error }, error)
      : [
          el('td.wide', {}, canvas),
          ...(a ? [
            el('td.num', {}, bpmName(a.tempo)),
            el('td.num', {}, time(a.seconds)),
          ] : [el('td.dim', { colSpan: 2 }, tx('Ölçülüyor…'))]),
        ],
    el('td.actions', {}, iconButton('more', tx`${track.name}: ne yapabilirim?`, (event) => menu(event.currentTarget, choices(track)))),
  );
  line.dataset.path = track.path;
  line.classList.toggle('focus', focus === track.path);
  line.tile = tile;
  return line;
}

function updateRow(path) {
  const old = [...(body?.children ?? [])].find((line) => line.dataset.path === path);
  const track = find(path);
  if (old && track) old.replaceWith(row(track));
  markPlaying();
}

function markPlaying() {
  const path = player.current();
  for (const line of body?.children ?? []) {
    const playing = line.dataset.path === path;
    if (line.classList.contains('playing') === playing) continue;
    line.classList.toggle('playing', playing);
    line.tile.playing(playing);
  }
}

function showActions() {
  const picked = tracks.filter((track) => chosen.has(track.path));
  actions.hidden = !picked.length;
  actions.replaceChildren(el('b', {}, tx`${picked.length} şarkı seçili`),
    el('button.main', { disabled: picked.length < 2 || picked.length > 4, title: picked.length > 4 ? tx('En fazla 4 sürüm') : picked.length < 2 ? tx('En az 2 sürüm seç') : '', onclick: () => open('compare', picked) }, picked.length > 1 ? tx`${picked.length} sürümü karşılaştır` : tx('Karşılaştır')),
    el('button', { onclick: () => openExport(picked) }, tx('Dışa aktar')),
    el('button.quiet', { onclick() { chosen.clear(); render(); } }, tx('Seçimi bırak')));
}

function showSummary() {
  if (!page) return;
  if (!summary) return;
  const waiting = tracks.filter((track) => !track.analysis && !failed.has(track.path)).length;
  summary.textContent = tx`${tracks.length} şarkı${waiting ? tx`, ${waiting} tanesi ölçülüyor` : ''}`;
}

/** Görünen sıra; çalardaki önceki ve sıradaki da bunu izler. */
function sorted() {
  const words = filter.toLocaleLowerCase('tr').split(/\s+/).filter(Boolean);
  const matching = tracks.filter((track) => {
    if (only && !track.path.startsWith(only)) return false;
    if (!words.length) return true;
    const text = `${track.name} ${track.folder} ${bpmName(track.analysis?.tempo)} ${keyName(track.analysis?.key)}`.toLocaleLowerCase('tr');
    return words.every((word) => text.includes(word));
  });
  return order === 'yeni' ? matching : matching.sort(ORDERS[order]?.[1]);
}

function render() {
  if (!page) return;
  if (!page?.isConnected) return;
  if (!folders.length) {
    page.replaceChildren(!loaded ? el('p.empty.dim', {}, tx('Yükleniyor…')) : el('div.empty', {},
      el('h1', {}, tx('Export klasörünü seç')),
      el('p.dim', {}, tx('DAW’dan şarkı çıkardığın klasörü göster. Yeni bir mix çıkınca Bounce onu buraya ekler, BPM’ini, tonunu ve ses yüksekliğini ölçer. Dosyalarına dokunmaz.')),
      el('button.main', { onclick: addFolder }, tx('Klasör seç'))));
    return;
  }
  const matching = sorted();
  resized.disconnect();
  body = el('tbody', {}, matching.slice(0, shown).map(row));
  summary = el('span.dim');
  actions = el('div.selection', { hidden: true });
  const search = page.querySelector('input[type=search]') ?? el('input', {
    type: 'search', placeholder: tx('Ad, BPM veya ton ara'), ariaLabel: tx('Kütüphanede ara'),
    oninput() { filter = search.value; shown = PAGE; render(); },
  });
  const typing = document.activeElement === search;
  const scroll = page.querySelector('.scroll')?.scrollTop ?? 0;
  const sorting = el('select', { ariaLabel: tx('Sıralama'), onchange() { order = this.value; localStorage.setItem('siralama', order); render(); } }, Object.entries(ORDERS).map(([id, [name]]) => el('option', { value: id, selected: id === order }, name)));
  // Sona yaklaştıkça satırlar eklenir; binlerce şarkıda da sayfa hemen açılır.
  const more = el('div.dim');
  const tail = () => { more.textContent = matching.length > shown ? tx`${matching.length - shown} şarkı daha` : ''; };
  tail();
  growing?.disconnect();
  const list = el('div.scroll', {}, matching.length
    ? el('table.tracks', {},
        el('thead', {}, el('tr', {}, el('th.pick'), el('th.face'), el('th', {}, tx('Şarkı')), el('th.wide'), ['BPM', tx('Süre')].map((name) => el('th.num', {}, name)), el('th.actions'))),
        body)
    : el('p.empty.dim', {}, tracks.length ? tx('Aramana uyan şarkı yok.') : tx('Bu klasörde henüz ses dosyası yok. Çıkardığın an burada görünecek.')),
    more);
  page.replaceChildren(
    el('div.head', {}, el('h1', {}, tx('Kütüphane')), summary, el('span.grow'), el('label.search', {}, icon('search'), search), sorting, el('button', { onclick: (event) => menu(event.currentTarget, [[tx('Klasör ekle…'), addFolder], null, ...folders.map((path) => [tx`${nameOf(path)} klasörünü çıkar`, () => removeFolder(path)])]) }, tx('Klasörler'))),
    ...(folders.length > 1 ? [el('div.chips', {}, folders.map((path) => el('button', { title: path, ariaPressed: only === path, onclick() { only = only === path ? '' : path; shown = PAGE; render(); } }, nameOf(path))))] : []),
    el('div.with-side', {}, list, side ??= el('aside.song-side', { hidden: true, ariaLabel: tx('Seçili şarkı') })), actions);
  const grow = () => { const rows = matching.slice(shown, shown + PAGE).map(row); shown += rows.length; body.append(...rows); tail(); markPlaying(); };
  while (scroll > 0 && matching.length > shown && list.scrollHeight < scroll + list.clientHeight) grow();
  growing = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting || matching.length <= shown) return; grow(); growing.unobserve(more); growing.observe(more); }, { root: list, rootMargin: '900px' });
  growing.observe(more);
  list.scrollTop = scroll;
  if (typing) search.focus();
  if (body.isConnected) resized.observe(body);
  showSummary();
  showActions();
  markPlaying();
  drawSide();
}

export function show(view) {
  page ??= el('section.page');
  view.replaceChildren(page);
  if (loaded) render();
  else { render(); read(); }
  return () => fresh.clear();
}
