const core = globalThis.__TAURI_INTERNALS__;

export const call = (command, args, options) => core.invoke(command, args, options);

/** Seçilmiş bir video ya da görselin sayfada açılabilen adresi. */
export const mediaUrl = (path) => core.convertFileSrc(path);

export function listen(event, handler) {
  return call('plugin:event|listen', {
    event,
    target: { kind: 'Any' },
    handler: core.transformCallback(({ payload }) => handler(payload)),
  });
}

const PIECE = 16 * 1024 * 1024;
/** Klasöre yazar, yolunu döndürür. Büyük video belleğe bir kez daha kopyalanmasın diye parça parça gider. */
export async function writeFile(folder, name, content) {
  const blob = content instanceof Blob ? content : new Blob([content]);
  const headers = { 'x-folder': encodeURIComponent(folder), 'x-name': encodeURIComponent(name) };
  let path;
  for (let at = 0; at < blob.size || !path; at += PIECE) {
    const bytes = new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer());
    path = await call('file_write', bytes, { headers: at ? { ...headers, 'x-append': '1' } : headers });
  }
  return path;
}

/** Kaydetme penceresini açar; kaydedilen yolu, vazgeçilirse null döndürür. */
export async function saveFile(name, content) {
  const bytes = content instanceof Blob ? new Uint8Array(await content.arrayBuffer()) : new TextEncoder().encode(content);
  return call('file_save', bytes, { headers: { 'x-name': encodeURIComponent(name) } });
}
