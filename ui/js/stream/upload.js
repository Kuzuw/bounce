/** Kütüphanedeki şarkıyı kendi SoundCloud hesabına yükleme. Bilgiler MP3 etiketleriyle ortaktır. */
import { tx } from '../words.js';
import { open as openTab } from '../browser/tabs.js';
import { call, listen } from '../backend.js';
import { coverOf } from '../covers.js';
import { attempt, dialog, el, field, segments, toast } from '../dom.js';
import { coverPicker } from '../export.js';
import { begin } from '../jobs.js';
import * as tags from '../tags.js';

let meter = null;
listen('send-progress', ([place, percent]) => { if (place === 'soundcloud') meter?.step(percent, percent < 100 ? tx`%${percent}` : tx('SoundCloud işliyor')); });

/** "türkçe rap, drill" -> SoundCloud'un etiket yazımı: "türkçe rap" drill */
export const tagLine = (text) => text.split(',').map((one) => one.trim().replaceAll('"', '')).filter(Boolean).map((one) => (one.includes(' ') ? `"${one}"` : one)).join(' ');

export async function openUpload(track, navigate, done = () => {}) {
  const me = await attempt(() => call('sc_me'));
  if (!me) return;
  if (!me.connected) return toast(tx('Önce SoundCloud hesabını bağla'), { action: tx('Bağla'), run: () => navigate('stream') });
  if (meter) return toast(tx('Bir yükleme zaten sürüyor'));
  await attempt(tags.ready);
  let values = { labels: '', about: '', sharing: 'private', download: false, ...tags.of(track) };
  const text = (name, key, props = {}, kind = 'input') => field(name, el(kind, { value: values[key] ?? '', oninput() { values = { ...values, [key]: this.value }; }, ...props }));
  dialog('pick.wide', (close) => [
    el('h2', {}, tx('SoundCloud’a yükle')),
    el('p.dim', {}, tx`${track.name}, ${me.name} hesabına gidecek.`),
    el('div.export-tags', {}, coverPicker(track), el('div.fields', {},
      text(tx('Şarkı'), 'title', { maxLength: 100 }), text(tx('Sanatçı'), 'artist', { maxLength: 100 }), text(tx('Tür'), 'genre', { placeholder: 'Hip-hop & Rap' }), text(tx('Etiketler (virgülle)'), 'labels', { placeholder: tx('türkçe rap, drill') }), text(tx('Açıklama'), 'about', { rows: 3, maxLength: 4000 }, 'textarea'),
      el('div.row.wrap', {}, segments(values.sharing, [['private', tx('Gizli')], ['public', tx('Herkese açık')]], (sharing) => { values = { ...values, sharing }; }, tx('Kim görsün')),
        el('label.row', {}, el('input', { type: 'checkbox', checked: values.download, onchange() { values = { ...values, download: this.checked }; } }), tx('İndirilebilsin'))))),
    el('div.row', {}, el('span.grow'), el('button', { onclick: () => close() }, tx('Vazgeç')), el('button.main', { async onclick() {
      if (!values.title.trim()) return toast(tx('Şarkının adını yaz'));
      close();
      attempt(() => tags.keep(track, values));
      meter = begin(tx`${values.title} yükleniyor`, () => call('sc_upload_stop'));
      const about = [values.about.trim(), [values.bpm && `${values.bpm} BPM`, values.key].filter(Boolean).join(', ')].filter(Boolean).join('\n\n');
      const made = await attempt(async () => call('sc_upload', { path: track.path, cover: await coverOf(track), fields: [
        ['title', values.title], ['artist', values.artist], ['genre', values.genre], ['tag_list', tagLine(values.labels)], ['description', about], ['sharing', values.sharing], ['downloadable', String(values.download)], ['isrc', values.isrc],
      ] }));
      meter.end();
      meter = null;
      if (!made) return;
      toast(tx`${values.title} SoundCloud’da`, { action: tx('Aç'), run: () => openTab(made.permalink_url) });
      done(made);
    } }, tx('Yükle')))]);
}
