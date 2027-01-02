/** Bounce ile PhotoCraft, LightCraft ve EffectCraft (github.com/storytold) arasındaki köprü.
 *  Programların kendi sayfasına, onların kodundan önce eklenir; onlara dokunmaz. Yalnızca bizi
 *  açan Bounce penceresini dinler; site sekmeleri buraya ulaşamaz. */
(() => {
  const params = new URLSearchParams(location.search);
  const home = params.get('home'), language = params.get('lang');
  const tell = (type, data = {}) => parent.postMessage({ craft: type, ...data }, home);

  // Programlar dilini tarayıcıdan okur; Bounce hangi dildeyse o görünsün.
  if (language) {
    Object.defineProperty(Navigator.prototype, 'language', { get: () => language });
    Object.defineProperty(Navigator.prototype, 'languages', { get: () => [language] });
  }

  // Programların kendi amblemi derlenmiş dosyanın içine gömülü bir PNG; yerine Bounce'unki konur.
  // Dosyanın boyu değişmez: bizim resmimiz daha küçük, artan yer boş kalır.
  const logo = fetch('bounce-logo.png').then((reply) => reply.arrayBuffer()).then((bytes) => new Uint8Array(bytes));
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], END = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  const find = (bytes, sign, from) => {
    for (let at = bytes.indexOf(sign[0], from); at >= 0; at = bytes.indexOf(sign[0], at + 1)) {
      if (sign.every((one, i) => bytes[at + i] === one)) return at;
    }
    return -1;
  };
  // Ekranda görünen adlar da aynı boyda yazılarla değişir. Aynı ad dosya biçimlerinde de geçtiği için
  // her yerde değil, yalnızca yanındaki yazıyla tanınan bu yerlerde.
  const TEXTS = {
    photocraft: [['PhotoCraft', params.get('name'), 'Drop an image or PSD']],
    lightcraft: [
      ['Welcome to LightCraft', `Welcome to ${params.get('name')}`, 'A fast'],
      ["This browser may delete LightCraft's", "This browser may discard this page's", ' library'],
    ],
  }[location.hostname.split('.')[0]] ?? [];
  const text = new TextEncoder();
  async function branded(source) {
    const reply = await source, ours = await logo;
    const bytes = new Uint8Array(await reply.arrayBuffer());
    const view = new DataView(bytes.buffer);
    for (let at = find(bytes, PNG, 0); at >= 0; at = find(bytes, PNG, at + 1)) {
      // Amblemler 128 ya da 1024 piksellik kareler; öteki resimler (yazı tipi tabloları) olduğu gibi kalır.
      if (at + 24 > bytes.length || view.getUint32(at + 8) !== 13) continue;
      const wide = view.getUint32(at + 16);
      if (wide !== view.getUint32(at + 20) || ![128, 1024].includes(wide)) continue;
      const end = find(bytes, END, at) + END.length;
      if (end - at < ours.length) continue;
      bytes.fill(0, at, end).set(ours, at);
    }
    for (const [was, now, next] of TEXTS) {
      const at = find(bytes, [...text.encode(was + next)], 0), fresh = text.encode(now);
      if (at >= 0 && fresh.length <= was.length) bytes.fill(0x20, at, at + was.length).set(fresh, at);
    }
    return new Response(bytes, { headers: { 'Content-Type': 'application/wasm' } });
  }
  for (const name of ['compileStreaming', 'instantiateStreaming']) {
    const plain = WebAssembly[name];
    WebAssembly[name] = (source, ...rest) => plain.call(WebAssembly, branded(source), ...rest);
  }

  // Kaydedilen her dosya bir indirme bağlantısına tıklamakla çıkıyor; onu Bounce kaydeder.
  const click = HTMLElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download || !this.href.startsWith('blob:')) return click.call(this);
    const name = this.download;
    // Adres birazdan geçersiz olacak; okumaya şimdi başlamak yetiyor.
    fetch(this.href).then((reply) => reply.blob()).then((blob) => tell('save', { name, blob }), (error) => tell('lost', { name, text: String(error?.message ?? error) }));
  };

  // "Web sitesi" gibi bağlantılar Bounce'un sekmesinde açılır.
  window.open = (url) => { if (url) tell('link', { url: new URL(url, location.href).href }); return null; };

  addEventListener('message', ({ source, origin, data }) => {
    if (source !== parent || origin !== home || data?.do !== 'add') return;
    const carried = new DataTransfer();
    for (const file of data.files) carried.items.add(file);
    for (const type of ['dragenter', 'dragover', 'drop']) {
      document.querySelector('canvas').dispatchEvent(new DragEvent(type, { dataTransfer: carried, bubbles: true, cancelable: true }));
    }
  });

  // Üçü de açılınca kendi "yükleniyor" yazısını kaldırır.
  addEventListener('DOMContentLoaded', () => {
    // Açılış ve hata yazılarında sayfanın Bounce'taki adı görünsün.
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (node) => (node.parentElement.closest('script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    while (texts.nextNode()) texts.currentNode.data = texts.currentNode.data.replace(/(Photo|Light|Effect)Craft/g, () => params.get('name'));
    document.querySelector('#loading img')?.remove();
    const cover = document.querySelector('#photocraft_loading, #lightcraft_loading, #loading');
    const look = () => {
      if (cover.isConnected && getComputedStyle(cover).display !== 'none') return;
      watch.disconnect();
      // EffectCraft karşılama ekranıyla değil, doğrudan çalışma alanıyla açılsın.
      globalThis.effectcraft?.request('ui.set', { home: false }).catch(() => {});
      tell('ready');
    };
    const watch = new MutationObserver(look);
    watch.observe(document.body, { childList: true, subtree: true, attributes: true });
  });
})();
