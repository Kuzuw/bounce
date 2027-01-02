import { tx } from './words.js';
import { confirmDownload } from './storage.js';
import { call, listen, saveFile } from './backend.js';
import { attempt, baseName, el, icon, iconButton, menu, time, toast } from './dom.js';
import { begin } from './jobs.js';
import { openTap, songPlayer } from './tap.js';
import { placeOf } from './timeline.js';

/** Süren söz işi: { path, bar, texts, text, percent }. Sayfadan çıkınca da sürer, sonucu şarkının kaydına yazılır. */
let running = null;
/** Açık söz panelleri ve sözü elinde tutan sayfalar. */
const panels = new Set(), holders = new Set();
function report(step, percent) {
  if (!running) return;
  Object.assign(running, { text: running.texts[step] ?? '', percent });
  running.bar.step(percent, tx`%${percent}, ${running.text}`);
  for (const one of panels) one.tell();
}
listen('lyrics-progress', (progress) => report(...progress));
/** `holder`: { path, take(sözler) }. Şarkı o sayfada açıkken söz kayda değil ona verilir; bırakan işlevi döndürür. */
export function hold(holder) { holders.add(holder); return () => holders.delete(holder); }
async function deliver(path, value) {
  const open = [...holders].filter((one) => one.path === path);
  for (const one of open) one.take(value);
  if (!open.length) await call('project_save', { path, project: { ...await call('project_load', { path }), lyrics: value } });
  for (const one of panels) if (one.path === path) one.fill(value);
}

const QUALITIES = {
  usta: [tx('En doğru'), tx('Vokali beatten ayırır, en büyük modelle üç ayrı biçimde dinler. 4 GB ekran kartı yeter.')],
  denge: [tx('Dengeli'), tx('Vokali ayırır, daha küçük modelle üç ayrı biçimde dinler')],
  hizli: [tx('Hızlı'), tx('Vokali ayırmaz; ekran kartı olmayan bilgisayarlar için')],
};
/** Bundan az emin olunan kelimenin altı çizilir. */
export const UNSURE = 0.5;
const LANGUAGES = [['auto', tx('Dili kendin bul')], ['tr', tx('Türkçe')], ['en', tx('İngilizce')], ['es', tx('İspanyolca')], ['de', tx('Almanca')], ['fr', tx('Fransızca')]];

/** Kulağa aynı gelen yazılar aynı sayılır: büyük küçük harf ve noktalama fark etmez. */
const sound = (text) => text.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const textOf = (line) => line.map((word) => word.text).join(' ');

/**
 * Satırın yazısı değişince: kalan kelimeler yerinden oynamaz, değişenler onların arasına girer.
 * Asıl yerlerini sonra `snap` sesten bulur.
 */
export function retime(line, text) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const [a, b] = [line.map((word) => sound(word.text)), words.map(sound)];
  // En uzun ortak kelime dizisi.
  const long = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let k = b.length - 1; k >= 0; k--) long[i][k] = a[i] === b[k] ? long[i + 1][k + 1] + 1 : Math.max(long[i + 1][k], long[i][k + 1]);
  const out = [];
  for (let i = 0, k = 0; k < b.length || i < a.length;) {
    if (i < a.length && k < b.length && a[i] === b[k]) { out.push(line[i].text === words[k] ? line[i] : { ...line[i], text: words[k] }); i++; k++; continue; }
    const [fromOld, fromNew] = [i, k];
    while ((i < a.length || k < b.length) && !(i < a.length && k < b.length && a[i] === b[k] && long[i][k] === long[i + 1][k + 1] + 1)) {
      if (i < a.length && (k >= b.length || long[i + 1][k] >= long[i][k + 1])) i++; else k++;
    }
    const fresh = words.slice(fromNew, k), gone = line.slice(fromOld, i);
    if (!fresh.length) continue;
    if (fresh.length === gone.length) { out.push(...fresh.map((word, n) => ({ text: word, start: gone[n].start, end: gone[n].end, sure: 1 }))); continue; }
    const before = out.at(-1)?.end ?? line[0].start, after = line[i]?.start ?? line.at(-1).end;
    const start = gone[0]?.start ?? before, end = Math.max(gone.at(-1)?.end ?? after, start + 0.12 * fresh.length);
    const letters = fresh.reduce((sum, word) => sum + word.length + 1, 0);
    let at = start;
    for (const word of fresh) { const from = at; at += ((end - start) * (word.length + 1)) / letters; out.push({ text: word, start: from, end: at, sure: 1 }); }
  }
  return out;
}

/** Sözleri vokalde harf harf arayıp yerine oturtur; şarkı daha önce dinlenmediyse null. */
export async function snap(path, lines, reach, { language = 'tr', quick = true } = {}) {
  const plain = lines.map((line) => line.map(({ text, start, end, sure, maybe }) => ({ text, start, end, sure: sure ?? 1, ...(maybe && { maybe }) })));
  return call('lyrics_align', { path, lines: plain, language, reach, quick });
}

const spanOf = (lines) => { const words = lines.flat(); return [Math.min(...words.map((word) => word.start)), Math.max(...words.map((word) => word.end))]; };
/** `fresh` satırları kendi aralığındaki eski sözlerin yerine geçer. */
export function merge(lines, fresh) {
  if (!fresh.length) return lines;
  const [from, to] = spanOf(fresh);
  const outside = (word) => word.end <= from + 0.05 || word.start >= to - 0.05;
  return [...lines.map((line) => line.filter(outside)).filter((line) => line.length), ...fresh].sort((a, b) => a[0].start - b[0].start);
}
export const moved = (lines, by) => lines.map((line) => line.map((word) => ({ ...word, start: word.start + by, end: word.end + by })));

/**
 * Sözler. Zamanlar orijinal dosyaya göre saklanır; şarkıyı sonradan kesmek
 * sözleri kaydırmaz, atılan yerin sözleri de dışa aktarılmaz.
 */
export function panel(editor) {
  const element = el('section.panel');
  const { path } = editor.track, name = baseName(editor.track.name);
  let spans = [], lit, closed = false;
  const busy = () => running?.path === path;
  /** Panel kapalıysa haberin hangi şarkıdan geldiği de söylenir. */
  const say = (text, options) => toast([...panels].some((one) => one.path === path) ? text : `${name}: ${text}`, options);

  const lines = () => editor.value?.lines ?? [];
  const setLines = (next) => editor.set({ ...editor.value, lines: next.filter((line) => line.length) });

  /** Zaman çizgisindeki yerleriyle, sırayla; kesilmiş kelimeler düşer. */
  function placed() {
    return lines()
      .map((line) => line
        .map((word) => ({ text: word.text, start: placeOf(editor.clips, word.start), length: word.end - word.start }))
        .filter((word) => word.start !== undefined))
      .filter((line) => line.length)
      .sort((a, b) => a[0].start - b[0].start);
  }

  const stamp = (seconds, comma) => {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const pad = (value, size = 2) => String(value).padStart(size, '0');
    return comma
      ? `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`
      : `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}.${pad(Math.floor((ms % 1000) / 10))}`;
  };
  const formats = {
    lrc: () => placed().map((line) => `[${stamp(line[0].start)}]${line.map((word) => word.text).join(' ')}`).join('\n'),
    srt: () => placed().map((line, i) => {
      const last = line.at(-1);
      return `${i + 1}\n${stamp(line[0].start, true)} --> ${stamp(last.start + last.length, true)}\n${line.map((word) => word.text).join(' ')}\n`;
    }).join('\n'),
    txt: () => placed().map((line) => line.map((word) => word.text).join(' ')).join('\n'),
  };
  async function save(format) {
    const saved = await attempt(() => saveFile(`${baseName(editor.track.name)}.${format}`, `${formats[format]()}\n`));
    if (saved) toast(tx`Sözler ${format.toUpperCase()} olarak kaydedildi`);
  }

  // --- Çıkarma ---
  const language = el('select', { ariaLabel: tx('Şarkının dili') }, LANGUAGES.map(([value, name]) => el('option', { value }, name)));
  language.value = localStorage.getItem('soz-dili') ?? 'auto';
  language.onchange = () => localStorage.setItem('soz-dili', language.value);
  const quality = el('select', { ariaLabel: tx('Söz kalitesi') });
  const note = el('p.dim');
  const meter = el('progress', { max: 100, value: 0 });
  const working = el('div.panel', { hidden: true }, note, meter, el('div', {}, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur'))));
  const start = el('button.main', { onclick: () => extract() });
  const known = el('textarea.known', {
    rows: 4, value: editor.value?.text ?? '', ariaLabel: tx('Elindeki sözler'),
    placeholder: tx('Sözler sende varsa buraya yapıştır. Yazım birebir seninki kalır, ben her kelimeyi vokale oturturum. Nakaratı bir kez yazman yeter.'),
    oninput: () => { nameStart(); editor.set({ ...editor.value, lines: lines(), text: known.value }); },
  });
  const nameStart = () => { start.textContent = known.value.trim() ? tx('Şarkıya oturt') : lines().length ? tx('Yeniden çıkar') : tx('Sözleri çıkar'); start.className = lines().length && !known.value.trim() ? '' : 'main'; };

  /** `id`: gereken paket. İnmemişse sorar, indirir; sonra `job` çalışır, ilerlemesi görünür. */
  async function work(id, title, ask, job) {
    const chosen = (await attempt(() => call('lyrics_status')))?.find((one) => one.id === id);
    if (!chosen || busy()) return;
    if (running) return toast(tx('Önce süren iş bitsin'));
    if (!ask()) return;
    if (chosen.missing_mb && !await confirmDownload(title, chosen.missing_mb)) return;
    if (running) return;
    const size = chosen.missing_mb >= 1000 ? `${(chosen.missing_mb / 1000).toFixed(1)} GB` : `${chosen.missing_mb} MB`;
    const texts = {
      download: tx`${title} iniyor (${size}). Yalnızca ilk seferde.`, check: tx('İnen dosya doğrulanıyor…'),
      split: tx('Vokal beatten ayrılıyor…'), 'split-cpu': tx('Vokal beatten ayrılıyor. Ekran kartı kullanılamadı, işlemciyle biraz uzun sürer.'),
      listen: tx('Vokal birkaç ayrı biçimde dinleniyor, duyulanlar karşılaştırılacak…'), align: tx('Kelimeler harf harf sese oturtuluyor…'), place: tx('Kelimeler sese oturtuluyor…'),
    };
    running = { path, texts, text: '', percent: 0, bar: begin(tx`${name} sözleri`, () => call('lyrics_cancel')) };
    if (!closed) refresh();
    report(chosen.missing_mb ? 'download' : id === 'zaman' ? 'align' : 'listen', 0);
    await attempt(async () => {
      if (chosen.missing_mb) await call('lyrics_download', { id });
      await job();
    });
    running.bar.end();
    running = null;
    for (const one of panels) one.done();
  }
  const extract = () => work(quality.value, tx('Söz modelleri'), () => !list.childElementCount || confirmReplace(), async () => {
    const [given, chosen] = [known.value, quality.value], text = given.trim();
    const found = await call('lyrics_start', { path, quality: chosen, language: language.value, text });
    if (!found.lines.length) return say(text ? tx('Bu şarkıda vokal duyulmadı') : tx('Sözleri seçemedim. Sözler sendeyse kutuya yapıştır, vokale oturtayım.'), { error: true });
    await deliver(path, { language: found.language, lines: found.lines, text: given, tuned: chosen !== 'hizli' });
    const doubtful = found.lines.flat().filter((word) => word.sure < UNSURE).length;
    if (found.fit === 0) say(tx('Kelimeleri tek tek duyamadım, satırları vokale sırayla dağıttım. Kayan yeri elle düzelt.'), { error: true });
    else if (found.fit !== null && found.fit < 0.45) say(tx('Yapıştırdığın sözler bu şarkıya pek uymadı. Doğru şarkı mı?'), { error: true });
    else if (text) say(tx('Sözler şarkıya oturtuldu'));
    else say(tx`${found.lines.length} satır söz çıktı.${doubtful ? tx` Emin olmadığım ${doubtful} kelimenin altı çizili, tıklayınca öbür duyduklarımı gösteririm.` : ''}`);
  });
  /** Yazıya dokunmadan zamanları yeniden bulur: eski sürümde çıkmış ya da elle yazılmış sözler için. */
  const fixTimes = () => work('zaman', tx('Kelime zamanlayıcı'), () => true, async () => {
    const before = editor.value;
    const found = await snap(path, lines(), 4, { language: before.language, quick: false });
    if (!found) return say(tx('Bu sözleri vokalde bulamadım, zamanları olduğu gibi bıraktım'), { error: true });
    await deliver(path, { ...before, lines: found, tuned: true });
    say(tx('Kelimeler sese oturdu'), { action: tx('Geri al'), run: () => attempt(async () => { await deliver(path, before); for (const one of panels) one.done(); }) });
  });

  let confirmed = false;
  function confirmReplace() {
    if (confirmed) { confirmed = false; return true; }
    toast(tx('Var olan sözlerin yerine yenisi yazılacak'), { action: tx('Devam et'), run: () => { confirmed = true; extract(); } });
    return false;
  }

  async function listQualities() {
    const status = await attempt(() => call('lyrics_status'));
    if (!status || closed) return;
    const saved = [quality.value, localStorage.getItem('soz-kalitesi')].find((id) => QUALITIES[id]) ?? 'usta';
    // Listede vokal ayırıcının kendisi de var, o bir kalite değil.
    quality.replaceChildren(...status.filter(({ id }) => QUALITIES[id]).map(({ id, missing_mb: missing }) =>
      el('option', { value: id, title: QUALITIES[id][1] }, `${QUALITIES[id][0]}${missing ? tx` (${missing >= 1000 ? `${(missing / 1000).toFixed(1)} GB` : `${missing} MB`} iner)` : ''}`)));
    quality.value = saved;
    quality.title = QUALITIES[saved]?.[1] ?? '';
  }
  quality.onchange = () => { localStorage.setItem('soz-kalitesi', quality.value); quality.title = QUALITIES[quality.value][1]; };
  listQualities();

  // --- Elle oturtma ve tekrar eden yerler ---
  let tap = null;
  function openTapping() {
    const shown = visibleLines();
    const text = known.value.trim() || shown.map((line) => line.map((word) => word.text).join(' ')).join('\n');
    const from = Math.max(0, (editor.clips[0]?.start ?? 0) - (editor.onlyPlaced ? 1.5 : 0));
    const leave = () => { tap?.close(); tap = null; refresh(); };
    tap = openTap({
      player: songPlayer(editor.track), before: shown, text, from, close: leave,
      snap: (part, reach) => snap(editor.track.path, part, reach, { language: editor.value?.language }),
      done(fresh, whole) {
        // Görünen satırlar yeniden basıldıysa eskileri, yerleri kaysa bile kalmaz.
        editor.set({ language: 'tr', ...editor.value, lines: merge(whole ? lines().filter((line) => !shown.includes(line)) : lines(), fresh), text: known.value });
        leave();
        toast(tx('Sözler oturdu'));
        copyToEchoes(fresh);
      },
    });
    refresh();
  }
  /** Bu satırların söylendiği yer şarkıda başka nerede geçiyorsa söz oraya da yazılır. */
  async function copyToEchoes(part, asked = false) {
    const [from, to] = spanOf(part);
    const found = await attempt(() => call('song_echoes', { path: editor.track.path, start: Math.max(0, from - 0.3), end: to + 0.3 }));
    if (closed || !found) return;
    if (!found.length) { if (asked) toast(tx('Bu bölümün aynısı şarkıda başka yerde geçmiyor')); return; }
    const write = () => {
      const before = editor.value;
      const next = found.reduce((all, at) => merge(all, moved(part, at - Math.max(0, from - 0.3))), lines());
      setLines(next);
      refresh();
      toast(tx`Söz ${found.length} yere daha yazıldı`, { action: tx('Geri al'), run: () => { editor.set(before); refresh(); } });
    };
    if (asked) return write();
    toast(tx`Bu bölüm şarkıda ${found.length} yerde daha geçiyor: ${found.map((at) => time(at)).join(', ')}`, { action: tx('Oralara da yaz'), run: write });
  }
  /** Satırın kurguda duyulan ilk kelimesi. İlk kelimesi kesimin kıl payı dışında kalan satır kesilmiş sayılmaz. */
  const spot = (line) => line.find((word) => placeOf(editor.clips, word.start) !== undefined);
  const visibleLines = () => lines().filter((line) => !editor.onlyPlaced || spot(line) !== undefined);

  // --- Satırlar ---
  const twinsOf = (line) => lines().filter((other) => other === line || sound(textOf(other)) === sound(textOf(line)));
  /**
   * Satırın yazısı değişir, kelimeler sesteki yerine oturur. Aynı satır şarkıda başka yerde de
   * varsa aynı yanlış orada da yapılmıştır, oralar da düzelir.
   */
  async function rewrite(line, said) {
    const same = said ? twinsOf(line) : [line];
    const all = lines();
    const draft = all.map((one) => (same.includes(one) ? retime(one, said) : one));
    // Komşu satırlar da gider: kelime onların arasından taşmaz. Geri yalnızca değişenler alınır.
    const kept = draft.filter((one) => one.length);
    const found = said ? await snap(editor.track.path, kept, 1.2, { language: editor.value.language }).catch(() => null) : null;
    if (closed) return;
    const fresh = new Map(all.map((one, i) => [one, same.includes(one) ? found?.[kept.indexOf(draft[i])] ?? draft[i] : one]));
    setLines(lines().map((one) => fresh.get(one) ?? one));
    refresh();
    if (same.length < 2) return;
    toast(tx`Aynı satır ${same.length} yerde düzeldi`, { action: tx('Yalnızca burada'), run: () => {
      const old = new Map(same.filter((one) => one !== line).map((one) => [fresh.get(one), one]));
      setLines(lines().map((one) => old.get(one) ?? one));
      refresh();
    } });
  }
  /** Altı çizili kelime doğruymuş; aynı satırlarda da işaret kalkar. */
  function settleWord(line, index) {
    const same = twinsOf(line);
    setLines(lines().map((one) => (same.includes(one) ? one.map((word, i) => (i === index ? { text: word.text, start: word.start, end: word.end, sure: 1 } : word)) : one)));
    refresh();
  }

  function lineRow(line, index) {
    const text = el('p', { contentEditable: 'plaintext-only', spellcheck: false, role: 'textbox', ariaLabel: tx`${index + 1}. satır` });
    const words = line.map((word) => el(word.sure < UNSURE ? 'span.unsure' : 'span', {}, word.text));
    words.forEach((span, i) => {
      if (line[i].sure >= UNSURE) return;
      span.title = line[i].maybe?.length ? tx('Emin değilim. Tıkla, öbür duyduklarımı göster') : tx('Bundan emin değilim');
      span.onclick = () => menu(span, [
        ...(line[i].maybe ?? []).map((other) => [other, () => rewrite(line, line.map((word, k) => (k === i ? other : word.text)).join(' '))]),
        line[i].maybe?.length > 0 && null,
        [tx('Yazılan doğru'), () => settleWord(line, i)],
      ]);
    });
    text.append(...words.flatMap((span, i) => (i ? [' ', span] : [span])));
    line.forEach((word, i) => spans.push({ start: word.start, end: word.end, span: words[i] }));
    text.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); text.blur(); }
    };
    text.onblur = () => {
      const said = text.textContent.replace(/\s+/g, ' ').trim();
      if (said !== textOf(line)) rewrite(line, said);
    };
    const heard = spot(line), at = heard && placeOf(editor.clips, heard.start);
    return el('div.line', {},
      el('button', { onclick: () => editor.seek(heard.start), disabled: at === undefined, title: at === undefined ? tx('Bu kısım kesilmiş') : tx('Buraya git') }, at === undefined ? 'kesildi' : time(at, 1)),
      text);
  }

  const list = el('div.lyrics');
  const me = {
    path,
    tell() { if (busy()) [note.textContent, meter.value] = [running.text, running.percent]; },
    fill(value) { known.value = value?.text ?? ''; },
    done() { refresh(); listQualities(); },
  };
  panels.add(me);
  function refresh() {
    spans = [];
    lit = undefined;
    if (tap) { element.replaceChildren(tap.element); return; }
    const shown = visibleLines();
    const has = shown.length > 0;
    list.replaceChildren(...shown.map(lineRow));
    const going = busy();
    working.hidden = !going;
    me.tell();
    nameStart();
    element.replaceChildren(...[
      el('div.row.wrap', {}, el('h2', {}, tx('Sözler')), el('span.grow'),
        !going && [language, quality, start,
          has && el(editor.value?.tuned ? 'button' : 'button.main', { onclick: fixTimes, title: tx('Yazıya dokunmaz; her kelimeyi vokalde harf harf arayıp yerine oturtur') }, tx('Zamanları düzelt')), el('button', { onclick: openTapping, title: tx('Şarkı ağır akarken her yeni sözde boşluğa bas; en kesin zamanlama') }, tx('Boşlukla oturt'))],
        has && !going && editor.onlyPlaced && el('button', { onclick: () => copyToEchoes(visibleLines(), true), title: tx('Bu bölümün aynısı şarkıda başka nerede geçiyorsa sözü oraya da yaz') }, tx('Tekrarlara kopyala')),
        has && !going && el('button', { onclick: (event) => menu(event.currentTarget, [[tx('LRC (şarkı sözü dosyası)'), () => save('lrc')], [tx('SRT (altyazı)'), () => save('srt')], [tx('Düz metin'), () => save('txt')]]) }, tx('Dosyaya kaydet'))),
      working,
      has && !going && !editor.value?.tuned && el('p.dim', {}, tx('Bu sözler eski zamanlama ile duruyor. “Zamanları düzelt” her kelimeyi sesteki yerine oturtur, yazdıklarına dokunmaz.')),
      !going && (has ? el('details', { open: Boolean(known.value) && !lines().length }, el('summary', {}, tx('Sözler sende varsa yapıştır')), known) : known),
      has ? list : !going && el('p.dim', {}, tx('Boş bırakırsan vokali beatten ayırıp dinler, sözleri kelime kelime yazar. Hepsi bu bilgisayarda olur, ücretsizdir ve şarkın hiçbir yere gönderilmez.')),
    ].filter(Boolean));
  }

  return {
    element,
    refresh,
    /** `source`: şu an çalan yerin orijinal dosyadaki saniyesi. */
    highlight(source) {
      if (!spans.length) return;
      const next = spans.find((word) => source >= word.start && source < word.end)?.span;
      if (next === lit) return;
      lit?.classList.remove('now');
      lit = next;
      if (!lit) return;
      lit.classList.add('now');
      if (!list.contains(document.activeElement)) lit.scrollIntoView({ block: 'nearest' });
    },
    close() {
      closed = true;
      panels.delete(me);
      tap?.close();
    },
  };
}
