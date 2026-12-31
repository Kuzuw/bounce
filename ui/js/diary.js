/** Günlük ve "Sorun bildir". Kayıt bu bilgisayarda durur; rapor ancak kullanıcı kopyalarsa bir yere gider. */
import { call, onSlow, saveFile } from './backend.js';
import { attempt, dialog, el, onfail, toast } from './dom.js';

const waiting = [];
let timer, names = () => [];
const clock = () => new Date().toLocaleString('sv-SE');

/** Şarkı adları rapora girmesin; en uzun ad önce değişir ki parçası kalmasın. */
function mask(text) {
  const songs = [...new Set(names().flatMap((name) => [name, name.replace(/\.[^.]+$/, '')]))].filter((name) => name.length > 2).sort((a, b) => b.length - a.length);
  return songs.reduce((all, name) => all.replaceAll(name, '«şarkı»'), text);
}
export function note(text) {
  waiting.push(`${clock()} ${mask(String(text)).slice(0, 700)}`);
  clearTimeout(timer);
  timer = setTimeout(flush, 1500);
}
/** Günlük yazılamazsa uygulama bundan etkilenmez. */
async function flush() {
  if (waiting.length) await call('diary_note', { lines: waiting.splice(0, 50) }).catch(() => {});
}
const where = (error) => (error?.stack ? ` | ${error.stack.split('\n').slice(0, 5).map((line) => line.trim().replace(/https?:\/\/[^/)]+/, '')).join(' < ')}` : '');

/** `songs`: o an kütüphanede olan şarkı adları. */
export function start(songs) {
  names = songs;
  note(`açıldı, ekran ${innerWidth}x${innerHeight} @${devicePixelRatio}`);
  // Boyut değişince tarayıcının verdiği zararsız uyarı yazılmaz.
  addEventListener('error', (event) => event.message.startsWith('ResizeObserver loop') || note(`HATA ${event.message}${where(event.error)}`));
  addEventListener('unhandledrejection', (event) => note(`HATA ${event.reason?.message ?? event.reason}${where(event.reason)}`));
  onSlow((text) => note(`UYARI ${text}`));
  onfail.add((error) => note(`UYARI ${error?.message ?? error}${where(error)}`));
}

export async function openReport() {
  const what = el('textarea', { rows: 3, ariaLabel: 'Ne oldu?', placeholder: 'Ne yapıyordun, ne oldu? Mesela: Shorts’ta videoyu kaydederken dondu.' });
  const facts = el('textarea.code', { rows: 11, spellcheck: false, ariaLabel: 'Rapora girecek bilgiler', value: 'Toplanıyor…' });
  const copy = el('button.main', { disabled: true }, 'Raporu kopyala'), save = el('button', { disabled: true }, 'Dosya olarak kaydet');
  const text = () => `BOUNCE SORUN RAPORU, ${clock()}\n\nNe oldu: ${what.value.trim() || 'yazılmadı'}\n\n${facts.value}`;
  dialog('pick.wide', (close) => [
    el('h2', {}, 'Sorun bildir'),
    what,
    el('details', {}, el('summary', {}, 'Rapora girecek bilgiler'), el('p.dim', {}, 'Sürüm, bilgisayarın özellikleri ve son hatalar. Şarkı adların, Windows kullanıcı adın ve anahtarların girmez. İstemediğin satırı silebilirsin.'), facts),
    el('p.dim', {}, 'Kopyaladığını Claude ile sohbetine yapıştır. Ekran görüntüsü de iyi olur: Win + Shift + S ile al, sohbete Ctrl + V.'),
    el('div.row', {}, save, el('span.grow'), el('button', { onclick: () => close() }, 'Vazgeç'), copy),
  ]);
  copy.onclick = () => attempt(async () => {
    await navigator.clipboard.writeText(text());
    document.querySelector('dialog[open]')?.close();
    toast('Rapor kopyalandı, sohbete Ctrl + V ile yapıştır');
  });
  save.onclick = () => attempt(async () => { if (await saveFile('Bounce sorun raporu.txt', text())) toast('Rapor kaydedildi'); });
  what.focus();
  await flush();
  const found = await attempt(() => call('diary_facts'));
  facts.value = found ? mask([`Bounce ${found.version}, WebView2 ${found.webview}, ekran ${innerWidth}x${innerHeight} @${devicePixelRatio}`, found.computer, '\nSon olanlar:', found.diary.trim() || 'kayıt yok', found.engine && `\nSöz motorunun son hatası:\n${found.engine.trim()}`].filter(Boolean).join('\n')) : 'Bilgiler okunamadı';
  copy.disabled = save.disabled = false;
}
