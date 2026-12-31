/** Basit ya da gelişmiş: tek bir seçim, bütün sayfalar ona uyar. */
import { tx } from './words.js';
import { segments } from './dom.js';

let full = localStorage.getItem('kip') === 'gelismis';
export const isFull = () => full;
/** Sayfanın kendi köşesine konan anahtar; değişince `redraw` çağrılır. */
export const modeSwitch = (redraw) => segments(full, [[false, tx('Basit')], [true, tx('Gelişmiş')]], (next) => {
  if (next === full) return;
  full = next;
  localStorage.setItem('kip', full ? 'gelismis' : 'basit');
  redraw();
}, tx('Ayar kipi'));
