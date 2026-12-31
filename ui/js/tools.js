/** Araçlar: tempo sayacı, delay ve reverb süreleri, 808 akordu, birbirine uyan şarkılar. */
import { tx, locale } from './words.js';
import { songTile } from './covers.js';
import { attempt, el, keyColor, keyName, toast } from './dom.js';
import * as library from './library.js';
import * as player from './player.js';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEYS = NOTES.flatMap((_, tonic) => [{ tonic, minor: false }, { tonic, minor: true }]);
const say = (value, digits = 1) => value.toLocaleString(locale, { maximumFractionDigits: digits });
/** Karışıma uyan tonlar: aynısı, beşli komşuları ve paraleli. */
export function friends({ tonic, minor }) {
  const at = (step) => ({ tonic: (tonic + step + 12) % 12, minor });
  return [{ tonic, minor }, at(7), at(5), { tonic: (tonic + (minor ? 3 : 9)) % 12, minor: !minor }];
}
/** Yarısı ve iki katı da aynı tempo sayılır; farkı yüzde. */
export function drift(a, b) {
  return [b / 2, b, b * 2].map((one) => ((one - a) / a) * 100).reduce((best, one) => (Math.abs(one) < Math.abs(best) ? one : best));
}
/** Son vuruşlardan tempo; iki saniye durulursa baştan sayar. */
export function tapper() {
  let taps = [];
  return (now) => {
    if (taps.length && now - taps.at(-1) > 2000) taps = [];
    taps = [...taps.slice(-15), now];
    return taps.length < 3 ? null : 60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1));
  };
}

/** Beşli çemberi: dışta majörler, içte minörler. Komşular birbirine uyar; renkler uygulamanın her yerindekiyle aynıdır. */
function wheel(current, songs, onpick) {
  const make = (name, props, ...children) => { const node = document.createElementNS('http://www.w3.org/2000/svg', name); for (const [key, value] of Object.entries(props)) if (value != null) node.setAttribute(key, value); node.append(...children); return node; };
  const near = friends(current), same = (a, b) => a.tonic === b?.tonic && a.minor === b?.minor;
  const spot = (angle, radius) => [150 + radius * Math.sin(angle), 150 - radius * Math.cos(angle)].map((one) => one.toFixed(1)).join(' ');
  const parts = [];
  for (const minor of [false, true]) {
    const [out, inner] = minor ? [98, 56] : [146, 102];
    for (let i = 0; i < 12; i++) {
      const tonic = (i * 7 + (minor ? 9 : 0)) % 12, key = { tonic, minor }, middle = (i * Math.PI) / 6, [a, b] = [middle - Math.PI / 12 + 0.012, middle + Math.PI / 12 - 0.012];
      const has = songs.filter((track) => same(key, track.analysis.key)).length, on = same(key, current), fits = near.some((one) => same(key, one));
      const [x, y] = spot(middle, (out + inner) / 2).split(' ').map(Number);
      const group = make('g', { class: `wedge${on ? ' on' : fits ? ' fits' : ''}`, tabindex: 0, role: 'button', 'aria-label': `${keyName(key)}${has ? tx`, ${has} şarkın var` : ''}`, 'aria-pressed': on },
        make('path', { d: `M${spot(a, out)}A${out} ${out} 0 0 1 ${spot(b, out)}L${spot(b, inner)}A${inner} ${inner} 0 0 0 ${spot(a, inner)}Z`, style: `fill: ${keyColor(key)}` }),
        make('text', { x, y: y + (has ? 1 : 5) }, keyName(key)));
      if (has) group.append(make('text', { x, y: y + 14, class: 'has' }, has));
      group.onclick = () => onpick(key);
      group.onkeydown = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onpick(key); } };
      parts.push(group);
    }
  }
  return make('svg', { class: 'wheel', viewBox: '0 0 300 300', 'aria-label': tx('Ton çemberi') }, ...parts);
}

let state = { path: '', bpm: 140, key: { tonic: 5, minor: true }, detune: 0, sample: 0 };

export function show(view) {
  const songs = library.all().filter((track) => track.analysis?.audible);
  const copy = (text) => attempt(async () => { await navigator.clipboard.writeText(text); toast(tx`${text} kopyalandı`); });
  const tap = tapper();
  const bpm = el('input', { type: 'number', min: 40, max: 300, step: 0.01, value: state.bpm, ariaLabel: 'BPM', oninput() { const value = Number(this.value); if (value >= 40 && value <= 300) { state.bpm = value; draw(); } } });
  const key = el('select', { ariaLabel: tx('Ton'), onchange() { state.key = KEYS[this.value]; draw(); } }, KEYS.map((one, i) => el('option', { value: i }, keyName(one))));
  const pick = el('select', { ariaLabel: tx('Şarkı'), onchange() {
    const track = library.find(this.value);
    state.path = this.value;
    if (!track) return draw();
    const { tempo, key: found } = track.analysis;
    if (tempo?.bpm) { state.bpm = tempo.bpm; bpm.value = tempo.bpm; }
    if (found) state.key = KEYS.find((one) => one.tonic === found.tonic && one.minor === found.minor);
    draw();
  } }, el('option', { value: '' }, tx('Şarkıdan al')), songs.map((track) => el('option', { value: track.path, selected: track.path === state.path }, track.name)));
  const beat = () => { const found = tap(performance.now()); if (found) { state.bpm = Math.round(found * 10) / 10; bpm.value = state.bpm; draw(); } };
  const tapButton = el('button', { onpointerdown: beat, onkeydown(event) { if (event.key === ' ' && !event.repeat) { event.preventDefault(); beat(); } }, title: tx('Şarkıyla birlikte üç kez ya da daha çok bas') }, tx('Tempoya bas'));
  const body = el('div.tool-grid');

  function draw() {
    key.value = KEYS.findIndex((one) => one.tonic === state.key.tonic && one.minor === state.key.minor);
    const quarter = 60000 / state.bpm;
    const cell = (value) => el('td', {}, el('button.quiet', { title: tx('Kopyala'), onclick: () => copy(value.toFixed(1)) }, say(value)));
    const rows = [['1/1', 4], ['1/2', 2], ['1/4', 1], ['1/8', 0.5], ['1/16', 0.25], ['1/32', 0.125]];
    const hertz = (octave) => 440 * 2 ** ((state.key.tonic - 9) / 12 + octave - 4 + state.detune / 1200);
    let shift = (state.key.tonic - state.sample + 12) % 12;
    if (shift > 6) shift -= 12;
    const near = friends(state.key);
    const fit = songs.filter((track) => track.path !== state.path && track.analysis.key && near.some((one) => one.tonic === track.analysis.key.tonic && one.minor === track.analysis.key.minor))
      .map((track) => ({ track, away: drift(state.bpm, track.analysis.tempo?.bpm || state.bpm) })).filter(({ away }) => Math.abs(away) <= 8).sort((a, b) => Math.abs(a.away) - Math.abs(b.away));
    body.replaceChildren(
      el('section', {}, el('h2', {}, tx('Birbirine uyanlar')), wheel(state.key, songs, (picked) => { state.key = picked; draw(); }),
        el('p.dim', {}, tx`${keyName(state.key)} ile uyan tonlar parlak: ${near.slice(1).map(keyName).join(', ')}. Rakam, kütüphanende o tonda kaç şarkın olduğu.`),
        fit.length ? el('div', {}, fit.map(({ track, away }) => el('div.idea-row', {}, songTile(track, () => player.play(track, fit.map((one) => one.track))), el('span.names', {}, el('span', {}, track.name), el('span.dim', {}, `${say(track.analysis.tempo?.bpm ?? 0)} BPM`)), el('span', { className: Math.abs(away) < 0.05 ? 'good' : 'dim' }, Math.abs(away) < 0.05 ? tx('aynı tempo') : tx`%${say(Math.abs(away))} ${away > 0 ? tx('hızlı') : tx('yavaş')}`))))
          : el('p.dim', {}, songs.length ? tx('Kütüphanende bu tona ve tempoya yakın başka şarkı yok.') : tx('Kütüphaneye klasör ekleyince uyan şarkıların burada çıkar.'))),
      el('section', {}, el('h2', {}, tx('Delay ve reverb süreleri')), el('p.dim', {}, tx('Milisaniye. Tıkladığın kopyalanır, eklentiye yapıştırırsın.')),
        el('table.times', {}, el('tr', {}, ['', tx('Düz'), tx('Noktalı'), tx('Üçleme')].map((name) => el('th', {}, name))), rows.map(([name, size]) => el('tr', {}, el('th', {}, name), cell(quarter * size), cell(quarter * size * 1.5), cell((quarter * size * 2) / 3)))),
        el('p.dim', {}, tx`Reverb için başlangıç: pre-delay ${say(quarter / 16)} ms, bir ölçüde sönsün diye decay ${say((quarter * 4 - quarter / 16) / 1000, 2)} sn.`),
        el('h2', {}, '808 akordu'),
        el('div.row.wrap', {}, el('span.dim', {}, tx`${NOTES[state.key.tonic]} kök notası`), [1, 2, 3].map((octave) => el('button', { title: tx('Kopyala'), onclick: () => copy(hertz(octave).toFixed(2)) }, `${NOTES[state.key.tonic]}${octave} ${say(hertz(octave), 2)} Hz`))),
        el('div.row.wrap', {}, el('span.dim', {}, tx('808 örneğinin notası')), el('select', { ariaLabel: tx('808 örneğinin notası'), onchange() { state.sample = Number(this.value); draw(); } }, NOTES.map((note, i) => el('option', { value: i, selected: i === state.sample }, note))),
          el('b', {}, shift ? tx`${shift > 0 ? '+' : ''}${shift} yarım ses kaydır` : tx('Zaten akortlu'))),
        el('div.row.wrap', {}, el('span.dim', {}, tx('Şarkının detune’u')), el('input.short', { type: 'number', min: -100, max: 100, value: state.detune, ariaLabel: 'Detune, cent', onchange() { state.detune = Math.max(-100, Math.min(100, Number(this.value) || 0)); draw(); } }), el('span.dim', {}, 'cent'))));
  }
  draw();
  view.replaceChildren(el('section.page', {}, el('div.head', {}, el('h1', {}, tx('Araçlar')), el('span.grow'), pick, el('label.row', {}, 'BPM', bpm), tapButton, el('label.row', {}, tx('Ton'), key)), el('div.scroll', {}, body)));
}
