/** Ses ayarlarının düğmeleri: sol panelde ve video editöründe aynısı durur. */
import { tx } from '../words.js';
import { el } from '../dom.js';
import { PLAIN, SOUNDS, soundOf } from './mix.js';

const signed = (value) => `${value > 0 ? '+' : ''}${value} dB`;
const SLIDERS = [
  ['level', tx('Ses düzeyi'), -12, 12, 0.5, signed, tx('Yükseltince patlamaz, tepeler yumuşakça tutulur')],
  ['speed', tx('Hız'), 0.7, 1.4, 0.01, (value) => `${value.toFixed(2)}x`, tx('Görüntü ve sözler de birlikte yavaşlar ya da hızlanır')],
  ['bass', tx('Bas'), -12, 12, 0.5, signed],
  ['treble', tx('Tiz'), -12, 12, 0.5, signed],
  ['echo', tx('Yankı'), 0, 1, 0.01, (value) => tx`%${Math.round(value * 100)}`],
  ['in', tx('Yumuşak giriş'), 0, 5, 0.1, (value) => tx`${value.toFixed(1)} sn`],
  ['out', tx('Yumuşak bitiş'), 0, 5, 0.1, (value) => tx`${value.toFixed(1)} sn`],
];

/** host: { mix(), setMix(values, tag), length() }; `redraw` paneli baştan çizer. */
export function soundChips(host, redraw) {
  const box = el('div.chips', {}, SOUNDS.map(([, name, values]) => el('button', { onclick() { host.setMix(values); redraw(); } }, name)));
  /** Ayar elle değişince hangi hazır sesin seçili göründüğü. */
  box.mark = () => SOUNDS.forEach(([id], i) => { box.children[i].ariaPressed = String(soundOf(host.mix()) === id); });
  box.mark();
  return box;
}

export function soundSliders(host, redraw, chips) {
  const mix = host.mix(), lasts = el('p.dim.small');
  const tell = () => { lasts.textContent = tx`Video ${(host.length() / host.mix().speed).toFixed(1)} saniye sürer`; lasts.hidden = host.mix().speed === 1; };
  tell();
  return [
    ...SLIDERS.map(([key, name, min, max, step, show, title = '']) => {
      const out = el('output', {}, show(mix[key]));
      const input = el('input', { type: 'range', min, max, step, value: mix[key], oninput() { out.textContent = show(Number(this.value)); host.setMix({ [key]: Number(this.value) }, `ses.${key}`); tell(); chips.mark(); } });
      // Çift tıklayınca ilk hâline döner.
      input.ondblclick = () => { host.setMix({ [key]: PLAIN[key] }); redraw(); };
      return el('label.slider', { title }, name, input, out);
    }),
    lasts,
    el('label.row', { title: tx('Kısık şarkı yükselir, çok yüksek olan iner; uygulamaların çaldığı düzeye (-14 LUFS) gelir') }, el('input', { type: 'checkbox', checked: mix.even, onchange() { host.setMix({ even: this.checked }); } }), tx('Ses yüksekliğini eşitle')),
    el('div.chips', {}, el('button', { onclick() { host.setMix(PLAIN); redraw(); } }, tx('Sesi sıfırla'))),
  ];
}
