/** Arkada süren işler (yükleme, toplu çıkarma): sol menünün altında görünür, sayfa değişse de sürer. */
import { tx } from './words.js';
import { el, iconButton } from './dom.js';

const place = document.getElementById('jobs');

/** `stop` verilirse durdurma düğmesi çıkar. */
export function begin(title, stop) {
  const note = el('span.dim'), meter = el('progress', { max: 100, value: 0 });
  const box = el('div.job', { title }, el('div.row', {}, el('span.grow', {}, title), stop && iconButton('close', tx`${title} işini durdur`, stop)), meter, note);
  place.append(box);
  return {
    step(percent, text) {
      if (percent == null) meter.removeAttribute('value');
      else meter.value = percent;
      note.textContent = text ?? (percent == null ? '' : tx`%${Math.round(percent)}`);
    },
    end: () => box.remove(),
  };
}
