import { tx, locale } from './words.js';
import { load, playClips, release, stopAll } from './audio.js';
import { call, saveFile, writeFile } from './backend.js';
import { advanced } from './beat/pro.js';
import { clipsOf, build, dress, makeVideo, taggedWav } from './beat/video.js';
import { makePdf } from './beat/pdf.js';
import { FIELDS, KEYS, PROFILE, fill, money, newBeat, textsOf, valuesOf } from './beat/text.js';
import { attempt, el, icon, iconButton, time, toast } from './dom.js';
import { begin } from './jobs.js';
import * as library from './library.js';
import { isFull, modeSwitch } from './mode.js';
import * as player from './player.js';
import { remind } from './reminders.js';
import { CAPTIONS, fontsReady } from './shorts/captions.js';
import * as montage from './montage.js';
import { previewShot } from './shorts/footage.js';
import * as reel from './shorts/reel.js';
import * as packs from './shorts/packs.js';
import { EDITS, FRAMINGS, LOOKS } from './shorts/look.js';
import { drawFrame } from './shorts/render.js';
import { PACKS } from './shorts/scenes.js';
import * as shorts from './shorts/store.js';

const PLACES = shorts.PLACES;
let beats, profile, sales, tab = 'hazirla', openId = null;
/** Açık beatin paketi bellekten inmesin. */
packs.guard((id) => beats?.some((beat) => beat.id === openId && beat.pro?.packs?.includes(id)));
/** Süren üretim; sayfadan çıkınca da sürer. */
let busy = null;
let tall = false;
const chosen = new Set();

async function restore() {
  if (beats) return;
  const [a, b, c] = await Promise.all([...['beats', 'profile', 'sales'].map((name) => call('data_load', { name })), shorts.ready()]);
  beats = a ?? [];
  profile = { ...PROFILE, ...b };
  sales = c ?? [];
}
/** Bir beatten ötekine taşınan her şey; adı, zamanı ve metinleri hariç. */
const styleOf = ({ source, media, look, caption, framing, edit, pro }) => ({ source, media, look, caption, framing, edit, ...(pro && { pro: { ...pro, text: { ...pro.text, words: '' } } }) });
const waiting = {};
/** Yazarken her harfte diske gitmesin. */
function save(name) {
  clearTimeout(waiting[name]);
  waiting[name] = setTimeout(() => {
    attempt(() => call('data_save', { name, value: { beats, profile, sales }[name] }));
    if (name === 'beats') {
      const plan = beats.filter((beat) => beat.at && !PLACES.every(([id]) => beat.done[id])).map((beat) => ({ at: beat.at, title: tx`${beat.name} yayına hazır` }));
      attempt(() => remind('beat', plan));
    }
  }, 400);
}
const localTime = (at) => { const date = new Date(at - new Date(at).getTimezoneOffset() * 60000); return date.toISOString().slice(0, 16); };
const dayName = (at) => new Date(at).toLocaleDateString(locale, { day: 'numeric', month: 'long', weekday: 'short' });
const clock = (at) => new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

export function show(view, visit, wanted, navigate = () => {}) {
  if (typeof wanted === 'string') tab = wanted;
  let closed = false, leave = () => {};
  const body = el('div.beat-body');
  const nav = el('div.head');
  const TABS = { hazirla: [tx('Hazırla'), drawPrepare], takvim: [tx('Takvim'), drawPlan], satis: [tx('Satışlar'), drawSales], ayar: [tx('Bilgilerim'), drawProfile] };
  function draw() {
    if (closed) return;
    leave();
    leave = () => {};
    nav.replaceChildren(el('h1', {}, 'Beat'), el('div.row.page-tabs', {}, Object.entries(TABS).map(([id, [name]]) => el('button.quiet', { 'aria-current': tab === id ? 'page' : null, onclick: () => { tab = id; draw(); } }, name))));
    leave = TABS[tab][1]() ?? leave;
  }
  view.replaceChildren(el('section.page.beat', {}, nav, body));
  if (busy) nav.after(busy.view());

  const field = (name, input) => el('label.field', {}, name, input);
  const choice = (value, list, onchange) => el('select', { onchange() { onchange(this.value); } }, list.map(([id, title]) => el('option', { value: id, selected: id === value }, title)));
  const copy = (text) => attempt(async () => { await navigator.clipboard.writeText(text); toast(tx('Kopyalandı')); });

  // --- Hazırla ---
  const trackOf = (beat) => library.find(beat.path);
  function addBeats() {
    const list = library.all().filter((track) => track.analysis?.audible);
    const picked = new Set();
    const box = el('dialog.pick', {},
      el('h2', {}, tx('Hangi beatler?')),
      el('div.scroll', {}, list.length ? list.map((track) => el('label.row', {}, el('input', { type: 'checkbox', onchange() { this.checked ? picked.add(track) : picked.delete(track); } }), el('span.grow', {}, track.name), el('span.dim', {}, time(track.analysis.seconds)))) : el('p.dim', {}, tx('Kütüphanede şarkı yok. Önce export klasörünü ekle.'))),
      el('div.row', {}, el('span.grow'), el('button', { onclick: () => box.close() }, tx('Vazgeç')), el('button.main', { onclick() {
        const fresh = [...picked].map((track, i) => ({ ...newBeat(track), ...structuredClone(profile.styles?.[0]?.values ?? {}), seed: beats.length + i + 1, channel: profile.channels[0]?.name ?? '' }));
        beats = [...fresh, ...beats];
        openId = fresh[0]?.id ?? openId;
        save('beats');
        box.close();
        draw();
      } }, tx('Ekle'))));
    box.onclose = () => box.remove();
    view.append(box);
    box.showModal();
  }

  function drawPrepare() {
    const beat = beats.find((one) => one.id === openId) ?? beats[0];
    openId = beat?.id ?? null;
    if (!beat) {
      body.replaceChildren(el('div.empty', {}, el('h1', {}, tx('Beatini yayına hazırla')),
        el('p.dim', {}, tx('Beati seç; BPM ve tonu ben doldururum. Sen “type” yazarsın, YouTube videosu, kısa dikey video, başlık, açıklama ve etiketler hazır olur.')),
        el('button.main', { onclick: addBeats }, tx('Beat seç'))));
      return;
    }
    const track = trackOf(beat);
    const change = (values, redraw) => { Object.assign(beat, values); save('beats'); redraw === 'all' ? draw() : redraw ? rebuild() : write(); };

    // Sol: liste
    const count = el('span.dim');
    const tell = () => { count.textContent = chosen.size ? tx`${chosen.size} seçili` : ''; bulk.hidden = !chosen.size; };
    const bulk = el('div.bulk', {},
      el('button', { onclick: () => produce(beats.filter((one) => chosen.has(one.id)), ['yatay', 'dikey']) }, tx('Videolarını yap')),
      el('button', { onclick: async () => {
        const list = beats.filter((one) => chosen.has(one.id)), ready = list.filter((one) => one.files?.yatay);
        if (!ready.length) return toast(tx('Seçtiklerinin videosu yok, önce “Videolarını yap”a bas'));
        if (ready.length < list.length) toast(tx`${list.length - ready.length} beatin videosu yok, onlar atlandı`);
        (await import('./youtube.js')).uploadMany(ready.map(videoOf));
      } }, tx('YouTube’a yükle')),
      el('button', { onclick: () => { tab = 'takvim'; draw(); } }, tx('Takvime dağıt')),
      el('button', { onclick() { beats = beats.filter((one) => !chosen.has(one.id)); chosen.clear(); save('beats'); draw(); } }, tx('Listeden çıkar')));
    const list = el('div.beat-list', {},
      el('div.row', {}, el('button', { onclick: addBeats }, tx('Beat ekle')), el('span.grow'), count),
      el('div.scroll', {}, beats.map((one) => el('div.beat-row', { ariaCurrent: one === beat ? 'true' : null },
        el('input', { type: 'checkbox', checked: chosen.has(one.id), ariaLabel: tx`${one.name} seç`, onchange() { this.checked ? chosen.add(one.id) : chosen.delete(one.id); tell(); } }),
        el('button.quiet', { onclick: () => { openId = one.id; draw(); } }, el('span', {}, one.name), el('span.dim', {}, [one.types, one.at && dayName(one.at)].filter(Boolean).join(', ') || tx('type yazılmadı')))))),
      bulk);
    tell();

    // Orta: bilgiler
    const proBox = el('div');
    let ready = [];
    /** Gelişmiş ayarlar; yalnızca bu kutu yeniden çizilir, kaydırma yerinde kalır. */
    function drawPro() {
      if (!isFull()) return;
      const inside = proBox.closest('.beat-form'), top = inside?.scrollTop;
      proBox.replaceChildren(advanced({
        beat, profile, simple: { seconds: track?.analysis?.seconds ?? 180 }, redraw: drawPro, clips: () => ready, styles: profile.styles ?? [],
        change: (values) => { Object.assign(beat, values); save('beats'); clearTimeout(drawPro.later); drawPro.later = setTimeout(rebuild, 60); },
        montage: sendMontage,
        applyAll() {
          const before = structuredClone(beats), look = styleOf(beat);
          for (const one of beats) if (one !== beat) Object.assign(one, structuredClone(look));
          save('beats');
          toast(tx`${beats.length - 1} beate uygulandı`, { action: tx('Geri al'), run() { beats = before; save('beats'); if (tab === 'hazirla') draw(); } });
        },
        saveStyle() {
          const name = el('input', { placeholder: tx('mesela: karanlık drill'), maxLength: 30, ariaLabel: tx('Stilin adı') });
          const box = el('dialog.pick.small', { onclose() { box.remove(); } }, el('h2', {}, tx('Bu stile ad ver')), el('p.dim', {}, tx('Renk, efekt, yazı, dalga, paket ve tempo saklanır. Yeni eklediğin beatler de son kaydettiğin stille başlar.')), name,
            el('div.row', {}, (profile.styles ?? []).length > 0 && el('button', { onclick() { profile = { ...profile, styles: [] }; save('profile'); box.close(); drawPro(); } }, tx('Kayıtlıları temizle')), el('span.grow'), el('button', { onclick: () => box.close() }, tx('Vazgeç')), el('button.main', { onclick() {
              const title = name.value.trim();
              if (!title) return name.focus();
              profile = { ...profile, styles: [{ name: title, values: structuredClone(styleOf(beat)) }, ...(profile.styles ?? []).filter((one) => one.name !== title)] };
              save('profile');
              box.close();
              drawPro();
              toast(tx`${title} kaydedildi`);
            } }, tx('Kaydet'))));
          document.body.append(box);
          box.showModal();
        },
      }));
      if (inside) inside.scrollTop = top;
    }
    async function sendMontage(vertical) {
      const clips = await attempt(() => clipsOf(beat, () => {}));
      if (!clips || !track) return;
      if (!clips.some((clip) => clip.path)) return toast(tx('Seçili görüntüyü Bounce çiziyor, dosyası yok. Bir film paketi ya da kendi videonu seç.'));
      const { version, scene } = build(beat, profile, track.analysis, clips, vertical, buffer);
      montage.send({ name: `${beat.name}${vertical ? tx(' kısa') : ''}`, song: track.path, part: scene.part, cuts: version.cuts, clips, lines: scene.lines, beats: vertical ? scene.beats.filter((one) => one.bar).map((one) => one.at) : [], size: vertical ? [1080, 1920] : [1920, 1080] });
      navigate('montage');
    }
    const input = (key, props = {}) => el('input', { value: beat[key], oninput() { change({ [key]: this.value }, key === 'name'); }, ...props });
    const form = el('div.scroll.beat-form', {},
      field(tx('Beat adı'), input('name', { maxLength: 60 })),
      field(tx('Type (birden çoksa virgülle)'), input('types', { placeholder: 'Travis Scott, Don Toliver', oninput() { change({ types: this.value }); body.querySelector('.beat-row[aria-current] .dim').textContent = this.value || tx('type yazılmadı'); } })),
      el('div.row.top', {}, field('BPM', input('bpm', { inputMode: 'numeric', size: 5, title: tx('Yarısı ya da iki katı için çift tıkla'), ondblclick() { const bpm = Number(this.value); if (!bpm) return; this.value = bpm > 120 ? Math.round(bpm / 2) : bpm * 2; change({ bpm: this.value }, true); } })), field(tx('Ton'), choice(beat.key, [['', tx('Belirsiz')], ...KEYS.map((key) => [key, key])], (key) => change({ key }))), field('Detune', input('detune', { type: 'number', min: -100, max: 100, placeholder: '0' }))),
      field(tx('Kanal'), choice(beat.channel, [['', profile.channels.length ? tx('Seçilmedi') : tx('Bilgilerim’den kanal ekle')], ...profile.channels.map(({ name }) => [name, name])], (channel) => change({ channel }))),
      field(tx('Yayın zamanı'), el('input', { type: 'datetime-local', value: beat.at ? localTime(beat.at) : '', onchange() { change({ at: this.value ? new Date(this.value).getTime() : null }, 'all'); } })),
      el('div.row', {}, el('h2.grow', {}, 'Video'), modeSwitch(draw)),
      ...(isFull() ? [proBox] : [
      field(tx('Görüntü'), choice(beat.source, [...PACKS.map(([id, name]) => [id, name]), ['benim', beat.media.length ? tx`Kendi görüntülerim (${beat.media.length})` : tx('Kendi videom ya da kapağım…')]], async (source) => {
        if (source !== 'benim') return change({ source }, true);
        const files = await attempt(() => call('media_pick'));
        change(files?.length ? { source, media: files } : {}, 'all');
      })),
      field(tx('Görünüm'), choice(beat.look, LOOKS, (look) => change({ look }, true))),
      field(tx('Beat adının yazısı'), choice(beat.caption, CAPTIONS, (caption) => change({ caption }, true))),
      field(tx('Kadraj'), choice(beat.framing, FRAMINGS, (framing) => change({ framing }, true))),
      field(tx('Hareket'), choice(beat.edit, EDITS, (edit) => change({ edit }, true))),
      el('button', { onclick: () => change({ seed: beat.seed + 1 }, true) }, tx('Başka dizilim dene'))]));

    // Sağ: önizleme ve metinler
    const canvas = el('canvas', { width: 640, height: 360, ariaLabel: tx('Video önizlemesi') });
    const screen = el('div.screen', {}, canvas);
    drawPro.done = false;
    drawPro();
    const playButton = el('button.play', { ariaLabel: tx('Çal veya duraklat'), disabled: !track });
    let made, playing = null, position = track?.analysis?.highlight_15?.start ?? 0, buffer, frame, drawn = 0, cost = 0;
    const paint = () => { if (made) drawFrame(canvas.getContext('2d'), canvas.width, canvas.height, made.version, Math.max(0, (playing?.position ?? position) - made.scene.part.start), made.scene, made.shot); };
    async function rebuild() {
      write();
      if (!track) return;
      const clips = await attempt(() => clipsOf(beat, () => {}));
      if (closed || !clips || openId !== beat.id) return;
      await fontsReady;
      ready = clips;
      // Kesimler duyulan vuruşa oturur, dalga ve nabız sesin kendisinden çizilir.
      buffer ??= await attempt(() => load(track));
      if (closed || openId !== beat.id) return;
      const { version, scene } = build(beat, profile, track.analysis, clips, tall, buffer);
      const dressed = await attempt(() => dress(beat, scene, buffer));
      if (closed || openId !== beat.id) return;
      made?.shot.close();
      made = { version, scene: dressed ?? scene, shot: previewShot(clips) };
      [canvas.width, canvas.height] = tall ? [360, 640] : [640, 360];
      screen.classList.toggle('tall', tall);
      position = Math.min(Math.max(position, scene.part.start), scene.part.end - 0.1);
      paint();
      if (!drawPro.done) { drawPro.done = true; drawPro(); }
    }
    const unlisten = reel.listen(() => { if (!playing) paint(); });
    const drawToggle = () => playButton.replaceChildren(icon(playing ? 'pause' : 'play'));
    const tick = (at) => {
      if (!playing) return;
      if (at - drawn > Math.max(33, cost * 1.8)) { drawn = at; const began = performance.now(); paint(); cost = performance.now() - began; }
      frame = requestAnimationFrame(tick);
    };
    playButton.onclick = async () => {
      if (playing) { position = playing.position; playing.stop(); return; }
      buffer ??= await attempt(() => load(track));
      if (!buffer || closed) return;
      playing = playClips(buffer, [{ start: 0, end: buffer.duration, gain_db: 0, fade_in: 0, fade_out: 0 }], position, { onend: () => { playing = null; drawToggle(); } });
      drawToggle();
      frame = requestAnimationFrame(tick);
    };
    drawToggle();
    const areas = {};
    const textField = (key, name, most, rows) => {
      const size = el('span.dim');
      const area = el(rows > 1 ? 'textarea' : 'input', { ...(rows > 1 && { rows }), oninput() { beat.own = { ...beat.own, [key]: this.value }; save('beats'); write(); } });
      areas[key] = { area, size, most };
      return el('div.text-field', {}, el('div.row', {}, el('span', {}, name), size, el('span.grow'),
        el('button.quiet', { title: tx('Elle yazdığını sil, şablona dön'), onclick() { const { [key]: _, ...own } = beat.own; beat.own = own; save('beats'); write(); } }, tx('Şablon')), el('button', { onclick: () => copy(area.value) }, tx('Kopyala'))), area);
    };
    function write() {
      const texts = textsOf(beat, profile);
      for (const [key, { area, size, most }] of Object.entries(areas)) {
        if (area.value !== texts[key]) area.value = texts[key];
        size.textContent = `${texts[key].length}/${most}`;
        size.classList.toggle('warn', texts[key].length > most);
      }
    }
    const right = el('div.scroll.beat-out', {},
      screen,
      el('div.row.wrap', {}, playButton, el('div.switch', { role: 'group', ariaLabel: tx('Önizleme') }, [[false, tx('Yatay')], [true, tx('Dikey')]].map(([value, name]) => el('button', { ariaPressed: tall === value, onclick() { tall = value; for (const one of this.parentNode.children) one.ariaPressed = String(one === this); rebuild(); } }, name))), el(beat.files?.yatay ? 'button' : 'button.main', { disabled: !track, onclick: () => produce([beat], ['yatay', 'dikey']) }, tx('Videoları yap')),
        el('button', { disabled: !track, onclick: () => produce([beat], ['yatay']) }, tx('Yalnız YouTube')), el('button', { disabled: !track, onclick: () => produce([beat], ['dikey']) }, tx('Yalnız dikey')),
        el('button', { disabled: !track || !profile.tag, title: profile.tag ? null : tx('Bilgilerim’den etiket sesini seç'), onclick: () => produce([beat], ['etiketli']) }, tx('Etiketli WAV'))),
      !track && el('p.warn', {}, tx('Bu beatin dosyası kütüphanede bulunamadı. Taşındıysa klasörünü kütüphaneye ekle.')),
      textField('title', tx('YouTube başlığı'), 100, 1), textField('description', tx('Açıklama'), 5000, 7), textField('tags', tx('Etiketler'), 500, 3), textField('social', tx('TikTok ve Instagram yazısı'), 2200, 2),
      el('h2', {}, tx('Yayınla')),
      el('p.dim', {}, beat.files?.yatay ? tx('Video hazır. Site açılınca dosyanın yolu ve yazılar yanında durur.') : tx('Önce “Videoları yap”a bas. Site açılınca dosyanın yolu ve yazılar yanında durur.')),
      el('div.row', {}, el('button.main', { disabled: !beat.files?.yatay, onclick: () => youtube(beat) }, tx('YouTube’a yükle')), beat.sent?.url && el('button.quiet', { onclick: () => attempt(() => call('page_open', { url: beat.sent.url })) }, tx('Yüklenen video'))),
      ...PLACES.map(([id, name, url]) => el('div.row', {},
        el('button', { onclick: () => openPlace(beat, id, name, url) }, id === 'youtube' && beat.channel ? tx`${beat.channel} kanalını aç` : tx`${name} aç`),
        el('label.row', {}, el('input', { type: 'checkbox', checked: Boolean(beat.done[id]), onchange() { change({ done: { ...beat.done, [id]: this.checked ? Date.now() : false } }); } }), tx('Yayınlandı')))));
    body.replaceChildren(el(`div.beat-grid${isFull() ? '.pro-grid' : ''}`, {}, list, form, right));
    drawToggle();
    write();
    rebuild();
    return () => { unlisten(); made?.shot.close(); cancelAnimationFrame(frame); playing?.stop(); };
  }

  /** Siteyi yanında yükleme yardımcısıyla açar. */
  function openPlace(beat, id, name, url) {
    const texts = textsOf(beat, profile), own = id === 'youtube' && profile.channels.find((one) => one.name === beat.channel);
    visit(own ? own.name : name, own?.url || (id === 'youtube' ? 'https://www.youtube.com/upload' : url), {
      title: `${beat.name}, ${name}`, file: id === 'youtube' ? beat.files?.yatay : beat.files?.dikey ?? beat.files?.yatay,
      fields: id === 'youtube' ? [[tx('Başlık'), texts.title], [tx('Açıklama'), texts.description], [tx('Etiketler'), texts.tags]] : [[tx('Yazı'), texts.social]],
      done() { beat.done = { ...beat.done, [id]: Date.now() }; save('beats'); },
    });
  }
  /** Beatin yatay videosu, YouTube'un beklediği biçimde. */
  const videoOf = (beat) => ({ name: beat.name, file: beat.files?.yatay, texts: textsOf(beat, profile), at: beat.at, cover: () => frameOf(beat),
    done(sent) { beat.done = { ...beat.done, youtube: Date.now() }; beat.sent = { id: sent.id, url: sent.url }; save('beats'); if (!closed && tab === 'hazirla' && openId === beat.id) draw(); } });
  const youtube = async (beat) => (await import('./youtube.js')).openUpload(videoOf(beat), () => openPlace(beat, 'youtube', 'YouTube'));
  /** Videonun güzel bir anı, küçük resim olarak. */
  async function frameOf(beat) {
    const track = trackOf(beat);
    if (!track) return null;
    await fontsReady;
    const clips = await clipsOf(beat, () => {}), { version, scene } = build(beat, profile, track.analysis, clips, false);
    const canvas = new OffscreenCanvas(1280, 720), shot = previewShot(clips);
    drawFrame(canvas.getContext('2d'), 1280, 720, version, Math.min(4, (scene.part.end - scene.part.start) / 2), scene, shot);
    shot.close();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    return new Promise((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(blob); });
  }

  /** Seçilen beatlerin dosyalarını tek klasöre sırayla üretir. */
  async function produce(list, kinds) {
    if (busy) return toast(tx('Önce süren iş bitsin'));
    const folder = await attempt(() => call('folder_pick'));
    if (!folder || busy) return;
    stopAll();
    const control = new AbortController(), { signal } = control, total = list.length * kinds.length;
    const bar = busy = begin(tx`${total} beat dosyası hazırlanıyor`, () => control.abort());
    nav.after(bar.view());
    let done = 0, last;
    const began = performance.now();
    const NAMES = { yatay: tx('YouTube videosu'), dikey: tx('dikey video'), etiketli: tx('etiketli WAV') };
    for (const beat of list) {
      const track = trackOf(beat);
      if (!track) { toast(tx`${beat.name}: dosyası bulunamadı`, { error: true }); done += kinds.length; continue; }
      for (const kind of kinds) {
        const step = (value) => bar.step(((done + value) / total) * 100, `${beat.name}, ${NAMES[kind]}`);
        step(0);
        const blob = await attempt(() => (kind === 'etiketli' ? taggedWav(profile, track) : makeVideo(beat, profile, track, kind === 'dikey', { signal, progress: step })));
        if (signal.aborted || !blob) break;
        last = await attempt(() => writeFile(folder, { yatay: `${beat.name} - YouTube.mp4`, dikey: tx`${beat.name} - dikey.mp4`, etiketli: tx`${beat.name} - etiketli.wav` }[kind], blob));
        if (last) { beat.files = { ...beat.files, [kind]: last }; save('beats'); }
        done++;
      }
      if (signal.aborted) break;
      if (kinds.includes('yatay')) {
        const texts = textsOf(beat, profile);
        await attempt(() => writeFile(folder, tx`${beat.name} - yazılar.txt`, `\ufeff${[tx('BAŞLIK'), texts.title, '', tx('AÇIKLAMA'), texts.description, '', tx('ETİKETLER'), texts.tags, '', tx('TIKTOK VE INSTAGRAM'), texts.social].join('\n').replace(/\n/g, '\r\n')}\r\n`));
      }
    }
    bar.end();
    const stopped = signal.aborted;
    busy = null;
    release();
    if (last) toast(tx`${stopped ? tx('Durduruldu, ') : ''}${done} dosya hazır, ${Math.round((performance.now() - began) / 1000)} saniye sürdü`, { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path: last })) });
  }

  // --- Takvim ---
  let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  function drawPlan() {
    const first = new Date(month);
    first.setDate(1 - ((first.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
    const today = new Date().toDateString();
    const turn = (step) => { month = new Date(month.getFullYear(), month.getMonth() + step, 1); drawPlan(); };
    const tomorrow = new Date(Date.now() + 864e5);
    tomorrow.setHours(20, 0, 0, 0);
    const start = el('input', { type: 'datetime-local', value: localTime(tomorrow.getTime()), ariaLabel: tx('İlk yayın') });
    const pace = choice('1', [['1', tx('her gün')], ['2', tx('iki günde bir')], ['3', tx('üç günde bir')], ['7', tx('haftada bir')], ['0.5', tx('günde iki')]], () => {});
    const spread = () => {
      const list = beats.filter((beat) => (chosen.size ? chosen.has(beat.id) : !beat.at));
      if (!list.length || !start.value) return toast(tx('Dağıtılacak beat yok'));
      list.forEach((beat, i) => {
        const at = new Date(start.value);
        // Yaz saati değişse de saat aynı kalsın diye gün gün eklenir.
        const step = i * Number(pace.value);
        at.setDate(at.getDate() + Math.floor(step));
        at.setHours(at.getHours() + (step % 1) * 24);
        beat.at = at.getTime();
      });
      chosen.clear();
      save('beats');
      month = new Date(new Date(start.value).getFullYear(), new Date(start.value).getMonth(), 1);
      drawPlan();
      toast(tx`${list.length} beat takvime dağıtıldı`);
    };
    const late = beats.filter((beat) => beat.at && beat.at < Date.now() && !beat.done.youtube);
    const entry = (beat) => el('button.entry', { className: `entry${beat.done.youtube ? ' done' : beat.at < Date.now() ? ' late' : ''}`, title: `${beat.name}, ${clock(beat.at)}`, onclick: () => { openId = beat.id; tab = 'hazirla'; draw(); } }, `${clock(beat.at)} ${beat.name}`);
    body.replaceChildren(el('div.scroll', {},
      el('div.row.wrap', {}, el('span', {}, chosen.size ? tx`Seçili ${chosen.size} beati` : tx('Zamanı olmayan bütün beatleri')), start, el('span.dim', {}, tx('tarihinden başlayarak')), pace, el('button.main', { onclick: spread }, tx('Dağıt'))),
      el('p.dim', {}, tx('Zamanı gelince Windows bildirimi gelir, Bounce tepside dursa da. Shorts’ta kaydettiğin videolar da burada durur.')),
      late.length > 0 && el('p.warn', {}, tx`Günü geçmiş ${late.length} beat var: ${late.slice(0, 4).map((beat) => beat.name).join(', ')}`),
      el('div.row', {}, iconButton('up', tx('Önceki ay'), () => turn(-1)), el('h2', {}, month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })), iconButton('down', tx('Sonraki ay'), () => turn(1))),
      el('div.month', {}, [tx('Pzt'), tx('Sal'), tx('Çar'), tx('Per'), tx('Cum'), tx('Cmt'), tx('Paz')].map((name) => el('span.dim', {}, name)),
        days.map((day) => el('div.day', { className: `day${day.getMonth() === month.getMonth() ? '' : ' other'}${day.toDateString() === today ? ' today' : ''}` }, el('span.dim', {}, day.getDate()),
          beats.filter((beat) => beat.at && new Date(beat.at).toDateString() === day.toDateString()).sort((a, b) => a.at - b.at).map(entry),
          shorts.data.posts.filter((post) => new Date(post.at).toDateString() === day.toDateString()).sort((a, b) => a.at - b.at).map(postEntry))))));
  }
  const sent = (post) => Object.values(post.done).some(Boolean);
  const postEntry = (post) => el('button.entry', { className: `entry short${sent(post) ? ' done' : post.at < Date.now() ? ' late' : ''}`, title: `${post.name}, ${clock(post.at)}`, onclick: () => openPost(post) }, `${clock(post.at)} ${post.name}`);
  /** Tek videonun yayını: yazısı, zamanı, hangi uygulamalara gitti. */
  function openPost(post) {
    const box = el('dialog.pick', { onclose() { box.remove(); shorts.savePosts(); if (!closed && tab === 'takvim') drawPlan(); } });
    box.append(
      el('h2', {}, post.name),
      field(tx('Yayın zamanı'), el('input', { type: 'datetime-local', value: localTime(post.at), onchange() { if (this.value) post.at = new Date(this.value).getTime(); } })),
      field(tx('Açıklama ve etiketler'), el('textarea', { rows: 4, value: post.text, placeholder: tx('Videonun altına yazılacak yazı'), oninput() { post.text = this.value; } })),
      el('p.dim', {}, tx('Uygulama açılınca videonun yolu ve yazısı yanında hazır durur.')),
      el('div.row.wrap', {}, el('button', { onclick: () => attempt(() => call('track_reveal', { path: post.file })) }, tx('Videoyu göster')), el('button', { onclick: () => copy(post.text) }, tx('Yazıyı kopyala'))),
      ...PLACES.map(([id, name, url]) => el('div.row', {}, el('label.row.grow', {}, el('input', { type: 'checkbox', checked: Boolean(post.done[id]), onchange() { post.done[id] = this.checked; } }), tx`${name}: yüklendi`), el('button', { onclick: () => { box.close(); visit(name, id === 'youtube' ? 'https://www.youtube.com/upload' : url, { title: `${post.name}, ${name}`, file: post.file, fields: [[tx('Yazı'), post.text]], done() { post.done[id] = true; shorts.savePosts(); } }); } }, tx`${name} aç`))),
      el('div.row', {}, el('button', { onclick: () => { shorts.data.posts = shorts.data.posts.filter((one) => one !== post); box.close(); } }, tx('Takvimden çıkar')), el('span.grow'), el('button.main', { onclick: () => box.close() }, tx('Tamam'))));
    document.body.append(box);
    box.showModal();
  }

  // --- Satışlar ---
  function drawSales() {
    const paid = sales.filter((sale) => sale.paid);
    const now = new Date();
    const sum = (list) => { const totals = {}; for (const sale of list) totals[sale.currency] = (totals[sale.currency] ?? 0) + Number(sale.price); return Object.entries(totals).map(([unit, value]) => money(value, unit)).join(' + ') || '0'; };
    const box = (name, value) => el('div.stat', {}, el('span.dim', {}, name), el('b', {}, value));
    const best = Object.entries(Object.groupBy(paid, (sale) => sale.beat)).sort((a, b) => b[1].length - a[1].length)[0];
    const beatInput = choice(beats[0]?.name ?? '', beats.length ? beats.map((beat) => [beat.name, beat.name]) : [['', tx('Önce beat ekle')]], () => {});
    const price = el('input', { type: 'number', min: 0, step: 'any', value: profile.prices[0]?.price ?? 0, size: 6 });
    const license = choice(profile.prices[0]?.name, profile.prices.map((one) => [one.name, one.name]), (name) => { price.value = profile.prices.find((one) => one.name === name).price; });
    const buyer = el('input', { placeholder: tx('Alıcının adı'), required: true, ariaLabel: tx('Alıcı') });
    const contract = async (sale) => {
      const beat = beats.find((one) => one.name === sale.beat) ?? { ...newBeat({ path: '', name: sale.beat }), name: sale.beat };
      const text = fill(profile.contract, { ...valuesOf(beat, profile), buyer: sale.buyer, license: sale.license, terms: sale.terms, price: money(sale.price, sale.currency), date: new Date(sale.at).toLocaleDateString(locale) });
      const file = await attempt(async () => saveFile(tx`${sale.beat} - ${sale.buyer} sözleşme.pdf`, await makePdf(text, tx`${sale.beat} lisans sözleşmesi`)));
      if (file) toast(tx('Sözleşme kaydedildi'), { action: tx('Klasörde göster'), run: () => attempt(() => call('track_reveal', { path: file })) });
    };
    body.replaceChildren(el('div.scroll', {},
      el('div.stats', {}, box(tx('Bu ay'), sum(paid.filter((sale) => { const at = new Date(sale.at); return at.getMonth() === now.getMonth() && at.getFullYear() === now.getFullYear(); }))), box(tx('Toplam'), sum(paid)), box(tx('Ödenmemiş'), sum(sales.filter((sale) => !sale.paid))), box(tx('En çok satan'), best ? `${best[0]} (${best[1].length})` : '–'),
        box(tx('Yayınlanan beat'), beats.filter((beat) => PLACES.some(([id]) => beat.done[id])).length)),
      el('form.row.wrap', { onsubmit(event) {
        event.preventDefault();
        if (!beatInput.value) return;
        sales = [{ id: Date.now(), at: Date.now(), beat: beatInput.value, buyer: buyer.value.trim(), license: license.value, terms: profile.prices.find((one) => one.name === license.value)?.terms ?? '', price: Number(price.value), currency: profile.currency, paid: false }, ...sales];
        save('sales');
        drawSales();
      } }, beatInput, buyer, license, price, el('span.dim', {}, profile.currency), el('button.main', { disabled: !beats.length }, tx('Satış ekle'))),
      !profile.producer && el('p.warn', {}, tx('Sözleşmede adının çıkması için Bilgilerim kısmına yapımcı adını yaz.')),
      sales.length === 0 ? el('p.dim', {}, tx('Satış ekleyince burada durur; tek tıkla sözleşme PDF’i çıkar.')) : el('div', {}, sales.map((sale) => el('div.list-row', {},
        el('span.dim', {}, new Date(sale.at).toLocaleDateString(locale)), el('span', {}, sale.beat), el('span.grow', {}, `${sale.buyer}, ${sale.license}`), el('b', {}, money(sale.price, sale.currency)),
        el('label.row', {}, el('input', { type: 'checkbox', checked: sale.paid, onchange() { sale.paid = this.checked; save('sales'); drawSales(); } }), tx('Ödendi')),
        el('button', { onclick: () => contract(sale) }, tx('Sözleşme')),
        iconButton('close', tx('Satışı sil'), () => { const before = sales; sales = sales.filter((one) => one !== sale); save('sales'); drawSales(); toast(tx('Satış silindi'), { action: tx('Geri al'), run() { sales = before; save('sales'); if (tab === 'satis') drawSales(); } }); }))))));
  }

  // --- Ayarlar ---
  function drawProfile() {
    const set = (key, value) => { profile = { ...profile, [key]: value }; save('profile'); };
    const text = (name, key, rows) => field(name, el(rows ? 'textarea' : 'input', { ...(rows && { rows }), value: profile[key], oninput() { set(key, this.value); } }));
    const rows = (key, make, blank) => el('div.settings-rows', {}, profile[key].map((one, i) => el('div.row', {}, ...make(one, (values) => set(key, profile[key].map((other, k) => (k === i ? { ...other, ...values } : other)))), iconButton('close', tx('Kaldır'), () => { set(key, profile[key].filter((_, k) => k !== i)); drawProfile(); }))),
      el('button', { onclick: () => { set(key, [...profile[key], blank]); drawProfile(); } }, tx('Ekle')));
    body.replaceChildren(el('div.scroll', {}, el('div.settings', {},
      el('div.row.top', {}, text(tx('Yapımcı adın'), 'producer'), text(tx('İletişim (e-posta, Instagram…)'), 'contact')),
      el('h2', {}, tx('YouTube kanalların')), el('p.dim', {}, tx('Beat eklerken hangisine gideceğini seçersin. Adres olarak YouTube Studio’da o kanal açıkken görünen adresi yapıştır; boş kalırsa son açık kanal gelir.')),
      rows('channels', (one, put) => [el('input', { value: one.name, placeholder: tx('Kanal adı'), ariaLabel: tx('Kanal adı'), oninput() { put({ name: this.value }); } }), el('input.grow', { value: one.url, placeholder: 'https://studio.youtube.com/channel/…', ariaLabel: tx('Kanal adresi'), oninput() { put({ url: this.value }); } })], { name: '', url: '' }),
      el('h2', {}, tx('Yapımcı etiketi (tag)')),
      el('div.row.wrap', {}, el('button', { onclick: async () => { const sound = await attempt(() => call('sound_pick')); if (sound) { set('tag', sound); drawProfile(); } } }, profile.tag ? tx('Başka ses seç') : tx('Ses dosyası seç')), el('span', {}, profile.tag?.name ?? tx('Seçilmedi, videolarda etiket duyulmaz')), profile.tag && el('button', { onclick: () => { set('tag', null); drawProfile(); } }, tx('Kaldır'))),
      profile.tag && el('div.row.wrap', {}, field(tx('Kaç ölçüde bir'), choice(String(profile.tagEvery), ['4', '8', '16', '32'].map((one) => [one, one]), (value) => set('tagEvery', Number(value)))),
        el('label.slider', {}, tx('Ses'), el('input', { type: 'range', min: 0.2, max: 1.5, step: 0.05, value: profile.tagGain, oninput() { set('tagGain', Number(this.value)); this.nextSibling.textContent = `${Math.round(this.value * 100)}`; } }), el('output', {}, Math.round(profile.tagGain * 100)))),
      el('h2', {}, tx('Şablonlar')), el('p.dim', {}, tx`Kullanabileceğin alanlar: ${FIELDS}. Boş kalan alanın satırı kendiliğinden düşer.`),
      text(tx('YouTube başlığı'), 'title'), text(tx('Açıklama'), 'description', 9), text(tx('Etiketler, virgülle'), 'tags', 3), text(tx('TikTok ve Instagram yazısı'), 'social', 2), text(tx('Videonun altındaki bilgi satırı'), 'info'),
      el('h2', {}, tx('Lisanslar')), field(tx('Para birimi'), choice(profile.currency, [['$', tx('Dolar')], ['€', 'Euro'], ['₺', tx('Lira')], ['£', tx('Sterlin')]], (value) => set('currency', value))),
      rows('prices', (one, put) => [el('input', { value: one.name, ariaLabel: tx('Lisans adı'), oninput() { put({ name: this.value }); } }), el('input', { type: 'number', min: 0, step: 'any', value: one.price, ariaLabel: tx('Fiyat'), size: 6, oninput() { put({ price: Number(this.value) }); } }), el('input.grow', { value: one.terms, placeholder: tx('Şartlar'), ariaLabel: tx('Şartlar'), oninput() { put({ terms: this.value }); } })], { name: '', price: 0, terms: '' }),
      el('h2', {}, tx('Sözleşme metni')), el('p.dim', {}, tx('Bu yalnızca bir başlangıç metni, hukuki danışmanlık değil. Büyük satışlardan önce bir avukata göster. Ek alanlar: {buyer} {license} {terms} {price} {date}. “# ” ile başlayan satır başlık olur.')),
      text('', 'contract', 16),
      el('div.row', {}, el('button', { onclick() { const before = profile; const { title, description, tags, social, info, contract } = PROFILE; profile = { ...profile, title, description, tags, social, info, contract }; save('profile'); drawProfile(); toast(tx('Metinler ilk haline döndü'), { action: tx('Geri al'), run() { profile = before; save('profile'); if (tab === 'ayar') drawProfile(); } }); } }, tx('Metinleri ilk haline döndür'))))));
  }

  player.dismiss();
  attempt(restore).then(() => {
    if (!beats) return;
    const track = wanted?.track;
    if (track) {
      const known = beats.find((one) => one.path === track.path) ?? { ...newBeat(track), ...structuredClone(profile.styles?.[0]?.values ?? {}), seed: beats.length + 1, channel: profile.channels[0]?.name ?? '' };
      if (!beats.includes(known)) { beats = [known, ...beats]; save('beats'); }
      openId = known.id;
      tab = 'hazirla';
    }
    draw();
  });
  return () => {
    closed = true;
    leave();
    reel.trim(0);
    release();
  };
}
