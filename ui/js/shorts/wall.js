/** Paket duvarı: kendi videondan paket, hazır filmler ve temalar. Seçilen paketten videolar kesilir. */
import { tx } from '../words.js';
import { call } from '../backend.js';
import { attempt, el, icon, toast } from '../dom.js';
import { byTitle } from './archive.js';
import * as packs from './packs.js';
import * as store from './stock.js';
import { FILMS, THEMES } from './sources.js';

/** Film adı → { mb, thumb }; oturum boyunca bir kez sorulur. */
let shelf = null;
let trim = false;

export function openWall({ stage, thumb, pickClips, pickFolder, archive, back, close }) {
  let closed = false;
  const cards = new Map();
  const covers = new Map();

  function card(id, { name, mood, note, add }) {
    const pack = packs.find(id);
    const job = packs.jobs.get(id);
    const own = pack && !pack.ready;
    const count = pack ? packs.sizeOf(pack) : 0;
    const act = () => {
      if (job) return packs.cancel(id);
      if (count) return packs.toggle(pack);
      return add();
    };
    const picture = covers.get(id);
    const first = pack?.clips[0];
    const node = el('div.tile', { className: `tile${job ? ' busy' : ''}${pack && packs.isOn(id) && count ? ' on' : ''}` },
      el('button.face', { onclick: act, ariaPressed: Boolean(pack && packs.isOn(id) && count), title: job ? tx('Durdurmak için tıkla') : count ? (packs.isOn(id) ? tx('Açık, kapatmak için tıkla') : tx('Videolarda kullan')) : tx('İndir ve kullan') },
        first ? thumb(first, 'sade', 200, 200) : picture ? el('img', { src: picture, alt: '', loading: 'lazy' }) : null,
        el('span.tag', {}, job ? tx('Durdur') : count ? `${count} ${pack.ready ? tx('sahne') : tx('klip')}` : note ?? ''),
        el('b', {}, name), el('span.mood', {}, job?.text ?? mood ?? ''),
        job && el('progress', { max: 100, value: job.percent })),
      own && !job && count > 0 && el('div.tile-tools', {},
        packs.sourceOf(id) || pack.clips.some((clip) => clip.shot) ? el('button', { onclick: () => packs.again(pack), title: tx('Aynı kaynaktan başka sahneler'), ariaLabel: tx`${name}: başka sahneler getir` }, tx('Yenile')) : null,
        el('button', { onclick: () => packs.remove(pack), title: tx('Paketi kaldır'), ariaLabel: tx`${name} paketini kaldır` }, icon('trash'))));
    cards.get(id)?.replaceWith(node);
    cards.set(id, node);
    return node;
  }

  const film = (one) => {
    const info = one.files.map((file) => shelf?.get(file)).filter(Boolean);
    const used = one.all ? info : info.slice(0, 1);
    const mb = used.reduce((sum, file) => sum + file.mb, 0);
    if (used[0]) covers.set(`film:${one.id}`, used[0].thumb);
    const node = card(`film:${one.id}`, { ...one, note: mb ? `${mb} MB` : '', add: () => packs.addFilm(one) });
    // Arşivden kalkan ya da lisansı değişen film gösterilmez; inmiş olan durur.
    node.hidden = Boolean(shelf) && !used.length && !packs.find(`film:${one.id}`);
    return node;
  };
  const theme = (one) => card(`tema:${one.id}`, { ...one, note: '', add: () => {
    if (!store.key()) { keyBox.scrollIntoView({ block: 'center' }); field.focus(); return toast(tx('Temalar için önce Pixabay anahtarını yapıştır')); }
    return packs.addTheme(one);
  } });
  const mine = (pack) => card(pack.id, { name: pack.name, mood: pack.ready ? tx('Bounce çizdi') : tx('Senin videon') });

  // --- Stok video anahtarı ---
  const field = el('input', { type: 'password', placeholder: tx('Anahtarı buraya yapıştır'), ariaLabel: tx('Pixabay anahtarı'), autocomplete: 'off', spellcheck: false });
  const keyBox = el('div.key-box');
  const go = (name) => attempt(() => call('link_open', { name }));
  function drawKey(edit = !store.key()) {
    const from = store.SITES[store.site()];
    keyBox.replaceChildren(...(edit ? [
      el('p', {}, tx('Temalardaki klipler Pixabay’den geliyor. Ücretsiz ama senin adına bir anahtar istiyor: siteye üye olup giriş yap, açılan sayfada “key (required)” satırının yanında anahtarın yazar. Kopyala, buraya yapıştır. Bir kez yapman yeter.')),
      el('form.row', { async onsubmit(event) {
        event.preventDefault();
        const value = field.value.trim();
        if (!value) return;
        const works = await attempt(() => store.search('city night', 1, { from: 'pixabay', with: value }));
        if (!works || closed) return;
        store.setKey(value);
        toast(tx('Anahtar çalışıyor, temaları seçebilirsin'));
        drawKey(false);
        dress();
      } }, el('button', { type: 'button', onclick: () => go('pixabay-api') }, tx('Anahtar sayfasını aç')), field, el('button.main', { type: 'submit' }, tx('Kaydet'))),
      el('p.dim', {}, tx('Pexels yeni anahtar vermeyi durdurdu, o yüzden Pixabay’e geçtik.')),
    ] : [el('p.dim.row', {}, el('span', {}, tx('Bu bölümdeki videolar ')), el('button.link', { onclick: () => go(from.home) }, from.name), el('span', {}, tx(' sitesinden gelir.')), el('button.link', { onclick: () => drawKey(true) }, tx('Anahtarı değiştir')))]));
  }

  /** Temaların kapakları sırayla gelir; her biri bir kez sorulup hatırlanır. */
  async function dress() {
    if (!store.key()) return;
    for (const one of THEMES) {
      if (closed) return;
      const image = await store.cover(one).catch(() => null);
      if (!image) continue;
      covers.set(`tema:${one.id}`, image);
      if (!closed) theme(one);
    }
  }
  async function stock() {
    shelf ??= await byTitle(FILMS.flatMap((one) => one.files)).catch(() => null);
    if (shelf && !closed) FILMS.forEach(film);
  }

  const own = el('div.tiles');
  const others = () => packs.list.filter((pack) => !packs.sourceOf(pack.id));
  const drawOwn = () => { own.replaceChildren(...others().map(mine)); own.hidden = !own.childElementCount; };
  /** `kind`: 'is' ise yalnızca ilerleme değişmiştir. */
  function draw(kind) {
    if (closed) return;
    if (kind === 'is') {
      // İlerleme saniyede birkaç kez gelir; yalnızca süren kartlar yenilenir.
      for (const id of packs.jobs.keys()) {
        const node = cards.get(id);
        const job = packs.jobs.get(id);
        if (node?.classList.contains('busy')) { node.querySelector('.mood').textContent = job.text; node.querySelector('progress').value = job.percent; } else redraw(id);
      }
      return;
    }
    drawOwn();
    FILMS.forEach(film);
    THEMES.forEach(theme);
    packs.READY.forEach(mine);
  }
  function redraw(id) {
    const source = packs.sourceOf(id);
    if (!source) return drawOwn();
    if (id.startsWith('film:')) film(source); else theme(source);
  }

  drawKey();
  drawOwn();
  stage.replaceChildren(el('div.packs', {},
    el('div.row', {}, el('button', { onclick: close }, back), el('h1', {}, tx('Paketler')), el('span.dim.grow', {}, tx('Tıkladığın paket iner ve sahnelerine ayrılır. Birden çok paketi açık tutabilirsin.'))),
    el('section', {}, el('h2', {}, tx('Kendi videondan')),
      el('p.dim', {}, tx('Film, dizi bölümü, klip ya da indirdiğin bir scenepack: içindeki sahneleri ben bulup ayırırım. Pencereye sürükleyip bırakabilirsin.')),
      el('div.row.wrap', {}, el('button.main', { onclick: pickClips }, tx('Video seç')), el('button', { onclick: pickFolder }, tx('Klasör seç')), el('button', { onclick: archive }, tx('Arşivde ara')),
        el('label.row', {}, el('input', { type: 'checkbox', checked: trim, onchange() { trim = this.checked; } }), tx('Altyazılı, alt kısmı kırp'))),
      own),
    el('section', {}, el('h2', {}, tx('Filmler')), el('p.dim', {}, tx('Telifi bitmiş filmler ve herkese açık Blender filmleri. Hesap istemez. Adı yazılması gerekenleri kaydederken ayrıca listelerim.')), el('div.tiles', {}, FILMS.map(film))),
    el('section', {}, el('h2', {}, tx('Temalar')), keyBox, el('div.tiles', {}, THEMES.map(theme))),
    el('section', {}, el('h2', {}, tx('Çizilmiş sahneler')), el('div.tiles', {}, packs.READY.map(mine)))));
  stock();
  dress();

  return { draw, get trim() { return trim; }, stop() { closed = true; } };
}
