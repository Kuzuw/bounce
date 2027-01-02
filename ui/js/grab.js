/** İndirici ve dönüştürücünün sırası: sayfa kapansa da sürer. Biten dosya İndirilenler'de de görünür. */
import { tx, heard } from './words.js';
import { call, listen } from './backend.js';
import { attempt, toast } from './dom.js';
import { begin } from './jobs.js';
import { hostOf } from './browser/address.js';
import * as files from './browser/downloads.js';

export const SOUNDS = ['mp3', 'wav', 'flac', 'm4a', 'ogg'];
/** Çubukta indirme düğmesinin çıktığı siteler; ötekiler menüden denenebilir. */
const KNOWN = ['youtube.com', 'youtu.be', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com', 'soundcloud.com', 'pinterest.com', 'facebook.com', 'vimeo.com', 'twitch.tv', 'reddit.com', 'bandcamp.com', 'dailymotion.com'];
export const known = (url) => { const host = hostOf(url); return KNOWN.some((one) => host === one || host.endsWith(`.${one}`)) || /(^|\.)pinterest\./.test(host); };

/** Bir iş: { id, from, name, kind, height, state: wait | busy | done | bad, percent, text, place } */
export const queue = [];
export const onchange = new Set();
const tell = () => { for (const run of [...onchange]) run(); };
let working = false, count = 0;

listen('media-step', ({ id, percent, text }) => {
  const one = queue.find((job) => job.id === id);
  if (one?.state !== 'busy') return;
  Object.assign(one, { percent, text: heard(text) });
  one.bar?.step(percent, percent == null ? one.text : tx`%${Math.round(percent)}, ${one.text}`);
  tell();
});

export const status = () => call('media_status');
const isLink = (from) => /^https?:\/\//.test(from);
export const nameOf = (from) => (isLink(from) ? hostOf(from) + new URL(from).pathname.replace(/\/$/, '') : from.split(/[\\/]/).pop());

export function add(from, kind, height) {
  const same = queue.find((one) => one.from === from && one.kind === kind && one.height === height && ['wait', 'busy'].includes(one.state));
  if (same) return same;
  const one = { id: `m${Date.now()}-${count++}`, from, name: nameOf(from), kind, height, state: 'wait', percent: null, text: tx('Sırada') };
  queue.unshift(one);
  tell();
  work();
  return one;
}
export function stop(one) {
  if (one.state === 'busy') call('media_stop').catch(() => {});
  else { queue.splice(queue.indexOf(one), 1); tell(); }
}
export function again(one) { queue.splice(queue.indexOf(one), 1); add(one.from, one.kind, one.height); }
export function clear() { queue.splice(0, queue.length, ...queue.filter((one) => ['wait', 'busy'].includes(one.state))); tell(); }

async function work() {
  if (working) return;
  working = true;
  for (let one; (one = queue.findLast((job) => job.state === 'wait'));) {
    Object.assign(one, { state: 'busy', text: tx('Başlıyor'), bar: begin(one.name, () => stop(one)) });
    one.bar.step(null, one.text);
    tell();
    try {
      const { place, size } = await call('media_make', { id: one.id, from: one.from, kind: one.kind, height: one.height });
      Object.assign(one, { state: 'done', place, name: place.split(/[\\/]/).pop(), text: '' });
      const file = files.arrived({ place, size });
      one.file = file;
      toast(tx`${one.name} hazır`, SOUNDS.includes(one.kind) ? { action: tx('Kütüphaneye al'), run: () => files.keepSong(file) } : { action: tx('Aç'), run: () => files.openFile(file) });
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
  if (!now.ready) return studio('download', url);
  add(url, kind, 1080);
  toast(tx('İndiriliyor, bitince haber veririm'));
}
