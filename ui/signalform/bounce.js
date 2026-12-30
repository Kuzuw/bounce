// Signalform inside Bounce: the host page is the file system, and drives the simple mode.
import { STARTERS } from './library.js';
import { PALETTES, applyPalette, randomize } from './inspector.js';
import { MODULES, byId, defaults } from './modules/index.js';
import { renderExact } from './offline.js';

window.sf = parent.__gorsel;
for (const [name, value] of Object.entries(window.sf.colors)) document.documentElement.style.setProperty(name, value);
window.masa = { STARTERS, PALETTES, applyPalette, randomize, MODULES, byId, defaults, renderExact };
if (window.sf.simple) document.getElementById('app').classList.add('perform');
await import('./app.js');
