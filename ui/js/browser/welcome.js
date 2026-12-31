/** Karşılama: Bounce ilk kez açılınca gelen birkaç kısa soru. Her adımı atlanır, hepsi sonra ayarlardan değişir. */
import { tx, locale } from '../words.js';
import { call } from '../backend.js';
import { attempt, el, icon, toast } from '../dom.js';
import * as library from '../library.js';
import { READY, wear, worn } from '../theme.js';
import { ENGINES } from './address.js';
import { readShield } from './bar.js';
import { addFavourite, favourite, set, setting } from './books.js';

const LOOKS = ['Bounce', tx('Gece yolu'), tx('Buz'), tx('Kor'), tx('Orman'), 'Terminal', tx('Kâğıt'), tx('Pamuk')];

/** Başka tarayıcıların favorilerini ekler; { found, fresh } sayılarını verir. */
export async function bringBooks() {
  const all = await attempt(() => call('favourites_import'));
  if (!all) return null;
  const fresh = all.filter((one) => !favourite(one.url));
  for (const one of fresh) addFavourite(one);
  return { found: all.length, fresh: fresh.length };
}

const mark = () => {
  const box = el('div.mark-big', { ariaHidden: 'true' });
  box.innerHTML = '<svg viewBox="118 104 302 304"><rect x="118" y="104" width="76" height="304" rx="38"/><circle cx="318" cy="306" r="102"/></svg>';
  return box;
};
const toggle = (title, text, checked, onchange) => el('label.list-row', {}, el('div.grow', {}, el('div', {}, title), el('div.dim', {}, text)), el('input', { type: 'checkbox', checked, onchange() { onchange(this.checked); } }));

/** Şifreleri kimin saklayacağını seçer. Bitwarden seçilince uzantısı iner; giriş kullanıcınındır. */
export async function vaultTo(who) {
  if (who === 'bitwarden' && !(await call('shop_list').catch(() => [])).find((one) => one.id === who)?.here) {
    toast(tx('Bitwarden iniyor'));
    if (!await attempt(() => call('shop_get', { id: who }).then(() => true))) return false;
    toast(tx('Bitwarden hazır. Çubuktaki düğmesinden giriş yaparsın.'));
    setTimeout(readShield, 2500);
  }
  return Boolean(await attempt(() => call('passwords_set', { who }).then(() => true)));
}
/** Üç seçenekten biri. `run` bitene kadar kartlar beklemede kalır. */
function trio(name, current, list, run) {
  const box = el('div.trio', { role: 'radiogroup', ariaLabel: name });
  let now = current;
  const draw = (busy) => box.replaceChildren(...list.map(([id, title, text]) => el('button', { role: 'radio', ariaChecked: String(now === id), disabled: Boolean(busy), async onclick() { if (now === id) return; draw(id); if (await run(id)) now = id; draw(); box.querySelector('[aria-checked="true"]')?.focus(); } }, el('b', {}, title), el('span', {}, busy === id ? tx('Hazırlanıyor…') : text))));
  draw();
  return box;
}

// Her adım: [başlık, açıklama, içeriği kuran]. İçerik `null` ise adım yalnızca yazıdır.
const STEPS = [
  [tx('Bounce’a hoş geldin'), tx('Bir dakikada sana göre olsun. Hepsini sonra ayarlardan değiştirebilirsin.'), null],
  [tx('Favorilerin gelsin'), tx('Chrome, Edge, Brave, Opera, Vivaldi ve Yandex’teki favorilerini alır. Şifrelerine ve geçmişine bakmaz.'), () => {
    const said = el('p.fetched', { role: 'status' });
    const get = el('button', { async onclick() {
      get.disabled = true;
      const got = await bringBooks();
      get.disabled = Boolean(got?.fresh);
      said.textContent = !got ? '' : got.fresh ? tx`${got.fresh.toLocaleString(locale)} favori geldi.` : got.found ? tx('Hepsi zaten burada.') : tx('Bu bilgisayarda başka tarayıcının favorisini bulamadım.');
    } }, icon('star'), tx('Favorilerimi getir'));
    return [el('div.row', {}, get), said];
  }],
  [tx('Nerede arayalım?'), tx('Adres kutusuna yazdıkların burada aranır.'), () => {
    const engines = el('div.engines', { role: 'radiogroup', ariaLabel: tx('Arama motoru') });
    const draw = () => engines.replaceChildren(...Object.entries(ENGINES).map(([id, [name]]) => el('button', { role: 'radio', ariaChecked: String(setting('engine', 'google') === id), onclick() { set({ engine: id }); draw(); engines.querySelector('[aria-checked="true"]').focus(); } }, name)));
    draw();
    return [engines];
  }],
  [tx('Reklamı kim engellesin?'), tx('Sonra Ayarlar > Gizlilik’ten değiştirebilirsin.'), () => {
    const box = el('div');
    call('privacy_get').catch(() => null).then((now) => box.append(trio(tx('Reklam engelleyici'), now?.blocker ?? 'kalkan', [['ublock', 'uBlock Origin', tx('Tam sürümü. Bütün listeler, site site ayar.')], ['kalkan', tx('Bounce Kalkan'), tx('Hazır gelir. Hafif, ayarı yok.')], ['yok', tx('Hiçbiri'), tx('Reklamlar görünür.')]], async (who) => { const fine = await attempt(() => call('blocker_set', { who }).then(() => true)); readShield(); return Boolean(fine); })));
    return [box];
  }],
  [tx('Şifrelerin nerede dursun?'), tx('Bounce’un sunucusu yok, seçimin ne olursa olsun şifrelerin bize gelmez.'), () => {
    const box = el('div');
    call('privacy_get').catch(() => null).then((now) => box.append(trio(tx('Şifreler'), now?.passwords ?? 'bounce', [['bounce', 'Bounce', tx('Bu bilgisayarda, Windows hesabınla kilitli.')], ['bitwarden', 'Bitwarden', tx('Kendi kasan. Uzantısı iner, hesabınla girersin.')], ['yok', tx('Hiçbiri'), tx('Hiç sorulmaz, hiç saklanmaz.')]], vaultTo)));
    return [box];
  }],
  [tx('Ne kadar gizli olsun?'), tx('Bounce’un sunucusu yok, hiçbir verin bize gelmez. Bunlar siteler ve arama motoru için.'), () => {
    const strict = el('div');
    call('privacy_get').then((now) => strict.append(toggle(tx('Sıkı izleme koruması'), tx('Bilinen takipçiler bütünüyle durur. Bazı girişler bozulabilir.'), now.strict, (on) => attempt(() => call('privacy_strict', { on }))))).catch(() => {});
    return [el('div', {}, strict, toggle(tx('Yazarken arama önerileri'), tx('Yazdıkların öneri için arama motoruna gider. Gizli sekmede hiç gitmez.'), setting('suggest', true), (on) => set({ suggest: on })))];
  }],
  [tx('Rengini seç'), tx('Tarayıcı da stüdyo da bu görünümü giyer.'), () => {
    const looks = el('div.looks', { role: 'radiogroup', ariaLabel: tx('Görünüm') });
    const draw = () => looks.replaceChildren(...LOOKS.map((name) => {
      const card = el('button.look', { role: 'radio', ariaChecked: String(worn(name)), onclick() { wear(name); draw(); looks.querySelector('[aria-checked="true"]')?.focus(); } }, el('span.window', { ariaHidden: 'true' }, el('i.tab'), el('i.box'), el('i.dots')), el('span', {}, name));
      card.style.setProperty('--ground', READY[name].ground ?? '#14151a');
      card.style.setProperty('--accent', READY[name].accent ?? '#d4f53c');
      return card;
    }));
    draw();
    return [looks];
  }],
  [tx('Müziğin nerede duruyor?'), tx('Export klasörünü göster. Şarkıların BPM’i ve tonuyla kütüphaneye gelir, yeni export’ların da kendiliğinden eklenir. Dosyaların yerinden oynamaz.'), () => {
    const list = el('div.folders');
    const draw = async () => { const folders = (await call('settings_get').catch(() => null))?.folders ?? []; list.replaceChildren(...folders.map((path) => el('div.list-row', {}, icon('folder'), el('span.grow', { title: path }, path)))); };
    draw();
    return [list, el('div.row', {}, el('button', { async onclick() { if (await attempt(() => call('folder_add'))) { await draw(); library.read(true); } } }, icon('folder'), tx('Klasör seç')))];
  }],
  [tx('Varsayılan tarayıcın olsun mu?'), tx('Başka programlarda tıkladığın bağlantılar Bounce’ta açılır. Son onayı Windows kendi ayarlarında ister.'), () => [el('div.row', {}, el('button', { onclick: () => attempt(() => call('browser_default')) }, icon('site'), tx('Windows ayarını aç')))]],
];

/** `done`: karşılama bitince ya da geçilince çağrılır. */
export function draw(box, done) {
  let at = 0;
  const stage = el('div.step', { ariaLive: 'polite' });
  const dots = el('div.steps', { ariaHidden: 'true' }, STEPS.slice(1).map(() => el('i')));
  const back = el('button.quiet', { onclick: () => go(at - 1) }, tx('Geri')), skip = el('button.quiet', { onclick: done }, tx('Kurmadan geç')), next = el('button.main', { onclick: () => go(at + 1) });
  function go(to) {
    if (to >= STEPS.length) return done();
    const forward = to >= at;
    at = to;
    const [title, text, make] = STEPS[at];
    stage.replaceChildren(...[at === 0 && mark(), el('h1', {}, title), el('p.lead', {}, text), ...(make?.() ?? [])].filter(Boolean));
    stage.getAnimations().forEach((one) => one.cancel());
    if (!document.body.classList.contains('calm') && !matchMedia('(prefers-reduced-motion: reduce)').matches && at) stage.animate([{ opacity: 0, transform: `translateX(${forward ? 28 : -28}px)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    [...dots.children].forEach((dot, i) => dot.classList.toggle('on', i < at));
    dots.style.visibility = back.style.visibility = at ? '' : 'hidden';
    next.textContent = at === 0 ? tx('Başlayalım') : at === STEPS.length - 1 ? tx('Bounce’u aç') : tx('Devam');
    skip.hidden = at === STEPS.length - 1;
    next.focus({ preventScroll: true });
  }
  box.replaceChildren(el('section.welcome', {}, stage, el('div.foot', {}, back, dots, el('span.grow'), skip, next)));
  go(0);
}
