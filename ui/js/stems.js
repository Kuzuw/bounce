/** Şarkıyı ayrı dosyalara bölme: vokal ve altyapı ya da vokal, davul, bas, melodi. */
import { tx } from './words.js';
import { call, listen } from './backend.js';
import { attempt, baseName, el, toast } from './dom.js';
import { begin } from './jobs.js';
import { confirmDownload } from './storage.js';

/** Süren ayırma: { path, bar }. Editörden çıkınca da sürer. */
let going = null;
let report = null;
listen('lyrics-progress', (progress) => report?.(...progress));

const WAYS = {
  two: { id: 'ayirma', command: 'stems_export', name: tx('Vokal ayırıcı'), done: tx('Vokal ve altyapı ayrı ayrı kaydedildi') },
  four: { id: 'parcalar', command: 'parts_export', name: tx('Dört parçaya ayırıcı'), done: tx('Vokal, davul, bas ve melodi ayrı ayrı kaydedildi') },
};

/** `place`: ilerlemenin yazılacağı eleman. `way`: `two` ya da `four`. */
export async function exportStems(track, place, way = 'two') {
  if (report) return toast(tx('Ayırma zaten sürüyor'));
  const { id, command, name, done } = WAYS[way];
  const missing = (await attempt(() => call('lyrics_status')))?.find((one) => one.id === id)?.missing_mb;
  if (missing === undefined) return;
  if (missing && !await confirmDownload(name, missing)) return;
  const folder = await attempt(() => call('folder_pick'));
  if (!folder) return;
  const texts = { download: tx`Ayırma modeli iniyor (${missing} MB, yalnızca ilk seferde)`, check: tx('İnen dosya doğrulanıyor'), split: tx('Vokal ayrılıyor'), 'split-parts': tx('Davul, bas ve melodi ayrılıyor'), 'split-cpu': tx('Ekran kartı kullanılamadı, işlemciyle ayrılıyor'), write: tx('Dosyalar yazılıyor') };
  const note = el('span.dim');
  report = (step, percent) => { note.textContent = tx`${texts[step] ?? ''}, %${percent}`; going.bar.step(percent, note.textContent); };
  going = { path: track.path, bar: begin(tx`${baseName(track.name)} ayrılıyor`, () => call('lyrics_cancel')) };
  report(missing ? 'download' : 'split', 0);
  place.replaceChildren(note, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur')));
  const made = await attempt(async () => {
    if (missing) await call('lyrics_download', { id });
    return call(command, { path: track.path, folder });
  });
  report = null;
  going.bar.end();
  going = null;
  place.replaceChildren();
  if (made) toast(done, { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path: made.vocal })) });
}
/** Editöre dönünce süren ayırma yine düğmenin yanında görünür. */
export function resumeStems(track, place) { if (going?.path === track.path) place.replaceChildren(going.bar.view()); }
