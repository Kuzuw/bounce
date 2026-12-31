/** Vokali ve altyapıyı iki ayrı dosya olarak çıkarma. */
import { tx } from './words.js';
import { call, listen } from './backend.js';
import { attempt, el, toast } from './dom.js';
import { confirmDownload } from './storage.js';

let report = null;
listen('lyrics-progress', (progress) => report?.(...progress));

/** `place`: ilerlemenin yazılacağı eleman. */
export async function exportStems(track, place) {
  if (report) return toast(tx('Ayırma zaten sürüyor'));
  const missing = (await attempt(() => call('lyrics_status')))?.find((one) => one.id === 'ayirma')?.missing_mb;
  if (missing === undefined) return;
  if (missing && !await confirmDownload(tx('Vokal ayırıcı'), missing)) return;
  const folder = await attempt(() => call('folder_pick'));
  if (!folder) return;
  const texts = { download: tx`Ayırma modeli iniyor (${missing} MB, yalnızca ilk seferde)`, check: tx('İnen dosya doğrulanıyor'), split: tx('Vokal ayrılıyor'), 'split-cpu': tx('Ekran kartı kullanılamadı, işlemciyle ayrılıyor'), write: tx('Dosyalar yazılıyor') };
  const note = el('span.dim');
  report = (step, percent) => { note.textContent = tx`${texts[step] ?? ''}, %${percent}`; };
  report(missing ? 'download' : 'split', 0);
  place.replaceChildren(note, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur')));
  const made = await attempt(async () => {
    if (missing) await call('lyrics_download', { id: 'ayirma' });
    return call('stems_export', { path: track.path, folder });
  });
  report = null;
  place.replaceChildren();
  if (made) toast(tx('Vokal ve altyapı ayrı ayrı kaydedildi'), { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path: made.vocal })) });
}
