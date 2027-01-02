import { tx } from './words.js';
import { clipLength, load, playClips, release, totalLength } from './audio.js';
import { call } from './backend.js';
import { accent, attempt, bpmName, clearToast, el, icon, keyColor, keyName, lufsName, surface, time, toast } from './dom.js';
import * as lyrics from './lyrics.js';
import { openExport } from './export.js';
import * as player from './player.js';
import { exportStems, resumeStems } from './stems.js';
import * as timeline from './timeline.js';

const BIN = 256;
const HISTORY = 100;

/** Dalga formunun hazır tepe değerleri; çizim her seferinde örnekleri taramasın. */
function measurePeaks(buffer) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const count = Math.ceil(buffer.length / BIN);
  const [low, high] = [new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) {
    let min = 0, max = 0;
    const end = Math.min(buffer.length, (i + 1) * BIN);
    for (const data of channels) {
      for (let k = i * BIN; k < end; k++) {
        const x = data[k];
        if (x < min) min = x;
        else if (x > max) max = x;
      }
    }
    low[i] = min;
    high[i] = max;
  }
  return { low, high, data: channels[0], rate: buffer.sampleRate };
}

export function show(view, track) {
  player.dismiss();
  const editor = createEditor(view, track);
  return () => editor.close();
}

function createEditor(view, track) {
  const analysis = track.analysis;
  let buffer, peaks, handle, frame, saving;
  let project = { clips: timeline.whole(analysis?.seconds ?? 1), lyrics: null };
  let undo = [], redo = [];
  let playhead = 0, selection = null, picked = null;
  let zoom = 1, offset = 0;
  let closed = false, dirty = false;

  const canvas = el('canvas', { tabIndex: 0, ariaLabel: tx('Dalga formu. Boşluk çalar, S böler, Delete seçileni siler.') });
  const head = el('div.playhead');
  const scroller = el('input.wave-scroll', { type: 'range', min: 0, max: 1, step: 'any', value: 0, ariaLabel: tx('Dalga formunda kaydır'), oninput() { offset = Number(scroller.value) * hidden(); draw(); } });
  const clock = el('span', {}, '0:00.0');
  const playButton = el('button.play', { ariaLabel: tx('Çal'), onclick: toggle }, icon('play'));
  const undoButton = el('button', { onclick: () => travel(undo, redo), title: 'Ctrl+Z' }, tx('Geri al'));
  const redoButton = el('button', { onclick: () => travel(redo, undo), title: 'Ctrl+Y' }, tx('Yinele'));
  const snap = el('input', { type: 'checkbox', checked: analysis?.tempo?.confidence > 0.25 });
  const inspector = el('div.panel');
  const status = el('span.dim');

  const total = () => totalLength(project.clips);
  const visible = () => total() / zoom;
  const hidden = () => Math.max(0, total() - visible());
  const toX = (t) => ((t - offset) / visible()) * canvas.clientWidth;
  const toTime = (x) => Math.min(total(), Math.max(0, offset + (x / canvas.clientWidth) * visible()));

  // --- Değişiklikler ---
  function change(clips, message) {
    if (clips === project.clips) return;
    if (!clips.length) return toast(tx('Şarkının tamamı silinemez'));
    undo.push(project.clips);
    if (undo.length > HISTORY) undo.shift();
    redo = [];
    apply(clips);
    if (message) toast(message, { action: tx('Geri al'), run: () => travel(undo, redo) });
  }

  function apply(clips) {
    const playing = handle?.playing;
    handle?.stop();
    project = { ...project, clips };
    clearToast();
    selection = null;
    if (picked !== null && picked >= clips.length) picked = null;
    playhead = Math.min(playhead, total());
    offset = Math.min(offset, hidden());
    save();
    refresh();
    if (playing) start();
  }

  function travel(from, to) {
    if (!from.length) return;
    to.push(project.clips);
    apply(from.pop());
  }

  /** Yazma, son değişiklikten yarım saniye sonra bir kez yapılır. */
  function save() {
    dirty = true;
    clearTimeout(saving);
    saving = setTimeout(write, 500);
  }
  function write() {
    clearTimeout(saving);
    if (!dirty) return;
    dirty = false;
    attempt(() => call('project_save', { path: track.path, project }));
  }

  // --- Çalma ---
  function start() {
    if (!buffer) return;
    if (playhead >= total() - 0.02) playhead = 0;
    handle = playClips(buffer, project.clips, playhead, {
      onend(ended) {
        playhead = ended ? 0 : handle.position;
        playButton.replaceChildren(icon('play'));
        playButton.ariaLabel = tx('Çal');
        movePlayhead();
      },
    });
    playButton.replaceChildren(icon('pause'));
    playButton.ariaLabel = tx('Duraklat');
    if (!frame) follow();
  }
  function toggle() {
    if (handle?.playing) handle.stop();
    else start();
  }
  function follow() {
    frame = undefined;
    if (!handle?.playing || closed) return;
    playhead = handle.position;
    if (playhead > offset + visible() || playhead < offset) {
      offset = Math.min(hidden(), playhead);
      draw();
    }
    movePlayhead();
    frame = requestAnimationFrame(follow);
  }
  function movePlayhead() {
    head.style.transform = `translateX(${toX(playhead)}px)`;
    clock.textContent = `${time(playhead, 1)} / ${time(total(), 1)}`;
    words.highlight(timeline.locate(project.clips, playhead)?.source);
  }
  function seek(to) {
    const playing = handle?.playing;
    handle?.stop();
    playhead = Math.min(total(), Math.max(0, to));
    if (playing) start();
    movePlayhead();
  }

  // --- Çizim ---
  function draw() {
    if (closed) return;
    scroller.hidden = zoom === 1;
    scroller.value = hidden() ? offset / hidden() : 0;
    const { g, width, height } = surface(canvas);
    const ruler = 22;
    const middle = ruler + (height - ruler) / 2;
    const tall = (height - ruler) / 2 - 6;
    const perPixel = visible() / width, tint = keyColor(analysis?.key, 0.9);

    if (selection) {
      g.fillStyle = '#ffffff1f';
      g.fillRect(toX(selection[0]), ruler, toX(selection[1]) - toX(selection[0]), height);
    }
    let begin = 0;
    project.clips.forEach((clip, index) => {
      const length = clipLength(clip);
      const [left, right] = [toX(begin), toX(begin + length)];
      if (right >= 0 && left <= width) {
        if (index === picked) {
          g.fillStyle = `${accent()}14`;
          g.fillRect(left, ruler, right - left, height);
        }
        if (peaks) {
          const gain = 10 ** (clip.gain_db / 20);
          g.fillStyle = index === picked ? accent() : tint;
          for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, right); x++) {
            const local = offset + x * perPixel - begin;
            const [min, max] = range(clip.start + local, clip.start + Math.min(length, local + perPixel));
            const fade = Math.min(1, clip.fade_in ? local / clip.fade_in : 1, clip.fade_out ? (length - local) / clip.fade_out : 1);
            const level = gain * Math.max(0, fade) * tall;
            const top = middle - Math.min(tall, max * level);
            g.fillRect(x, top, 1, Math.max(1, middle - Math.max(-tall, min * level) - top));
          }
        }
        g.fillStyle = '#4a4e5b';
        if (index) g.fillRect(Math.round(left), ruler, 1, height);
        const label = sectionAt(clip);
        if (label && right - left > 60) {
          g.fillStyle = '#a0a2ad';
          g.font = '12px "Instrument Sans", sans-serif';
          g.save();
          g.beginPath();
          g.rect(left, 0, right - left - 4, height);
          g.clip();
          g.fillText(label, Math.max(6, left + 6), height - 8);
          g.restore();
        }
      }
      begin += length;
    });
    drawRuler(g, width, ruler);
    movePlayhead();
  }

  function range(from, to) {
    const { low, high, data, rate } = peaks;
    let [min, max] = [0, 0];
    const [a, b] = [Math.floor(from * rate), Math.max(Math.ceil(to * rate), Math.floor(from * rate) + 1)];
    if (b - a < BIN * 2) {
      for (let i = Math.max(0, a); i < Math.min(data.length, b); i++) {
        if (data[i] < min) min = data[i];
        else if (data[i] > max) max = data[i];
      }
    } else {
      for (let i = Math.max(0, Math.floor(a / BIN)); i < Math.min(low.length, Math.ceil(b / BIN)); i++) {
        if (low[i] < min) min = low[i];
        if (high[i] > max) max = high[i];
      }
    }
    return [min, max];
  }

  function drawRuler(g, width, height) {
    const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((size) => (size / visible()) * width > 70) ?? 300;
    g.fillStyle = '#8b8e9b';
    g.font = '11px "Instrument Sans", sans-serif';
    for (let t = Math.ceil(offset / step) * step; t < offset + visible(); t += step) {
      const x = toX(t);
      g.fillRect(x, height - 5, 1, 5);
      g.fillText(time(t, step < 1 ? 1 : 0), x + 4, height - 8);
    }
  }

  function sectionAt(clip) {
    // Bölümün çoğu parçanın içindeyse ve parça bölümden pek taşmıyorsa adı odur.
    return analysis?.sections.find((part) => {
      const shared = Math.min(part.end, clip.end) - Math.max(part.start, clip.start);
      return shared > (part.end - part.start) * 0.5 && shared > clipLength(clip) * 0.85;
    })?.label;
  }

  // --- Izgara ---
  function snapped(at) {
    const tempo = analysis?.tempo;
    if (!snap.checked || !tempo) return at;
    const { begin, source } = timeline.locate(project.clips, at);
    const beat = 60 / tempo.bpm;
    const grid = tempo.first_bar + Math.round((source - tempo.first_bar) / beat) * beat;
    const result = at + grid - source;
    // Sekiz pikselden uzaktaki vuruş, kullanıcının niyetini bozmasın.
    return Math.abs(toX(result) - toX(at)) <= 8 && result >= begin ? Math.min(total(), result) : at;
  }

  // --- Fare ---
  canvas.onpointerdown = (event) => {
    if (event.button) return;
    canvas.setPointerCapture(event.pointerId);
    const from = snapped(toTime(event.offsetX));
    let moved = false;
    canvas.onpointermove = (next) => {
      if (!moved && Math.abs(next.offsetX - event.offsetX) < 4) return;
      moved = true;
      const to = snapped(toTime(next.offsetX));
      selection = from < to ? [from, to] : [to, from];
      picked = null;
      refresh();
    };
    canvas.onpointerup = () => {
      canvas.onpointermove = canvas.onpointerup = null;
      if (!moved) {
        selection = null;
        picked = project.clips.length > 1 ? timeline.locate(project.clips, from)?.index ?? null : null;
        seek(from);
        refresh();
      } else if (selection[1] - selection[0] < 0.01) {
        selection = null;
        refresh();
      } else {
        seek(selection[0]);
      }
    };
  };
  canvas.onwheel = (event) => {
    event.preventDefault();
    if (event.ctrlKey) {
      const anchor = toTime(event.offsetX);
      zoom = Math.min(Math.max(1, total() * 20), Math.max(1, zoom * 1.0015 ** -event.deltaY));
      offset = anchor - (event.offsetX / canvas.clientWidth) * visible();
    } else {
      offset += ((event.deltaX || event.deltaY) / canvas.clientWidth) * visible();
    }
    offset = Math.min(hidden(), Math.max(0, offset));
    draw();
  };

  // --- İşlemler ---
  const pickedRange = () => {
    if (selection) return selection;
    if (picked === null) return null;
    const begin = totalLength(project.clips.slice(0, picked));
    return [begin, begin + clipLength(project.clips[picked])];
  };
  const removeRange = () => {
    const range = pickedRange();
    if (!range) return;
    playhead = range[0];
    picked = null;
    change(timeline.remove(project.clips, ...range));
  };
  const keepRange = () => {
    const range = pickedRange();
    if (!range) return;
    picked = null;
    playhead = 0;
    change(timeline.keep(project.clips, ...range));
  };
  const edit = (values) => change(project.clips.map((clip, i) => (i === picked ? { ...clip, ...values } : clip)));
  const shift = (step) => {
    const next = timeline.move(project.clips, picked, step);
    if (next === project.clips) return;
    picked += step;
    change(next);
  };

  async function cutSilences() {
    const regions = await attempt(() => call('track_phrases', { path: track.path }));
    if (closed || !regions) return;
    const next = timeline.intersect(project.clips, regions);
    const saved = total() - totalLength(next);
    if (saved < 0.2) return toast(tx('Kesilecek uzun bir sessizlik yok'));
    change(next, tx`${next.length} parça kaldı, ${time(saved)} sessizlik atıldı`);
  }
  const auto = [
    [tx('Baş ve son boşluğu at'), () => {
      const next = analysis.audible ? timeline.intersect(project.clips, [analysis.audible]) : project.clips;
      const saved = total() - totalLength(next);
      if (saved < 0.02) return toast(tx('Baş ve sonda boşluk yok'));
      change(next, tx`${saved.toFixed(2)} saniye boşluk atıldı`);
    }],
    [tx('Vokaldeki sessizlikleri kes'), cutSilences],
    [tx('Bölümlere ayır'), () => {
      const next = timeline.splitAtSources(project.clips, analysis.sections.slice(1).map((section) => section.start));
      if (next.length === project.clips.length) return toast(tx('Ayrılacak yeni bir bölüm yok'));
      change(next, tx`${next.length} bölüm. Birine tıklayıp taşıyabilir ya da silebilirsin.`);
    }],
    [tx('15 sn kesit'), () => highlight(analysis.highlight_15)],
    [tx('30 sn kesit'), () => highlight(analysis.highlight_30)],
  ];
  function highlight(region) {
    if (!region) return toast(tx('Bu şarkıdan kesit çıkmadı'));
    change([{ start: region.start, end: region.end, gain_db: 0, fade_in: 0, fade_out: 0.4 }], tx`${time(region.start)} – ${time(region.end)} arası seçildi`);
    playhead = 0;
    movePlayhead();
  }

  function exportSong() {
    write();
    const untouched = project.clips.length === 1 && project.clips[0].start === 0 && Math.abs(project.clips[0].end - buffer.duration) < 0.01 && !project.clips[0].gain_db && !project.clips[0].fade_in && !project.clips[0].fade_out;
    openExport([track], { clips: untouched ? undefined : project.clips, project });
  }

  // --- Sağ panel ---
  function refreshInspector() {
    const clip = project.clips[picked];
    const range = pickedRange();
    const number = (name, key, max, step, unit) => {
      const output = el('output', {}, `${clip[key].toFixed(1)}${unit}`);
      return el('label.slider', {}, name, el('input', {
        type: 'range', min: key === 'gain_db' ? -24 : 0, max, step, value: clip[key],
        oninput() { output.textContent = `${Number(this.value).toFixed(1)}${unit}`; },
        onchange() { edit({ [key]: Number(this.value) }); },
      }), output);
    };
    inspector.replaceChildren(...[
      range
        ? [
            el('h2', {}, selection ? tx`Seçim, ${time(range[1] - range[0], 1)}` : `${sectionAt(clip) ?? tx`Parça ${picked + 1}`}, ${time(range[1] - range[0], 1)}`),
            el('div.row.wrap', {},
              el('button', { onclick: removeRange, title: 'Delete' }, tx('Sil')),
              el('button', { onclick: keepRange }, tx('Yalnızca bunu bırak'))),
          ]
        : el('h2', {}, tx('Şarkı')),
      clip && !selection && [
        number(tx('Ses'), 'gain_db', 12, 0.5, ' dB'),
        number(tx('Giriş geçişi'), 'fade_in', Math.min(10, clipLength(clip)), 0.1, ' sn'),
        number(tx('Çıkış geçişi'), 'fade_out', Math.min(10, clipLength(clip)), 0.1, ' sn'),
        el('div.row', {},
          el('button', { onclick: () => shift(-1), disabled: picked === 0 }, tx('Öne al')),
          el('button', { onclick: () => shift(1), disabled: picked === project.clips.length - 1 }, tx('Arkaya al'))),
      ],
      !range && el('dl.facts', {}, [
        ['BPM', bpmName(analysis?.tempo)],
        [tx('Ton'), keyName(analysis?.key)],
        ['LUFS', lufsName(analysis?.loudness)],
        [tx('Tepe'), `${analysis?.loudness.peak_db.toFixed(1)} dB`],
        [tx('Patlama'), analysis?.loudness.clips ? tx`${analysis.loudness.clips} yerde` : tx('Yok')],
        [tx('Biçim'), `${(analysis?.rate ?? 0) / 1000} kHz`],
      ].map(([name, value]) => el('div', {}, el('dt', {}, name), el('dd', {}, value)))),
      !range && project.clips.length === 1 && el('p.dim', {}, tx('Dalga formunda sürükleyerek bir yer seç. Ctrl ve fare tekerleğiyle yakınlaş.')),
    ].flat().filter(Boolean));
  }

  function refresh() {
    undoButton.disabled = !undo.length;
    redoButton.disabled = !redo.length;
    draw();
    refreshInspector();
    words.refresh();
  }

  function keys(event) {
    if (event.target.closest('input:not([type=range],[type=checkbox]), textarea, select, [contenteditable]')) return;
    const ctrl = event.ctrlKey;
    const action = {
      ' ': toggle,
      s: () => !ctrl && change(timeline.split(project.clips, snapped(playhead))),
      Delete: removeRange,
      Backspace: removeRange,
      Home: () => seek(0),
      End: () => seek(total()),
      ArrowLeft: () => seek(playhead - (event.shiftKey ? 5 : 1)),
      ArrowRight: () => seek(playhead + (event.shiftKey ? 5 : 1)),
      Escape: () => { selection = picked = null; refresh(); },
      z: () => ctrl && (event.shiftKey ? travel(redo, undo) : travel(undo, redo)),
      y: () => ctrl && travel(redo, undo),
    }[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!action) return;
    // Odaktaki düğme boşlukla ayrıca basılmasın.
    event.preventDefault();
    action();
  }
  document.addEventListener('keydown', keys);

  function setLyrics(value) { project = { ...project, lyrics: value }; save(); }
  /** Kayıt açılmadan söz yazılırsa kesimler ezilir; o sırada gelen söz doğrudan kayda gider. */
  const letGo = lyrics.hold({ get path() { return buffer && track.path; }, take: setLyrics });
  const words = lyrics.panel({
    track,
    get clips() { return project.clips; },
    get value() { return project.lyrics; },
    set: setLyrics,
    seek(source) {
      const at = timeline.placeOf(project.clips, source);
      if (at !== undefined) seek(at);
    },
  });

  const buttons = auto.map(([name, run]) => el('button', { onclick: run, disabled: true }, name));
  const splitting = el('span.row');
  resumeStems(track, splitting);
  const exportButton = el('button.main', { onclick: exportSong, disabled: true }, tx('Dışa aktar'));
  view.replaceChildren(el('section.page', {},
    el('div.head', {}, el('h1', {}, track.name), status, el('span.grow'), undoButton, redoButton, exportButton),
    el('div.tools', {}, el('span.dim', {}, tx('Otomatik:')), buttons, el('span.gap'),
      el('button', { onclick: () => change(timeline.split(project.clips, snapped(playhead))), title: 'S' }, tx('Buradan böl')),
      el('button', { onclick: () => { picked = null; change(timeline.whole(buffer?.duration ?? total())); } }, tx('Baştan başla')),
      el('span.gap'), el('button', { onclick: () => exportStems(track, splitting), title: tx('Vokal ve altyapı iki ayrı dosya olur. Kesimlerden bağımsız, şarkının tamamı ayrılır.') }, tx('Vokali ayır')),
      el('button', { onclick: () => exportStems(track, splitting, 'four'), title: tx('Vokal, davul, bas ve melodi dört ayrı dosya olur; üst üste koyunca şarkının kendisi çıkar.') }, tx('Dört parçaya ayır')), splitting),
    el('div', {}, el('div.wave', {}, canvas, head), scroller),
    el('div.row', {}, playButton, clock, el('span.grow'), el('label.row', {}, snap, tx('Vuruşa yapış'))),
    el('div.editor-lower', {}, words.element, inspector)));
  const resize = new ResizeObserver(() => draw());
  resize.observe(canvas);
  refresh();

  status.textContent = tx('Açılıyor…');
  attempt(async () => {
    const [saved, loaded] = await Promise.all([call('project_load', { path: track.path }), load(track)]);
    if (closed) return;
    buffer = loaded;
    peaks = measurePeaks(buffer);
    const clips = saved?.clips?.filter((clip) => clip.end <= buffer.duration + 0.01 && clip.end > clip.start);
    project = { clips: clips?.length ? clips : timeline.whole(buffer.duration), lyrics: saved?.lyrics ?? null };
    for (const button of [...(analysis ? buttons : []), exportButton]) button.disabled = false;
    refresh();
  }).finally(() => { status.textContent = ''; });

  return {
    close() {
      closed = true;
      letGo();
      handle?.stop();
      write();
      words.close();
      resize.disconnect();
      document.removeEventListener('keydown', keys);
      release();
    },
  };
}
