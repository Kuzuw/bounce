/** Alttaki çalar: kütüphane, fikirler ve SoundCloud aynı yerden çalar. */
import { tx } from './words.js';
import { open as openTab } from './browser/tabs.js';
import { load, playClips } from './audio.js';
import { call } from './backend.js';
import { songTile } from './covers.js';
import { attempt, moveOverview, el, icon, iconButton, time } from './dom.js';

const bar = document.getElementById('player');
let track, sound, handle, position = 0, frame, request = 0, list = [], volume = Number(localStorage.getItem('ses') ?? 1);
export const onchange = new Set();
export const current = () => (handle?.playing ? track?.path : undefined);
export const chosen = () => track;

const toggleButton = el('button.play', { onclick: toggle });
const face = el('div'), title = el('div.title'), under = el('div.dim'), extra = el('div.row');
const wave = el('canvas'), clock = el('div.clock.dim');
const [back, next] = [iconButton('prev', tx('Önceki'), () => step(-1)), iconButton('next', tx('Sıradaki'), () => step(1))];
const loud = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: volume, ariaLabel: tx('Ses'), oninput() { volume = Number(this.value); localStorage.setItem('ses', volume); handle?.volume(volume ** 2); } });
wave.onclick = (event) => seek((event.offsetX / wave.clientWidth) * length());
bar.append(face, el('div.names', {}, title, under), el('div.row.keys', {}, back, toggleButton, next), wave, clock, extra, el('label.row.loud', {}, icon('volume'), loud));
new ResizeObserver(() => paint()).observe(wave);

const length = () => track?.analysis?.seconds ?? sound?.duration ?? 0;
function paint() {
  if (!track || bar.hidden) return;
  if (handle?.playing) position = handle.position;
  const all = length();
  moveOverview(wave, track.analysis?.overview, all ? position / all : 0, track.analysis?.key);
  const text = `${time(position)} / ${time(all)}`;
  if (clock.textContent !== text) clock.textContent = text;
}

/** Dalganın çubuğu da saat de saniyede bir iki kez değişir; her karede uyanmaya gerek yok. */
export const STEP = 100;
function tick() {
  clearTimeout(frame);
  paint();
  frame = handle?.playing && !document.hidden ? setTimeout(tick, STEP) : undefined;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && handle?.playing && !frame) tick();
});

function refresh() {
  const playing = Boolean(handle?.playing), at = list.indexOf(track);
  toggleButton.replaceChildren(icon(playing ? 'pause' : 'play'));
  toggleButton.ariaLabel = playing ? tx('Duraklat') : tx('Çal');
  back.disabled = at < 1;
  next.disabled = at < 0 || at === list.length - 1;
  if (playing && !frame) tick();
  for (const callback of onchange) callback();
}

function begin() {
  const mine = request;
  const options = {
    gain: volume ** 2,
    onend(ended) {
      if (mine !== request) return;
      position = ended ? 0 : handle.position;
      paint();
      refresh();
      // Akışta liste sürer; kendi şarkını dinlerken sıradakine atlamaz.
      if (ended && track.stream) step(1);
    },
  };
  handle = track.stream ? sound.play(position, options) : playClips(sound, [{ start: 0, end: sound.duration, gain_db: 0, fade_in: 0, fade_out: 0 }], position, options);
  refresh();
}

/** `among`: önceki ve sıradaki düğmelerinin gezdiği liste. */
export async function play(wanted, among) {
  if (among) list = among;
  if (track?.path === wanted.path && sound) return toggle();
  const mine = ++request;
  handle?.stop();
  sound?.close?.();
  bar.hidden = false;
  [track, sound, handle, position] = [wanted, undefined, undefined, 0];
  title.textContent = track.name;
  title.title = track.name;
  under.textContent = track.stream ? track.artist : track.folder ?? '';
  face.replaceChildren(songTile(track, toggle));
  extra.replaceChildren(...(track.stream ? [el('button.quiet', { title: tx('Şarkının SoundCloud sayfasını aç'), onclick: () => openTab(track.link) }, tx('SoundCloud’da aç'))] : []));
  refresh();
  paint();
  const loaded = await attempt(async () => (track.stream ? (await import('./stream/sound.js')).open(wanted) : load(wanted)));
  // Yüklenirken başka şarkıya geçildiyse bu artık çalmaz.
  if (!loaded || mine !== request) return loaded?.close?.();
  sound = loaded;
  begin();
}

function step(by) {
  const to = list[list.indexOf(track) + by];
  if (to) play(to);
}

export function toggle() {
  if (!sound) return;
  if (handle?.playing) handle.stop();
  else begin();
}

export function seek(to) {
  if (!sound) return;
  const playing = handle?.playing;
  handle?.stop();
  position = to;
  if (playing) begin();
  paint();
}
export const at = () => (handle?.playing ? handle.position : position);

/** Editöre ya da karşılaştırmaya geçince çalar kapanır ve şarkıyı bırakır. */
export function dismiss() {
  request++;
  handle?.stop();
  sound?.close?.();
  bar.hidden = true;
  track = sound = handle = undefined;
  for (const callback of onchange) callback();
}
