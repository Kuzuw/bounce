/** Videonun zaman çizelgesi: görüntü şeridi, dalga formu üstünde kesimler, kelimeler. */
import { tx } from '../words.js';
import { accent, el, surface, time } from '../dom.js';

const SHORTEST_CUT = 0.1, SHORTEST_WORD = 0.06;
/** İmleç bu kadar piksel yaklaşınca vuruşa oturur. */
const PULL = 9;

/**
 * host: { length, beats(), cuts(), lines(), buffer(), part, still(cut), seek(t),
 *         setCuts(cuts, tag), setLines(lines, tag), pick(what), full }
 * `tag`: aynı sürüklemenin adımları tek "geri al" olsun diye ortak anahtar.
 */
export function makeLanes(host) {
  let zoom = 1, snap = true, picked = null, at = 0, peaks = null;
  const { length } = host;
  const ruler = el('canvas.lane-ruler'), wave = el('canvas.lane-wave'), film = el('div.lane-film'), words = el('div.lane-words'), head = el('div.lane-head');
  const inner = el('div.lanes-inner', {}, ruler, film, host.full && wave, words, head);
  const scroll = el('div.lanes-scroll', {}, inner);
  const element = el(`div.lanes${host.full ? '' : '.simple'}`, {},
    el('div.lane-names', {}, el('span'), el('span', {}, tx('Görüntü')), host.full && el('span', {}, tx('Kesimler')), el('span', {}, tx('Sözler'))), scroll);

  const share = (seconds) => `${(seconds / length) * 100}%`;
  const place = (node, from, to) => { node.style.left = share(from); node.style.width = share(to - from); return node; };
  const secondsAt = (clientX) => Math.min(length, Math.max(0, ((clientX - inner.getBoundingClientRect().left) / inner.clientWidth) * length));
  /** Vuruşlar ve aralarındaki yarım vuruşlar. */
  /** Sürüklerken yapışılacak yerler: duyulan vuruşlar, onlar bilinmiyorsa ızgara ve ara vuruşlar. */
  const marks = () => { const hits = host.hits?.() ?? []; if (hits.length) return hits; const beats = host.beats(); return beats.flatMap(({ at: one }, i) => [one, (one + (beats[i + 1]?.at ?? one)) / 2]); };
  function pull(seconds, free) {
    if (!snap || free) return seconds;
    const near = marks().reduce((best, one) => (Math.abs(one - seconds) < Math.abs(best - seconds) ? one : best), Infinity);
    return Math.abs(near - seconds) < (PULL / inner.clientWidth) * length ? near : seconds;
  }
  /** Sürüklerken şeritler yeniden çizilir; bu yüzden işaretçi hep duran dış kutuya bağlanır. */
  function drag(event, move, end = () => {}) {
    if (event.button) return;
    event.stopPropagation();
    inner.setPointerCapture(event.pointerId);
    const [from, scale, tag] = [event.clientX, length / inner.clientWidth, Symbol(tx('sürükleme'))];
    let moved = false;
    inner.onpointermove = (step) => {
      if (!moved && Math.abs(step.clientX - from) < 3) return;
      moved = true;
      move((step.clientX - from) * scale, tag, step);
    };
    inner.onpointerup = inner.onpointercancel = (last) => { inner.onpointermove = inner.onpointerup = inner.onpointercancel = null; end(moved, last); };
  }
  /** Şeritler her tıklamada yeniden çizildiği için tarayıcı çift tıklamayı göremez; kendimiz sayarız. */
  let lastClick = {};
  function twice(key) {
    const now = performance.now();
    const again = lastClick.key === key && now - lastClick.at < 400;
    lastClick = again ? {} : { key, at: now };
    return again;
  }
  function choose(what) {
    picked = what;
    host.pick(what);
    refresh();
  }

  // --- Görüntü ---
  const endOf = (cuts, i) => cuts[i + 1]?.at ?? length;
  function moveCut(event, index) {
    const start = host.cuts();
    drag(event, (by, tag, step) => {
      const low = start[index - 1].at + SHORTEST_CUT, high = endOf(start, index) - SHORTEST_CUT;
      const to = Math.min(high, Math.max(low, pull(start[index].at + by, step.altKey)));
      host.setCuts(start.map((cut, i) => (i === index ? { ...cut, at: to } : cut)), tag);
    }, (moved) => {
      if (moved) return;
      const again = twice(`kesim${index}`);
      host.seek(start[index].at);
      choose({ kind: 'cut', index });
      if (again) removePicked();
    });
  }
  function moveShot(event, index) {
    const start = host.cuts();
    let over = null;
    drag(event, (_, tag, step) => {
      over = start.findLastIndex((cut) => cut.at <= secondsAt(step.clientX));
      film.querySelectorAll('.shot').forEach((node, i) => node.classList.toggle('target', i === over && i !== index));
    }, (moved, last) => {
      if (!moved) { host.seek(secondsAt(last.clientX)); return choose({ kind: 'cut', index }); }
      if (over === null || over === index) return refresh();
      // Yerleri değişir, süreleri değişmez.
      const next = [...start];
      [next[index], next[over]] = [{ ...start[over], at: start[index].at }, { ...start[index], at: start[over].at }];
      host.setCuts(next, Symbol(tx('yer değiştirme')));
      choose({ kind: 'cut', index: over });
    });
  }
  function drawFilm() {
    const cuts = host.cuts();
    const tall = 44;
    film.replaceChildren(...cuts.map((cut, i) => {
      const wide = Math.max(8, Math.round(((endOf(cuts, i) - cut.at) / length) * inner.clientWidth));
      const canvas = el('canvas', { width: Math.min(wide, 2000), height: tall });
      const image = host.still(cut);
      if (image) {
        const g = canvas.getContext('2d');
        const step = (image.width / image.height) * tall;
        for (let x = 0; x < canvas.width; x += step) g.drawImage(image, x, 0, step, tall);
      }
      const node = place(el(`div.shot${picked?.kind === 'cut' && picked.index === i ? '.on' : ''}`, { title: tx`${i + 1}. kesim. Başka kesimin üstüne sürüklersen yer değiştirir.`, onpointerdown: (event) => moveShot(event, i) }, canvas), cut.at, endOf(cuts, i));
      if (i) node.append(el('span.grip', { title: tx('Kesimi kaydır (Alt: vuruşa oturmadan)'), onpointerdown: (event) => moveCut(event, i) }));
      return node;
    }));
  }

  // --- Dalga ve kesim noktaları ---
  function measure() {
    const buffer = host.buffer();
    if (!buffer || peaks) return;
    const from = Math.floor(host.part.start * buffer.sampleRate), count = 1600;
    const step = ((host.part.end - host.part.start) * buffer.sampleRate) / count;
    const data = buffer.getChannelData(0);
    peaks = Array.from({ length: count }, (_, i) => {
      let most = 0;
      // Her örneğe bakmak gerekmez, seyrek örnek de tepeyi yakalar.
      for (let k = Math.floor(from + i * step); k < from + (i + 1) * step; k += 7) most = Math.max(most, Math.abs(data[k] ?? 0));
      return most;
    });
  }
  const DOT = 7;
  function drawWave() {
    if (!host.full || !wave.clientWidth) return;
    measure();
    const { g, width, height } = surface(wave);
    g.fillStyle = '#3f434f';
    for (const beat of host.beats()) g.fillRect((beat.at / length) * width, beat.bar ? 0 : height * 0.3, 1, beat.bar ? height : height * 0.4);
    if (peaks) {
      g.fillStyle = '#7d808d';
      for (let x = 0; x < width; x += 2) {
        const tall = Math.max(1, peaks[Math.floor((x / width) * peaks.length)] ** 1.6 * (height - 6));
        g.fillRect(x, (height - tall) / 2, 1, tall);
      }
    }
    host.cuts().forEach((cut, i) => {
      if (!i) return;
      const x = (cut.at / length) * width;
      g.fillStyle = accent();
      g.fillRect(x - 0.5, 0, 1, height);
      g.beginPath();
      g.arc(x, height / 2, picked?.kind === 'cut' && picked.index === i ? DOT : DOT - 2, 0, Math.PI * 2);
      g.fill();
    });
  }
  wave.title = tx('Boş yere tıkla: kesim ekle. Noktayı sürükle: taşı. Noktaya çift tıkla: sil.');
  wave.onpointerdown = (event) => {
    const seconds = secondsAt(event.clientX);
    const near = host.cuts().findIndex((cut, i) => i && Math.abs(cut.at - seconds) < ((DOT + 2) / inner.clientWidth) * length);
    if (near > 0) return moveCut(event, near);
    if (!event.button) splitAt(pull(seconds, event.altKey));
  };
  function splitAt(seconds) {
    const cuts = host.cuts();
    const index = cuts.findLastIndex((cut) => cut.at <= seconds + 1e-6);
    if (seconds - cuts[index].at < SHORTEST_CUT || endOf(cuts, index) - seconds < SHORTEST_CUT) return;
    host.setCuts([...cuts.slice(0, index + 1), { ...cuts[index], ...host.another(cuts[index], seconds), at: seconds }, ...cuts.slice(index + 1)], Symbol(tx('bölme')));
    choose({ kind: 'cut', index: index + 1 });
  }

  // --- Kelimeler ---
  const flat = () => host.lines().flatMap((line, l) => line.map((word, w) => ({ word, l, w })));
  const setWord = (lines, l, w, values, tag) => host.setLines(lines.map((line, i) => (i === l ? line.map((word, k) => (k === w ? { ...word, ...values } : word)) : line)), tag);
  function moveWord(event, l, w, side) {
    const start = host.lines();
    const all = flat();
    const order = all.findIndex((one) => one.l === l && one.w === w);
    const { word } = all[order];
    const low = all[order - 1]?.word.end ?? 0, high = all[order + 1]?.word.start ?? length;
    drag(event, (by, tag, step) => {
      const long = word.end - word.start;
      if (side === 'start') return setWord(start, l, w, { start: Math.min(word.end - SHORTEST_WORD, Math.max(low, pull(word.start + by, step.altKey))) }, tag);
      if (side === 'end') return setWord(start, l, w, { end: Math.max(word.start + SHORTEST_WORD, Math.min(high, pull(word.end + by, step.altKey))) }, tag);
      const to = Math.max(low, Math.min(Math.max(low, high - long), pull(word.start + by, step.altKey)));
      setWord(start, l, w, { start: to, end: to + long }, tag);
    }, (moved) => {
      if (moved) return;
      const again = twice(`kelime${l}.${w}`);
      host.seek(word.start);
      choose({ kind: 'word', l, w });
      if (again) rewrite(l, w);
    });
  }
  function drawWords() {
    words.replaceChildren(...flat().map(({ word, l, w }) => place(el(`div.word.w${l % 4}${picked?.kind === 'word' && picked.l === l && picked.w === w ? '.on' : ''}`, {
      title: tx`${word.text}. Sürükle: taşı. Kenarından çek: uzat. Çift tıkla: yaz.`,
      onpointerdown: (event) => moveWord(event, l, w),
    }, el('span', {}, word.text), el('span.grip', { onpointerdown: (event) => moveWord(event, l, w, 'start') }), el('span.grip.end', { onpointerdown: (event) => moveWord(event, l, w, 'end') })), word.start, Math.max(word.end, word.start + SHORTEST_WORD))));
  }
  function rewrite(l, w) {
    const lines = host.lines();
    const word = lines[l][w];
    const field = el('input', { value: word.text, ariaLabel: tx('Kelime') });
    let over = false;
    const done = (keep) => {
      if (over) return;
      over = true;
      const text = field.value.trim();
      if (keep && !text) { picked = { kind: 'word', l, w }; return removePicked(); }
      if (keep && text !== word.text) setWord(lines, l, w, { text }, Symbol('yazma'));
      refresh();
    };
    Object.assign(field, { onblur: () => done(true), onkeydown(event) { event.stopPropagation(); if (event.key === 'Enter') done(true); if (event.key === 'Escape') done(false); } });
    const box = place(el('div.word.writing', {}, field), word.start, word.end);
    words.append(box);
    field.focus();
    field.select();
  }
  function addWord(text) {
    const all = flat();
    const before = all.findLast(({ word }) => word.start <= at);
    const from = Math.max(at, before?.word.end ?? 0);
    const until = all.find(({ word }) => word.start >= from)?.word.start ?? length;
    if (until - from < SHORTEST_WORD) return false;
    const word = { text, start: from, end: Math.min(until, from + 0.35) };
    const lines = host.lines();
    // Hemen önceki kelimeye yakınsa onun satırına girer.
    const joins = before && from - before.word.end < 0.6;
    host.setLines(joins ? lines.map((line, i) => (i === before.l ? [...line.slice(0, before.w + 1), word, ...line.slice(before.w + 1)] : line))
      : [...lines, [word]].sort((a, b) => a[0].start - b[0].start), Symbol('ekleme'));
    const place = flat().find((one) => Math.abs(one.word.start - from) < 1e-6);
    if (place) choose({ kind: 'word', l: place.l, w: place.w });
    return true;
  }

  function removePicked() {
    if (picked?.kind === 'cut' && picked.index > 0) {
      const { index } = picked;
      host.setCuts(host.cuts().filter((_, i) => i !== index), Symbol('silme'));
      choose({ kind: 'cut', index: index - 1 });
    } else if (picked?.kind === 'word') {
      const { l, w } = picked;
      host.setLines(host.lines().map((line, i) => (i === l ? line.filter((_, k) => k !== w) : line)).filter((line) => line.length), Symbol('silme'));
      choose(null);
    }
  }

  // --- Cetvel ve konum ---
  function drawRuler() {
    if (!ruler.clientWidth) return;
    const { g, width, height } = surface(ruler);
    const step = [0.25, 0.5, 1, 2, 5, 10].find((one) => (one / length) * width > 46) ?? 10;
    g.font = '11px "Segoe UI Variable Text", "Segoe UI", sans-serif';
    g.fillStyle = '#a0a2ad';
    for (let one = 0; one < length; one += step) {
      const x = (one / length) * width;
      g.fillRect(x, height - 5, 1, 5);
      g.fillText(time(one, step < 1 ? 2 : 0), x + 4, height - 6);
    }
  }
  inner.onpointerdown = (event) => { host.seek(secondsAt(event.clientX)); drag(event, (_, tag, step) => host.seek(secondsAt(step.clientX))); };
  scroll.addEventListener('wheel', (event) => {
    if (!event.ctrlKey) { if (zoom > 1 && !event.shiftKey) { scroll.scrollLeft += event.deltaY; event.preventDefault(); } return; }
    event.preventDefault();
    setZoom(zoom * (event.deltaY < 0 ? 1.25 : 0.8), event.clientX);
  }, { passive: false });
  function setZoom(next, clientX) {
    const box = scroll.getBoundingClientRect();
    const anchor = clientX === undefined ? at : secondsAt(clientX);
    const offset = clientX === undefined ? box.width / 2 : clientX - box.left;
    zoom = Math.min(8, Math.max(1, next));
    inner.style.width = `${zoom * 100}%`;
    scroll.scrollLeft = (anchor / length) * inner.clientWidth - offset;
    refresh();
    host.zoomed?.(zoom);
  }
  function refresh() {
    drawFilm();
    drawWords();
    drawWave();
    drawRuler();
  }
  const resize = new ResizeObserver(refresh);
  resize.observe(scroll);

  return {
    element, refresh, splitAt, addWord, setZoom, removePicked, rewrite,
    get picked() { return picked; },
    unpick() { picked = null; },
    set snap(value) { snap = value; },
    /** Verilen ekran noktasındaki kesim; şeridin dışındaysa -1. */
    cutUnder(x, y) {
      const box = film.getBoundingClientRect();
      const view = scroll.getBoundingClientRect();
      if (y < box.top - 12 || y > box.bottom + 12 || x < view.left || x > view.right) return -1;
      return host.cuts().findLastIndex((cut) => cut.at <= secondsAt(x));
    },
    mark(index) { film.querySelectorAll('.shot').forEach((node, i) => node.classList.toggle('target', i === index)); },
    draw(t, follow) {
      at = t;
      head.style.left = share(t);
      if (!peaks) drawWave();
      if (!follow || zoom === 1) return;
      const x = (t / length) * inner.clientWidth;
      if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = x - 60;
    },
    close: () => resize.disconnect(),
  };
}
