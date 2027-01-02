/** Ağır video işlerini ayrı iş parçacıklarına dağıtır; işçi açılamazsa aynı iş sayfada yapılır. */
import { lang } from '../words.js';
import { mediaUrl } from '../backend.js';
import { JOBS } from './atolye.js';
import { withFilm } from './film.js';

const MOST = (navigator.hardwareConcurrency ?? 4) >= 8 ? 2 : 1;
/** Boş duran işçi bu kadar sonra kapanır. */
const REST = 30_000;
const hands = [];
let serial = 0;

function hire() {
  const hand = { worker: new Worker(new URL('./isci.js', import.meta.url), { type: 'module', name: lang }), jobs: new Map(), timer: 0 };
  // İngilizcede sözlük beklenirken gelen iş kaybolur; işçi hazırım demeden iş verilmez.
  let begin;
  hand.ready = new Promise((resolve) => { begin = resolve; });
  const gone = (reason) => {
    hands.splice(hands.indexOf(hand) >>> 0, 1);
    hand.worker.terminate();
    for (const { reject } of hand.jobs.values()) reject({ opened: false, reason });
    hand.jobs.clear();
  };
  hand.worker.onerror = (event) => { event.preventDefault?.(); gone(event.message); };
  hand.worker.onmessage = ({ data: { hazir, id, done, value, error, opened } }) => {
    if (hazir) { begin(); return; }
    const one = hand.jobs.get(id);
    if (!one) return;
    if (done) { one.progress(...done); return; }
    hand.jobs.delete(id);
    if (error === undefined) one.resolve(value); else one.reject({ opened, reason: error });
    if (!hand.jobs.size) hand.timer = setTimeout(() => gone(''), REST);
  };
  hands.push(hand);
  return hand;
}

/** `job`: atolye.js içindeki işin adı. Aynı filmi isteyenler aynı işçiye gider, film bir kez açılır. */
export async function workshop(job, path, args, { progress = () => {}, stopped = () => false } = {}) {
  const near = hands.find((one) => [...one.jobs.values()].some((busy) => busy.path === path));
  const free = hands.find((one) => !one.jobs.size) ?? (hands.length < MOST ? null : hands.reduce((a, b) => (b.jobs.size < a.jobs.size ? b : a)));
  const hand = near ?? free ?? hire(), id = ++serial;
  clearTimeout(hand.timer);
  const watch = setInterval(() => { if (stopped()) hand.worker.postMessage({ id, stop: true }); }, 300);
  try {
    return await new Promise((resolve, reject) => {
      hand.jobs.set(id, { path, progress, resolve, reject });
      hand.ready.then(() => hand.worker.postMessage({ id, job, path, url: mediaUrl(path), args }));
    });
  } catch (error) {
    if (error.opened) throw error.reason;
    console.warn('atölye', job, error.reason);
    return withFilm(path, (film) => JOBS[job](film, args, progress, stopped));
  } finally {
    clearInterval(watch);
  }
}
