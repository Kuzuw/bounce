/** Şarkıların kapakları. Şarkı dosyasına dokunulmaz; kapak Bounce'un kaydında durur, MP3'e çıkarken içine girer. */
import { tx } from './words.js';
import { call } from './backend.js';
import { icon, el, keyColor, keyName } from './dom.js';
import { shrink } from './theme.js';

const small = new Map(), SIDE = 96;
export const onchange = new Set();

const read = async (path) => { const bytes = await call('cover_load', { path }); return bytes?.byteLength ? new Blob([bytes], { type: 'image/jpeg' }) : null; };
/** Kapağın tamamı, `data:` adresi olarak; yoksa null. */
export async function coverOf(track) {
  const blob = track.cover ? await read(track.path) : null;
  return blob && new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(blob); });
}
/** `image`: dosya, blob ya da null (kaldır). */
export async function setCover(track, image) {
  const text = image ? await shrink(image, 1400, 0.88, true) : null;
  await call('cover_save', { path: track.path, image: text });
  small.delete(track.path);
  track.cover = Boolean(text);
  for (const run of onchange) run(track);
  return text;
}

async function thumb(track) {
  if (!small.has(track.path)) {
    small.set(track.path, read(track.path).then((blob) => blob && createImageBitmap(blob, { resizeWidth: SIDE, resizeHeight: SIDE, resizeQuality: 'medium' })).catch(() => null));
    // Görünmeyen yüzlerce kapak bellekte birikmesin.
    if (small.size > 300) small.delete(small.keys().next().value);
  }
  return small.get(track.path);
}

/** Şarkının karesi: kapağı ya da tonunun rengi. Üstüne gelince çalma düğmesi olur. */
export function songTile(track, onclick) {
  const key = track.analysis?.key;
  const box = el('button.song-tile', { ariaLabel: tx`${track.name} çal`, title: key ? tx`Ton ${keyName(key)}` : null, onclick }, el('b', {}, keyName(key)), el('i', {}, icon('play')));
  box.style.setProperty('--key', keyColor(key));
  const picture = track.art ? Promise.resolve(track.art) : track.cover ? thumb(track) : null;
  picture?.then((image) => {
    if (!image) return;
    box.classList.add('pictured');
    if (!key) box.querySelector('b').hidden = true;
    if (typeof image === 'string') return box.prepend(el('img', { src: image, alt: '', loading: 'lazy', draggable: false }));
    const canvas = el('canvas', { width: SIDE, height: SIDE });
    canvas.getContext('2d').drawImage(image, 0, 0);
    box.prepend(canvas);
  });
  box.playing = (on) => { box.classList.toggle('on', on); box.lastChild.replaceChildren(icon(on ? 'pause' : 'play')); };
  return box;
}
