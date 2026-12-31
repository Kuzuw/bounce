/** Kendi yazı tipini çizme ekranı: harfi çiz, sıradakine geç, gerçek bir yazı tipi çıksın. */
import { tx } from '../words.js';
import { call } from '../backend.js';
import { accent, attempt, el, surface, toast } from '../dom.js';
import { fontsReady } from './captions.js';
import { myFonts, saveFont } from '../typefaces.js';
import { EM, GUIDES, LETTERS, complete, makeFont, smooth } from './ttf.js';

const ORDER = LETTERS.flatMap(([, list]) => list);
const TOP = 860, BOTTOM = -300;
/** Kutunun genişliği; harf çizimden sonra kendi genişliğine kırpılır. */
const WIDE = 900;

/** `name`: düzenlenecek yazı tipi (bizim çizdiğimiz değilse yeni başlar). `done(ad)`: kaydedilince. */
export async function openFontMaker(stage, name, done, close) {
  const kept = (await attempt(() => call('data_load', { name: 'fonts' }))) ?? {};
  const known = kept[name];
  let drawn = structuredClone(known?.drawn ?? {}), brush = known?.brush ?? 80, letter = ORDER[0], live = null;
  let count = 1;
  while (!known && (myFonts().includes(tx`El yazım ${count}`) || kept[tx`El yazım ${count}`])) count++;
  const title = el('input', { value: known ? name : tx`El yazım ${count}`, ariaLabel: tx('Yazı tipinin adı'), maxLength: 40 });
  const board = el('canvas.letter-board', { ariaLabel: tx('Harfi buraya çiz') }), grid = el('div.letter-grid'), sample = el('textarea.font-sample', { rows: 2, value: tx('yolu gözlemekten\nyandı bu lamba'), ariaLabel: tx('Deneme yazısı') });
  const heading = el('h2');

  const paint = (g, strokes, scale, x, y, color, width = brush) => {
    Object.assign(g, { strokeStyle: color, fillStyle: color, lineWidth: width * scale, lineCap: 'round', lineJoin: 'round' });
    for (const stroke of strokes) {
      const [first] = stroke;
      g.beginPath();
      if (stroke.length === 1) { g.arc(x + first[0] * scale, y - first[1] * scale, (width * scale) / 2, 0, Math.PI * 2); g.fill(); continue; }
      stroke.forEach(([px, py], i) => g[i ? 'lineTo' : 'moveTo'](x + px * scale, y - py * scale));
      g.stroke();
    }
  };
  function drawBoard(extra) {
    if (!board.clientWidth) return;
    const { g, width, height } = surface(board);
    const scale = height / (TOP - BOTTOM);
    const [left, base] = [(width - WIDE * scale) / 2, TOP * scale];
    for (const [guide, at] of Object.entries(GUIDES)) {
      g.fillStyle = guide === 'base' ? '#ffffff50' : '#ffffff20';
      g.fillRect(0, base - at * scale, width, 1);
    }
    // Silik örnek harf: oranı tutturmak isteyen üstünden geçer.
    g.font = `${EM * scale}px Inter`;
    g.fillStyle = '#ffffff14';
    g.textAlign = 'center';
    g.fillText(letter, width / 2, base);
    paint(g, [...(drawn[letter] ?? []), ...(extra ? [extra] : [])], scale, left, base, '#edebe5');
  }
  board.onpointerdown = (event) => {
    if (event.button) return;
    board.setPointerCapture(event.pointerId);
    const scale = board.clientHeight / (TOP - BOTTOM), left = (board.clientWidth - WIDE * scale) / 2;
    const at = ({ offsetX, offsetY }) => [Math.round((offsetX - left) / scale), Math.round(TOP - offsetY / scale)];
    const stroke = [at(event)];
    drawBoard(stroke);
    board.onpointermove = (move) => {
      for (const one of move.getCoalescedEvents?.() ?? [move]) { const point = at(one); if (Math.hypot(point[0] - stroke.at(-1)[0], point[1] - stroke.at(-1)[1]) > 4) stroke.push(point); }
      drawBoard(stroke);
    };
    board.onpointerup = board.onpointercancel = () => {
      board.onpointermove = board.onpointerup = board.onpointercancel = null;
      drawn[letter] = [...(drawn[letter] ?? []), smooth(stroke)];
      changed();
    };
  };

  function drawGrid() {
    const all = complete(drawn, brush);
    grid.replaceChildren(...LETTERS.flatMap(([group, list]) => [el('h2', {}, group), el('div.letters', {}, list.map((one) => {
      const mine = drawn[one]?.length > 0;
      const button = el('button', { ariaPressed: one === letter, title: mine ? tx`${one}: çizildi` : all[one] ? tx`${one}: başka harften geliyor, istersen çiz` : tx`${one}: çizilmedi`, onclick: () => pick(one) });
      if (!all[one]) { button.textContent = one; button.classList.add('dim'); return button; }
      const canvas = el('canvas', { width: 56, height: 64 });
      paint(canvas.getContext('2d'), all[one], 64 / (TOP - BOTTOM + 60), 6, 50, mine ? accent() : '#a0a2ad');
      button.append(canvas);
      return button;
    }))]));
    heading.textContent = tx`${letter} harfini çiz`;
    const missing = LETTERS[0][1].filter((one) => !all[one]).length;
    note.textContent = missing ? tx`En az büyük harfleri çiz, küçükler ve Ç Ğ İ Ö Ş Ü onlardan çıkar. ${missing} harf kaldı.` : tx('Bütün harfler hazır. Küçük harfleri ayrıca çizersen onlar kullanılır.');
  }
  let building;
  /** Deneme yazısı, dosyanın kendisiyle yazılır: gördüğün kaydedilenle aynıdır. */
  function changed() {
    drawBoard();
    drawGrid();
    clearTimeout(building);
    building = setTimeout(async () => {
      if (!Object.values(drawn).some((strokes) => strokes.length)) return;
      const face = await new FontFace('Bounce Deneme', makeFont('Bounce Deneme', drawn, brush)).load();
      if (live) document.fonts.delete(live);
      document.fonts.add(live = face);
      sample.style.fontFamily = '"Bounce Deneme", "Inter"';
    }, 120);
  }
  function pick(next) { letter = next; drawBoard(); drawGrid(); }
  const move = (step) => pick(ORDER[(ORDER.indexOf(letter) + step + ORDER.length) % ORDER.length]);

  async function save() {
    const family = title.value.trim().replace(/[\\/:*?"<>|]/g, ' ').trim();
    if (!family) return toast(tx('Yazı tipine bir ad ver'));
    if (!Object.values(drawn).some((strokes) => strokes.length)) return toast(tx('Önce bir harf çiz'));
    if (family !== name && myFonts().includes(family)) return toast(tx('Bu adda bir yazı tipin var, başka ad ver'));
    const path = await attempt(() => saveFont(family, makeFont(family, drawn, brush)));
    if (!path) return;
    await attempt(() => call('data_save', { name: 'fonts', value: { ...kept, [family]: { drawn, brush } } }));
    leave();
    done(family);
    toast(tx`${family} hazır. Dosyasına çift tıklarsan Windows’a da kurulur.`, { action: tx('Dosyayı göster'), run: () => attempt(() => call('track_reveal', { path })) });
  }
  const keys = (event) => {
    if (event.target.closest('input:not([type=range]), textarea')) return;
    if (event.key === 'Enter' || event.key === 'ArrowRight') move(1);
    else if (event.key === 'ArrowLeft') move(-1);
    else if (event.ctrlKey && event.key.toLowerCase() === 'z') { drawn[letter]?.pop(); changed(); }
    else if (ORDER.includes(event.key) && !event.ctrlKey) pick(event.key);
    else return;
    event.preventDefault();
  };
  document.addEventListener('keydown', keys);
  const note = el('p.dim');
  const size = new ResizeObserver(() => drawBoard());
  function leave() { document.removeEventListener('keydown', keys); size.disconnect(); clearTimeout(building); if (live) document.fonts.delete(live); }
  stage.replaceChildren(el('div.font-maker', {},
    el('div.row', {}, el('button', { onclick: () => { leave(); close(); } }, tx('Vazgeç')), title, el('span.grow'), el('button.main', { onclick: save }, tx('Yazı tipini kaydet'))),
    el('div.font-columns', {},
      el('div.font-draw', {}, el('div.row', {}, heading, el('span.grow'), el('button', { onclick: () => { drawn[letter]?.pop(); changed(); } }, tx('Son çizgiyi sil')), el('button', { onclick: () => { delete drawn[letter]; changed(); } }, tx('Temizle')), el('button', { onclick: () => move(1) }, tx('Sıradaki harf'))),
        board, el('label.slider', {}, tx('Kalınlık'), el('input', { type: 'range', min: 20, max: 200, step: 5, value: brush, oninput() { brush = Number(this.value); this.nextSibling.textContent = brush; changed(); } }), el('output', {}, brush)), sample),
      el('div.font-letters', {}, note, grid))));
  size.observe(board);
  await fontsReady;
  changed();
  return leave;
}
