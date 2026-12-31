/** Bounce'un kendi sekme sayfaları: yeni sekme, geçmiş, indirilenler, favoriler, tarayıcı ayarları. */
import { tx, heard, locale } from '../words.js';
import { call, listen } from '../backend.js';
import { attempt, choice, drawOverview, el, icon, iconButton, menu, toast } from '../dom.js';
import * as library from '../library.js';
import * as player from '../player.js';
import { asAddress, ENGINES, hostOf, KEYS, short } from './address.js';
import { askEngine, fillIn, inBox, readShield, showPlug, suggestions, take } from './bar.js';
import { addFavourite, books, changeFavourite, dress, dropFavourite, favourite, forget, moveFavourite, onchange as bookish, set, setting } from './books.js';
import * as files from './downloads.js';
import { lift } from './plate.js';
import { away, outside } from './outside.js';
import { onchange as shaped, shape } from './shape.js';
import { opener, panel } from './tailor.js';
import * as tabs from './tabs.js';
import { bringBooks, draw as showWelcome, vaultTo } from './welcome.js';

const box = document.getElementById('own');
let jobs = {}, drawn = '', leave = () => {};

const face = (one) => (one.icon ? el('img', { src: one.icon, alt: '' }) : el('b', {}, (one.title || hostOf(one.url) || '?')[0].toLocaleUpperCase('tr')));

// --- Yeni sekme ---
let tailoring = false;
/** Özelleştir paneli yeni sekmenin yanında açılır. */
export function tailor() {
  tailoring = true;
  const tab = tabs.current();
  if (tab?.url === tabs.BLANK && !tab.secret) { drawn = ''; return draw(); }
  // Yeni sekme başka bir adrese ayarlıysa bile panel Bounce'un kendi sayfasında durur.
  const there = tabs.tabs.list.find((one) => one.url === tabs.BLANK && !one.secret);
  if (there) tabs.select(there.id); else tabs.go(tabs.BLANK, tabs.open('bounce:ayarlar').id);
}
function blank() {
  const secret = tabs.current()?.secret, stage = el('div.stage');
  let stop = () => {};
  const paint = (focus) => { stop(); stop = fill(stage, secret, focus); };
  const shut = () => { tailoring = false; box.querySelector('.tailor')?.remove(); paint(true); };
  const again = () => paint(false);
  box.replaceChildren(el('div.fresh', {}, stage, tailoring && !secret && panel(jobs, shut)));
  paint(!tailoring);
  shaped.add(again);
  return () => { stop(); shaped.delete(again); };
}
/** Saat dakikada bir değişir; ikisi bir arada boşuna uyanmasın diye sonraki dakikaya kurulur. */
function clock() {
  const time = el('time'), day = el('span'), node = el('div.clock', {}, time, shape('clock') === 'tarih' && day);
  let timer;
  const tick = () => { const now = new Date(); time.textContent = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }); day.textContent = now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }); timer = setTimeout(tick, 60_050 - (now % 60_000)); };
  tick();
  return { node, stop: () => clearTimeout(timer) };
}
function fill(stage, secret, focus) {
  const input = el('input', { type: 'text', spellcheck: false, autocomplete: 'off', ariaLabel: tx('Ara ya da adres yaz'), placeholder: tx('Ara ya da adres yaz') });
  const list = el('div.answers', { role: 'listbox', hidden: true });
  let rows = [], at = 0, typed = '';
  const paint = () => {
    list.hidden = !rows.length;
    list.replaceChildren(...rows.map((row, i) => el('button.answer', { role: 'option', ariaSelected: String(i === at), onmousedown: (event) => event.preventDefault(), onclick: () => take(row) }, row.picture ? el('img', { src: row.picture, alt: '' }) : icon(row.icon), el('span.text', {}, row.text), row.note && el('span.dim', {}, row.note))));
  };
  const ask = (event) => {
    const text = typed = input.value;
    at = 0;
    rows = text.trim() ? suggestions(text) : [];
    fillIn(input, rows, event);
    paint();
    if (rows.length) askEngine(text.trim(), (lines) => { if (typed !== text || at > 0 || !input.isConnected) return; rows = suggestions(text, lines); paint(); });
  };
  input.oninput = ask;
  input.onblur = () => { rows = []; paint(); };
  input.onfocus = () => { if (input.value) ask(); };
  input.onkeydown = (event) => {
    if (event.key === 'Enter' && input.value.trim()) { event.preventDefault(); return take(rows[at] ?? suggestions(input.value)[0]); }
    if (event.key === 'Escape') { input.value = ''; return ask(); }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step || !rows.length) return;
    event.preventDefault();
    at = (at + step + rows.length) % rows.length;
    input.value = inBox(rows[at]);
    paint();
  };
  const tiles = el('div.favourites'), most = shape('tileCount');
  // Gerisi Favoriler sayfasındadır; yeni sekme bir bakışlık kalsın.
  const drawTiles = () => { tiles.style.setProperty('--cols', Math.max(1, Math.min(shape('tileCols'), books.favourites.length || 1))); tiles.replaceChildren(...books.favourites.slice(0, most).map((one, i) => el('button.favourite', {
    title: one.url, onclick: (event) => (event.ctrlKey ? tabs.open(one.url, { behind: true, title: one.title, icon: one.icon }) : tabs.go(one.url)),
    onauxclick(event) { if (event.button === 1) tabs.open(one.url, { behind: true, title: one.title, icon: one.icon }); },
    oncontextmenu(event) { event.preventDefault(); menu(event, [[tx('Yeni sekmede aç'), () => tabs.open(one.url, { behind: true, title: one.title, icon: one.icon })], [tx('Düzenle'), () => edit(one)], i > 0 && [tx('Öne al'), () => moveFavourite(one, i - 1)], null, [tx('Kaldır'), () => dropFavourite(one.url)]]); },
  }, lift(el('span.face', {}, face(one))), el('span', {}, one.title))), el('button.favourite.add', { title: tx('Favori ekle'), onclick: () => edit() }, el('span.face', {}, icon('add')), el('span', {}, tx('Ekle')))); if (!secret) dress(most); };
  const tiled = !secret && shape('tiles');
  if (tiled) { drawTiles(); bookish.add(drawTiles); }
  const horizon = shape('wave') && !secret ? skyline() : null, watch = shape('clock') !== 'yok' ? clock() : null, back = secret ? '' : shape('backdrop');
  stage.classList.toggle('pictured', Boolean(back));
  stage.style.backgroundImage = back ? `url("${back}")` : '';
  stage.replaceChildren(el(`section.blank${secret ? '.secret' : ''}`, {},
    el('div.middle', {},
      watch?.node, !secret && shape('hello') && el('p.hello', {}, shape('hello')),
      secret && el('p.dim', {}, tx('Gizli sekme: geçmişe yazılmaz, kapanınca çerezleri silinir. İndirdiğin dosyalar kalır.')),
      (shape('ask') || secret) && el('div.ask', {}, icon('search'), input, list), tiled && tiles,
      // Stüdyo bir kez açılana kadar yeri söylenir, sonra bu satır bir daha görünmez.
      !secret && !setting('studio', false) && el('p.hint', {}, tx('Shorts, beat, visualizer ve şarkıların sol üstteki Bounce işaretinde.'), el('button', { onclick: () => tabs.select(tabs.STUDIO) }, tx('Stüdyoyu aç'))))), horizon?.node ?? '', secret || tailoring ? '' : opener(tailor));
  if (focus) requestAnimationFrame(() => input.focus({ preventScroll: true }));
  return () => { bookish.delete(drawTiles); horizon?.stop(); watch?.stop(); };
}

/** Alttaki ufuk çizgisi: kütüphanedeki son şarkının dalgası. Basınca çalar. */
function skyline() {
  const canvas = el('canvas'), name = el('span'), node = el('div.horizon', { hidden: true }, el('button', { onclick: () => { const track = latest(); if (track) player.play(track); } }, icon('play'), name), canvas);
  const latest = () => player.chosen() ?? [...library.all()].filter((one) => one.analysis?.audible !== false && one.analysis?.overview).sort((a, b) => b.modified - a.modified)[0];
  let frame, shown;
  const paint = () => {
    const track = latest();
    node.hidden = !track;
    if (!track) return;
    const on = player.chosen() === track && Boolean(player.current());
    if (shown !== `${track.path}${on}`) { shown = `${track.path}${on}`; name.textContent = track.name.replace(/\.[^.]+$/, ''); node.querySelector('button').ariaLabel = `${on ? tx('Duraklat') : tx('Çal')}: ${track.name}`; node.querySelector('svg').replaceWith(icon(on ? 'pause' : 'play')); }
    drawOverview(canvas, track.analysis?.overview, player.chosen() === track ? player.at() / (track.analysis?.seconds || 1) : 0, track.analysis?.key);
    cancelAnimationFrame(frame);
    if (on) frame = requestAnimationFrame(paint);
  };
  canvas.onclick = ({ offsetX }) => { const track = latest(); if (track && player.chosen() === track) player.seek((offsetX / canvas.clientWidth) * track.analysis.seconds); else if (track) player.play(track); };
  const sized = new ResizeObserver(paint);
  sized.observe(canvas);
  player.onchange.add(paint);
  library.onload.add(paint);
  requestAnimationFrame(paint);
  return { node, stop() { cancelAnimationFrame(frame); sized.disconnect(); player.onchange.delete(paint); library.onload.delete(paint); } };
}

/** Favori ekleme ve düzenleme penceresi. */
function edit(one) {
  const title = el('input', { value: one?.title ?? '', placeholder: tx('Ad'), ariaLabel: tx('Ad'), maxLength: 40 }), url = el('input', { value: one?.url ?? '', placeholder: 'ornek.com', ariaLabel: tx('Adres'), required: true });
  const dialog = el('dialog.small-dialog', { onclose() { dialog.remove(); } }, el('form', { method: 'dialog', onsubmit(event) {
    const address = asAddress(url.value);
    if (!address) { event.preventDefault(); return toast(tx('Bu bir adrese benzemiyor'), { error: true }); }
    if (one) changeFavourite(one, { title: title.value.trim() || hostOf(address), url: address }); else addFavourite({ title: title.value.trim(), url: address });
  } }, el('h2', {}, one ? tx('Favoriyi düzenle') : tx('Favori ekle')), el('label.field', {}, tx('Adres'), url), el('label.field', {}, tx('Ad'), title), el('div.row', {}, el('span.grow'), el('button', { type: 'button', onclick: () => dialog.close() }, tx('Vazgeç')), el('button.main', {}, one ? tx('Kaydet') : tx('Ekle')))));
  document.body.append(dialog);
  dialog.showModal();
}

// --- Listeler ---
const page = (title, tools, ...body) => el('section.page.own-page', {}, el('div.head', {}, el('h1', {}, title), el('span.grow'), ...tools.filter(Boolean)), el('div.scroll', {}, el('div.own-list', {}, ...body)));
const line = (one, note, ...tools) => el('div.list-row.place', {}, el('button.quiet.grow.go', { onclick: (event) => (event.ctrlKey ? tabs.open(one.url, { behind: true, title: one.title, icon: one.icon }) : tabs.go(one.url)), onauxclick(event) { if (event.button === 1) tabs.open(one.url, { behind: true, title: one.title }); }, title: one.url },
  one.icon ? el('img', { src: one.icon, alt: '' }) : icon('site'), el('span.text', {}, one.title || short(one.url).join('')), el('span.dim', {}, hostOf(one.url))), el('span.dim.when', {}, note), ...tools);

const day = (at) => { const date = new Date(at), now = new Date(), days = Math.round((new Date(now.toDateString()) - new Date(date.toDateString())) / 864e5); return days === 0 ? tx('Bugün') : days === 1 ? tx('Dün') : date.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }); };
function past() {
  let wanted = '', shown = 200;
  const list = el('div.own-list');
  const search = el('input', { type: 'search', placeholder: tx('Geçmişte ara'), ariaLabel: tx('Geçmişte ara'), oninput() { wanted = this.value.toLocaleLowerCase('tr'); shown = 200; draw(); } });
  function draw() {
    const all = books.history.filter((one) => !wanted || `${one.title} ${one.url}`.toLocaleLowerCase('tr').includes(wanted));
    let last = '';
    list.replaceChildren(...all.slice(0, shown).flatMap((one) => { const now = day(one.at), head = now !== last && el('h2', {}, now); last = now; return [head, line(one, new Date(one.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }), iconButton('close', tx('Geçmişten sil'), () => { forget((other) => other === one); draw(); }))].filter(Boolean); }));
    if (!all.length) list.replaceChildren(el('p.dim', {}, wanted ? tx('Bulunamadı.') : tx('Geçmiş boş.')));
    if (all.length > shown) list.append(el('button', { onclick: () => { shown += 300; draw(); } }, tx('Daha fazla')));
  }
  draw();
  box.replaceChildren(page(tx('Geçmiş'), [el('div.search', {}, icon('search'), search), el('button', { onclick: () => tabs.go('bounce:ayarlar') }, tx('Verileri temizle'))], list));
  search.focus();
}
function arrivals() {
  const draw = () => box.replaceChildren(page(tx('İndirilenler'), [files.downloads.list.length > 0 && el('button', { onclick: files.clear }, tx('Listeyi temizle'))],
    ...files.downloads.list.map((one) => el('div.list-row.place', {}, el('button.quiet.grow.go', { disabled: one.state !== 'done', onclick: () => files.openFile(one), title: one.path }, icon(files.isSong(one) ? 'library' : 'file'), el('span.text', {}, files.fileName(one)), el('span.dim', {}, files.stateOf(one))),
      one.state === 'going' && el('progress', { max: 1, ...(one.total > 0 && { value: one.got / one.total }) }), one.state === 'going' && iconButton('close', tx('Durdur'), () => files.act(one, 'stop')),
      one.state === 'done' && files.isSong(one) && !one.kept && el('button', { onclick: () => files.keepSong(one) }, tx('Kütüphaneye al')), one.state === 'done' && iconButton('folder', tx('Klasörde göster'), () => files.showFile(one)), one.state !== 'going' && iconButton('close', tx('Listeden çıkar'), () => files.drop(one)))),
    !files.downloads.list.length && el('p.dim', {}, tx('Bir siteden indirdiğin dosyalar burada görünür. Şarkıları tek tıkla kütüphanene alabilirsin.'))));
  draw();
  files.onchange.add(draw);
  return () => files.onchange.delete(draw);
}
function shelf() {
  const draw = () => box.replaceChildren(page(tx('Favoriler'), [el('button', { onclick: takeBooks }, tx('Başka tarayıcıdan al')), el('button.main', { onclick: () => edit() }, tx('Ekle'))],
    ...books.favourites.map((one, i) => line(one, '', i > 0 && iconButton('up', tx('Yukarı al'), () => moveFavourite(one, i - 1)), iconButton('edit', tx('Düzenle'), () => edit(one)), iconButton('close', tx('Kaldır'), () => dropFavourite(one.url)))),
    !books.favourites.length && el('p.dim', {}, tx('Bir sitedeyken yıldıza basınca buraya eklenir.'))));
  draw();
  bookish.add(draw);
  return () => bookish.delete(draw);
}
async function takeBooks() {
  const got = await bringBooks();
  if (got) toast(got.fresh ? tx`${got.fresh} favori geldi` : got.found ? tx('Hepsi zaten favorilerinde') : tx('Bu bilgisayarda başka tarayıcının favorisini bulamadım'));
}
/** Siteler başka tarayıcıdayken karşılama stüdyoya çıkar. */
const welcome = () => { const { id } = tabs.current(); showWelcome(box, () => { if (!away()) return tabs.go(tabs.BLANK); tabs.select(tabs.STUDIO); tabs.close(id); }); };

// --- Ayarlar ---
/** Bounce'un kendiliğinden yaptığı bağlantılar. Yeni bir tane eklenirse burası da güncellenir. */
const LEAVES = [
  tx('Bounce’un sunucusu yok. Kullanımın, geçmişin, şarkıların ve hataların kimseye gönderilmez.'),
  tx('Yazarken arama önerileri açıksa yazdıkların seçtiğin arama motoruna gider.'),
  tx('Favorilerin simgesi, o sitenin kendisinden bir kez alınır.'),
  tx('Güncelleme bağladıysan yeni sürüm GitHub’a sorulur. Tek tıkla eklediğin uzantıların yenisi de günde bir kez oraya sorulur.'),
  tx('Söz modelleri, klipler ve şarkı yükleme yalnızca sen düğmeye basınca çalışır.'),
  tx('Gittiğin adresler kontrol için Microsoft’a gitmez. Bu yüzden “bu site sahte olabilir” uyarısı da çıkmaz, adrese kendin bak.'),
  tx('Sayfaları Windows’un içindeki motor (WebView2) açar. Onun güncellemesini ve Windows’un tanılama verisini Bounce yönetemez: Windows Ayarları > Gizlilik ve güvenlik > Tanılama ve geri bildirim.'),
];
function settings() {
  const check = (key, usual, title, text) => el('label.list-row', {}, el('div.grow', {}, el('div', {}, title), text && el('div.dim', {}, text)), el('input', { type: 'checkbox', checked: setting(key, usual), onchange() { set({ [key]: this.checked }); } }));
  const action = (title, text, name, run) => el('div.list-row', {}, el('div.grow', {}, el('div', {}, title), el('div.dim', {}, text)), el('button', { onclick: run }, name));
  const wipe = (what, said) => async () => { if (what === 'history') forget(); await attempt(() => call('browser_forget', { what })); toast(said); };
  const shield = el('div'), vault = el('div');
  const strict = el('div'), openTo = el('div');
  const drawPrivacy = async () => {
    const now = await call('privacy_get').catch(() => null);
    if (!now) return;
    shield.replaceChildren(el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Reklam ve izleyici engelleyici')), el('div.dim', {}, now.blocker === 'yok' ? tx('Reklamlar ve izleyiciler serbest.') : tx('Bilinen reklam ve takip adreslerine gidilmez, bağlantılardaki takip ekleri silinir.'))), choice(now.blocker, [['kalkan', tx('Bounce Kalkan')], ['ublock', 'uBlock Origin'], ['yok', tx('Hiçbiri')]], async (who) => { if (who === 'ublock') toast(tx('uBlock Origin iniyor')); if (await attempt(() => call('blocker_set', { who }).then(() => true))) toast(tx('Açık sekmeleri yenileyince geçerli olur')); readShield(); drawPrivacy(); }, { ariaLabel: tx('Engelleyici') })));
    vault.replaceChildren(el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Şifreleri kim saklasın')), el('div.dim', {}, { bounce: tx('Giriş yaparken Bounce sorar, Windows hesabınla kilitli olarak bu bilgisayarda durur.'), bitwarden: tx('Çubuktaki Bitwarden düğmesinden kendi hesabınla girersin. Bounce şifre sormaz.'), yok: tx('Hiç sorulmaz, hiç saklanmaz.') }[now.passwords])), choice(now.passwords, [['bounce', 'Bounce'], ['bitwarden', 'Bitwarden'], ['yok', tx('Hiçbiri')]], async (who) => { await vaultTo(who); drawPrivacy(); }, { ariaLabel: tx('Şifreler') })));
    strict.replaceChildren(el('label.list-row', {}, el('div.grow', {}, el('div', {}, tx('Sıkı izleme koruması')), el('div.dim', {}, tx('Bilinen takipçiler bütünüyle durur. Bazı girişler ve gömülü oynatıcılar bozulabilir.'))), el('input', { type: 'checkbox', checked: now.strict, onchange() { attempt(() => call('privacy_strict', { on: this.checked })); } })));
    openTo.replaceChildren(...now.free.map((host) => el('div.list-row', {}, el('span.grow', {}, host, el('span.dim', {}, tx(' engelleme kapalı'))), iconButton('close', tx`${host}: engellemeyi yeniden aç`, async () => { await attempt(() => call('shield_site', { host, on: true })); readShield(); drawPrivacy(); }))));
  };
  drawPrivacy();
  box.replaceChildren(page(tx('Tarayıcı ayarları'), [],
    outside.list.length > 0 && action(tx('Siteleri kim açsın'), tx('Kendi derlediğimiz tarayıcı bu bilgisayarda kurulu. Seçim ve taşınma stüdyonun ayarlarında.'), tx('Aç'), () => jobs.studio('gorunum', 'tarayici')),
    el('h2', {}, tx('Arama')),
    el('div.list-row', {}, el('span.grow', {}, tx('Arama motoru')), el('select', { ariaLabel: tx('Arama motoru'), onchange() { set({ engine: this.value }); } }, Object.entries(ENGINES).map(([id, [name]]) => el('option', { value: id, selected: id === setting('engine', 'google') }, name)))),
    check('suggest', true, tx('Yazarken arama önerileri'), tx('Yazdıkların öneri için arama motoruna gider. Gizli sekmede hiç gitmez.')),
    el('p.dim', {}, tx`Kısa yollar: ${Object.entries(KEYS).map(([key, [name]]) => `${key} ${name}`).join(', ')}. Örneğin “yt travis type beat”.`),
    el('h2', {}, tx('Açılış')),
    check('restore', true, tx('Kaldığım sekmelerle aç'), tx('Sayfalar ancak sekmesine tıklayınca yüklenir.')),
    action(tx('Varsayılan tarayıcı'), tx('Başka programlarda tıkladığın bağlantılar Bounce’ta açılır. Windows son onayı kendi ayarlarında ister.'), tx('Windows ayarını aç'), () => attempt(() => call('browser_default'))),
    el('h2', {}, tx('Gizlilik')), shield, openTo, strict, vault,
    check('amnesia', false, tx('Her açılışta temiz başla'), tx('Bounce açılırken geçmiş, çerezler ve önbellek silinir; yalnızca sabitlediğin sekmeler kalır. Sitelere her seferinde yeniden giriş yaparsın.')),
    action(tx('Geçmiş'), tx`${books.history.length.toLocaleString(locale)} sayfa, yalnızca bu bilgisayarda`, tx('Sil'), wipe('history', tx('Geçmiş silindi'))),
    action(tx('Çerezler'), tx('Bütün sitelerden çıkış yaparsın'), tx('Sil'), async () => { if (await sure(tx('Bütün sitelerdeki girişlerin silinecek. Yeniden giriş yapman gerekir.'))) wipe('cookies', tx('Çerezler silindi'))(); }),
    action(tx('Önbellek'), tx('Sayfaların saklanan resimleri ve dosyaları'), tx('Sil'), wipe('cache', tx('Önbellek silindi'))),
    el('details.leaves', {}, el('summary', {}, tx('Bilgisayarından neler çıkar?')), el('ul', {}, ...LEAVES.map((one) => el('li', {}, one)))),
    el('h2', {}, tx('Favoriler')),
    action(tx('Başka tarayıcıdan al'), tx('Chrome, Edge, Brave, Opera, Vivaldi ve Yandex’teki favoriler'), tx('Al'), takeBooks),
    el('h2', {}, tx('Uzantılar')),
    action(tx('Uzantılar'), tx('Bitwarden, uBlock, Dark Reader, SponsorBlock ve klasörden kendi eklediğin'), tx('Aç'), () => tabs.open('bounce:uzantilar')),
    el('h2', {}, tx('Görünüm ve gerisi')),
    action(tx('Tarayıcının biçimi'), tx('Sekmeler, çubuk, yeni sekme, arama, uygulama simgesi, skin dosyası'), tx('Özelleştir'), tailor),
    action(tx('Renk, yazı, arka plan, kısayollar'), tx('Tarayıcı ve stüdyo aynı görünümü kullanır'), tx('Aç'), () => jobs.studio('gorunum')),
    action(tx('Karşılama ekranı'), tx('İlk açılıştaki soruların hepsi'), tx('Yeniden göster'), () => tabs.open(tabs.WELCOME))));
}
// --- Uzantılar ---
function plugins() {
  const mine = el('div'), shop = el('div'), going = new Map();
  const step = (id) => going.has(id) && el('progress', { max: 100, value: going.get(id) });
  async function draw() {
    const [all, list] = await Promise.all([attempt(() => call('extensions_list')), call('shop_list').catch(() => [])]);
    const here = (all ?? []).filter((one) => one.id !== 'kalkan'), change = async (id, on) => { await attempt(() => call('extension_set', { id, on })); toast(tx('Açık sekmeleri yenileyince geçerli olur')); await readShield(); draw(); };
    mine.replaceChildren(...here.map((one) => el('div.list-row.shop-row', {}, one.icon && el('img', { src: one.icon, alt: '', width: 22, height: 22 }), el('label.row.grow', {}, el('div.grow', {}, el('div', {}, `${one.name} `, el('span.dim', {}, one.version)), el('div.dim', {}, one.id === 'scam' ? tx('SoundCloud’da kullanıcı adının menüsünden hesap değiştirir.') : heard(one.about))), el('input', { type: 'checkbox', checked: one.on, ariaLabel: one.name, onchange() { change(one.id, this.checked); } })),
      one.on && one.options && iconButton('settings', tx`${one.name} ayarları`, () => showPlug(one, null, true)), iconButton('trash', tx`${one.name} uzantısını kaldır`, () => change(one.id, null)))));
    shop.replaceChildren(...list.filter((one) => !one.here || going.has(one.id)).map((one) => el('div.list-row.shop-row', {}, el('div.grow', {}, el('div', {}, one.title), el('div.dim', {}, heard(one.about)), el('div.dim', {}, `github.com/${one.repo}, ${one.license}`)), step(one.id) || el('button', { onclick: () => get(one) }, tx('Ekle')))));
  }
  async function get(one) {
    going.set(one.id, 0);
    draw();
    const fine = await attempt(() => call('shop_get', { id: one.id }).then(() => true));
    going.delete(one.id);
    if (fine) toast(tx`${one.title} eklendi. Açık sekmeleri yenileyince geçerli olur.`);
    await draw();
    // Motor uzantıyı birkaç saniyede yerleştirir; çubuktaki düğmesi o zaman gelir.
    setTimeout(readShield, 2500);
  }
  shopStep = ([id, percent]) => { if (going.has(id)) { going.set(id, percent); const bar = shop.querySelector('progress'); if (bar) bar.value = percent; } };
  draw();
  box.replaceChildren(page(tx('Uzantılar'), [el('button', { onclick: async () => { const added = await attempt(() => call('extension_add')); if (added) { toast(tx`${added.name} eklendi`); draw(); readShield(); } } }, tx('Klasörden ekle'))],
    mine, el('h2', {}, tx('Tek tıkla ekle')), el('p.dim', {}, tx('Hepsi açık kaynak. Kendi geliştiricisinin GitHub sayfasından iner, inen dosya GitHub’ın bildirdiği özetle karşılaştırılır, yenisi çıkınca kendiliğinden güncellenir.')), shop,
    el('p.dim', {}, tx('Uzantılar gittiğin sayfaları görebilir, yalnızca güvendiğini ekle. Gizli sekmede uzantı çalışmaz.'))));
}
let shopStep = () => {};
listen('shop-step', (news) => shopStep(news));

const sure = (text) => new Promise((resolve) => {
  const dialog = el('dialog.small-dialog', { onclose() { resolve(dialog.returnValue === 'evet'); dialog.remove(); } }, el('p', {}, text), el('div.row', {}, el('span.grow'), el('button', { onclick: () => dialog.close('') }, tx('Vazgeç')), el('button.main', { onclick: () => dialog.close('evet') }, tx('Sil'))));
  document.body.append(dialog);
  dialog.showModal();
});

const PAGES = { uzantilar: plugins, yeni: blank, gecmis: past, indirilenler: arrivals, favoriler: shelf, ayarlar: settings, hosgeldin: welcome };
/** Öndeki sekme Bounce'un kendi sayfasıysa onu çizer. */
export function draw() {
  const tab = tabs.current(), own = tab && !tabs.isWeb(tab), key = own ? `${tab.id} ${tab.url}` : '';
  box.hidden = !own;
  if (key === drawn) return;
  drawn = key;
  leave();
  leave = () => {};
  box.replaceChildren();
  if (own) leave = PAGES[tab.url.slice(7)]?.() ?? (() => {});
}
export function start(given) {
  jobs = given;
  tabs.onchange.add((what) => { if (what !== 'tab') draw(); });
  draw();
}
