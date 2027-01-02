import { tx } from './words.js';
import { call, listen, saveFile } from './backend.js';
import { setCover, songTile } from './covers.js';
import { accent, attempt, dialog, el, iconButton, toast } from './dom.js';
import * as library from './library.js';
import * as player from './player.js';
import { bundledReady, fontAdd, fontSelect, loadFonts } from './typefaces.js';

/** Dışa aktarılan kapağın kenarı. Yer ve boyutlar bu ölçüde saklanır. */
const SIZE = 3000;
const BLENDS = [['source-over', 'Normal'], ['multiply', tx('Çarp')], ['screen', tx('Perde')], ['overlay', tx('Kaplama')], ['soft-light', tx('Yumuşak ışık')], ['difference', tx('Fark')], ['luminosity', tx('Parlaklık')]];
const LOOK = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0 };

// Sayfadan çıkıp dönünce kapak kaybolmasın diye modülde yaşar.
let layers = [], effects = { grain: 0, vignette: 0 }, selected = null, undo = [], redo = [], restored = false;
let refresh = () => {}, addDropped = () => {};
listen('tauri://drag-drop', ({ paths }) => addDropped(paths));

// --- Saklama: tek kapak, tarayıcı veritabanında, resimleriyle birlikte ---
function database(mode, work) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('bounce', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('cover');
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const request = work(opening.result.transaction('cover', mode).objectStore('cover'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    };
  });
}
let saving;
function save() {
  clearTimeout(saving);
  saving = setTimeout(() => {
    const plain = layers.map(({ bitmap, ...rest }) => rest);
    database('readwrite', (store) => store.put({ layers: plain, effects }, 'current')).catch(console.error);
  }, 600);
}
async function restore() {
  if (restored) return;
  restored = true;
  const saved = await database('readonly', (store) => store.get('current')).catch(() => undefined);
  if (!saved || layers.length) return;
  layers = await Promise.all(saved.layers.map(async (layer) => (layer.blob ? { ...layer, bitmap: await createImageBitmap(layer.blob) } : layer)));
  effects = saved.effects;
  refresh();
}

// --- Çizim ---
const noise = (() => {
  let tile;
  return () => {
    if (tile) return tile;
    tile = new OffscreenCanvas(512, 512);
    const g = tile.getContext('2d');
    const data = g.createImageData(512, 512);
    for (let i = 0; i < data.data.length; i += 4) {
      const value = Math.random() * 255;
      data.data.set([value, value, value, 255], i);
    }
    g.putImageData(data, 0, 0);
    return tile;
  };
})();

function font(layer) {
  return `${layer.italic ? 'italic ' : ''}${layer.bold ? 700 : 400} ${layer.size}px "${layer.font}"`;
}
const ruler = new OffscreenCanvas(1, 1).getContext('2d');
/** Katmanın döndürülmemiş, ölçeklenmiş genişlik ve yüksekliği. */
function extent(layer) {
  if (layer.type === 'image') return [layer.bitmap.width * layer.scale, layer.bitmap.height * layer.scale];
  if (layer.type === 'fill') return [SIZE, SIZE];
  ruler.font = font(layer);
  ruler.letterSpacing = `${layer.spacing}px`;
  const rows = layer.text.split('\n');
  return [Math.max(...rows.map((row) => ruler.measureText(row || ' ').width)), rows.length * layer.size * layer.leading];
}

function paint(g, size) {
  const k = size / SIZE;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, SIZE, SIZE);
  for (const layer of layers) {
    if (layer.off) continue;
    g.save();
    g.globalAlpha = layer.opacity / 100;
    g.globalCompositeOperation = layer.blend;
    if (layer.type === 'fill') {
      const angle = (layer.rotation * Math.PI) / 180;
      const [x, y] = [Math.cos(angle) * SIZE * 0.6, Math.sin(angle) * SIZE * 0.6];
      const gradient = g.createLinearGradient(SIZE / 2 - x, SIZE / 2 - y, SIZE / 2 + x, SIZE / 2 + y);
      gradient.addColorStop(0, layer.color);
      gradient.addColorStop(1, layer.gradient ? layer.color2 : layer.color);
      g.fillStyle = gradient;
      g.fillRect(0, 0, SIZE, SIZE);
    } else {
      g.translate(layer.x, layer.y);
      g.rotate((layer.rotation * Math.PI) / 180);
      if (layer.type === 'image') {
        const { brightness, contrast, saturate, hue, blur } = layer.look;
        const filter = [
          brightness !== 100 && `brightness(${brightness}%)`, contrast !== 100 && `contrast(${contrast}%)`,
          saturate !== 100 && `saturate(${saturate}%)`, hue && `hue-rotate(${hue}deg)`, blur && `blur(${blur * k}px)`,
        ].filter(Boolean).join(' ');
        if (filter) g.filter = filter;
        g.imageSmoothingQuality = 'high';
        const [width, height] = extent(layer);
        g.scale(layer.flip ? -1 : 1, 1);
        g.drawImage(layer.bitmap, -width / 2, -height / 2, width, height);
      } else {
        g.font = font(layer);
        g.letterSpacing = `${layer.spacing}px`;
        g.textAlign = layer.align;
        g.textBaseline = 'middle';
        g.fillStyle = layer.color;
        const [width, height] = extent(layer);
        const x = { left: -width / 2, center: 0, right: width / 2 }[layer.align];
        layer.text.split('\n').forEach((row, i) => {
          const y = -height / 2 + (i + 0.5) * layer.size * layer.leading;
          if (layer.outline) {
            g.lineJoin = 'round';
            g.lineWidth = layer.outline;
            g.strokeStyle = layer.outlineColor;
            g.strokeText(row, x, y);
          }
          g.fillText(row, x, y);
        });
      }
    }
    g.restore();
  }
  if (effects.vignette) {
    const shade = g.createRadialGradient(SIZE / 2, SIZE / 2, SIZE * 0.35, SIZE / 2, SIZE / 2, SIZE * 0.75);
    shade.addColorStop(0, '#0000');
    shade.addColorStop(1, `rgb(0 0 0 / ${effects.vignette}%)`);
    g.fillStyle = shade;
    g.fillRect(0, 0, SIZE, SIZE);
  }
  if (effects.grain) {
    g.save();
    g.globalCompositeOperation = 'overlay';
    g.globalAlpha = effects.grain / 100;
    const pattern = g.createPattern(noise(), 'repeat');
    pattern.setTransform(new DOMMatrix().scale(3));
    g.fillStyle = pattern;
    g.fillRect(0, 0, SIZE, SIZE);
    g.restore();
  }
}

// --- Değişiklikler ---
const snapshot = () => ({ layers, effects, selected });
function remember() {
  undo.push(snapshot());
  if (undo.length > 60) undo.shift();
  redo = [];
}
function travel(from, to) {
  if (!from.length) return;
  to.push(snapshot());
  ({ layers, effects, selected } = from.pop());
  save();
  refresh();
}
function update(id, values) {
  layers = layers.map((layer) => (layer.id === id ? { ...layer, ...values } : layer));
  save();
}
function add(layer) {
  remember();
  const base = { id: crypto.randomUUID(), x: SIZE / 2, y: SIZE / 2, rotation: 0, opacity: 100, blend: 'source-over' };
  layers = [...layers, { ...base, ...layer }];
  selected = layers.at(-1).id;
  save();
  refresh();
}
async function addImage(blob, name = tx('Görsel')) {
  const bitmap = await attempt(async () => {
    try {
      return await createImageBitmap(blob);
    } catch {
      throw tx('Bu görsel açılamadı');
    }
  });
  if (!bitmap) return;
  const small = Math.max(SIZE / bitmap.width, SIZE / bitmap.height);
  // İlk görsel kapağı tamamen kaplar, sonrakiler ortaya yarı boyda gelir.
  const covers = !layers.some((layer) => layer.type === 'image');
  add({ type: 'image', name, blob, bitmap, scale: covers ? small : small / 2, flip: false, look: { ...LOOK } });
  if (covers && small > 1.8) toast(tx('Bu görsel kapak için küçük, bulanık görünebilir. Daha büyüğünü bulursan iyi olur.'));
}

/** `retouch`: kapağı PhotoCraft'a gönderir; yoksa düğmesi çıkmaz. */
export function show(view, picked, retouch) {
  const canvas = el('canvas', { tabIndex: 0, ariaLabel: tx('Kapak. Sürükleyerek taşı, fare tekerleğiyle büyüt.') });
  const side = el('aside');
  const file = el('input', {
    type: 'file', accept: 'image/*', multiple: true, hidden: true,
    async onchange() { for (const one of file.files) await addImage(one, one.name); file.value = ''; },
  });
  let queued = false;

  const draw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const shown = canvas.clientWidth * (window.devicePixelRatio || 1);
      const size = Math.min(1600, Math.max(300, Math.round(shown)));
      if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
      const g = canvas.getContext('2d');
      paint(g, size);
      const layer = current();
      if (!layer || layer.type === 'fill') return;
      const [width, height] = extent(layer);
      const line = SIZE / canvas.clientWidth;
      g.save();
      g.translate(layer.x, layer.y);
      g.rotate((layer.rotation * Math.PI) / 180);
      g.strokeStyle = '#000';
      g.lineWidth = 3 * line;
      g.strokeRect(-width / 2, -height / 2, width, height);
      g.strokeStyle = accent();
      g.lineWidth = 1.5 * line;
      g.strokeRect(-width / 2, -height / 2, width, height);
      g.restore();
    });
  };
  const current = () => layers.find((layer) => layer.id === selected);

  // --- Fare ---
  const toStage = (event) => [(event.offsetX / canvas.clientWidth) * SIZE, (event.offsetY / canvas.clientHeight) * SIZE];
  const hit = (x, y) => layers.findLast((layer) => {
    if (layer.off || layer.type === 'fill') return false;
    const angle = (-layer.rotation * Math.PI) / 180;
    const [dx, dy] = [x - layer.x, y - layer.y];
    const [width, height] = extent(layer);
    return Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) <= width / 2 && Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) <= height / 2;
  });
  canvas.onpointerdown = (event) => {
    const [x, y] = toStage(event);
    const layer = hit(x, y);
    if (selected !== (layer?.id ?? null)) { selected = layer?.id ?? null; refresh(); }
    if (!layer) return;
    canvas.setPointerCapture(event.pointerId);
    let moved = false;
    canvas.onpointermove = (next) => {
      const [nx, ny] = toStage(next);
      if (!moved) { remember(); moved = true; }
      const pull = (value) => (Math.abs(value - SIZE / 2) < 30 ? SIZE / 2 : value);
      update(layer.id, { x: pull(layer.x + nx - x), y: pull(layer.y + ny - y) });
      draw();
    };
    canvas.onpointerup = () => { canvas.onpointermove = canvas.onpointerup = null; };
  };
  let wheeling;
  canvas.onwheel = (event) => {
    event.preventDefault();
    const layer = current();
    if (!layer || layer.type === 'fill') return;
    if (!wheeling) remember();
    clearTimeout(wheeling);
    wheeling = setTimeout(() => { wheeling = undefined; refresh(); }, 250);
    const by = 1.001 ** -(event.deltaY || event.deltaX);
    if (event.shiftKey) update(layer.id, { rotation: Math.round((layer.rotation + Math.sign(by - 1) * 2 + 540) % 360 - 180) });
    else if (layer.type === 'image') update(layer.id, { scale: Math.min(20, Math.max(0.02, layer.scale * by)) });
    else update(layer.id, { size: Math.round(Math.min(2500, Math.max(20, layer.size * by))) });
    draw();
  };

  // --- Panel ---
  /** Sürgü hareket ederken tek bir geri alma adımı oluşur. */
  function slider(name, value, [min, max, step = 1], set) {
    const output = el('output', {}, value);
    let started = false;
    return el('label.slider', {}, name, el('input', {
      type: 'range', min, max, step, value,
      oninput() {
        if (!started) { remember(); started = true; }
        output.textContent = this.value;
        set(Number(this.value));
        draw();
      },
      onchange() { started = false; refreshHistory(); },
    }), output);
  }
  const setter = (id) => (values) => { remember(); update(id, values); refresh(); };
  const option = (list, value, name, onchange) => el('label.field', {}, name, el('select', { onchange() { onchange(this.value); } },
    list.map((item) => { const [id, text] = Array.isArray(item) ? item : [item, item]; return el('option', { value: id, selected: id === value }, text); })));
  const color = (name, value, set) => {
    let started = false;
    return el('label.field', {}, name, el('input', {
      type: 'color', value,
      oninput() { if (!started) { remember(); started = true; } set(this.value); draw(); },
      onchange() { started = false; refreshHistory(); },
    }));
  };
  const toggle = (name, on, onclick) => el('button', { ariaPressed: on, onclick }, name);

  function layerPanel(layer) {
    const set = setter(layer.id);
    const live = (key) => (value) => update(layer.id, { [key]: value });
    const index = layers.indexOf(layer);
    const reorder = (step) => {
      const next = [...layers];
      [next[index], next[index + step]] = [next[index + step], next[index]];
      remember();
      layers = next;
      save();
      refresh();
    };
    const look = (name, key, range) => slider(name, layer.look[key], range, (value) => {
      const now = layers.find((one) => one.id === layer.id);
      update(layer.id, { look: { ...now.look, [key]: value } });
    });
    const typed = layer.type === 'text' && el('textarea', {
      value: layer.text, rows: 2, ariaLabel: tx('Yazı'),
      onfocus() { remember(); },
      oninput() { update(layer.id, { text: this.value }); draw(); },
    });
    return [
      el('div.row', {}, el('h2.grow', {}, { image: tx('Görsel'), text: tx('Yazı'), fill: tx('Renk') }[layer.type]),
        iconButton('up', tx('Öne getir'), () => index < layers.length - 1 && reorder(1)),
        iconButton('down', tx('Arkaya gönder'), () => index > 0 && reorder(-1)),
        iconButton('copy', tx('Çoğalt'), () => add({ ...layer, id: crypto.randomUUID(), x: layer.x + 80, y: layer.y + 80 })),
        iconButton('close', tx('Sil'), removeSelected)),
      ...(layer.type === 'text' ? [
        typed,
        el('label.field', {}, tx('Yazı tipi'), fontSelect(layer.font, (font) => set({ font }))), el('div', {}, fontAdd((font) => set({ font }))),
        el('div.row', {}, color(tx('Renk'), layer.color, live('color')),
          toggle(tx('Kalın'), layer.bold, () => set({ bold: !layer.bold })),
          toggle(tx('İtalik'), layer.italic, () => set({ italic: !layer.italic }))),
        el('div.row', {}, [['left', tx('Sola')], ['center', tx('Ortala')], ['right', tx('Sağa')]].map(([align, name]) => toggle(name, layer.align === align, () => set({ align })))),
        slider(tx('Boyut'), layer.size, [20, 1500], live('size')),
        slider(tx('Harf arası'), layer.spacing, [-60, 300], live('spacing')),
        slider(tx('Satır arası'), layer.leading, [0.6, 2, 0.05], live('leading')),
        slider(tx('Kenar çizgisi'), layer.outline, [0, 80], live('outline')),
        layer.outline > 0 && color(tx('Çizgi rengi'), layer.outlineColor, live('outlineColor')),
      ] : []),
      ...(layer.type === 'image' ? [
        slider(tx('Boyut'), Math.round(layer.scale * 100), [2, 1000], (value) => update(layer.id, { scale: value / 100 })),
        look(tx('Parlaklık'), 'brightness', [0, 200]), look(tx('Kontrast'), 'contrast', [0, 200]), look(tx('Doygunluk'), 'saturate', [0, 200]),
        look(tx('Renk kayması'), 'hue', [-180, 180]), look(tx('Bulanıklık'), 'blur', [0, 120]),
        el('div.row.wrap', {}, toggle(tx('Aynala'), layer.flip, () => set({ flip: !layer.flip })),
          el('button', { onclick: () => set({ x: SIZE / 2, y: SIZE / 2, rotation: 0, scale: Math.max(SIZE / layer.bitmap.width, SIZE / layer.bitmap.height) }) }, tx('Kapağı doldur')),
          el('button', { onclick: () => set({ look: { ...LOOK } }) }, tx('Ayarları sıfırla'))),
      ] : []),
      ...(layer.type === 'fill' ? [
        el('div.row', {}, color(tx('Renk'), layer.color, live('color')), layer.gradient && color(tx('İkinci renk'), layer.color2, live('color2'))),
        toggle(tx('Renk geçişi'), layer.gradient, () => set({ gradient: !layer.gradient })),
      ] : []),
      (layer.type !== 'fill' || layer.gradient) && slider(tx('Döndür'), layer.rotation, [-180, 180], live('rotation')),
      slider(tx('Görünürlük'), layer.opacity, [0, 100], live('opacity')),
      option(BLENDS, layer.blend, tx('Karışım'), (blend) => set({ blend })),
    ].filter(Boolean);
  }

  const undoButton = iconButton('undo', tx('Geri al (Ctrl+Z)'), () => travel(undo, redo));
  const redoButton = iconButton('redo', tx('Yinele (Ctrl+Y)'), () => travel(redo, undo));
  function refreshHistory() {
    undoButton.disabled = !undo.length;
    redoButton.disabled = !redo.length;
  }
  function removeSelected() {
    if (!current()) return;
    remember();
    layers = layers.filter((layer) => layer.id !== selected);
    selected = null;
    save();
    refresh();
  }
  const nameOf = (layer) => {
    if (layer.type === 'image') return layer.name;
    if (layer.type === 'text') return layer.text.split('\n')[0] || tx('Boş yazı');
    return layer.gradient ? tx('Renk geçişi') : tx('Düz renk');
  };

  async function exportCover(type) {
    const out = new OffscreenCanvas(SIZE, SIZE);
    paint(out.getContext('2d'), SIZE);
    const blob = await out.convertToBlob({ type: `image/${type}`, quality: 0.92 });
    const saved = await attempt(() => saveFile(tx`kapak.${type === 'jpeg' ? 'jpg' : 'png'}`, blob));
    if (saved) toast(tx`Kapak kaydedildi, ${(blob.size / 1e6).toFixed(1)} MB`, { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path: saved })) });
  }

  const inPhotoCraft = () => attempt(async () => {
    const out = new OffscreenCanvas(SIZE, SIZE);
    paint(out.getContext('2d'), SIZE);
    await retouch(new File([await out.convertToBlob({ type: 'image/png' })], tx`kapak.${'png'}`, { type: 'image/png' }));
  });

  /** Kapağı kütüphanedeki bir şarkıya takar: MP3'e çıkarken ve SoundCloud'a giderken onunla gider. */
  function giveTo() {
    const songs = library.all();
    dialog('pick', (close) => [el('h2', {}, tx('Hangi şarkının kapağı olsun?')), el('div.scroll', {}, songs.length ? songs.map((track) => el('div.idea-row', {}, songTile(track, () => player.play(track)), el('button.quiet', { onclick: async () => {
      close();
      const out = new OffscreenCanvas(1400, 1400);
      paint(out.getContext('2d'), 1400);
      const blob = await out.convertToBlob({ type: 'image/png' });
      if (await attempt(() => setCover(track, blob))) toast(tx`${track.name} kapağını aldı`);
    } }, el('span', {}, track.name), el('span.dim', {}, track.cover ? tx('kapağı var, yenisi yerine geçer') : tx('kapağı yok'))))) : el('p.dim', {}, tx('Kütüphanende şarkı yok. Önce export klasörünü ekle.'))), el('div.row', {}, el('span.grow'), el('button', { onclick: () => close() }, tx('Vazgeç')))]);
  }

  refresh = () => {
    refreshHistory();
    const layer = current();
    side.replaceChildren(
      el('div.row', {}, el('h1.grow', {}, tx('Kapak')), undoButton, redoButton),
      el('div.row.wrap.even', {},
        el('button', { onclick: () => file.click() }, tx('Görsel ekle')),
        el('button', { onclick: () => add({ type: 'text', text: tx('BAŞLIK'), font: 'Bahnschrift', size: 420, bold: true, italic: false, spacing: 0, leading: 1, align: 'center', color: layers.some((one) => one.type !== 'text') ? '#ffffff' : '#14151a', outline: 0, outlineColor: '#000000' }) }, tx('Yazı ekle')),
        el('button', { onclick: () => add({ type: 'fill', color: '#2b3a67', color2: '#d8a48f', gradient: true, rotation: 90 }) }, tx('Renk ekle'))),
      ...(layer ? layerPanel(layer) : []),
      el('h2', {}, tx('Katmanlar')),
      layers.length
        ? el('div.layers', {}, layers.toReversed().map((one) => el('button', { ariaPressed: one.id === selected, onclick() { selected = one.id; refresh(); } }, nameOf(one))))
        : el('p.dim', {}, tx('Bir sitede resme sağ tıklayıp "Resmi kopyala" de, buraya gelip Ctrl+V ile yapıştır. Dosyaları sürükleyip bırakabilirsin de.')),
      el('h2', {}, tx('Bütün kapak')),
      slider(tx('Gren'), effects.grain, [0, 60], (grain) => { effects = { ...effects, grain }; save(); }),
      slider(tx('Kenar karartma'), effects.vignette, [0, 100], (vignette) => { effects = { ...effects, vignette }; save(); }),
      el('p.dim.small', {}, tx`${SIZE} × ${SIZE} piksel. Başkasının görselini kapakta kullanmak için iznin olduğundan emin ol.`),
      el('div.produce', {}, el('div.row.wrap.even', {}, el('button', { onclick: giveTo, disabled: !layers.length }, tx('Şarkıya tak')), retouch && el('button', { onclick: inPhotoCraft, disabled: !layers.length }, tx('Fotoğraf sayfasında aç'))),
        el('div.row.even', {}, el('button.main', { onclick: () => exportCover('jpeg'), disabled: !layers.length }, tx('JPG kaydet')), el('button', { onclick: () => exportCover('png'), disabled: !layers.length }, tx('PNG kaydet')))));
    draw();
  };

  // --- Klavye, yapıştırma, sürükleme ---
  const typing = (event) => event.target.closest?.('textarea, input:not([type=range],[type=color])');
  const keys = (event) => {
    if (typing(event)) return;
    const layer = current();
    const step = event.shiftKey ? 100 : 10;
    const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (nudge && layer && document.activeElement === canvas) setter(layer.id)({ x: layer.x + nudge[0], y: layer.y + nudge[1] });
    else if (event.key === 'Delete' || event.key === 'Backspace') removeSelected();
    else if (event.ctrlKey && event.key.toLowerCase() === 'z') (event.shiftKey ? travel(redo, undo) : travel(undo, redo));
    else if (event.ctrlKey && event.key.toLowerCase() === 'y') travel(redo, undo);
    else return;
    event.preventDefault();
  };
  const paste = async (event) => {
    if (typing(event)) return;
    const image = [...event.clipboardData.items].find((item) => item.type.startsWith('image/'))?.getAsFile();
    if (image) await addImage(image, tx('Yapıştırılan görsel'));
    else toast(tx('Panoda görsel yok. Resme sağ tıklayıp "Resmi kopyala" seçeneğini kullan.'));
  };
  addDropped = async (paths) => {
    for (const path of paths) {
      const bytes = await attempt(() => call('file_read', { path }));
      if (bytes) await addImage(new Blob([bytes]), path.split(/[\\/]/).pop());
    }
  };
  document.addEventListener('keydown', keys);
  document.addEventListener('paste', paste);
  const resize = new ResizeObserver(draw);
  resize.observe(canvas);
  view.replaceChildren(el('section.cover', {}, el('div.stage', {}, el('div.fit', {}, canvas)), side, file));
  refresh();
  restore().then(() => picked && addImage(picked, tx('Kopyaladığın görsel')));

  // Yazı tipleri sonradan açılınca kapaktaki yazılar doğru harflerle yeniden çizilir.
  Promise.all([bundledReady(), loadFonts()]).then(() => refresh());
  return () => {
    refresh = () => {};
    addDropped = () => {};
    document.removeEventListener('keydown', keys);
    document.removeEventListener('paste', paste);
    resize.disconnect();
  };
}
