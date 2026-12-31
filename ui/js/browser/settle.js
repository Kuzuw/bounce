/** Ayarlar > Tarayıcı: siteleri kim açsın ve eskisinden yenisine taşınma. Yalnızca tarayıcımız kuruluysa görünür. */
import { tx } from '../words.js';
import { call } from '../backend.js';
import { attempt, choice, el, toast } from '../dom.js';
import { ENGINES, KEYS } from './address.js';
import { books, setting } from './books.js';
import { look, NAMES, outside } from './outside.js';

const SAID = {
  bounce: tx('Siteler, bağlantılar ve yeni sekme kendi derlediğimiz tarayıcıda açılır.'),
  gecko: tx('Siteler, bağlantılar ve yeni sekme Firefox’tan derlediğimiz tarayıcıda açılır.'),
  eski: tx('Siteler eskisi gibi bu pencerenin içindeki sekmelerde açılır.'),
};
/** Yeni tarayıcının içe aktarma sayfası; dışarıdan açtırmaz, adresi kullanıcı yapıştırır. */
const DOOR = { bounce: 'bounce://settings/importData', gecko: 'about:preferences#general' };
/** Orada yapılacaklar. */
const STEPS = {
  bounce: [tx('İçe aktarma sayfasının adresini kopyala, yeni tarayıcının adres kutusuna yapıştır.'), tx('Listeden “Bounce Studio”u seç, içe aktar’a bas. Favorilerin ve geçmişin gelir.'), tx('Listede yoksa “Yer işaretleri HTML dosyası”nı seç ve favori dosyasını göster. O zaman yalnızca favoriler gelir.')],
  gecko: [tx('Ayarlar sayfasının adresini kopyala, yeni tarayıcının adres kutusuna yapıştır, “Tarayıcı verilerini içe aktar”a bas.'), tx('Listeden “Yer imleri HTML dosyası”nı seç ve favori dosyasını göster. Şimdilik yalnızca favoriler gelir.')],
};
const VAULT = {
  bounce: tx('Yeni tarayıcı şifre saklamaz. Bitwarden uzantısını kurup giriş yaparsan şifrelerin orada olur.'),
  gecko: tx('Bitwarden uzantısını kurup giriş yapabilirsin. Elinde CSV dosyası varsa about:logins sayfasındaki menüden içe aktarırsın, sonra dosyayı sil.'),
};

/** Aranan sözün yeri hep %s olsun; yeni tarayıcılar böyle ister. */
const pattern = ([name, url]) => ({ name, url: url.includes('%s') ? url : `${url}%s` });
const every = (table) => Object.fromEntries(Object.entries(table).map(([id, one]) => [id, pattern(one)]));
/** `skin`: skin dosyasının içi. */
export const pack = (skin) => ({
  favourites: books.favourites.map(({ title, url, icon }) => ({ title: title ?? '', url, icon: icon ?? '' })),
  history: books.history.map(({ title, url, visits, at }) => ({ title: title ?? '', url, visits: visits ?? 1, at: at ?? 0 })),
  skin,
  more: { form: 1, engine: setting('engine', 'google'), engines: every(ENGINES), words: every(KEYS), suggest: setting('suggest', true) },
});

const copy = (text, what) => attempt(async () => { await navigator.clipboard.writeText(text); toast(tx`${what} kopyalandı`); });
/** `skinFile`: o anki görünümü skin dosyası olarak verir. */
export function section(skinFile) {
  const box = el('div.settings');
  let handed = null;
  const pick = async (who) => { if (await attempt(() => call('browsers_pick', { who }).then(() => true))) await look(); draw(); };
  const make = (button) => attempt(async () => {
    button.disabled = true;
    try { await books.ready; handed = await call('handover_make', pack(skinFile())); } finally { button.disabled = false; }
    draw();
  });
  const clear = () => attempt(async () => { await call('handover_clear'); handed = null; draw(); toast(tx('Hazırlanan dosyalar silindi')); });
  function draw() {
    const to = outside.now === 'eski' ? outside.list[0] : outside.now;
    if (!to) return box.replaceChildren(el('p.dim', {}, tx('Yeni tarayıcı bu bilgisayarda kurulu değil.')));
    box.replaceChildren(...[
      el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Siteleri kim açsın')), el('div.dim', {}, SAID[outside.now])),
        choice(outside.now, [...outside.list, 'eski'].map((id) => [id, NAMES[id]]), pick, { ariaLabel: tx('Siteleri kim açsın') })),
      el('h2', {}, tx('Yeni tarayıcıya taşın')),
      el('p.dim', {}, tx('Favorilerin, geçmişin, arama motorların ve görünümün bir klasöre hazırlanır, yeni tarayıcı oradan alır. Buradakiler yerinde kalır.')),
      !handed && el('div.row', {}, el('button.main', { onclick() { make(this); } }, tx('Hazırla'))),
      handed && el('ol', {}, STEPS[to].map((one) => el('li', {}, one))),
      handed && el('div', {},
        el('div.list-row', {}, el('div.grow', {}, el('div', {}, to === 'gecko' ? tx('Ayarlar sayfası') : tx('İçe aktarma sayfası')), el('div.dim', {}, DOOR[to])), el('button', { onclick: () => copy(DOOR[to], tx('Adres')) }, tx('Adresi kopyala'))),
        el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Favori dosyası')), el('div.dim', {}, handed.page)), el('button', { onclick: () => copy(handed.page, tx('Dosyanın yolu')) }, tx('Yolu kopyala')), el('button', { onclick: () => attempt(() => call('track_reveal', { path: handed.page })) }, tx('Klasörde göster'))),
        el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Görünümün')), el('div.dim', {}, tx('Renklerin, yazıların ve yeni sekmenin biçimi, skin dosyası olarak.'))), el('button', { onclick: () => copy(handed.skin, tx('Dosyanın yolu')) }, tx('Yolu kopyala'))),
        el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('İşin bitti mi?')), el('div.dim', {}, tx('Klasörde geçmişin de var. Silmezsen bir hafta sonra kendiliğinden silinir.'))), el('button', { onclick: clear }, tx('Dosyaları sil')))),
      el('h2', {}, tx('Şifreler')),
      el('p', {}, tx`Şifrelerin taşınmaz, hiçbir dosyaya da yazılmaz. ${VAULT[to]}`),
      el('p.dim', {}, tx('Bounce’un sakladığı bir şifre lazım olursa yukarıdan eski yerleşik tarayıcıya dön: o sitede yine kendisi doldurur.')),
    ].filter(Boolean));
  }
  draw();
  look().then(draw);
  return box;
}
