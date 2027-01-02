import { tx } from './words.js';
import { context, load, release, takeOver } from './audio.js';
import { attempt, bpmName, moveOverview, el, icon, keyName, lufsName, time } from './dom.js';
import * as player from './player.js';

/** Aynı şarkının sürümleri: hep birlikte çalar, yalnızca biri duyulur. */
export function show(view, tracks) {
  player.dismiss();
  let buffers = [], sources = [], gains = [], playing = false, started = 0, position = 0, heard = 0, frame, closed = false;

  // Kısık sürümü yükseltmek patlatabilir; bu yüzden herkes en kısığa iner.
  const loudness = tracks.map((track) => track.analysis?.loudness.lufs ?? null);
  const quietest = Math.min(...loudness.filter((value) => value !== null));
  const equal = el('input', { type: 'checkbox', checked: true, onchange: mix });
  const align = el('input', { type: 'checkbox', checked: true, onchange: () => { if (playing) { pause(); start(); } } });
  const lead = (i) => (align.checked ? tracks[i].analysis?.audible?.start ?? 0 : 0);
  const length = () => Math.max(...tracks.map((track, i) => (track.analysis?.seconds ?? 0) - lead(i)));

  function mix() {
    const now = context().currentTime;
    gains.forEach((gain, i) => {
      const level = equal.checked && loudness[i] !== null ? 10 ** ((quietest - loudness[i]) / 20) : 1;
      gain.gain.setTargetAtTime(i === heard ? level : 0, now, 0.006);
    });
    rows.forEach((row, i) => row.setAttribute('aria-pressed', i === heard));
  }

  const handle = { stop: () => playing && pause() };
  function start() {
    if (buffers.length < tracks.length) return;
    takeOver(handle);
    const ctx = context();
    started = ctx.currentTime + 0.05;
    gains = buffers.map(() => { const gain = new GainNode(ctx, { gain: 0 }); gain.connect(ctx.destination); return gain; });
    sources = buffers.map((buffer, i) => {
      const source = new AudioBufferSourceNode(ctx, { buffer });
      source.connect(gains[i]);
      const from = lead(i) + position;
      if (from < buffer.duration) source.start(started, from);
      return source;
    });
    playing = true;
    button.replaceChildren(icon('pause'));
    mix();
    tick();
  }
  function pause() {
    position = now();
    playing = false;
    for (const gain of gains) gain.disconnect();
    for (const source of sources) { try { source.stop(); } catch { /* hiç başlamamış */ } }
    button.replaceChildren(icon('play'));
    paint();
  }
  const now = () => (playing ? Math.max(position, position + context().currentTime - started) : position);
  function tick() {
    if (!playing || closed) return;
    if (now() >= length()) { pause(); position = 0; return paint(); }
    paint();
    frame = requestAnimationFrame(tick);
  }
  function paint() {
    const at = now();
    const text = `${time(at, 1)} / ${time(length(), 1)}`;
    if (clock.textContent !== text) clock.textContent = text;
    slider.value = at;
    rows.forEach((row, i) => {
      const { overview, seconds } = tracks[i].analysis ?? {};
      moveOverview(row.querySelector('canvas'), overview, seconds ? (at + lead(i)) / seconds : 0, tracks[i].analysis?.key);
    });
  }
  const toggle = () => (playing ? pause() : start());
  const listen = (i) => { heard = i; mix(); };

  const rows = tracks.map((track, i) => el('button.version', { onclick: () => listen(i), ariaPressed: i === 0 },
    el('span.key', {}, i + 1),
    el('span', {}, el('span', {}, track.name), el('canvas')),
    el('span.dim.num.version-facts', {}, [`${bpmName(track.analysis?.tempo)} BPM`, keyName(track.analysis?.key), `${lufsName(track.analysis?.loudness)} LUFS`, time(track.analysis?.seconds)].map((one) => el('span', {}, one)))));
  const button = el('button.play', { onclick: toggle, ariaLabel: tx('Çal veya duraklat'), disabled: true }, icon('play'));
  const clock = el('span');
  const slider = el('input.grow', { type: 'range', min: 0, max: length(), step: 0.01, value: 0, ariaLabel: tx('Konum'), oninput() {
    const was = playing;
    if (was) pause();
    position = Number(slider.value);
    if (was) start(); else paint();
  } });
  const keys = (event) => {
    if (event.target.matches('input:not([type=checkbox],[type=range])')) return;
    const index = Number(event.key) - 1;
    if (event.key === ' ') { event.preventDefault(); toggle(); }
    else if (index >= 0 && index < tracks.length) listen(index);
  };
  document.addEventListener('keydown', keys);

  view.replaceChildren(el('section.page', {},
    el('div.head', {}, el('h1', {}, tx('Karşılaştır')), el('span.dim', {}, tx`Çalarken 1-${tracks.length} tuşlarıyla geç`)),
    el('div.row', {}, button, clock, slider),
    el('div.versions.scroll', {}, rows),
    el('div.row', {}, el('label.row', {}, equal, tx('Ses yüksekliğini eşitle')), el('label.row', {}, align, tx('Baştaki boşlukları hizala')))));
  const resize = new ResizeObserver(() => paint());
  resize.observe(view);
  attempt(async () => {
    const loaded = [];
    for (const track of tracks) loaded.push(await load(track));
    if (closed) return;
    buffers = loaded;
    button.disabled = false;
  });

  return () => {
    closed = true;
    if (playing) pause();
    cancelAnimationFrame(frame);
    resize.disconnect();
    document.removeEventListener('keydown', keys);
    buffers = [];
    release();
  };
}
