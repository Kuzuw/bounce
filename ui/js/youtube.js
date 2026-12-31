/** YouTube'a yükleme: ya Bounce kendisi yükler (Google anahtarıyla) ya da Studio açılır, yazılar yanında hazır durur. */
import { tx, locale } from './words.js';
import { call, listen } from './backend.js';
import { attempt, choice, dialog, el, field, iconButton, segments, time, toast } from './dom.js';
import { begin } from './jobs.js';

let meter = null, share = [0, 1];
listen('send-progress', ([place, percent]) => { if (place === 'youtube') meter?.step((share[0] + percent / 100) / share[1] * 100, tx`%${percent}`); });
const passed = () => localStorage.getItem('yt-denetim') === 'gecti';
const page = (name) => attempt(() => call('link_open', { name }));
/** Etiketler virgülle yazılır; YouTube toplam 500 harfe kadar kabul eder. */
export function tagList(text) {
  let left = 500;
  return [...new Set(text.split(',').map((one) => one.trim()).filter(Boolean))].filter((one) => { left -= one.length + (one.includes(' ') ? 3 : 1); return left >= 0; });
}
// Başlık ve açıklamada < > YouTube'un kabul etmediği işaretler.
const plain = (text, most) => text.replace(/[<>]/g, '').slice(0, most);
const videoOf = ({ texts, at }, privacy) => ({ title: plain(texts.title, 100), description: plain(texts.description, 5000), tags: tagList(texts.tags), privacy, publish_at: at && at > Date.now() + 6e4 ? new Date(at).toISOString() : null });

async function sendOne(one, channel, privacy) {
  const video = videoOf(one, privacy);
  const sent = await call('yt_upload', { channel, path: one.file, video, cover: await one.cover?.() ?? null });
  one.done?.(sent);
  if (sent.cover_problem) toast(sent.cover_problem, { error: true });
  return { ...sent, locked: video.privacy !== 'private' && !video.publish_at && sent.privacy === 'private' };
}

/**
 * Tek video için pencere. `one`: { name, file, texts: { title, description, tags }, at, cover(), done(sent) }
 * `studio()` Studio sekmesini yardımcıyla açar.
 */
export async function openUpload(one, studio) {
  let way = passed() ? 'kendisi' : 'studio', privacy = one.at ? 'zaman' : 'public', channels = await attempt(() => call('yt_channels')) ?? [], channel = localStorage.getItem('yt-kanal') ?? '';
  dialog('pick.wide', (close) => {
    const box = el('div.fields'), foot = el('div.row');
    const draw = () => {
      if (!channels.some(({ id }) => id === channel)) channel = channels[0]?.id ?? '';
      if (way === 'studio') {
        box.replaceChildren(el('p', {}, tx('YouTube’un yükleme sayfası Bounce’un içinde açılır. Dosyanın yolu, başlık, açıklama ve etiketler yanında hazır durur; kopyalayıp yapıştırırsın. Her kanalda çalışır, anahtar istemez.')));
        foot.replaceChildren(el('span.grow'), el('button', { onclick: () => close() }, tx('Vazgeç')), el('button.main', { onclick() { close(); studio(); } }, tx('Yükleme sayfasını aç')));
        return;
      }
      box.replaceChildren(...(channels.length ? ready() : door()));
      foot.replaceChildren(el('span.grow'), el('button', { onclick: () => close() }, tx('Vazgeç')), ...(channels.length ? [el('button.main', { onclick() { close(); go(); } }, tx('Yükle'))] : []));
    };
    const warn = () => !passed() && el('div.notice', {}, el('b', {}, tx('Bilmen gereken')), el('p', {}, tx('YouTube, denetiminden geçmemiş bir Google anahtarıyla yüklenen videoyu gizliye kilitler ve sonradan açtırmaz. Yayınlanacak video için ya Studio yolunu kullan ya da önce ücretsiz denetim formunu doldur.')),
      el('div.row.wrap', {}, el('button', { onclick: () => page('youtube-audit') }, tx('Denetim formu')), el('button', { onclick() { localStorage.setItem('yt-denetim', 'gecti'); draw(); } }, tx('Anahtarım denetimden geçti'))));
    const ready = () => [warn(),
      field(tx('Kanal'), el('div.row', {}, choice(channel, channels.map(({ id, name }) => [id, name]), (id) => { channel = id; localStorage.setItem('yt-kanal', id); }), el('button', { onclick: () => join('', '') }, tx('Kanal ekle')), iconButton('trash', tx('Bu kanalı kaldır'), async () => { await attempt(() => call('yt_remove', { id: channel })); channels = await attempt(() => call('yt_channels')) ?? []; draw(); }))),
      field(tx('Yayın'), choice(privacy, [['public', tx('Hemen herkese açık')], ['zaman', one.at ? tx`Zamanlı: ${new Date(one.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}` : tx('Zamanlı (önce yayın zamanı seç)')], ['unlisted', tx('Bağlantısı olan görür')], ['private', tx('Gizli')]], (value) => { privacy = value; })),
      el('p.dim', {}, tx`Başlık: ${one.texts.title}`)].filter(Boolean);
    const door = () => {
      const id = el('input', { placeholder: 'Client ID (….apps.googleusercontent.com)', ariaLabel: 'Client ID', spellcheck: false }), secret = el('input', { type: 'password', placeholder: 'Client Secret', ariaLabel: 'Client Secret' });
      return [warn(), el('ol', {},
        el('li', {}, tx('Google Cloud’da ücretsiz bir proje aç ve YouTube Data API v3’ü etkinleştir. '), el('button.link', { onclick: () => page('google-api') }, tx('Aç'))),
        el('li', {}, tx('İzin ekranını “External” yap ve “Publish app”e bas; test modunda kalırsa bağlantı haftada bir düşer. '), el('button.link', { onclick: () => page('google-consent') }, tx('Aç'))),
        el('li', {}, tx('Kimlik bilgilerinden “OAuth client ID, Desktop app” oluşturup buraya yapıştır. '), el('button.link', { onclick: () => page('google-keys') }, tx('Aç')))), id, secret, el('div', {}, el('button.main', { onclick: () => join(id.value, secret.value) }, tx('Kanalımı bağla'))), note].filter(Boolean);
    };
    const note = el('p.dim', { role: 'status' });
    const join = async (client, secret) => {
      note.replaceChildren(tx('Tarayıcıda Google açıldı, kanalını seçip izin ver. '), el('button.link', { onclick: () => call('login_cancel') }, tx('Vazgeç')));
      const found = await attempt(() => call('yt_connect', { client, secret }));
      note.replaceChildren();
      if (found) { channels = found; draw(); }
    };
    const go = async () => {
      if (meter) return toast(tx('Bir yükleme zaten sürüyor'));
      if (privacy === 'zaman' && !(one.at > Date.now())) return toast(tx('Yayın zamanı geçmiş ya da seçilmemiş'), { error: true });
      share = [0, 1];
      meter = begin(tx`${one.name} YouTube’a yükleniyor`, () => call('yt_stop'));
      const sent = await attempt(() => sendOne({ ...one, at: privacy === 'zaman' ? one.at : null }, channel, privacy === 'zaman' ? 'private' : privacy));
      meter.end();
      meter = null;
      if (!sent) return;
      if (sent.locked) return toast(tx('Video yüklendi ama YouTube gizliye kilitledi, çünkü anahtar denetimden geçmemiş. Yayınlamak için Studio yoluyla yeniden yükle.'), { error: true, action: tx('Videoyu aç'), run: () => attempt(() => call('page_open', { url: sent.url })) });
      toast(tx`${one.name} YouTube’da`, { action: tx('Aç'), run: () => attempt(() => call('page_open', { url: sent.url })) });
    };
    draw();
    return [el('h2', {}, tx`${one.name}, YouTube’a`), segments(way, [['studio', tx('Studio’da yükle')], ['kendisi', tx('Bounce yüklesin')]], (id) => { way = id; draw(); }, tx('Nasıl yüklensin')), box, foot];
  });
}

/** Birden çok video sırayla; zamanı olan o zamana ayarlanır, olmayan hemen yayınlanır. */
export async function uploadMany(list) {
  if (meter) return toast(tx('Bir yükleme zaten sürüyor'));
  const channels = await attempt(() => call('yt_channels')) ?? [];
  const channel = channels.find(({ id }) => id === localStorage.getItem('yt-kanal')) ?? channels[0];
  if (!channel) return toast(tx('Önce bir videonun “YouTube’a yükle” penceresinden kanalını bağla'));
  let stopped = false, sent = 0, locked = 0;
  meter = begin(tx`${list.length} video ${channel.name} kanalına`, () => { stopped = true; call('yt_stop'); });
  const began = performance.now();
  for (const [i, one] of list.entries()) {
    if (stopped) break;
    share = [i, list.length];
    const made = await attempt(() => sendOne(one, channel.id, one.at > Date.now() ? 'private' : 'public'));
    if (made) sent++;
    if (made?.locked) locked++;
    if (!made && !stopped) break;
  }
  meter.end();
  meter = null;
  toast(locked ? tx`${sent} video yüklendi, ${locked} tanesini YouTube gizliye kilitledi (anahtar denetimden geçmemiş)` : tx`${sent} video yüklendi, ${time((performance.now() - began) / 1000)} sürdü`, { error: locked > 0 });
}
