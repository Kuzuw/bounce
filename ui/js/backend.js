const core = globalThis.__TAURI_INTERNALS__;

/** Dosyanın kendisini getiren komutlar: Rust'ta `Response` döndürenlerin hepsi. Yalnızca okurlar. */
const FILES = new Set(['track_audio', 'montage_read', 'sc_bytes', 'file_read', 'cover_load', 'font_read']);

/**
 * Tauri her komutu http://ipc.localhost/<komut> adresine istekle gönderir. Tek bir istek bile düşerse sayfa
 * yenilenene dek yavaş yola geçer; orada dosyalar ArrayBuffer yerine sayı dizisi olarak gelir.
 * `slow` bunun nedenini tutar, günlüğe yazılır.
 */
let slow = '', tell;
function broke(name, error) {
  if (slow) return;
  slow = `Hızlı yol kapandı: ${name}, ${error?.message ?? error}`;
  tell?.(slow);
}
export const onSlow = (handler) => { tell = handler; if (slow) handler(slow); };

const HOME = /^(?:https?:\/\/ipc\.|ipc:\/\/)localhost\//;
const send = window.fetch.bind(window);
/** Uzantıların süzgeçleri komut adına takılmasın diye adın her harfi %XX yazılır; Tauri Rust'ta çözer. */
const hidden = (home, name) => home + Array.from(new TextEncoder().encode(name), (byte) => `%${byte.toString(16).padStart(2, '0')}`).join('');
window.fetch = async (address, options) => {
  const home = typeof address === 'string' && HOME.exec(address)?.[0];
  if (!home) return send(address, options);
  const name = decodeURIComponent(address.slice(home.length)), first = send(hidden(home, name), options);
  const failed = (error) => { broke(name, error); throw error; };
  // Düşen istek Rust'a varmış olabilir ve Tauri onu yavaş yoldan zaten bir kez daha gönderir.
  // Bu yüzden iş yapan komutlar burada yinelenmez, yalnızca okuyanlar yinelenir.
  if (!FILES.has(name)) return first.catch(failed);
  const again = () => send(address, options);
  const answer = await first.catch(again).catch(failed);
  // Büyük dosyada cevap başlayıp yarıda da kalabilir.
  const read = answer.arrayBuffer.bind(answer);
  answer.arrayBuffer = () => read().catch(async () => {
    const other = await again();
    if (other.headers.get('Tauri-Response') !== 'ok') throw new Error('ikinci istek de olmadı');
    return other.arrayBuffer();
  }).catch(failed);
  return answer;
};

export async function call(command, args, options) {
  const answer = await core.invoke(command, args, options);
  if (!FILES.has(command) || !Array.isArray(answer)) return answer;
  broke(command, 'sayı dizisi geldi');
  return new Uint8Array(answer).buffer;
}

/** Seçilmiş bir video ya da görselin sayfada açılabilen adresi. */
export const mediaUrl = (path) => core.convertFileSrc(path);

export function listen(event, handler) {
  return call('plugin:event|listen', {
    event,
    target: { kind: 'Any' },
    handler: core.transformCallback(({ payload }) => handler(payload)),
  });
}

const MB = 1024 * 1024;
/** Klasöre yazar, yolunu döndürür. Büyük video belleğe bir kez daha kopyalanmasın diye parça parça gider. */
export async function writeFile(folder, name, content) {
  const blob = content instanceof Blob ? content : new Blob([content]);
  const headers = { 'x-folder': encodeURIComponent(folder), 'x-name': encodeURIComponent(name) };
  let path;
  for (let at = 0, piece; at < blob.size || !path; at += piece) {
    // Yavaş yolda her bayt yazıyla gider, büyük parça belleği doldurur.
    piece = slow ? MB : 16 * MB;
    const bytes = new Uint8Array(await blob.slice(at, at + piece).arrayBuffer());
    path = await call('file_write', bytes, { headers: at ? { ...headers, 'x-append': String(at) } : headers });
  }
  return path;
}

/** Kaydetme penceresini açar; kaydedilen yolu, vazgeçilirse null döndürür. */
export async function saveFile(name, content) {
  const bytes = content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : new TextEncoder().encode(content);
  return call('file_save', bytes, { headers: { 'x-name': encodeURIComponent(name) } });
}
