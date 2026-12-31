/** Uygulamanın simgesini çizer ve Windows'a verir. */
import { tx } from '../words.js';
import { call } from '../backend.js';

const plain = { round: 24, kind: 'isaret', text: '' };
export const FACES = [
  { ...plain, name: 'Bounce', ground: '#d4f53c', ink: '#14151a' }, { ...plain, name: tx('Gece'), ground: '#14151a', ink: '#d4f53c' }, { ...plain, name: tx('Pembe'), ground: '#120d1f', ink: '#ff7ac8' }, { ...plain, name: tx('Kor'), ground: '#ff6a3d', ink: '#17100d' },
  { ...plain, name: tx('Buz'), ground: '#0b141b', ink: '#8fe3ff' }, { ...plain, name: tx('Mor'), ground: '#7c5cff', ink: '#ffffff' }, { ...plain, name: tx('Kan'), ground: '#070506', ink: '#c40018', round: 0 }, { ...plain, name: tx('Krem'), ground: '#f0eadd', ink: '#c8452d', round: 50 },
  { ...plain, name: 'Terminal', ground: '#050805', ink: '#5dff8f', round: 0 }, { ...plain, name: tx('Beyaz'), ground: '#ffffff', ink: '#14151a', round: 50 }, { ...plain, name: tx('Altın'), ground: '#1b1512', ink: '#ff9f43' }, { ...plain, name: tx('Okyanus'), ground: '#0a3d62', ink: '#3ddbc1', round: 50 },
];

/** `one`: { ground, ink, round (yüzde), text, image }. Yazı ya da resim yoksa Bounce'un işareti çizilir. */
export function drawFace(g, size, one) {
  g.clearRect(0, 0, size, size);
  g.save();
  // Küçük boyda kenar boşluğu simgeyi daha da küçültmesin.
  const edge = size > 40 ? size * 0.03 : 0;
  g.beginPath();
  g.roundRect(edge, edge, size - edge * 2, size - edge * 2, ((size - edge * 2) * Math.min(50, one.round ?? 24)) / 100);
  g.fillStyle = one.ground;
  g.fill();
  g.clip();
  g.fillStyle = one.ink;
  g.imageSmoothingQuality = 'high';
  if (one.image) {
    const side = Math.min(one.image.width, one.image.height);
    g.drawImage(one.image, (one.image.width - side) / 2, (one.image.height - side) / 2, side, side, edge, edge, size - edge * 2, size - edge * 2);
  } else if (one.text) {
    g.textAlign = 'center';
    let tall = size * 0.72;
    g.font = `700 ${tall}px "Instrument Sans", "Segoe UI Emoji"`;
    tall *= Math.min(1, (size * 0.78) / g.measureText(one.text).width);
    g.font = `700 ${tall}px "Instrument Sans", "Segoe UI Emoji"`;
    const box = g.measureText(one.text);
    g.fillText(one.text, size / 2, size / 2 + (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2);
  } else {
    const at = size / 512;
    g.beginPath();
    g.roundRect(119 * at, 104 * at, 68 * at, 300 * at, 34 * at);
    g.fill();
    g.beginPath();
    g.arc(303 * at, 306 * at, 98 * at, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}
export const readImage = (file) => createImageBitmap(file);

const text64 = (bytes) => { let out = ''; for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(out); };
/** Simgeyi pencereye, görev çubuğuna, tepsiye ve kısayollara giydirir. İlk hazır simge Bounce'un kendisidir. */
export async function wearFace(one, image) {
  if (one === FACES[0]) return call('face_set', { images: [], small: '' });
  const images = [];
  let small = '';
  for (const size of [16, 24, 32, 48, 64, 128, 256]) {
    const canvas = new OffscreenCanvas(size, size), g = canvas.getContext('2d');
    drawFace(g, size, { ...one, image });
    images.push(text64(new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())));
    if (size === 32) small = text64(new Uint8Array(g.getImageData(0, 0, 32, 32).data.buffer));
  }
  return call('face_set', { images, small });
}
