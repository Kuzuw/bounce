/** İndirici ve dönüştürücünün sırası: sayfa kapansa da sürer. Biten dosya İndirilenler'de de görünür. */
import { tx, heard } from './words.js';
import { call, listen } from './backend.js';
import { attempt, toast } from './dom.js';
import { begin } from './jobs.js';
import { hostOf } from './browser/address.js';
import * as files from './browser/downloads.js';
import { bpmName, keyName } from './dom.js';

export const SOUNDS = ['mp3', 'wav', 'flac', 'm4a', 'ogg'];
/** Çubukta indirme düğmesinin çıktığı siteler; ötekiler menüden denenebilir. */
const KNOWN = ['youtube.com', 'youtu.be', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com', 'soundcloud.com', 'pinterest.com', 'facebook.com', 'vimeo.com', 'twitch.tv', 'reddit.com', 'bandcamp.com', 'dailymotion.com'];
export const known = (url) => { const host = hostOf(url); return KNOWN.some((one) => host === one || host.endsWith(`.${one}`)) || /(^|\.)pinterest\./.test(host); };

/** Liste ya da albüm adresi; içinden seçilsin diye sormadan indirilmez. */
export const isList = (url) => /\/(sets|albums?|playlists?)([/?#]|$)/.test(url) || (/(^|\.)youtube\.com$/.test(hostOf(url)) && /\/(@|channel\/|c\/|user\/)/.test(url));

/** Biten şarkı kendiliğinden kütüphaneye geçsin mi? */
export const keeps = { get on() { return localStorage.getItem('indir-sakla') === '1'; }, set on(value) { localStorage.setItem('indir-sakla', value ? '1' : '0'); } };

/**
 * Bir iş: { id, from, name, kind, height, item, cut, state: wait | busy | done | bad, percent, text, place, facts }
 * `item`: sayfadaki kaçıncı video. `cut`: [başı, sonu] saniye. `facts`: bulunan BPM ve ton.
 */
export const queue = [];
export const onchange = new Set();
const tell = () => { for (const run of [...onchange]) run(); };
let working = false, count = 0;

listen('media-step', ({ id, percent, text, name }) => {
  const one = queue.find((job) => job.id === id);
  if (one?.state === 'busy' && name) one.name = name;
  if (one?.state !== 'busy') return;
  Object.assign(one, { percent, text: heard(text) });
  one.bar?.step(percent, percent == null ? one.text : tx`%${Math.round(percent)}, ${one.text}`);
  tell();
});

export const status = () => call('media_status');
/** İndirmeden önce: { title, by, seconds, items }. Yeni bir bakış öncekini durdurur. */
export const look = (url) => call('media_look', { url });
const isLink = (from) => /^https?:\/\//.test(from);
export const nameOf = (from) => (isLink(from) ? hostOf(from) + new URL(from).pathname.replace(/\/$/, '') : from.split(/[\\/]/).pop());

export function add(from, kind, height, { item = null, cut = null, name } = {}) {
  const same = queue.find((one) => one.from === from && one.kind === kind && one.height === height && one.item === item && String(one.cut) === String(cut) && ['wait', 'busy'].includes(one.state));
  if (same) return same;
  const one = { id: `m${Date.now()}-${count++}`, from, name: name || nameOf(from), kind, height, item, cut, state: 'wait', percent: null, text: tx('Sırada') };
  queue.unshift(one);
  tell();
  work();
  return one;
}
export function stop(one) {
  if (one.state === 'busy') call('media_stop').catch(() => {});
  else { queue.splice(queue.indexOf(one), 1); tell(); }
}
export function again(one) { queue.splice(queue.indexOf(one), 1); add(one.from, one.kind, one.height, one); }
export function clear() { queue.splice(0, queue.length, ...queue.filter((one) => ['wait', 'busy'].includes(one.state))); tell(); }

/** Çok uzun kayıtlar belleği doldurmasın diye bakılmaz: yaklaşık 15 dakika. */
const short = (one, size) => size < (['wav', 'flac'].includes(one.kind) ? 260e6 : 40e6);
let measuring = Promise.resolve();
/** BPM ve tonu sırayla bulur; indirme beklemez, bulunamazsa satır öyle kalır. */
function measure(one, path) {
  measuring = measuring.then(() => call('track_analyze', { path })).then(({ analysis }) => {
    const bpm = bpmName(analysis?.tempo), key = keyName(analysis?.key);
    one.facts = [bpm !== '–' && `${bpm} BPM`, key !== '–' && key].filter(Boolean).join(', ');
    tell();
  }).catch(() => {});
}

async function work() {
  if (working) return;
  working = true;
  for (let one; (one = queue.findLast((job) => job.state === 'wait'));) {
    Object.assign(one, { state: 'busy', text: tx('Başlıyor'), bar: begin(one.name, () => stop(one)) });
    one.bar.step(null, one.text);
    tell();
    try {
      const { place, size, rest } = await call('media_make', { id: one.id, from: one.from, kind: one.kind, height: one.height, item: one.item, cut: one.cut });
      Object.assign(one, { state: 'done', place, name: place.split(/[\\/]/).pop(), text: '' });
      const song = SOUNDS.includes(one.kind), others = (rest ?? []).map(files.arrived);
      const file = files.arrived({ place, size });
      one.file = file;
      one.more = others.length;
      if (song && short(one, size)) measure(one, place);
      if (song && keeps.on) for (const each of [file, ...others]) await files.keepSong(each);
      else toast(tx`${one.name} hazır`, song ? { action: tx('Kütüphaneye al'), run: () => files.keepSong(file) } : { action: tx('Aç'), run: () => files.openFile(file) });
    } catch (error) {
      const text = typeof error === 'string' ? error : error?.message ?? tx('Olmadı');
      if (text === 'Durduruldu') queue.splice(queue.indexOf(one), 1);
      else { Object.assign(one, { state: 'bad', text: heard(text) }); toast(text, { error: true }); }
    }
    one.bar.end();
    delete one.bar;
    tell();
  }
  working = false;
}

/** Sitedeyken: indirici kuruluysa hemen sıraya girer, değilse sayfası açılır. */
export async function quick(url, kind, studio) {
  const now = await attempt(status);
  if (!now) return;
  if (!now.ready || isList(url)) return studio('download', url);
  add(url, kind, 1080);
  toast(tx('İndiriliyor, bitince haber veririm'));
}
