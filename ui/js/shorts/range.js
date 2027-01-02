/** Şarkıdan alınan bölümü elle ayarlama: kenardan uzatıp kısaltma, ortadan taşıma, süreyi yazma. */
export const SHORTEST = 1;
const REACH = 9;

/** İşaretçi bölümün neresinde: 'start', 'end', 'move' ya da dışarıda null. `a` ve `b` kenarların yeri, piksel. */
export function gripAt(x, a, b) {
  // Dar bölümde de ortadan tutacak yer kalır.
  const inside = Math.min(REACH, (b - a) / 4);
  if (x >= a - REACH && x <= a + inside) return 'start';
  if (x >= b - inside && x <= b + REACH) return 'end';
  return x > a && x < b ? 'move' : null;
}

/** Tutulan kenar `at` saniyesine gider, öteki kenar yerinde kalır. `beat` verilirse süre, `slack` kadar yakındaki vuruşa oturur. */
export function stretch(part, edge, at, total, { beat = 0, slack = 0 } = {}) {
  const room = edge === 'start' ? part.end : total - part.start;
  const least = Math.min(SHORTEST, total);
  let length = edge === 'start' ? part.end - at : at - part.start;
  const even = beat ? Math.round(length / beat) * beat : length;
  if (Math.abs(even - length) <= slack && even >= least && even <= room) length = even;
  length = Math.min(Math.max(length, least), room);
  return edge === 'start' ? { start: part.end - length, end: part.end } : { start: part.start, end: part.start + length };
}

/** Bölüm süresi değişmeden `start` saniyesine gider. */
export function slide(part, start, total) {
  const length = part.end - part.start, from = Math.min(Math.max(0, start), total - length);
  return { start: from, end: from + length };
}

/** "0:56.3", "56,3" ya da "1:02" yazısını saniyeye çevirir; anlaşılmazsa null. */
export function seconds(text) {
  const found = /^\s*(?:(\d+)\s*:\s*)?(\d+(?:[.,]\d*)?)\s*$/.exec(text);
  return found ? Number(found[1] ?? 0) * 60 + Number(found[2].replace(',', '.')) : null;
}
