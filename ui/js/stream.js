/** SoundCloud'un Bounce arayüzü: akış, beğeniler, listeler, arama, kendi şarkıların ve sayıları. */
import { tx } from './words.js';
import { open as openTab } from './browser/tabs.js';
import { call } from './backend.js';
import { songTile } from './covers.js';
import { ago, attempt, count, dialog, drawOverview, el, icon, iconButton, menu, segments, time, toast } from './dom.js';
import * as library from './library.js';
import * as player from './player.js';
import { get, more, person, playlist, send, song, songsOf, waveOf } from './stream/api.js';

const TABS = { akis: tx('Akış'), begeni: tx('Beğeniler'), liste: tx('Listeler'), son: tx('Son dinlenen'), benim: tx('Şarkılarım'), ara: tx('Ara') };
const FACES = { dalga: [tx('Dalga'), 'editor'], satir: [tx('Satır'), 'list'], kart: [tx('Kart'), 'grid'] };
const PLAIN = { order: Object.keys(TABS), hidden: ['son'], face: 'dalga', sizes: 'orta', show: { sayi: true, tarih: true, tur: false }, days: {} };
let me = null, look = null, tab = null, asked = '', kind = 'sarki', timer;

function save() {
  clearTimeout(timer);
  timer = setTimeout(() => attempt(() => call('data_save', { name: 'stream', value: look })), 300);
}
async function restore() {
  if (look) return;
  const kept = await call('data_load', { name: 'stream' });
  look = { ...PLAIN, ...kept, show: { ...PLAIN.show, ...kept?.show } };
  look.order = [...look.order.filter((id) => TABS[id]), ...Object.keys(TABS).filter((id) => !look.order.includes(id))];
}

/** Bugünün sayıları saklanır; yarın "dünden beri" farkı buradan çıkar. */
function remember(songs) {
  const day = new Date().toLocaleDateString('sv-SE');
  look.days[day] = { ...look.days[day], ...Object.fromEntries(songs.map((one) => [one.urn, [one.plays ?? 0, one.likes ?? 0]])) };
  for (const old of Object.keys(look.days).sort().slice(0, -40)) delete look.days[old];
  save();
}
function growth(urn, now) {
  const today = new Date().toLocaleDateString('sv-SE');
  const before = Object.keys(look.days).filter((day) => day < today && look.days[day][urn]).sort();
  if (!before.length) return null;
  const week = before.find((day) => (new Date(today) - new Date(day)) / 864e5 <= 7) ?? before.at(-1);
  return { by: (now ?? 0) - look.days[week][urn][0], days: Math.round((new Date(today) - new Date(week)) / 864e5) };
}

/** `joined`: hesap ilk kez bağlanınca çağrılır. */
export function show(view, navigate, visit, joined = () => {}) {
  let closed = false, request = 0, trail = [];
  const page = el('section.page.stream');
  view.replaceChildren(page);

  // --- Bağlanma ---
  function drawDoor() {
    const id = el('input', { placeholder: 'Client ID', ariaLabel: 'Client ID', autocomplete: 'off', spellcheck: false }), secret = el('input', { type: 'password', placeholder: 'Client Secret', ariaLabel: 'Client Secret', autocomplete: 'off' });
    const note = el('p.dim', { role: 'status' });
    const connect = async (event) => {
      event.preventDefault();
      const button = event.submitter;
      button.disabled = true;
      note.replaceChildren(tx('Tarayıcıda SoundCloud açıldı, izin verip buraya dön. '), el('button.link', { type: 'button', onclick: () => call('login_cancel') }, tx('Vazgeç')));
      const found = await attempt(() => call('sc_connect', { client: id.value, secret: secret.value }));
      button.disabled = false;
      note.replaceChildren();
      if (!found || closed) return;
      me = found;
      toast(tx`${me.name} bağlandı`);
      joined();
      draw();
    };
    page.replaceChildren(el('div.scroll', {}, el('div.settings.door', {},
      el('h1', {}, tx('SoundCloud, senin arayüzünle')),
      el('p.dim', {}, tx('Akışın, beğenilerin, listelerin ve kendi şarkıların Bounce’un içinde; düzenini ve renklerini sen seçersin, kütüphanenden tek tıkla yüklersin. SoundCloud bu anahtarı yalnızca Artist Pro hesaplara veriyor.')),
      el('div.two', {},
        el('form.fields', { onsubmit: connect }, el('h2', {}, tx('Artist Pro’n varsa')),
          el('ol', {},
            el('li', {}, tx('SoundCloud’da uygulama kaydı aç. '), el('button.link', { type: 'button', onclick: () => attempt(() => call('link_open', { name: 'soundcloud-apps' })) }, tx('Sayfayı aç'))),
            el('li', {}, tx('Ad olarak “Bounce” yaz, dönüş adresine (redirect URI) şunu yapıştır: '), el('code', {}, me.back), ' ', el('button.link', { type: 'button', onclick: async () => { await navigator.clipboard.writeText(me.back); toast(tx('Adres kopyalandı')); } }, tx('Kopyala'))),
            el('li', {}, tx('Sayfada çıkan Client ID ve Client Secret’ı buraya yapıştır.'))),
          id, secret, el('div', {}, el('button.main', {}, tx('Hesabımı bağla'))), note,
          el('p.dim', {}, tx('Şifreni Bounce’a yazmazsın, giriş tarayıcıda olur. Anahtar yalnızca bu bilgisayarda, Windows’un kilidiyle şifrelenerek durur.'))),
        el('div.fields', {}, el('h2', {}, tx('Yoksa')), el('p.dim', {}, tx('SoundCloud sitesini Bounce’un içinde aç. Rengini, yazısını ve arka planını Skin’den değiştirir, scam ile hesapların arasında geçersin.')),
          el('div', {}, el('button', { onclick: () => visit('SoundCloud', 'https://soundcloud.com/discover') }, tx('SoundCloud sitesini aç'))))))));
  }

  // --- İskelet ---
  const head = el('div.head'), body = el('div.scroll.stream-body'), side = el('aside.stream-side', { hidden: true });
  const tabsShown = () => look.order.filter((id) => !look.hidden.includes(id));
  function draw() {
    if (closed) return;
    if (!me?.connected) return drawDoor();
    tab = tabsShown().includes(tab) || tab === 'ara' ? tab : tabsShown()[0];
    page.replaceChildren(head, el('div.stream-grid', {}, body, side));
    drawHead();
    open();
  }
  function drawHead() {
    const box = el('input', { type: 'search', value: asked, placeholder: tx('SoundCloud’da ara'), ariaLabel: tx('SoundCloud’da ara'), onkeydown(event) { if (event.key === 'Enter' && this.value.trim()) { asked = this.value.trim(); tab = 'ara'; trail = []; drawHead(); open(); } } });
    head.replaceChildren(
      el('button.quiet.account', { title: tx`${me.name} hesabı`, onclick: (event) => menu(event.currentTarget, [[tx('Profilini tarayıcıda aç'), () => openTab(me.page)], [tx('SoundCloud sitesini aç'), () => visit('SoundCloud', 'https://soundcloud.com/discover')], null, [tx('Hesabın bağlantısını kes'), disconnect]]) }, me.picture && el('img', { src: me.picture, alt: '' }), me.name),
      el('div.row.page-tabs', {}, tabsShown().filter((id) => id !== 'ara' || asked).map((id) => el('button.quiet', { 'aria-current': tab === id ? 'page' : null, onclick: () => { tab = id; trail = []; drawHead(); open(); } }, TABS[id]))),
      el('span.grow'), el('label.search', {}, icon('search'), box),
      segments(look.face, Object.entries(FACES).map(([id, [name, picture]]) => { const one = icon(picture); one.ariaLabel = name; return [id, one]; }), (face) => { look.face = face; save(); open(); }, tx('Görünüş')),
      el('button', { onclick: drawArrange }, tx('Düzen')), el('button.main', { onclick: pickUpload }, tx('Yükle')));
  }
  async function disconnect() {
    await attempt(() => call('sc_disconnect'));
    if (player.chosen()?.stream) player.dismiss();
    me = await attempt(() => call('sc_me')) ?? { connected: false, back: '' };
    draw();
  }
  function pickUpload() {
    const songs = library.all();
    dialog('pick', (close) => [el('h2', {}, tx('Hangi şarkıyı yükleyelim?')), el('div.scroll', {}, songs.length ? songs.map((track) => el('div.idea-row', {}, songTile(track, () => player.play(track)), el('button.quiet', { onclick: async () => { close(); (await import('./stream/upload.js')).openUpload(track, navigate, () => { tab = 'benim'; draw(); }); } }, el('span', {}, track.name), el('span.dim', {}, time(track.analysis?.seconds))))) : el('p.dim', {}, tx('Kütüphanende şarkı yok. Önce export klasörünü ekle.'))), el('div.row', {}, el('span.grow'), el('button', { onclick: () => close() }, tx('Vazgeç')))]);
  }
  /** Sayfanın düzeni: sekmeler, görünen bilgiler, boyut. */
  function drawArrange() {
    dialog('pick.small', (close) => {
      const box = el('div.fields');
      const change = (values) => { Object.assign(look, values); save(); fill(); drawHead(); open(); };
      const fill = () => box.replaceChildren(el('h2', {}, tx('Sekmeler')),
        ...look.order.filter((id) => id !== 'ara').map((id, i, all) => el('div.row', {}, el('label.row.grow', {}, el('input', { type: 'checkbox', checked: !look.hidden.includes(id), disabled: !look.hidden.includes(id) && tabsShown().filter((one) => one !== 'ara').length < 2, onchange() { change({ hidden: this.checked ? look.hidden.filter((one) => one !== id) : [...look.hidden, id] }); } }), TABS[id]),
          i > 0 && iconButton('up', tx`${TABS[id]} sekmesini öne al`, () => { const order = [...all]; [order[i - 1], order[i]] = [order[i], order[i - 1]]; change({ order: [...order, 'ara'] }); }))),
        el('h2', {}, tx('Boyut')), segments(look.sizes, [['kucuk', tx('Sık')], ['orta', tx('Orta')], ['buyuk', tx('Geniş')]], (sizes) => change({ sizes }), tx('Boyut')),
        el('h2', {}, tx('Şarkının yanında')), ...[['sayi', tx('Dinlenme ve beğeni')], ['tarih', tx('Ne zaman yüklendiği')], ['tur', tx('Tür')]].map(([id, name]) => el('label.row', {}, el('input', { type: 'checkbox', checked: look.show[id], onchange() { change({ show: { ...look.show, [id]: this.checked } }); } }), name)),
        el('p.dim', {}, tx('Renkler ve yazı Ayarlar > Görünüm’den gelir.')));
      fill();
      return [el('div.scroll', {}, box), el('div.row', {}, el('span.grow'), el('button.main', { onclick: () => close() }, tx('Tamam')))];
    });
  }

  // --- İçerik ---
  let shownSongs = [];
  /** Bir sayfa içeriği: başlık, yükleyici, devamı. Geri düğmesi önceki içeriğe döner. */
  function open(next) {
    if (next) trail.push(next);
    const here = trail.at(-1), mine = ++request;
    const back = here && el('button.quiet', { onclick: () => { trail.pop(); open(); } }, icon('left'), tx('Geri'));
    const list = el('div'), foot = el('div.more');
    body.replaceChildren(...[back && el('div', {}, back), list, foot].filter(Boolean));
    body.scrollTop = 0;
    shownSongs = [];
    const alive = () => !closed && mine === request;
    foot.append(el('p.dim', {}, tx('Yükleniyor…')));
    (here ?? { akis: feed('/me/feed/tracks', { limit: 40 }), begeni: feed('/me/likes/tracks'), son: feed('/me/recently-played/tracks', {}), liste: lists, benim: own, ara: find }[tab])({ list, foot, alive });
  }
  const fail = (foot, again) => (error) => { console.error(error); foot.replaceChildren(el('p.warn', {}, typeof error === 'string' ? error : tx('SoundCloud cevap vermedi')), el('button', { onclick: again }, tx('Tekrar dene'))); };
  /** Şarkı listesi; sona yaklaşınca devamı gelir. */
  function pour({ list, foot, alive }, first, { empty = tx('Burada henüz şarkı yok.'), after = () => {}, extra } = {}) {
    const place = el(`div.songs.${look.face}.${look.sizes}`);
    list.append(place);
    const take = async (load) => {
      try {
        const answer = await load();
        if (!alive()) return;
        const { songs, next } = songsOf(answer);
        shownSongs.push(...songs);
        place.append(...songs.map((one) => songBox(one, extra)));
        after(songs);
        mark();
        foot.replaceChildren(...(shownSongs.length ? [] : [el('p.dim', {}, empty)]));
        if (!next) return;
        const watcher = new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) return; watcher.disconnect(); take(() => more(next)); }, { root: body, rootMargin: '600px' });
        foot.append(el('p.dim', {}, tx('Devamı geliyor…')));
        watcher.observe(foot);
      } catch (error) { if (alive()) fail(foot, () => { foot.replaceChildren(el('p.dim', {}, tx('Yükleniyor…'))); take(load); })(error); }
    };
    take(first);
  }
  /** Her adresin kabul ettiği ayarlar SoundCloud'un resmî listesindekilerdir. */
  const PAGED = { limit: 40, linked_partitioning: true };
  const feed = (path, query = PAGED) => (place) => pour(place, () => get(path, query));

  const watched = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watched.unobserve(target);
      waveOf(target.song).then(() => paintWave(target));
    }
  }, { rootMargin: '300px' });
  const paintWave = (canvas) => { if (canvas.isConnected) { const on = player.chosen()?.urn === canvas.song.urn, { seconds, overview, key } = canvas.song.analysis; drawOverview(canvas, overview, on && seconds ? player.at() / seconds : 0, key); } };

  const play = (item) => player.play(item, shownSongs.includes(item) ? shownSongs.filter((one) => one.access !== 'blocked') : [item]);
  function facts(item) {
    const { sayi, tarih, tur } = look.show;
    return el('div.facts-line.dim', {}, [sayi && item.plays != null && el('span', { title: tx('Dinlenme') }, icon('play'), count(item.plays)), sayi && item.likes != null && el('span', { title: tx('Beğeni') }, icon('heart'), count(item.likes)), tur && item.genre && el('span', {}, item.genre), tarih && (item.when ?? item.at) && el('span', {}, ago((item.when ?? item.at).replace(/\//g, '-').replace(' +0000', 'Z').replace(' ', 'T'))), item.sharing === 'private' && el('span', {}, tx('Gizli'))]);
  }
  function songBox(item, extra) {
    const heart = el('button.icon.heart', { ariaPressed: item.liked, ariaLabel: tx`${item.name} beğen`, onclick: () => like(item, heart) }, icon('heart'));
    const wave = el('canvas', { onclick(event) { if (player.chosen()?.urn === item.urn) player.seek((event.offsetX / this.clientWidth) * item.analysis.seconds); else play(item); } });
    wave.song = item;
    if (look.face !== 'kart') watched.observe(wave);
    const tile = songTile(look.face === 'kart' || look.sizes === 'buyuk' ? { ...item, art: item.big } : item, () => play(item));
    const box = el('article.song', { oncontextmenu(event) { event.preventDefault(); menu(event, choices(item, heart)); } }, tile,
      el('div.song-names', {}, el('button.quiet.song-name', { title: item.name, onclick: () => detail(item) }, item.name), el('button.quiet.song-artist', { onclick: () => item.user && open(profile(item.user.urn)) }, item.artist, item.repost && el('span.dim', {}, tx(' (yeniden paylaşım)'))), extra?.(item)),
      look.face !== 'kart' && wave, facts(item), el('span.num.dim', {}, time(item.analysis.seconds)),
      el('div.song-tools', {}, heart, iconButton('more', tx('Diğer işlemler'), (event) => menu(event.currentTarget, choices(item, heart)))));
    box.classList.toggle('blocked', item.access === 'blocked');
    Object.assign(box, { song: item, tile, wave });
    return box;
  }
  const choices = (item, heart) => [
    [item.liked ? tx('Beğenmekten vazgeç') : tx('Beğen'), () => like(item, heart)],
    [tx('Yeniden paylaş'), () => attempt(async () => { await send('POST', `/reposts/tracks/${item.urn}`); toast(tx('Yeniden paylaşıldı'), { action: tx('Geri al'), run: () => attempt(() => send('DELETE', `/reposts/tracks/${item.urn}`)) }); })],
    [tx('Listeye ekle…'), () => addTo(item)], [tx('Yorumlar ve ayrıntı'), () => detail(item)], [tx('Benzer şarkılar'), () => open(feedNamed(tx`${item.name} şarkısına benzeyenler`, `/tracks/${item.urn}/related`))], null,
    [tx('Bağlantıyı kopyala'), async () => { await navigator.clipboard.writeText(item.link); toast(tx('Bağlantı kopyalandı')); }], [tx('SoundCloud’da aç'), () => openTab(item.link)],
  ];
  async function like(item, heart) {
    const wish = !item.liked;
    if (await attempt(async () => { await send(wish ? 'POST' : 'DELETE', `/likes/tracks/${item.urn}`); return true; }) !== true) return;
    item.liked = wish;
    if (heart) heart.ariaPressed = String(wish);
  }
  async function addTo(item) {
    const lists = songsafe(await attempt(() => get('/me/playlists', { show_tracks: false, limit: 50, linked_partitioning: true })));
    if (!lists) return;
    const name = el('input', { placeholder: tx('Yeni listenin adı'), ariaLabel: tx('Yeni listenin adı'), maxLength: 100 });
    dialog('pick.small', (close) => [el('h2', {}, tx`${item.name} hangi listeye?`),
      el('div.scroll', {}, lists.map((one) => el('button.quiet.wide-button', { onclick: async () => {
        close();
        await attempt(async () => {
          // SoundCloud listeyi bütün hâlinde ister: önce içindekiler okunur, sonra eklenmiş hâli yazılır.
          const inside = [];
          for (let answer = await get(`/playlists/${one.urn}/tracks`, { access: 'playable,preview,blocked', linked_partitioning: true }); ; answer = await more(answer.next_href)) { inside.push(...(Array.isArray(answer) ? answer : answer.collection)); if (!answer.next_href) break; }
          if (inside.some((track) => track.urn === item.urn)) return toast(tx('Bu şarkı o listede zaten var'));
          await send('PUT', `/playlists/${one.urn}`, { playlist: { tracks: [...inside, item].map(({ urn }) => ({ urn })) } });
          toast(tx`${one.title} listesine eklendi`);
        });
      } }, one.title, el('span.dim', {}, tx` ${one.track_count ?? 0} şarkı`)))),
      el('form.row', { onsubmit(event) { event.preventDefault(); if (!name.value.trim()) return; close(); attempt(async () => { await send('POST', '/playlists', { playlist: { title: name.value.trim(), sharing: 'private', tracks: [{ urn: item.urn }] } }); toast(tx`${name.value.trim()} listesi açıldı`); }); } }, name, el('button.main', {}, tx('Yeni liste')))]);
  }
  const songsafe = (answer) => (answer ? (Array.isArray(answer) ? answer : answer.collection ?? []) : null);
  const feedNamed = (title, path, query) => (place) => { place.list.append(el('h1', {}, title)); feed(path, query)(place); };

  // Listeler
  async function lists({ list, foot, alive }) {
    try {
      const [mine, liked] = await Promise.all([get('/me/playlists', { show_tracks: false, limit: 50, linked_partitioning: true }), get('/me/likes/playlists', { limit: 50, linked_partitioning: true })]);
      if (!alive()) return;
      foot.replaceChildren();
      for (const [title, all] of [[tx('Listelerin'), songsafe(mine)], [tx('Beğendiğin listeler'), songsafe(liked)]]) if (all.length) list.append(el('h2', {}, title), el('div.covers', {}, all.map(playlist).map(listCard)));
      if (!list.children.length) foot.append(el('p.dim', {}, tx('Henüz listen yok. Bir şarkının menüsünden “Listeye ekle”ye bas.')));
    } catch (error) { if (alive()) fail(foot, () => open())(error); }
  }
  const listCard = (one) => el('button.cover-card', { onclick: () => open(feedNamed(one.name, `/playlists/${one.urn}/tracks`, { linked_partitioning: true })) }, one.art ? el('img', { src: one.art, alt: '', loading: 'lazy' }) : el('span.blank', {}, icon('list')), el('b', {}, one.name), el('span.dim', {}, [one.by, one.count != null && tx`${one.count} şarkı`].filter(Boolean).join(', ')));

  // Kendi şarkıların
  function own(place) {
    const totals = el('div.stats');
    place.list.append(totals);
    pour(place, () => get('/me/tracks', { limit: 50, linked_partitioning: true }), { empty: tx('Henüz yüklediğin şarkı yok. Sağ üstteki Yükle ile kütüphanenden gönder.'),
      extra: (item) => { const up = growth(item.urn, item.plays); return up?.by > 0 && el('span.good.small', {}, `${up.days < 2 ? tx('dünden beri') : tx`son ${up.days} günde`} +${count(up.by)}`); },
      after(songs) {
        remember(songs);
        const sum = (key) => shownSongs.reduce((all, one) => all + (one[key] ?? 0), 0);
        const up = shownSongs.map((one) => growth(one.urn, one.plays)).filter(Boolean), best = shownSongs.toSorted((a, b) => (b.plays ?? 0) - (a.plays ?? 0))[0];
        const box = (name, value) => el('div.stat', {}, el('span.dim', {}, name), el('b', {}, value));
        totals.replaceChildren(...[box(tx('Dinlenme'), count(sum('plays'))), up.length > 0 && box(tx`Son ${Math.max(...up.map((one) => one.days))} gün`, `+${count(up.reduce((all, one) => all + one.by, 0))}`), box(tx('Beğeni'), count(sum('likes'))), box(tx('Yorum'), count(sum('comments'))), best?.plays > 0 && box(tx('En çok dinlenen'), best.name)].filter(Boolean));
      } });
  }

  // Arama
  function find(place) {
    const again = () => open();
    const from = el('input.short', { value: find.from ?? '', placeholder: tx('en az'), inputMode: 'numeric', ariaLabel: tx('En düşük BPM'), onchange() { find.from = this.value; again(); } }), to = el('input.short', { value: find.to ?? '', placeholder: tx('en çok'), inputMode: 'numeric', ariaLabel: tx('En yüksek BPM'), onchange() { find.to = this.value; again(); } });
    place.list.append(el('div.row.wrap', {}, segments(kind, [['sarki', tx('Şarkılar')], ['kisi', tx('Kişiler')], ['liste', tx('Listeler')]], (id) => { kind = id; again(); }, tx('Ne aransın')), kind === 'sarki' && el('span.dim', {}, 'BPM'), kind === 'sarki' && from, kind === 'sarki' && to));
    if (kind === 'sarki') return pour(place, () => get('/tracks', { q: asked, limit: 40, linked_partitioning: true, ...(Number(find.from) && { 'bpm[from]': Number(find.from) }), ...(Number(find.to) && { 'bpm[to]': Number(find.to) }) }), { empty: tx`“${asked}” için şarkı bulunamadı.` });
    get(kind === 'kisi' ? '/users' : '/playlists', { q: asked, limit: 40, linked_partitioning: true, ...(kind === 'liste' && { show_tracks: false }) }).then((answer) => {
      if (!place.alive()) return;
      const all = songsafe(answer);
      place.foot.replaceChildren(...(all.length ? [] : [el('p.dim', {}, tx`“${asked}” için sonuç yok.`)]));
      place.list.append(el('div.covers', {}, kind === 'kisi' ? all.map(person).map((one) => el('button.cover-card.person', { onclick: () => open(profile(one.urn)) }, el('img', { src: one.art, alt: '', loading: 'lazy' }), el('b', {}, one.name), el('span.dim', {}, tx`${count(one.followers)} takipçi`))) : all.map(playlist).map(listCard)));
    }).catch((error) => { if (place.alive()) fail(place.foot, again)(error); });
  }

  // Kişi sayfası
  const profile = (urn) => async (place) => {
    const box = el('div.profile');
    place.list.append(box);
    pour(place, () => get(`/users/${urn}/tracks`, { limit: 40, linked_partitioning: true }));
    const [user, followed] = await Promise.all([get(`/users/${urn}`).then(person), get(`/me/followings/${urn}`).then(() => true, () => false)]).catch(() => []);
    if (!user || !place.alive()) return;
    const button = el('button', { className: followed ? '' : 'main', async onclick() { const now = button.dataset.on === '1'; if (await attempt(async () => { await send(now ? 'DELETE' : 'PUT', `/me/followings/${urn}`); return true; })) { button.dataset.on = now ? '0' : '1'; button.className = now ? 'main' : ''; button.textContent = now ? tx('Takip et') : tx('Takibi bırak'); } } }, followed ? tx('Takibi bırak') : tx('Takip et'));
    button.dataset.on = followed ? '1' : '0';
    box.append(el('img', { src: user.big, alt: '' }), el('div.grow', {}, el('h1', {}, user.name), el('p.dim', {}, [tx`${count(user.followers)} takipçi`, tx`${count(user.tracks)} şarkı`, user.city].filter(Boolean).join(', ')), user.text && el('p.clamp', {}, user.text)), button, el('button.quiet', { onclick: () => openTab(user.link) }, tx('SoundCloud’da aç')));
  };

  // Şarkı ayrıntısı ve yorumlar
  function detail(item) {
    const talk = el('div.talk', {}, el('p.dim', {}, tx('Yorumlar yükleniyor…'))), wave = el('canvas', { onclick(event) { if (player.chosen()?.urn === item.urn) player.seek((event.offsetX / this.clientWidth) * item.analysis.seconds); else play(item); } });
    wave.song = item;
    const text = el('input.grow', { placeholder: tx('Yorum yaz'), ariaLabel: tx('Yorum yaz'), maxLength: 1000 }), heart = el('button.icon.heart', { ariaPressed: item.liked, ariaLabel: tx('Beğen'), onclick: () => like(item, heart) }, icon('heart'));
    side.hidden = false;
    side.replaceChildren(...[
      el('div.row', {}, el('span.grow'), iconButton('close', tx('Ayrıntıyı kapat'), () => { side.hidden = true; })),
      item.big && el('img.side-art', { src: item.big, alt: '' }), el('h1', {}, item.name), el('button.link', { onclick: () => item.user && open(profile(item.user.urn)) }, item.artist), wave, facts(item),
      el('div.row.wrap', {}, el('button.main', { onclick: () => play(item) }, tx('Çal')), heart, el('button', { onclick: () => addTo(item) }, tx('Listeye ekle')), el('button', { onclick: () => openTab(item.link) }, tx('SoundCloud’da aç'))),
      item.text && el('p.clamp.about', { onclick() { this.classList.toggle('clamp'); } }, item.text),
      el('h2', {}, tx('Yorumlar')),
      el('form.row', { async onsubmit(event) { event.preventDefault(); const said = text.value.trim(); if (!said) return; const at = player.chosen()?.urn === item.urn ? player.at() : 0; const made = await attempt(() => send('POST', `/tracks/${item.urn}/comments`, { comment: { body: said, timestamp: Math.round(at * 1000) } })); if (made) { text.value = ''; talk.prepend(line({ ...made, body: said, timestamp: at * 1000, user: made.user ?? { username: me.name, avatar_url: me.picture } })); } } }, text, el('button', {}, tx('Gönder'))),
      talk].filter(Boolean));
    waveOf(item).then(() => paintWave(wave));
    const line = (one) => el('div.said', {}, one.user?.avatar_url ? el('img', { src: one.user.avatar_url, alt: '' }) : el('span'), el('div', {}, el('span.dim', {}, one.user?.username ?? tx('Silinmiş hesap'), one.timestamp != null && el('button.link', { onclick: async () => { if (player.chosen()?.urn !== item.urn) await play(item); player.seek(one.timestamp / 1000); } }, time(one.timestamp / 1000))), el('div', {}, one.body)));
    get(`/tracks/${item.urn}/comments`, { limit: 50, linked_partitioning: true }).then((answer) => { const all = songsafe(answer); talk.replaceChildren(...(all.length ? all.map(line) : [el('p.dim', {}, tx('Henüz yorum yok.'))])); }).catch((error) => talk.replaceChildren(el('p.dim', {}, typeof error === 'string' ? error : tx('Yorumlar okunamadı'))));
  }

  function mark() {
    const now = player.current(), chosen = player.chosen()?.urn;
    for (const box of body.querySelectorAll('.song')) {
      box.tile.playing(box.song.urn === now);
      const on = box.song.urn === chosen;
      if (box.classList.contains('playing') !== on) { box.classList.toggle('playing', on); paintWave(box.wave); }
    }
  }
  let frame = 0;
  const follow = () => {
    cancelAnimationFrame(frame);
    if (closed) return;
    mark();
    const run = () => {
      const urn = player.current();
      if (!urn || closed) return;
      for (const canvas of page.querySelectorAll('canvas')) if (canvas.song?.urn === urn) paintWave(canvas);
      frame = requestAnimationFrame(run);
    };
    run();
  };
  player.onchange.add(follow);
  attempt(async () => { await restore(); me = await call('sc_me'); }).then(() => { me ??= { connected: false, back: '' }; look ??= { ...PLAIN }; draw(); });
  return () => { closed = true; cancelAnimationFrame(frame); player.onchange.delete(follow); watched.disconnect(); };
}
