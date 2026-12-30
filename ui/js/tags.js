/** Şarkıların adı, sanatçısı, türü: MP3'e, SoundCloud'a ve YouTube'a aynı yerden gider. */
import { call } from './backend.js';
import { baseName, bpmName, keyName } from './dom.js';

let data;
export async function ready() {
  if (data) return;
  const [kept, profile] = await Promise.all(['tags', 'profile'].map((name) => call('data_load', { name }).catch(() => null)));
  data = { base: { artist: profile?.producer ?? '', album: '', genre: '', year: String(new Date().getFullYear()) }, songs: {}, ...kept };
}
/** "gece_yolu_v3 (master).wav" -> "gece yolu". */
export const cleanTitle = (name) => baseName(name).replace(/[_]+/g, ' ').replace(/[\s(\[-]*(?:\bv(?:er)?\.?\s?\d+|\b(?:final|master(?:ed)?|mix(?:down)?|bounce|export|düzenlenmiş)\b)[\s\d)\]]*/gi, ' ').replace(/\s+/g, ' ').trim() || baseName(name);

/** Bir şarkının bütün bilgileri; elle yazılmayan alan ölçümden ve genel bilgiden dolar. */
export function of(track) {
  const { tempo, key } = track.analysis ?? {};
  const bpm = bpmName(tempo);
  return { title: cleanTitle(track.name), ...data.base, bpm: bpm === '–' ? '' : String(Math.round(Number(bpm))), key: key ? keyName(key) : '', isrc: '', comment: '', ...data.songs[track.path] };
}
/** Sanatçı, albüm ve tür bir sonraki şarkı için de hatırlanır. */
export function keep(track, values) {
  const { artist, genre, year } = values;
  data = { base: { ...data.base, artist, genre, year }, songs: { ...data.songs, [track.path]: values } };
  return call('data_save', { name: 'tags', value: data });
}
export const base = () => data.base;
export function keepBase(values) {
  data = { ...data, base: { ...data.base, ...values } };
  return call('data_save', { name: 'tags', value: data });
}
