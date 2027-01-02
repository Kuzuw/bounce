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
