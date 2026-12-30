/** Özelleştir paneli: yeni sekmenin yanında durur, değişen her şey o anda görünür. */
import { call, saveFile } from '../backend.js';
import { attempt, el, icon, iconButton, segments, toast } from '../dom.js';
import { looks, pickFile, shrink, skinFile, wearFile, wearLook } from '../theme.js';
import { ENGINES, KEYS } from './address.js';
import { set, setting } from './books.js';
import { drawFace, FACES, readImage, wearFace } from './face.js';
import { change, PICKS, RANGES, reset, shape } from './shape.js';

const row = (name, node) => el('div.pick', {}, el('span', {}, name), node);
const pick = (key, name) => row(name, segments(shape(key), Object.entries(PICKS[key]), (value) => change({ [key]: value }), name));
const flag = (key, name) => el('label.flag', {}, name, el('input', { type: 'checkbox', checked: shape(key), onchange() { change({ [key]: this.checked }); } }));
const range = (key, name, unit = '') => {
  const [min, max, step] = RANGES[key];
  return el('label.slider', {}, name, el('input', { type: 'range', min, max, step, value: shape(key), oninput() { this.nextElementSibling.textContent = `${this.value}${unit}`; change({ [key]: Number(this.value) }); } }), el('output', {}, `${shape(key)}${unit}`));
};
const words = (key, name, placeholder, clean = (text) => text) => row(name, el('input', { value: shape(key), placeholder, ariaLabel: name, maxLength: 400, onchange() { const text = clean(this.value.trim()); if (text === null) { this.value = shape(key); return toast('Bu bir adrese benzemiyor', { error: true }); } this.value = text; change({ [key]: text }); } }));
const address = (text) => { if (!text) return ''; const full = /^https?:\/\//i.test(text) ? text : `https://${text}`; try { return new URL(full).hostname.includes('.') || full.includes('localhost') ? full : null; } catch { return null; } };

/** Resim seçer, sığacak boya indirir, `key` ayarına yazar. */
async function picture(key, side) {
  const file = await pickFile('image/*'), image = await attempt(() => shrink(file, side));
  if (image) change({ [key]: image });
}

/** Kısa yollar ya da arama motorları: ad, adres ve silme düğmesi. */
function table(name, current, kind) {
  const box = el('div.set');
  const save = (id, value) => { set({ [name]: { ...setting(name, {}), [id]: value } }); draw(); };
  const add = el('form.wordrow', { onsubmit(event) {
    event.preventDefault();
    const [id, url] = [...add.querySelectorAll('input')].map((one) => one.value.trim()), full = address(url);
    if (!id || !full) return toast('Ad ve adres yaz. Aranan sözün yerine %s koyabilirsin.', { error: true });
    save(kind === 'engine' ? `kendi-${id.toLocaleLowerCase('tr')}` : id.toLocaleLowerCase('tr').replace(/\s+/g, ''), [kind === 'engine' ? id : new URL(full).hostname.replace(/^www\./, ''), full]);
    add.reset();
  } }, el('input', { placeholder: kind === 'engine' ? 'Ad' : 'yt', ariaLabel: 'Ad', maxLength: 20 }), el('input', { placeholder: 'ornek.com/ara?q=%s', ariaLabel: 'Arama adresi' }), iconButton('add', 'Ekle', () => {}));
  if (kind === 'engine') add.classList.add('engine');
  function draw() {
    box.replaceChildren(...Object.entries(current()).map(([id, [title, url]]) => el(`div.wordrow${kind === 'engine' ? '.engine' : ''}`, {}, el('b', {}, kind === 'engine' ? title : id), el('span.dim', { title: url, style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, kind === 'engine' ? url.replace(/^https?:\/\/(www\.)?/, '') : title), iconButton('close', `${title}: kaldır`, () => save(id, null)))), add);
  }
  draw();
  return box;
}

function themes(again) {
  const card = (name, theme, mine) => {
    const node = el('button.theme-card', { onclick: () => { wearLook(name, mine); again(); } }, el('span', {}, name), el('i'));
    Object.assign(node.style, { background: theme.ground ?? '#14151a', color: theme.ink, borderColor: theme.line, borderRadius: `${theme.radius ?? 8}px`, fontFamily: `"${theme.head || theme.font || 'Instrument Sans'}"` });
    node.querySelector('i').style.background = theme.accent ?? '#d4f53c';
    return node;
  };
  return el('div.themes', {}, looks().map(([name, theme, mine]) => card(name, theme, mine)));
}

/** Uygulamanın simgesi: hazırlar, kendi renklerin, harfin ya da resmin. */
function faces() {
  const now = el('canvas', { width: 256, height: 256 }), made = { ...FACES[0], ...setting('face', {}) };
  let image = null;
  const paint = () => drawFace(now.getContext('2d'), 256, { ...made, image });
  const color = (key, name) => el('label.flag', {}, name, el('input', { type: 'color', value: made[key], oninput() { made[key] = this.value; paint(); } }));
  const text = el('input', { value: made.text ?? '', placeholder: 'Harf ya da emoji', ariaLabel: 'Simgedeki yazı', maxLength: 8, oninput() { made.text = this.value; if (this.value) image = null; paint(); } });
  const also = el('input', { type: 'checkbox', checked: Boolean(shape('ownMark')) });
  const wear = async (one, picture) => {
    if (await attempt(() => wearFace(one, picture).then(() => true))) {
      const { image: _, ...rest } = one;
      set({ face: rest });
      if (also.checked && one !== FACES[0]) { const small = el('canvas', { width: 64, height: 64 }); drawFace(small.getContext('2d'), 64, { ...one, image: picture }); change({ ownMark: small.toDataURL('image/png') }); } else change({ ownMark: '' });
      toast('Simge değişti. Görev çubuğunda birkaç saniye sürebilir.');
    }
  };
  paint();
  return el('div.set', {},
    el('div.faces', {}, FACES.map((one) => { const canvas = el('canvas', { width: 96, height: 96 }); drawFace(canvas.getContext('2d'), 96, one); return el('button', { title: one.name, ariaLabel: one.name, onclick: () => { Object.assign(made, { text: '', kind: 'isaret' }, one); image = null; text.value = made.text ?? ''; paint(); wear(one); } }, canvas); })),
    el('div.face-now', {}, now, el('div.set', {}, color('ground', 'Zemin'), color('ink', 'Şekil'))),
    el('label.slider', {}, 'Köşeler', el('input', { type: 'range', min: 0, max: 50, value: made.round, oninput() { made.round = Number(this.value); this.nextElementSibling.textContent = `%${this.value}`; paint(); } }), el('output', {}, `%${made.round}`)),
    text,
    el('label.flag', {}, 'Sol üstteki işaret de bu olsun', also),
    el('div.row.wrap', {}, el('button', { async onclick() { const file = await pickFile('image/*'); image = await attempt(() => readImage(file)); if (image) { made.text = text.value = ''; paint(); } } }, 'Kendi resmin'), el('button.main', { onclick: () => wear({ ...made }, image) }, 'Simgeyi uygula')));
}

/** `jobs`: { studio }. `shut`: paneli kapatır. */
export function panel(jobs, shut) {
  const body = el('div.body');
  let open = 'Yeni sekme';
  const part = (name, ...rest) => el('details', { open: open === name, ontoggle() { if (!this.open) return; open = name; for (const other of body.children) if (other !== this && other.tagName === 'DETAILS') other.open = false; } }, el('summary', {}, name), el('div.set', {}, ...rest));
  const load = async () => { const file = await pickFile('.bounce-tema,.json'); if (await attempt(() => wearFile(file).then(() => true))) { toast('Skin giyildi'); draw(); } };
  function draw() {
    body.replaceChildren(
      part('Skin', themes(draw), el('div.row.wrap', {}, el('button', { onclick: () => jobs.studio('gorunum') }, 'Renk, yazı tipi ve CSS'))),
      part('Yeni sekme',
        flag('ask', 'Arama kutusu'), range('askWidth', 'Kutunun eni', ' px'), pick('spot', 'Her şey nerede dursun'),
        pick('clock', 'Saat'), range('clockSize', 'Saatin boyu', ' px'), words('hello', 'Karşılayan yazı', 'Bugün ne yapıyoruz?'),
        el('div.row.wrap', {}, el('button', { onclick: () => picture('backdrop', 1920).then(draw) }, shape('backdrop') ? 'Başka arka plan' : 'Arka plan resmi'), shape('backdrop') && el('button', { onclick: () => { change({ backdrop: '' }); draw(); } }, 'Kaldır')),
        shape('backdrop') && range('backdropDim', 'Karartma', '%'),
        flag('wave', 'Altta son şarkımın dalgası'), words('newUrl', 'Yeni sekmede bunun yerine açılsın', 'ornek.com', address)),
      part('Favoriler',
        flag('tiles', 'Yeni sekmede kutucuklar'), pick('tileLook', 'Kutucuğun biçimi'), range('tileSize', 'Boyu', ' px'), range('tileCols', 'Yan yana'), range('tileCount', 'En çok'), flag('tileNames', 'Adları görünsün'),
        pick('favbar', 'Adresin altında favoriler çubuğu'), flag('favbarNames', 'Çubukta adları da yazsın')),
      part('Sekmeler',
        pick('tabs', 'Yeri'), pick('tabLook', 'Biçimi'), range('tabWidth', 'Eni (üstteyken)', ' px'), range('sideWidth', 'Eni (soldayken)', ' px'), pick('tabClose', 'Kapatma düğmesi'), flag('mark', 'Stüdyo işareti'), flag('chip', 'Çalan şarkı')),
      part('Adres çubuğu',
        pick('whereLook', 'Kutunun biçimi'), pick('whereSide', 'Yeri'), range('whereWidth', 'Eni', ' px'), range('barHeight', 'Çubuğun boyu', ' px'), flag('fullUrl', 'Adresin tamamı yazsın'),
        flag('steps', 'Geri ve ileri'), flag('reload', 'Yenile'), flag('home', 'Ana sayfa'), flag('star', 'Favori yıldızı'), flag('downloads', 'İndirilenler'), flag('exts', 'Uzantı düğmeleri'),
        shape('extsOff').length > 0 && el('button', { onclick: () => { change({ extsOff: [] }); draw(); } }, 'Gizlenen uzantıları geri getir'),
        words('homeUrl', 'Ana sayfa adresi', 'Boşsa yeni sekme', address)),
      part('Arama',
        row('Arama motoru', el('select', { ariaLabel: 'Arama motoru', onchange() { set({ engine: this.value }); } }, Object.entries(ENGINES).map(([id, [name]]) => el('option', { value: id, selected: id === setting('engine', 'google') }, name)))),
        row('Motorlar', table('engines', () => ENGINES, 'engine')), row('Kısa yollar: “yt travis type beat” gibi', table('words', () => KEYS, 'word'))),
      part('Açılış', row('Her açılışta bunlar da açılsın (her satıra bir adres)', el('textarea', { rows: 4, spellcheck: false, value: setting('startPages', []).join('\n'), onchange() { const all = this.value.split('\n').map((one) => address(one.trim())).filter(Boolean).slice(0, 20); set({ startPages: all }); this.value = all.join('\n'); } }))),
      part('Uygulama simgesi', faces()),
      part('Sakla ve paylaş',
        el('p.dim', {}, 'Skin dosyası renkleri, yazıları, CSS’i ve buradaki bütün ayarları taşır. Arkadaşın dosyayı açınca Bounce’u seninki gibi olur.'),
        el('div.row.wrap', {}, el('button', { onclick: () => attempt(async () => { if (await saveFile('Skinim.bounce-tema', skinFile())) toast('Skin dosyası kaydedildi'); }) }, 'Dosya olarak kaydet'), el('button', { onclick: load }, 'Skin dosyası aç')),
        el('button', { onclick: () => { reset(); draw(); toast('Tarayıcının biçimi ilk hâline döndü'); } }, 'Biçimi ilk hâline döndür')));
  }
  draw();
  return el('aside.tailor', { ariaLabel: 'Özelleştir' }, el('div.row', {}, el('h2.grow', {}, 'Özelleştir'), iconButton('close', 'Paneli kapat', shut)), body);
}
export const opener = (run) => el('button.tailor-open', { onclick: run }, icon('brush'), 'Özelleştir');
