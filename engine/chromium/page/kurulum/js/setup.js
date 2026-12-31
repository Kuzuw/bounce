/** İlk açılış: birkaç kısa soru. Her adım atlanır, hepsi sonra değişir. Bugünkü Bounce'taki karşılamanın (ui/js/browser/welcome.js) kardeşidir.
    Konuştuğu C++: chrome/browser/ui/webui/onboarding (Helium'un kurulum sayfasınınki, değişmeden). */
import { el, icon } from './dom.js';
import { dress, EMPTY, READY } from './look.js';
import { LAYOUTS, SKIN, tokens } from './frame.js';
import { ask, hear, send } from './send.js';
import { lang, t } from './words.js';

const box = document.getElementById('own');
document.documentElement.lang = lang;
document.title = t('Bounce’a hoş geldin');

/** Bu sayfa yalnızca "helium." ile başlayan ayarlara yazabilir; ad onsuz verilir. */
let prefs = {};
const pref = async (name, value) => { prefs[name] = value; await ask('setPref', name, value).catch(console.warn); };
const LOOKS = ['Bounce', 'Gece yolu', 'Buz', 'Kor', 'Orman', 'Terminal', 'Kâğıt', 'Pamuk'];
const whole = (name) => ({ ...EMPTY, ...READY[name] });
let worn = 'Bounce';
const wear = (name) => { worn = name; dress(whole(name)); return pref(SKIN.replace('helium.', ''), tokens(whole(name))); };

const drawing = (name, attributes, ...children) => { const node = document.createElementNS('http://www.w3.org/2000/svg', name); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value); node.append(...children); return node; };
const mark = () => el('div.mark-big', { ariaHidden: 'true' }, drawing('svg', { viewBox: '118 104 302 304' }, drawing('rect', { x: 118, y: 104, width: 76, height: 304, rx: 38 }), drawing('circle', { cx: 318, cy: 306, r: 102 })));

/** Yan yana kartlardan biri; oklarla da gezilir. */
function cards(name, list, current, run) {
  const group = el(`div.looks`, { role: 'radiogroup', ariaLabel: name });
  const choose = (id) => { run(id); for (const one of group.children) { const on = one.value === id; one.ariaChecked = String(on); one.tabIndex = on ? 0 : -1; if (on) one.focus(); } };
  group.append(...list.map(([id, title, window]) => el('button.look', { value: id, role: 'radio', ariaChecked: String(id === current), tabIndex: id === current ? 0 : -1, onclick: () => choose(id) }, window, el('span', {}, title))));
  group.onkeydown = (event) => { const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]; if (!step) return; event.preventDefault(); const at = list.findIndex(([id]) => id === document.activeElement.value); choose(list[(at + step + list.length) % list.length][0]); };
  return group;
}
/** Küçük pencere: [sol, üst, en, boy, vurgulu mu] yüzdeleri; `page` sayfanın yeridir. */
const small = (page, bits) => { const node = el('span.window', { ariaHidden: 'true' }), at = (one, [x, y, w, h]) => { Object.assign(one.style, { left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }); return one; }; node.append(at(el('b'), page), ...bits.map(([on, ...place]) => at(el(on ? 'i.on' : 'i'), place))); return node; };
const WINDOWS = [
  ['ust', 'Üstte', small([5, 38, 90, 62], [[1, 5, 8, 24, 8], [0, 33, 8, 24, 8], [0, 61, 8, 24, 8], [0, 20, 23, 60, 8]])],
  ['tek', 'Tek satır', small([5, 24, 90, 76], [[1, 5, 8, 16, 8], [0, 24, 8, 16, 8], [0, 46, 8, 49, 8]])],
  ['yan', 'Yanda', small([32, 24, 63, 76], [[1, 5, 24, 22, 8], [0, 5, 38, 22, 8], [0, 5, 52, 22, 8], [0, 32, 8, 63, 8]])],
  ['akilli', 'Akıllı', small([5, 24, 90, 76], [[1, 5, 8, 20, 8], [0, 28, 8, 67, 8]])],
];

const profiles = ask('initializeImportDialog').then((all) => all.filter((one) => !/html/i.test(one.name) && (one.favorites || one.history))).catch(() => []);
let fetching = Promise.resolve();
/** Aynı anda tek tarayıcı alınır; sıradaki öncekini bekler. Bu motor şifre saklamaz (Helium kapatır), o yüzden şifre istenmez. */
const bring = (one) => (fetching = fetching.then(() => new Promise((resolve) => {
  const stop = hear('import-data-status-changed', (state) => { if (!['succeeded', 'failed'].includes(state)) return; stop(); resolve(state === 'succeeded'); });
  send('importData', one.index, { import_dialog_autofill_form_data: false, import_dialog_bookmarks: one.favorites, import_dialog_history: one.history, import_dialog_saved_passwords: false, import_dialog_search_engine: false, import_dialog_extensions: false });
})));
const took = new Set();

const STEPS = [
  ['Bounce’a hoş geldin', 'Bir dakikada sana göre olsun. Hepsini sonra ayarlardan değiştirebilirsin.', () => [el('p.note', {}, icon('shield'), t('Reklam engelleyici uBlock Origin hazır geldi, bir şey yapman gerekmiyor.'))]],
  ['Eski tarayıcın gelsin', 'Favorilerini ve geçmişini alır. Şifrelerine bakmaz, hiçbir şey bu bilgisayardan çıkmaz.', () => {
    const list = el('div.imports', {}, el('p.dim', {}, t('Tarayıcılara bakılıyor…')));
    profiles.then((all) => {
      if (!all.length) return list.replaceChildren(el('p.dim', {}, t('Bu bilgisayarda başka tarayıcı bulamadım.')));
      list.replaceChildren(...all.map((one) => {
        const said = el('span.dim', { role: 'status' }), get = el('button', { async onclick() { get.disabled = true; said.textContent = t('Alınıyor…'); const fine = await bring(one); if (fine) took.add(one.index); said.textContent = fine ? t('Geldi') : t('Alınamadı. O tarayıcıyı kapatıp yeniden dene.'); get.hidden = fine; get.disabled = false; } }, t('Al'));
        if (took.has(one.index)) { get.hidden = true; said.textContent = t('Geldi'); }
        return el('div.list-row', {}, el('div.grow', {}, el('div', {}, one.name), one.profileName && el('div.dim', {}, one.profileName)), said, get);
      }));
    });
    return [list];
  }],
  ['Nerede arayalım?', 'Adres kutusuna yazdıkların burada aranır.', () => {
    const engines = el('div.engines', { role: 'radiogroup', ariaLabel: t('Arama motoru') });
    const draw = ({ defaults }) => engines.replaceChildren(...defaults.map((one) => el('button', { role: 'radio', ariaChecked: String(one.default), onclick() { for (const other of engines.children) other.ariaChecked = String(other === this); send('setDefaultSearchEngine', one.id, 0, null); } }, one.name)));
    ask('getSearchEnginesList').then(draw).catch(console.warn);
    hear('search-engines-changed', draw);
    return [engines];
  }],
  ['Sekmeler nerede dursun?', 'Pencereye bak, seçtiğin anda değişir.', () => {
    const now = Object.entries(LAYOUTS).find(([, value]) => value === prefs['browser.layout'])?.[0] ?? 'ust', group = cards(t('Sekmeler'), WINDOWS.map(([id, name, window]) => [id, t(name), window]), now, (id) => pref('browser.layout', LAYOUTS[id]));
    group.classList.add('layouts');
    return [group];
  }],
  ['Rengini seç', 'Pencere de yeni sekme de bunu giyer. Daha fazlası Özelleştir’de.', () => [cards(t('Görünüm'), LOOKS.map((name) => {
    const window = el('span.window', { ariaHidden: 'true' }, el('i.tab'), el('i.box'), el('i.dots')), { ground, accent } = whole(name);
    window.style.setProperty('--ground', ground);
    window.style.setProperty('--accent', accent);
    return [name, t(name), window];
  }), worn, wear)]],
  ['Varsayılan tarayıcın olsun mu?', 'Başka programlarda tıkladığın bağlantılar Bounce’ta açılır. Son onayı bilgisayarın kendi ayarlarında ister.', () => {
    const row = el('div.row', {}, el('button', { onclick: () => send('setAsDefaultBrowser', false) }, icon('site'), t('Varsayılan yap')));
    const draw = ({ isDefault }) => { if (isDefault) row.replaceChildren(el('p.fetched', { role: 'status' }, t('Bounce zaten varsayılan tarayıcın.'))); };
    ask('requestDefaultBrowserState').then(draw).catch(console.warn);
    hear('browser-default-state-changed', draw);
    return [row];
  }],
];

async function done() {
  await pref('completed_onboarding', true);
  window.open('chrome://newtab', '_self');
}
function start() {
  let at = 0;
  const stage = el('div.step', { ariaLive: 'polite' });
  const dots = el('div.steps', { ariaHidden: 'true' }, STEPS.slice(1).map(() => el('i')));
  const back = el('button.quiet', { onclick: () => go(at - 1) }, t('Geri')), skip = el('button.quiet', { onclick: done }, t('Kurmadan geç')), next = el('button.main', { onclick: () => go(at + 1) });
  function go(to) {
    if (to >= STEPS.length) return done();
    const forward = to >= at;
    at = to;
    const [title, text, make] = STEPS[at];
    stage.replaceChildren(...[at === 0 && mark(), el('h1', {}, t(title)), el('p.lead', {}, t(text)), ...make()].filter(Boolean));
    stage.getAnimations().forEach((one) => one.cancel());
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && at) stage.animate([{ opacity: 0, transform: `translateX(${forward ? 28 : -28}px)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    [...dots.children].forEach((dot, i) => dot.classList.toggle('on', i < at));
    dots.style.visibility = back.style.visibility = at ? '' : 'hidden';
    next.textContent = at === 0 ? t('Başlayalım') : at === STEPS.length - 1 ? t('Bounce’u aç') : t('Devam');
    skip.hidden = at === STEPS.length - 1;
    next.focus({ preventScroll: true });
  }
  box.replaceChildren(el('section.welcome', {}, stage, el('div.foot', {}, back, dots, el('span.grow'), skip, next)));
  go(0);
}

dress(whole(worn));
ask('getPrefs').catch(() => ({})).then((all) => {
  prefs = all;
  // Kurulum yeniden açılırsa pencerenin o anki rengi seçili gelir; ilk seferde Bounce'unki giyilir.
  const now = LOOKS.find((name) => tokens(whole(name)) === all[SKIN.replace('helium.', '')]);
  if (now) { worn = now; dress(whole(now)); } else if (!all[SKIN.replace('helium.', '')]) wear(worn);
  start();
});
