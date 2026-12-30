/** Bounce ile montaj masası (FilmCraft, github.com/storytold/filmcraft) arasındaki köprü.
 *  Yalnızca bizi açan Bounce penceresini dinler; site sekmeleri buraya ulaşamaz. */
const canvas = document.getElementById('filmcraft_canvas');
const cover = document.getElementById('cover');
const note = document.getElementById('note');
const again = document.getElementById('again');
const params = new URLSearchParams(location.search);
const home = params.get('home');
const tell = (type, data = {}, move) => parent.postMessage({ montaj: type, ...data }, home, move);

let panic = null, ready = false;
const report = console.error.bind(console);
console.error = (...parts) => {
  const text = parts.map(String).join(' ');
  if (/panicked at|memory allocation of/.test(text)) panic = text;
  report(...parts);
};
/** Motor düşerse donuk ekran yerine ne olduğunu ve çıkışı gösterir. */
function broken(error) {
  const text = String(panic ?? error?.message ?? error).split('\n')[0].slice(0, 300);
  note.textContent = ready ? `Montaj masası durdu.\nSon hâli birkaç saniye öncesine kadar kayıtlı, yeniden açınca gelir.\n\n${text}` : `Montaj masası açılamadı.\n\n${text}`;
  again.hidden = false;
  cover.hidden = false;
  tell('broken', { text });
}
const fatal = (error) => error instanceof WebAssembly.RuntimeError || /panicked at|unreachable|memory access out of bounds/.test(String(error?.message ?? error));
addEventListener('error', (event) => { if (ready && fatal(event.error ?? event.message)) broken(event.error ?? event.message); });
addEventListener('unhandledrejection', (event) => { if (ready && fatal(event.reason)) broken(event.reason); });
again.onclick = () => location.reload();

canvas.addEventListener('filmcraft:save', ({ detail: { name, saveAs, bytes } }) => tell('save', { name, saveAs, bytes }, [bytes]));
canvas.addEventListener('filmcraft:dirty', ({ detail: { dirty } }) => tell('dirty', { dirty }));
canvas.addEventListener('filmcraft:failed', ({ detail: { error } }) => broken(error));

const act = {
  execute: ({ command, values }) => filmcraft.execute(command, values ?? {}),
  request: ({ method, values }) => filmcraft.request(method, values ?? {}),
  import: ({ files }) => filmcraft.importFiles(files),
  open: ({ name, bytes }) => { canvas.dispatchEvent(new CustomEvent('filmcraft:open', { detail: { name, bytes } })); },
  read: ({ path }) => filmcraft.readFile(path),
  files: () => filmcraft.files(),
  info: () => filmcraft.info(),
};
addEventListener('message', async ({ source, origin, data }) => {
  if (source !== parent || origin !== home || !Object.hasOwn(act, data?.do)) return;
  try {
    tell('answer', { id: data.id, value: await act[data.do](data) });
  } catch (error) {
    tell('answer', { id: data.id, error: String(error?.message ?? error) });
  }
});

/** Ekran kartı yolu açılmazsa bir kez de eski yolla dener. */
try {
  const { default: init, start } = await import('./filmcraft_web.js');
  await init({ module_or_path: new URL('filmcraft_web_bg.wasm', location.href) });
  await start('filmcraft_canvas', new URL('./', location.href).href);
  await filmcraft.execute('prefs.set', { key: 'general.interfaceLanguage', value: 'tr' }).catch(() => {});
  ready = true;
  cover.hidden = true;
  tell('ready', { info: filmcraft.info() });
} catch (error) {
  if (!params.has('webgl') && /wgpu|webgpu|requestDevice|requestAdapter|GPUDevice|surface/i.test(String(error?.stack ?? error))) {
    params.set('webgl', '');
    location.replace(`?${params}`);
  } else broken(error);
}
