/** Pencerenin en üstü: stüdyo düğmesi, sekmeler, çalan şarkı ve pencere düğmeleri. */
import { tx } from '../words.js';
import { call } from '../backend.js';
import { el, icon, iconButton } from '../dom.js';
import * as player from '../player.js';
import { lift } from './plate.js';
import * as pop from './pop.js';
import { away, onchange as moved } from './outside.js';
import { onchange as shaped, shape } from './shape.js';
import * as tabs from './tabs.js';

const strip = document.getElementById('strip'), row = document.getElementById('web-tabs'), studio = document.getElementById('studio'), side = document.getElementById('side-tabs'), mark = studio.firstElementChild;
const upright = () => shape('tabs') === 'yan';
const act = (action) => call('window_act', { action }).catch(() => {});

/** Sekmenin düğmesi bir kez kurulur, sonra yalnızca değişen yeri güncellenir. */
const nodes = new Map();
function make(tab) {
  const face = el('span.face'), title = el('span.title');
  const loud = el('button.icon.loud', { onclick(event) { event.stopPropagation(); call('tab_act', { id: tab.id, action: 'mute' }).catch(() => {}); } });
  const shut = iconButton('close', tx('Sekmeyi kapat'), (event) => { event.stopPropagation(); tabs.close(tab.id); });
  const node = el('div.web-tab', {
    role: 'tab', tabIndex: 0,
    onpointerdown: (event) => grab(event, tab, node),
    onauxclick(event) { if (event.button === 1) { event.preventDefault(); tabs.close(tab.id); } },
    onkeydown(event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); tabs.select(tab.id); } if (event.key === 'Delete') tabs.close(tab.id); },
    oncontextmenu(event) { event.preventDefault(); menuOf(tab, event); },
  }, face, title, loud, shut);
  return { node, face, title, loud, said: {} };
}
function paint(tab, one) {
  const name = tabs.nameOf(tab), web = tabs.isWeb(tab), on = tabs.tabs.active === tab.id;
  const now = { name, on, face: tab.loading ? 'loading' : tab.icon ?? tab.url.startsWith('bounce:'), pinned: Boolean(tab.pinned), secret: Boolean(tab.secret), loud: tab.mute ? 'mute' : tab.sound ? 'sound' : '' };
  const { said, node } = one;
  if (said.name !== name) { one.title.textContent = name; node.title = name; }
  if (said.on !== on) node.ariaSelected = String(on);
  if (said.face !== now.face) one.face.replaceChildren(tab.loading ? el('i.spin') : tab.icon ? el('img', { src: tab.icon, alt: '' }) : icon(web ? 'site' : ({ 'bounce:gecmis': 'clock', 'bounce:indirilenler': 'download', 'bounce:favoriler': 'star', 'bounce:ayarlar': 'settings', 'bounce:uzantilar': 'plug' }[tab.url] ?? 'blank')));
  if (said.face !== now.face) lift(one.face);
  if (said.loud !== now.loud) { one.loud.hidden = !now.loud; if (now.loud) { one.loud.replaceChildren(icon(tab.mute ? 'mute' : 'volume')); one.loud.title = one.loud.ariaLabel = tab.mute ? tx('Sesi aç') : tx('Bu sekmeyi sustur'); } }
  node.classList.toggle('pinned', now.pinned);
  node.classList.toggle('secret', now.secret);
  one.said = now;
}
export function draw(what) {
  const { list, active } = tabs.tabs;
  studio.ariaSelected = String(active === tabs.STUDIO);
  for (const [id, { node }] of nodes) if (!list.some((tab) => tab.id === id)) { node.remove(); nodes.delete(id); }
  row.style.setProperty('--count', list.length);
  list.forEach((tab, i) => {
    let one = nodes.get(tab.id);
    if (!one) nodes.set(tab.id, one = make(tab));
    paint(tab, one);
    if (row.children[i] !== one.node) row.insertBefore(one.node, row.children[i] ?? null);
  });
  if (what !== 'tab') nodes.get(active)?.node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Tıklayınca hemen geçer; basılı tutup yana çekince sekme yer değiştirir. */
function grab(event, tab, node) {
  if (event.button !== 0 || event.target.closest('button')) return;
  tabs.select(tab.id);
  // Solda dik duran listede sürükleme yukarı aşağıdır.
  const [axis, place, size, shift] = upright() ? ['clientY', 'offsetTop', 'offsetHeight', 'translateY'] : ['clientX', 'offsetLeft', 'offsetWidth', 'translateX'];
  const start = event[axis], home = node[place];
  let moving = false;
  const move = (event) => {
    const by = event[axis] - start;
    if (!moving && Math.abs(by) < 6) return;
    if (!moving) { moving = true; node.setPointerCapture(event.pointerId); node.classList.add('held'); }
    const wide = node[size], middle = home + by + wide / 2;
    const others = [...row.children].filter((one) => one !== node);
    tabs.move(tab.id, others.filter((one) => one[place] + one[size] / 2 - (one[place] > node[place] ? wide : 0) < middle - wide / 2).length);
    node.style.transform = `${shift}(${home + by - node[place]}px)`;
  };
  const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); node.classList.remove('held'); node.style.transform = ''; };
  addEventListener('pointermove', move);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
}

function menuOf(tab, event) {
  const web = tabs.isWeb(tab), others = tabs.tabs.list.filter((one) => one !== tab && !one.pinned);
  const list = [
    { icon: 'add', text: tx('Yeni sekme'), hint: 'Ctrl+T', run: () => tabs.open() },
    web && { icon: 'copy', text: tx('Çoğalt'), run: () => tabs.open(tab.url, { near: tab.id, title: tab.title, icon: tab.icon, secret: tab.secret }) },
    { icon: 'pin', text: tab.pinned ? tx('Sabitlemeyi kaldır') : tx('Sabitle'), run: () => tabs.pin(tab.id, !tab.pinned) },
    web && tab.born && { icon: tab.mute ? 'volume' : 'mute', text: tab.mute ? tx('Sesi aç') : tx('Sustur'), run: () => call('tab_act', { id: tab.id, action: 'mute' }).catch(() => {}) },
    null,
    { icon: 'close', text: tx('Kapat'), hint: 'Ctrl+W', run: () => tabs.close(tab.id) },
    others.length > 0 && { icon: 'close', text: tx('Diğerlerini kapat'), run: () => { tabs.select(tab.id); others.forEach((one) => tabs.close(one.id)); } },
    tabs.canReopen() && { icon: 'undo', text: tx('Kapatılanı geri aç'), hint: 'Ctrl+Shift+T', run: tabs.reopen },
  ].filter((one) => one !== false);
  pop.show({ owner: `sekme ${tab.id}`, left: event.clientX, top: upright() ? event.clientY : strip.offsetHeight, width: 250 }, list.map((one) => one && { ...one, run: undefined }), (at) => list[at]?.run?.());
}

/** Stüdyodaki şarkı, siteler arasında gezerken de buradan durur ve sürer. */
const song = el('button.chip', { hidden: true, onclick: () => player.toggle() });
function drawSong() {
  const track = player.chosen();
  song.hidden = !track || !shape('chip') || tabs.tabs.active === tabs.STUDIO;
  if (!track) return;
  const on = Boolean(player.current());
  song.replaceChildren(icon(on ? 'pause' : 'play'), el('span', {}, track.name.replace(/\.[^.]+$/, '')));
  song.title = song.ariaLabel = `${on ? tx('Duraklat') : tx('Çal')}: ${track.name}`;
}

/** Biçim değişince sekmeler üstten sola ya da soldan üste taşınır. */
function reshape() {
  const add = document.getElementById('new-tab'), beside = upright();
  if (beside && row.parentElement !== side) { row.ariaOrientation = 'vertical'; side.append(add, row); }
  if (!beside && row.parentElement === side) { row.ariaOrientation = 'horizontal'; studio.after(row, add); }
  const [picture, name, hint] = away() ? ['site', tx('Tarayıcı'), tx('Tarayıcıyı aç (Ctrl + T)')] : ['add', tx('Yeni sekme'), 'Yeni sekme (Ctrl + T)'];
  add.title = add.ariaLabel = hint;
  add.replaceChildren(icon(picture), ...(beside ? [el('span', {}, name)] : []));
  side.hidden = !beside;
  studio.replaceChildren(shape('ownMark') ? el('img', { src: shape('ownMark'), alt: '' }) : mark);
  drawSong();
}

export function start() {
  const add = iconButton('add', 'Yeni sekme (Ctrl + T)', () => tabs.open());
  add.id = 'new-tab';
  const room = el('div.drag', { onmousedown: (event) => { if (event.button === 0) act(event.detail === 2 ? 'big' : 'drag'); }, onauxclick: (event) => { if (event.button === 1) tabs.open(); } });
  strip.append(add, room, song, el('div.caption', {}, ...[['small', tx('Küçült'), 'M4 10h12'], ['big', tx('Büyüt ya da eski boyuta dön'), 'M4.5 4.5h11v11h-11z'], ['close', tx('Kapat'), 'm4.5 4.5 11 11M15.5 4.5l-11 11']].map(([action, title, path]) => {
    const made = iconButton('close', title, () => act(action));
    made.classList.add(action);
    made.querySelector('path').setAttribute('d', path);
    return made;
  })), el('div.edge', { onmousedown: () => act('stretch') }));
  studio.onclick = () => tabs.select(tabs.STUDIO);
  row.onwheel = (event) => { row.scrollLeft += event.deltaY; };
  tabs.onchange.add((what) => { draw(what); if (what === 'active') drawSong(); });
  player.onchange.add(drawSong);
  shaped.add(reshape);
  moved.add(reshape);
  reshape();
  draw();
}
