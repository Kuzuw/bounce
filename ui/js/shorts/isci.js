/** Atölyenin iş parçacığı: işi alır, ilerlemeyi ve sonucu geri yollar. */
import { JOBS } from './atolye.js';
import { know, readFilm, withFilm } from './film.js';

const stopped = new Set();

/** Kopyalanmadan devredilecek parçalar: resimler ve sıkıştırılmış kareler. */
function goods(value, found = new Set()) {
  if (value instanceof ImageBitmap) found.add(value);
  else if (value instanceof Uint8Array) found.add(value.buffer);
  else if (value && typeof value === 'object') Object.values(value).forEach((one) => goods(one, found));
  return found;
}

addEventListener('message', async ({ data: { id, job, path, url, args, stop } }) => {
  if (stop) { stopped.add(id); return; }
  know(path, url);
  let opened = false;
  try {
    const value = await withFilm(path, (film) => { opened = true; return JOBS[job](film, args, (...done) => postMessage({ id, done }), () => stopped.has(id)); }, readFilm);
    postMessage({ id, value }, [...goods(value)]);
  } catch (error) {
    // Açılamayan dosyayı sayfa kendi oynatıcısıyla dener.
    postMessage({ id, opened, error: typeof error === 'string' ? error : String(error?.stack ?? error) });
  }
  stopped.delete(id);
});
postMessage({ hazir: true });
