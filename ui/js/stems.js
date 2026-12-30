/** Vokali ve altyapıyı iki ayrı dosya olarak çıkarma. */
import { call, listen } from './backend.js';
import { attempt, el, toast } from './dom.js';
import { confirmDownload } from './storage.js';

let report = null;
listen('lyrics-progress', (progress) => report?.(...progress));

/** `place`: ilerlemenin yazılacağı eleman. */
export async function exportStems(track, place) {
  if (report) return toast('Ayırma zaten sürüyor');
  const missing = (await attempt(() => call('lyrics_status')))?.find((one) => one.id === 'ayirma')?.missing_mb;
  if (missing === undefined) return;
  if (missing && !await confirmDownload('Vokal ayırıcı', missing)) return;
  const folder = await attempt(() => call('folder_pick'));
  if (!folder) return;
  const texts = { download: `Ayırma modeli iniyor (${missing} MB, yalnızca ilk seferde)`, check: 'İnen dosya doğrulanıyor', split: 'Vokal ayrılıyor', 'split-cpu': 'Ekran kartı kullanılamadı, işlemciyle ayrılıyor', write: 'Dosyalar yazılıyor' };
  const note = el('span.dim');
  report = (step, percent) => { note.textContent = `${texts[step] ?? ''}, %${percent}`; };
  report(missing ? 'download' : 'split', 0);
  place.replaceChildren(note, el('button', { onclick: () => call('lyrics_cancel') }, 'Durdur'));
  const made = await attempt(async () => {
    if (missing) await call('lyrics_download', { id: 'ayirma' });
    return call('stems_export', { path: track.path, folder });
  });
  report = null;
  place.replaceChildren();
  if (made) toast('Vokal ve altyapı ayrı ayrı kaydedildi', { action: 'Klasörde göster', run: () => attempt(() => call('track_reveal', { path: made.vocal })) });
}
