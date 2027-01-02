/** core/tests/sound.rs içindeki karşılaştırma sayılarını ui/js/sound.js'ten üretir: node scripts/ses_ornek.mjs */
import { Chain } from '../ui/js/sound.js';

const RATE = 44100, LENGTH = 30000;
const wave = (step, loud) => Float32Array.from({ length: LENGTH }, (_, n) => loud * (((n * step) % 200) / 100 - 1) * (n % 9000 < 4500 ? 1 : 0.2));
const sides = [wave(3, 0.8), wave(7, 0.5)];
const chain = new Chain(RATE).set({ bass: 5, mid: -3, treble: 4, reverb: 0.4, gain_db: 6 });
for (let at = 0; at < LENGTH; at += 128) chain.process(sides.map((side) => side.subarray(at, at + 128)));
for (let n = 1000; n < LENGTH; n += 3617) console.log(`    (${n - chain.delay}, ${sides[0][n].toFixed(6)}, ${sides[1][n].toFixed(6)}),`);
