/** Arkada süren işler (yükleme, video çıkarma, vokal ayırma): sol menünün altında görünür, sayfa değişse de sürer. */
import { tx } from './words.js';
import { el, iconButton } from './dom.js';

const place = document.getElementById('jobs');

/** `stop` verilirse durdurma düğmesi çıkar. */
export function begin(title, stop) {
  const shown = new Set();
  let now = [0, ''];
  const fill = ({ meter, note }) => {
    const [percent, text] = now;
    if (percent == null) meter.removeAttribute('value');
    else meter.value = percent;
    note.textContent = text ?? (percent == null ? '' : tx`%${Math.round(percent)}`);
  };
  const add = (spec, build) => {
    const meter = el('progress', { max: 100, value: 0 }), note = el('span.dim');
    const one = { meter, note, box: el(spec, { title }, ...build(meter, note)) };
    shown.add(one);
    fill(one);
    return one.box;
  };
  place.append(add('div.job', (meter, note) => [el('div.row', {}, el('span.grow', {}, title), stop && iconButton('close', tx`${title} işini durdur`, stop)), meter, note]));
  return {
    step(percent, text) { now = [percent, text]; shown.forEach(fill); },
    /** İşin kendi sayfasında duran çubuğu; sayfaya dönünce yenisi istenir, iş bitince kendisi kalkar. */
    view() {
      for (const one of shown) if (!one.box.isConnected) shown.delete(one);
      return add('div.exporting', (meter, note) => [note, meter, stop && el('button', { onclick: stop }, tx('Durdur'))]);
    },
    end() { for (const { box } of shown) box.remove(); shown.clear(); },
  };
}
