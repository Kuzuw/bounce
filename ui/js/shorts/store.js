/** Diskteki video çalışmaları, yayın takvimi ve hangi çekimin şarkının neresinde olduğu. */
import { tx } from '../words.js';
import { call } from '../backend.js';
import { attempt } from '../dom.js';
import { remind } from '../reminders.js';

const MOST_WORKS = 30;
export const PLACES = [
  ['tiktok', 'TikTok', 'https://www.tiktok.com/tiktokstudio/upload'], ['instagram', 'Instagram', 'https://www.instagram.com/'], ['youtube', 'YouTube', 'https://studio.youtube.com/'],
];
let loading, timer;
/** { works, posts, synced } */
export let data = { works: [], posts: [], synced: {} };
export const ready = () => (loading ??= call('data_load', { name: 'shorts' }).then((kept) => { data = { ...data, ...kept }; }, () => {}));

const write = () => { clearTimeout(timer); timer = null; return attempt(() => call('data_save', { name: 'shorts', value: data })); };
const soon = () => { clearTimeout(timer); timer = setTimeout(write, 700); };
/** Sekmeden çıkarken bekleyen kayıt kaybolmasın. */
export const flush = () => { if (timer) write(); };

/** work: { id, name, path, song, part, label, text, versions } */
export function keepWork(work) {
  data.works = [{ ...work, at: Date.now() }, ...data.works.filter((one) => one.id !== work.id)].slice(0, MOST_WORKS);
  soon();
}
export function dropWork(id) { data.works = data.works.filter((one) => one.id !== id); soon(); }

const pairOf = (song, clip) => `${song}|${clip}`;
/** { at, nudge }: çekimin başı şarkının kaçıncı saniyesi; null: bu şarkı değil; undefined: henüz bakılmadı. */
export const syncOf = (song, clip) => data.synced[pairOf(song, clip)];
export function setSync(song, clip, value) { data.synced[pairOf(song, clip)] = value; soon(); }

// --- Takvim ---
const waiting = (post) => !Object.values(post.done).some(Boolean);
export function savePosts() {
  soon();
  attempt(() => remind('video', data.posts.filter(waiting).map((post) => ({ at: post.at, title: tx`${post.name} yayına hazır` }))));
}
/** Videoları günlere dağıtır. `perDay`: günde kaç video (0.5: iki günde bir). */
export function spread(files, start, perDay) {
  const HOURS = 24;
  files.forEach(({ name, path }, i) => {
    const at = new Date(start);
    const many = Math.max(1, perDay);
    at.setDate(at.getDate() + (perDay < 1 ? Math.round(i / perDay) : Math.floor(i / many)));
    // Aynı gündekiler sabahın köründe çıkmasın diye üçer saat aralıkla geriye dizilir.
    at.setHours(at.getHours() - Math.min(3, HOURS / many) * (many - 1 - (i % many)));
    data.posts.push({ id: crypto.randomUUID(), name, file: path, at: at.getTime(), text: '', done: {} });
  });
  savePosts();
}
