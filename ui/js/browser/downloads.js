/** İndirilenler: süren ve biten dosyalar. Şarkı inerse tek tıkla kütüphaneye geçer. */
import { tx } from '../words.js';
import { call, listen } from '../backend.js';
import { attempt, toast } from '../dom.js';
import * as library from '../library.js';

export const downloads = { list: [] };
const hears = new Set();
export const onchange = hears;
let timer;
const tell = (kept = true) => {
  for (const run of hears) run();
  if (!kept) return;
  clearTimeout(timer);
  timer = setTimeout(() => call('data_save', { name: 'downloads', value: downloads.list.filter((one) => one.state !== 'going').slice(0, 100) }).catch(() => {}), 800);
};
call('data_load', { name: 'downloads' }).then((saved) => { if (Array.isArray(saved)) { downloads.list.push(...saved.filter((old) => !downloads.list.some((one) => one.id === old.id))); tell(false); } }, () => {});

export const fileName = (one) => one.path.split(/[\\/]/).pop();
export const isSong = (one) => /\.(wav|mp3|flac|aiff?|ogg|m4a)$/i.test(one.path);
export const going = () => downloads.list.filter((one) => one.state === 'going');
const size = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`).replace('.', ',');
export function stateOf(one) {
  if (one.state === 'done') return one.kept ? tx('Kütüphanede') : size(one.got);
  if (one.state === 'stopped') return tx('Durdu');
  return one.total > 0 ? `${size(one.got)} / ${size(one.total)}` : size(one.got);
}

export const openFile = (one) => attempt(() => call('download_open', { path: one.path }));
export const showFile = (one) => attempt(() => call('track_reveal', { path: one.path }));
export const act = (one, action) => attempt(() => call('download_act', { id: one.id, action }));
export async function keepSong(one) {
  if (await attempt(() => call('download_keep', { path: one.path }))) { one.kept = true; tell(); toast(tx`${fileName(one)} kütüphanede`); library.read(true); }
}
export function drop(one) { downloads.list = downloads.list.filter((other) => other !== one); tell(); }
export function clear() { downloads.list = going(); tell(); }

/** Yeni tarayıcıdan "Stüdyoya gönder" ile gelen dosya: burada inmiş gibi listede durur. */
export function arrived({ place, size }) {
  const one = { id: `g${Date.now()}${Math.random().toString(36).slice(2, 6)}`, path: place, url: '', state: 'done', got: size, total: size, at: Date.now() };
  downloads.list = [one, ...downloads.list.filter((old) => old.path !== place)];
  tell();
  return one;
}

listen('download', (news) => {
  const old = downloads.list.find((one) => one.id === news.id), was = old?.state;
  if (old) Object.assign(old, news); else downloads.list.unshift({ ...news, at: Date.now() });
  const one = old ?? downloads.list[0];
  tell(news.state !== 'going');
  if (news.state === 'done' && was !== 'done') toast(tx`${fileName(one)} indi`, isSong(one) ? { action: tx('Kütüphaneye al'), run: () => keepSong(one) } : { action: tx('Aç'), run: () => openFile(one) });
});
