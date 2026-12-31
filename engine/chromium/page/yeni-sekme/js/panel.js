/** Özelleştir paneli: yeni sekmenin yanında durur, değişen her şey o anda görünür. */
import { saveFile } from './backend.js';
import { attempt, el, iconButton, segments, toast } from './dom.js';
import { ACCENTS, EMPTY, GROUNDS, pickFile, shrink } from './look.js';
import { fontSelect } from './typefaces.js';
import { KEYS } from './browser/address.js';
import { PICKS, RANGES, reset, shape } from './browser/shape.js';
import * as frame from './frame.js';
import * as skin from './skin.js';
import { t, turn } from './words.js';

const change = skin.shapeTo;
const row = (name, node) => el('div.pick', {}, el('span', {}, name), node);
const pick = (key, name) => row(name, segments(shape(key), Object.entries(PICKS[key]).map(([id, title]) => [id, t(title)]), (value) => change({ [key]: value }), name));
const check = (name, checked, onchange) => el('label.flag', {}, name, el('input', { type: 'checkbox', checked, onchange() { onchange(this.checked); } }));
const flag = (key, name) => check(name, shape(key), (on) => change({ [key]: on }));
const slide = (name, value, [min, max, step], say, oninput) => el('label.slider', {}, name, el('input', { type: 'range', min, max, step, value, oninput() { this.nextElementSibling.textContent = say(this.value); oninput(Number(this.value)); } }), el('output', {}, say(value)));
const range = (key, name, unit = '') => slide(name, shape(key), RANGES[key], (value) => `${value}${unit}`, (value) => change({ [key]: value }));
const address = (text) => { if (!text) return ''; const full = /^https?:\/\//i.test(text) ? text : `https://${text}`; try { return new URL(full).hostname.includes('.') || full.includes('localhost') ? full : null; } catch { return null; } };
const words = (key, name, placeholder, clean = (text) => text, max = 400) => row(name, el('input', { value: shape(key), placeholder, ariaLabel: name, maxLength: max, onchange() { const text = clean(this.value.trim()); if (text === null) { this.value = shape(key); return toast(t('Bu bir adrese benzemiyor'), { error: true }); } this.value = text; change({ [key]: text }); } }));
const swatch = (color) => { const button = el('button.swatch', { ariaLabel: t('Renk {0}', color), ariaPressed: String(skin.now('accent') === color), onclick: () => skin.set({ accent: color }) }); button.style.background = color; return button; };

/** `kept`: { setting, setKept }. `shut`: paneli kapatır. */
export function panel(kept, shut) {
  const body = el('div.body');
  let open = t('Skin');
  const part = (name, ...rest) => el('details', { open: open === name, ontoggle() { if (!this.open) return; open = name; for (const other of body.children) if (other !== this && other.tagName === 'DETAILS') other.open = false; } }, el('summary', {}, name), el('div.set', {}, ...rest));
  const then = (run) => (...args) => { run(...args); draw(); };
  const set = then(skin.set);

  /** Resim seçer, sığacak boya indirir. */
  const picture = async (side, save) => { const file = await pickFile('image/*'), image = await attempt(() => shrink(file, side)); if (image) { save(image); draw(); } };
  const themes = () => el('div.themes', {}, skin.looks().map(([name, theme, mine]) => {
    const card = el('button.theme-card', { ariaPressed: mine ? null : String(skin.worn(name)), onclick: then(() => skin.wearLook(name, mine)) }, el('span', {}, mine ? name : t(name)), el('i'));
    Object.assign(card.style, { background: theme.ground ?? EMPTY.ground, color: theme.ink, borderColor: theme.line, borderRadius: `${theme.radius ?? 8}px`, fontFamily: `"${theme.head || theme.font || 'Instrument Sans'}"`, ...(theme.head === 'VT323' && { fontSize: '17px' }) });
    card.querySelector('i').style.background = theme.accent ?? EMPTY.accent;
    return mine ? el('div.own-theme', {}, card, iconButton('close', t('{0}: kaldır', name), then(() => skin.drop(name)))) : card;
  }));
  const colors = () => {
    const own = (key, name) => el('input', { type: 'color', value: skin.now(key), ariaLabel: name, onchange() { set({ [key]: this.value }); } });
    const accents = el('div.row.wrap.swatches-row', {}, ACCENTS.map(swatch), own('accent', t('Kendi vurgu rengin')));
    accents.onclick = (event) => { if (event.target.matches('.swatch')) draw(); };
    return [
      row(t('Vurgu rengi'), accents),
      row(t('Zemin'), el('div.row.wrap', {}, el('div.chips', {}, Object.values(GROUNDS).map(([title, color]) => el('button', { ariaPressed: String(skin.now('ground') === color), onclick: () => set({ ground: color }) }, t(title)))), own('ground', t('Kendi zemin rengin')))),
    ];
  };
  const letters = () => [
    row(t('Yazı tipi'), turn(fontSelect(skin.now('font'), (font) => set({ font }), { label: t('Yazı tipi') }))),
    row(t('Başlıkların yazısı'), turn(fontSelect(skin.now('head'), (head) => set({ head }), { none: t('Aynı yazı'), label: t('Başlıkların yazısı') }))),
    row(t('Bilgisayarında kurulu başka bir yazı'), el('input', { placeholder: t('Yazı tipinin adı'), ariaLabel: t('Bilgisayarında kurulu başka bir yazı'), maxLength: 80, onchange() { if (this.value.trim()) set({ font: this.value.trim() }); } })),
    slide(t('Köşeler'), skin.now('radius'), [0, 18, 1], (value) => (Number(value) ? `${value} px` : t('keskin')), (radius) => skin.set({ radius })),
    slide(t('Harf arası'), skin.now('gap'), [-0.5, 2, 0.1], (value) => `${value} px`, (gap) => skin.set({ gap })),
    check(t('Animasyonları kapat'), skin.now('calm'), (calm) => skin.set({ calm })),
  ];
  const css = () => [
    el('p.dim', {}, t('Yeni sekmenin her yerini değiştirir. Renkler: --lime, --ink, --rail, --raised, --hover, --line, --text, --dim. Bir şey bozulursa Ctrl+Shift+F9 görünümü sıfırlar.').split(/(--\w+|Ctrl\+Shift\+F9)/).map((one, i) => (i % 2 ? el('span.whole', {}, one) : one))),
    el('textarea.code', { rows: 8, spellcheck: false, ariaLabel: t('Kendi CSS’in'), value: skin.now('css'), placeholder: '.clock time { font-weight: 300; }', onchange() { skin.set({ css: this.value }); } }),
  ];

  /** Sekmelerin yeri pencerenin düzenidir; skin dosyası yalnızca üstte mi yanda mı olduğunu taşımaz, bu düzeni de taşır. */
  const LAYOUTS = [['ust', 'Üstte'], ['tek', 'Tek satır'], ['yan', 'Yanda'], ['akilli', 'Akıllı']];
  const strip = () => {
    const now = Object.entries(frame.LAYOUTS).find(([, value]) => value === frame.frame('layout'))?.[0] ?? shape('tabs');
    const save = (key) => (on) => frame.write({ [key]: on });
    return [
      row(t('Yeri'), segments(now, (frame.here() ? LAYOUTS : LAYOUTS.filter(([id]) => PICKS.tabs[id])).map(([id, name]) => [id, t(name)]), (id) => { frame.write({ layout: frame.LAYOUTS[id] }); change({ tabs: id === 'yan' ? 'yan' : 'ust' }); draw(); }, t('Yeri'))),
      el('p.dim', {}, t({ ust: 'Sekmeler başlık çubuğunda, adres altında.', tek: 'Sekmeler ve adres aynı satırda, sayfaya daha çok yer kalır.', yan: 'Sekmeler pencerenin yanında alt alta.', akilli: 'Sekme azken tek satır, çoğalınca iki satır.' }[now])),
      now === 'yan' && frame.here() && check(t('Sağ yanda dursun'), frame.frame('right'), save('right')),
      frame.here() && check(t('Çubuklar gizlensin, kenara gidince çıksın'), frame.frame('zen'), save('zen')),
    ];
  };

  function draw() {
    const { scrollTop } = body;
    body.replaceChildren(
      part(t('Skin'), themes(), el('div.row.wrap', {}, el('button', { onclick: load }, t('Skin dosyası aç')))),
      part(t('Renkler'), ...colors()),
      part(t('Yazı ve köşeler'), ...letters()),
      part(t('Yeni sekme'),
        flag('ask', t('Arama kutusu')), range('askWidth', t('Kutunun eni'), ' px'), pick('whereLook', t('Kutunun biçimi')), pick('spot', t('Her şey nerede dursun')),
        pick('clock', t('Saat')), range('clockSize', t('Saatin boyu'), ' px'), words('hello', t('Karşılayan yazı'), t('Bugün ne yapıyoruz?'), undefined, 80),
        el('div.row.wrap', {}, el('button', { onclick: () => picture(1920, (backdrop) => change({ backdrop })) }, shape('backdrop') ? t('Başka arka plan') : t('Arka plan resmi')), shape('backdrop') && el('button', { onclick: then(() => change({ backdrop: '' })) }, t('Kaldır'))),
        shape('backdrop') && range('backdropDim', t('Karartma'), '%'),
        words('newUrl', t('Yeni sekmede bunun yerine açılsın'), t('ornek.com'), address), shape('newUrl') && el('p.dim', {}, t('Bu paneli geri getirmek için adres kutusuna bounce://newtab/#ozellestir yaz.'))),
      part(t('Kutucuklar'),
        flag('tiles', t('Yeni sekmede kutucuklar')), row(t('Ne görünsün'), segments(kept.setting('tilesFrom', 'favori'), [['favori', t('Favorilerim')], ['sik', t('Sık gittiklerim')]], (tilesFrom) => kept.setKept({ tilesFrom }), t('Ne görünsün'))),
        pick('tileLook', t('Kutucuğun biçimi')), range('tileSize', t('Boyu'), ' px'), range('tileCols', t('Yan yana')), range('tileCount', t('En çok')), flag('tileNames', t('Adları görünsün')),
        pick('favbar', t('Adresin altında favoriler çubuğu'))),
      part(t('Sekmeler'), ...strip()),
      frame.here() && part(t('Adres çubuğu'),
        pick('whereSide', t('Kutunun yeri')), flag('fullUrl', t('Adresin tamamı yazsın')), flag('steps', t('Geri ve ileri')), flag('reload', t('Yenile')), flag('home', t('Ana sayfa')), flag('exts', t('Uzantı düğmeleri')),
        words('homeUrl', t('Ana sayfa adresi'), t('Boşsa yeni sekme'), address)),
      part(t('Arama'),
        el('div.row.wrap', {}, el('button', { onclick: () => chrome.tabs.create({ url: 'chrome://settings/search' }) }, t('Arama motorunu değiştir'))),
        row(t('Kısa yollar: “yt travis type beat” gibi'), table())),
      part(t('Kendi CSS’in'), ...css()),
      part(t('Sakla ve paylaş'),
        el('p.dim', {}, t('Skin dosyası renkleri, yazıları, CSS’i ve buradaki bütün ayarları taşır. Arkadaşın dosyayı açınca Bounce’u seninki gibi olur.')),
        el('form.row', { onsubmit(event) { event.preventDefault(); const name = this.querySelector('input').value.trim(); if (!name) return; skin.keep(name); toast(t('{0} kaydedildi', name)); open = t('Skin'); draw(); } }, el('input', { placeholder: t('Temana ad ver'), maxLength: 24, ariaLabel: t('Temana ad ver') }), el('button', {}, t('Kaydet'))),
        el('div.row.wrap', {}, el('button', { onclick: () => attempt(async () => { await saveFile(`${t('Skinim')}.bounce-tema`, skin.skinFile()); toast(t('Skin dosyası indirilenlerde')); }) }, t('Dosya olarak kaydet')), el('button', { onclick: load }, t('Skin dosyası aç'))),
        el('button', { onclick: then(() => { reset(); change({}); skin.set(EMPTY); toast(t('Bounce ilk hâline döndü')); }) }, t('Her şeyi ilk hâline döndür'))));
    body.scrollTop = scrollTop;
  }
  async function load() { const file = await pickFile('.bounce-tema,.json'); if (await attempt(() => skin.wearFile(file).then(() => true))) { toast(t('Skin giyildi')); draw(); } }

  /** Kısa yollar: ad, adres ve silme düğmesi. */
  function table() {
    const box = el('div.set');
    const save = async (id, value) => { await kept.setKept({ words: { ...kept.setting('words', {}), [id]: value } }); paint(); };
    const add = el('form.wordrow', { onsubmit(event) {
      event.preventDefault();
      const [id, url] = [...add.querySelectorAll('input')].map((one) => one.value.trim()), full = address(url);
      if (!id || !full) return toast(t('Ad ve adres yaz. Aranan sözün yerine %s koyabilirsin.'), { error: true });
      save(id.toLocaleLowerCase().replace(/\s+/g, ''), [new URL(full).hostname.replace(/^www\./, ''), full]);
      add.reset();
    } }, el('input', { placeholder: 'yt', ariaLabel: t('Ad'), maxLength: 20 }), el('input', { placeholder: t('ornek.com/ara?q=%s'), ariaLabel: t('Arama adresi') }), iconButton('add', t('Ekle'), () => {}));
    const paint = () => box.replaceChildren(...Object.entries(KEYS).map(([id, [title, url]]) => el('div.wordrow', {}, el('b', {}, id), el('span.dim.cut', { title: url }, title), iconButton('close', t('{0}: kaldır', title), () => save(id, null)))), add);
    paint();
    return box;
  }
  draw();
  return el('aside.tailor', { ariaLabel: t('Özelleştir') }, el('div.row', {}, el('h2.grow', {}, t('Özelleştir')), iconButton('close', t('Paneli kapat'), shut)), body);
}
