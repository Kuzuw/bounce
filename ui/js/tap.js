/**
 * Sözü elle oturtma: şarkı (video editöründe görüntüsüyle birlikte) ağır ağır akar, her yeni
 * sözde boşluğa basılır. Yapay zekâ yok, kulağın ne duyuyorsa o; motorun çözemediği vokalde
 * en kesin yol budur.
 */
import { tx } from './words.js';
import { context, load, takeOver } from './audio.js';
import { attempt, el, time, toast } from './dom.js';
import { playSlow } from './stretch.js';

const LONGEST = 1.4, SHORTEST = 0.06;
const SPEEDS = [[0.3, '0,3x'], [0.5, '0,5x'], [0.75, '0,75x'], [1, 'Normal']];

const lettersIn = (words) => words.reduce((sum, word) => sum + word.length + 1, 0);
/**
 * Satır satır basıldıysa kelimelerin satır içindeki yeri. `old`: kelimelerin önceki zamanları;
 * varsa satır kendi ritmiyle taşınır, yoksa kelimeler harf sayısına göre yayılır.
 */
function spread(words, start, until, old) {
  const room = until - start - 0.04;
  if (old.every(Boolean)) {
    const scale = Math.min(1, room / (old.at(-1).end - old[0].start));
    return words.map((text, i) => ({ text, start: start + (old[i].start - old[0].start) * scale, end: start + (old[i].end - old[0].start) * scale, sure: 1 }));
  }
  const letters = lettersIn(words);
  // Satır, bir sonrakine kadar uzamaz; normal konuşma hızının iki katı yeter.
  const length = Math.min(room, letters * 0.13);
  let at = start;
  return words.map((text) => {
    const from = at;
    at += (length * (text.length + 1)) / letters;
    return { text, start: from, end: at, sure: 1 };
  });
}

export const parse = (text) => text.split('\n').map((line) => line.trim().split(/\s+/).filter(Boolean)).filter((line) => line.length);

/**
 * Basılan anlardan sözler; her kelime için bir zaman, bilinmiyorsa null.
 * `marks`: önceden bilinen zamanlar. `base`: basmaya başlanan kelime. `taps`: basılan saniyeler.
 * `after`: basılmayan sonraki kelimeler bilinen yerinde kalsın mı. `hold`: son kelimenin süresi.
 */
export function timed(lines, { marks = [], base = 0, taps, byLine = false, after = true, hold = 0.5 }) {
  const flat = lines.flat();
  const out = flat.map((text, i) => (i < base && marks[i] ? { ...marks[i], text } : null));
  let i = base;
  if (byLine) {
    let l = 0;
    for (let seen = 0; seen < base; l++) seen += lines[l].length;
    // Son satırın bitişi basılmaz; önceki satırların hızıyla sürdüğü varsayılır.
    const paces = taps.slice(1).map((at, k) => (at - taps[k]) / lettersIn(lines[l + k])).sort((a, b) => a - b);
    const pace = Math.min(0.13, paces[Math.floor(paces.length / 2)] ?? 0.08);
    taps.forEach((at, k) => {
      const words = lines[l + k];
      const known = Array.from(words, (_, w) => marks[i + w]);
      for (const word of spread(words, at, taps[k + 1] ?? at + (known.every(Boolean) ? 60 : lettersIn(words) * pace), known)) out[i++] = word;
    });
  } else for (const [k, at] of taps.entries()) out[i] = { text: flat[i++], start: at, end: Math.min(at + LONGEST, taps[k + 1] ?? at + hold), sure: 1 };
  if (after && taps.length) for (; i < flat.length; i++) if (marks[i]?.start > taps.at(-1) + SHORTEST) out[i] = { ...marks[i], text: flat[i] };
  return trimmed(out);
}
/** Hiçbir kelime sıradakinin üstüne binmez. */
function trimmed(words) {
  let next = Infinity;
  return words.toReversed().map((word) => {
    if (!word) return null;
    const end = Math.max(word.start + SHORTEST, Math.min(word.end, next - 0.01));
    next = word.start;
    return { ...word, end };
  }).reverse();
}
/** Kelime listesi yeniden satırlara bölünür; zamanı olmayan kelime düşer. */
const inLines = (lines, words) => { let i = 0; return lines.map((line) => line.map(() => words[i++]).filter(Boolean)).filter((line) => line.length); };

/** Kütüphanedeki bir şarkıyı çalan kaynak. */
export function songPlayer(track) {
  let buffer;
  return {
    ready: load(track).then((loaded) => { buffer = loaded; }),
    get length() { return buffer.duration; },
    play(from, speed, onend) {
      let over = false;
      const end = (cut) => { if (!over) { over = true; onend(cut); } };
      const sound = playSlow(context(), buffer, { from, speed, onend: () => end(false) });
      const handle = { get now() { return sound.now; }, stop() { over = true; sound.stop(); } };
      // Başka bir ses başlarsa bu susar.
      takeOver({ stop() { if (over) return; sound.stop(); end(true); } });
      return handle;
    },
  };
}

/**
 * `player`: { ready, length, play(saniye, hız, bitince(yarıda mı kesildi)) -> { now, stop() } }
 * `before`: şu anki zamanlı satırlar. `text`: sözler. `from`: nereden başlasın.
 * `live(satırlar | null)`: basıldıkça önizlemede gösterilecek sözler.
 * `snap(satırlar, en çok kaç saniye)`: basılanları vokale yapıştırır; şarkı dinlenmediyse null.
 * `done(satırlar, hepsi mi)`: kaydedince; ikincisi, `before` satırlarının yerine geçtiğini söyler.
 */
export function openTap({ player, before = [], text, from = 0, live = () => {}, snap = null, done, close }) {
  const element = el('section.tap');
  let lines = parse(text), marks = [], known = false;
  let ready = false, closed = false, typing = !lines.length, byLine = false;
  let speed = Number(localStorage.getItem('soz-hizi')) || SPEEDS[0][0];
  /** 'hazir' | 'basiyor' | 'durdu' | 'sonuc' */
  let state = 'hazir';
  let playing = null, taps = [], base = 0, start = Math.max(0, from), shift = 0, result = null, stuck = null, stick = localStorage.getItem('soz-yapistir') !== 'hayir', placed = null, fresh = [0, 0], picked = null, frame, ending, shown = -1;
  let spans = [];

  function learn() {
    const old = before.flat();
    known = lines.flat().length === old.length;
    marks = known ? old : [];
    [base, taps, picked, result] = [0, [], null, null];
  }
  const lineOf = (index) => spans[index]?.line ?? 0;
  const firstOf = (index) => spans.findIndex(({ line }) => line === lineOf(index));
  const units = () => (byLine ? lines.length - lineOf(base) : spans.length - base);
  /** Sıradaki kelimenin yeri. */
  const upcoming = () => (byLine ? spans.findIndex(({ line }) => line === lineOf(base) + taps.length) : base + taps.length);
  /** Kaydırma yalnızca bu turda basılan sözlere uygulanır. */
  function settle() {
    placed = trimmed((stick && stuck ? stuck : result).map((word, i) => (word && i >= fresh[0] && i < fresh[1] ? { ...word, start: Math.max(0, word.start + shift), end: Math.max(SHORTEST, word.end + shift) } : word)));
    show(placed);
  }
  const show = (words) => live(words && inLines(lines, words));

  const sheet = el('div.tap-lines');
  function drawSheet() {
    spans = [];
    sheet.replaceChildren(...(typing
      ? [el('textarea', { rows: 4, value: lines.map((line) => line.join(' ')).join('\n'), ariaLabel: tx('Sözler'), placeholder: tx('Bu bölümde söylenen sözleri yaz. Her satır ayrı çıkar.') })]
      : lines.map((words, line) => el('p', {}, words.flatMap((word, w) => {
        const index = spans.length;
        const span = el('button.word', { tabIndex: -1, onclick: () => choose(index) }, word);
        spans.push({ span, line });
        return w ? [' ', span] : [span];
      })))));
    if (typing) sheet.firstChild.focus();
  }
  const clock = el('output', {}, time(start, 1));
  const note = el('p.dim');
  const controls = el('div.row.wrap');

  function play(at, pace, onend) {
    stop();
    // Önce şimdiki kaynak susar; yenisi onun `onend`ini tetiklemez.
    playing = player.play(at, pace, (cut) => {
      const now = playing?.now ?? at;
      playing = null;
      if (cut && state === 'basiyor') halt(now); else if (cut) draw(); else onend();
    });
    const tick = () => {
      if (!playing) return;
      clock.textContent = time(playing.now, 1);
      if (state === 'sonuc') paint();
      frame = requestAnimationFrame(tick);
    };
    tick();
  }
  function stop() {
    clearTimeout(ending);
    cancelAnimationFrame(frame);
    const sound = playing;
    playing = null;
    sound?.stop();
  }

  function paint() {
    if (typing) return;
    if (result) {
      const at = playing ? playing.now : null;
      spans.forEach(({ span }, i) => {
        const word = placed[i];
        span.className = `word ${!word ? 'later' : at !== null && at >= word.start && at < word.end ? 'now' : ''}${picked === i ? ' picked' : ''}`;
      });
      return;
    }
    const next = upcoming();
    const until = byLine ? spans.findLastIndex(({ line }) => line === lineOf(base) + taps.length) : next;
    spans.forEach(({ span }, i) => { span.className = `word ${i < next ? 'past' : i <= until ? 'next' : 'later'}`; });
    if (next !== shown) { shown = next; (spans[next]?.span ?? spans.at(-1)?.span)?.scrollIntoView({ block: 'center' }); }
  }

  /** Kelimeye tıklayınca: basmaya oradan başlanır ya da sonuç oradan dinlenir. */
  function choose(index) {
    if (state === 'basiyor') return;
    if (result) { picked = picked === index ? null : index; draw(); return; }
    base = byLine ? firstOf(index) : index;
    taps = [];
    state = 'hazir';
    if (base && marks[base]) start = Math.max(0, marks[base].start - 1.5 * speed);
    else if (!base) start = Math.max(0, from);
    draw();
  }
  /** `lead`: basılacak kelimeden önce kaç saniyelik hazırlık (duyulan süre) olsun. */
  function run(at) {
    state = 'basiyor';
    play(Math.max(0, at), speed, () => { if (taps.length) finish(); else { state = 'hazir'; draw(); } });
    show(timed(lines, { marks, base, taps, byLine, after: false, hold: LONGEST }));
    draw();
  }
  function begin() {
    if (!ready || !commit()) return;
    [result, taps, shift, picked, shown] = [null, [], 0, null, -1];
    run(start);
  }
  function again() {
    marks = placed;
    base = picked === null ? 0 : byLine ? firstOf(picked) : picked;
    start = base && marks[base] ? marks[base].start - 1.5 * speed : Math.max(0, base ? start : from);
    begin();
  }
  function tap(event) {
    if (taps.length >= units()) return;
    const last = taps.at(-1) ?? (base ? marks[base - 1]?.start : undefined) ?? -1;
    // Bilgisayar o sırada meşgulse tuş geç işlenir; sayılan an, basıldığı andır.
    const late = Math.min(0.5, Math.max(0, performance.now() - event.timeStamp) / 1000);
    taps.push(Math.max(playing.now - late * speed, last + SHORTEST));
    show(timed(lines, { marks, base, taps, byLine, after: false, hold: LONGEST }));
    paint();
    // Son söz de duyulsun diye hemen kesilmez.
    if (taps.length >= units()) ending = setTimeout(finish, 900);
  }
  const resumeAt = (fallback) => (taps.at(-1) ?? fallback) - 0.9 * speed;
  function back() {
    if (!taps.length) return;
    const at = taps.pop();
    run(resumeAt(at));
  }
  function pause() {
    const at = playing.now;
    stop();
    halt(at);
  }
  function halt(at) {
    state = 'durdu';
    clock.textContent = time(at, 1);
    start = taps.length ? resumeAt(at) : at;
    draw();
  }
  function finish() {
    stop();
    if (closed) return;
    if (!taps.length) { state = 'hazir'; return draw(); }
    result = timed(lines, { marks, base, taps, byLine });
    stuck = null;
    const next = upcoming();
    fresh = [base, next < 0 ? spans.length : next];
    stickToVoice(result);
    state = 'sonuc';
    settle();
    listen(base ? placed[base].start : 0);
  }
  /** El en iyi ihtimalle yarım hece şaşar; basılan yerin yakınında kelimenin kendisi aranır. */
  async function stickToVoice(mine) {
    const found = await snap?.(inLines(lines, mine), byLine ? 1.5 : 0.45).catch(() => null);
    if (!found || closed || result !== mine) return;
    const words = found.flat();
    let n = 0;
    stuck = mine.map((word, i) => { const heard = word && words[n++]; return heard && i >= fresh[0] && i < fresh[1] ? { ...word, start: heard.start, end: heard.end } : word; });
    settle();
    draw();
  }
  function listen(at = 0) {
    const first = placed.find((word) => word && word.start >= at) ?? placed.find(Boolean);
    play(Math.max(0, first.start - 0.8), 1, draw);
    draw();
  }
  const setSpeed = (value) => {
    speed = value;
    localStorage.setItem('soz-hizi', value);
    if (state === 'basiyor') run(playing.now); else draw();
  };
  /** Kutudaki yazı söze döner. */
  function commit() {
    if (!typing) return true;
    const next = parse(sheet.firstChild.value);
    if (!next.length) { sheet.firstChild.focus(); toast(tx('Önce sözleri yaz ya da yapıştır')); return false; }
    typing = false;
    lines = next;
    learn();
    drawSheet();
    return true;
  }
  function save() {
    stop();
    done(inLines(lines, placed), known);
  }

  const speeds = () => el('div.switch', { role: 'group', ariaLabel: tx('Hız') }, SPEEDS.map(([value, name]) => el('button', { ariaPressed: value === speed, onclick: () => setSpeed(value) }, name)));
  function draw() {
    if (closed) return;
    element.dataset.state = state;
    if (!ready) { controls.replaceChildren(el('span.dim', {}, tx('Şarkı açılıyor…'))); return; }
    if (state === 'sonuc') {
      const missing = result.filter((word) => !word).length;
      note.textContent = missing ? tx`${missing} kelimeye sıra gelmedi, onlar yazılmayacak. Kaldığın kelimeye tıklayıp oradan sürdürebilirsin.`
        : tx('Kaçan bir yer varsa kelimeye tıkla, yalnızca oradan yeniden bas. Hepsi birden erken ya da geç geliyorsa kaydır.');
      const value = el('output', {}, `${Math.round(shift * 1000)} ms`);
      controls.replaceChildren(
        el('button', { onclick: () => { if (playing) { stop(); draw(); } else listen(picked === null ? 0 : placed[picked]?.start); } }, playing ? tx('Durdur') : picked === null ? tx('Dinle') : tx('Buradan dinle')),
        el('button', { onclick: again }, picked === null ? tx('Baştan bas') : tx('Buradan yeniden bas')), speeds(),
        el('label.slider', {}, tx('Kaydır'), el('input', { type: 'range', min: -300, max: 300, step: 10, value: shift * 1000, ariaLabel: tx('Bastığın sözleri kaydır'), oninput() { shift = this.value / 1000; value.textContent = `${this.value} ms`; settle(); } }), value),
        ...(stuck ? [el('label.check', { title: tx('Bastığın yerin yakınında kelimeyi vokalde arar, tam oraya oturtur') }, el('input', { type: 'checkbox', checked: stick, onchange() { stick = this.checked; localStorage.setItem('soz-yapistir', stick ? 'evet' : 'hayir'); settle(); } }), tx('Vokale yapıştır'))] : []),
        el('span.grow'), el('button.main', { onclick: save }, tx('Kaydet')));
    } else if (state === 'basiyor') {
      note.textContent = tx`Her yeni ${byLine ? tx('satır başlarken') : tx('sözde')} boşluğa bas. Kaçırırsan geri silme tuşu bir adım geri alır, Enter bitirir.`;
      controls.replaceChildren(
        el('button.main.big', { onpointerdown: (event) => { event.preventDefault(); tap(event); } }, byLine ? tx('Sıradaki satır (boşluk)') : tx('Sıradaki söz (boşluk)')),
        speeds(), el('button', { onclick: back }, tx('Geri al')), el('button', { onclick: pause }, tx('Duraklat')), el('button', { onclick: finish }, tx('Bitir')));
    } else if (state === 'durdu') {
      note.textContent = tx('Boşluğa basınca az geriden sürer.');
      controls.replaceChildren(el('button.main', { onclick: () => run(start) }, tx('Devam et')), speeds(), el('button', { onclick: finish }, tx('Bitir')), el('button', { onclick: () => { base = 0; start = Math.max(0, from); begin(); } }, tx('Baştan bas')));
    } else {
      note.textContent = typing ? tx('Yazım birebir seninki kalır.')
        : base ? tx('Bu kelimeden öncekiler olduğu gibi kalır.')
          : known ? tx('Şarkı ağır akar, her sözde boşluğa basarsın. Yalnızca bir yer kaymışsa o kelimeye tıkla, oradan başla.')
            : tx('Şarkı ağır akar, her sözde boşluğa basarsın. Aynı nakarat şarkıda tekrar ediyorsa bir kez oturtman yeter.');
      controls.replaceChildren(...[
        el('button.main', { onclick: begin }, base ? tx('Buradan başla') : tx('Başla')),
        speeds(),
        el('div.switch', { role: 'group', ariaLabel: tx('Neye göre') }, [[false, tx('Kelime kelime')], [true, tx('Satır satır')]].map(([value, name]) => el('button', { ariaPressed: byLine === value, onclick() { byLine = value; if (value && base) base = firstOf(base); draw(); } }, name))),
        !typing && el('button', { onclick() { typing = true; drawSheet(); draw(); } }, tx('Sözü düzelt')),
        el('label.slider.grow', {}, tx('Başlangıç'), el('input', { type: 'range', min: 0, max: Math.max(1, player.length - 1), step: 0.1, value: start, ariaLabel: tx('Neresinden başlasın'), oninput() { start = Number(this.value); clock.textContent = time(start, 1); } })),
      ].filter(Boolean));
      clock.textContent = time(start, 1);
    }
    paint();
  }

  const keys = (event) => {
    if (event.ctrlKey || event.altKey || event.target.closest?.('input:not([type=range]), textarea, [contenteditable], dialog')) return;
    const act = {
      hazir: { ' ': begin },
      basiyor: { ' ': tap, Backspace: back, Enter: finish },
      durdu: { ' ': () => run(start), Backspace: back },
      sonuc: { ' ': () => { if (playing) { stop(); draw(); } else listen(picked === null ? 0 : placed[picked]?.start); } },
    }[state][event.key];
    if (!act) return;
    // Boşluk arkadaki çalmayı ya da odaktaki düğmeyi tetiklemesin.
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat && ready) act(event);
  };
  const quiet = (event) => { if (event.key === ' ' && !event.target.closest?.('input:not([type=range]), textarea, [contenteditable], dialog')) { event.preventDefault(); event.stopPropagation(); } };
  document.addEventListener('keydown', keys, true);
  document.addEventListener('keyup', quiet, true);

  element.append(el('div.row', {}, el('button', { onclick: () => close() }, tx('Geri')), el('h2', {}, tx('Boşlukla oturt')), note, el('span.grow'), clock), sheet, controls);
  if (!typing) learn();
  drawSheet();
  draw();
  attempt(async () => { await player.ready; return true; }).then((opened) => {
    if (closed) return;
    if (!opened) return close();
    ready = true;
    draw();
  });

  return {
    element,
    close() {
      closed = true;
      stop();
      live(null);
      document.removeEventListener('keydown', keys, true);
      document.removeEventListener('keyup', quiet, true);
    },
  };
}
