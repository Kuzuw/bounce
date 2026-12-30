/** Mırıldanmadan çıkan notalar: küçük piyano şeridi ve dinleme. */
import { context, takeOver } from '../audio.js';
import { keyColor, surface } from '../dom.js';

export function drawNotes(canvas, notes, key, at = -1) {
  const { g, width, height } = surface(canvas);
  if (!notes?.length) return;
  const zero = notes[0].start, length = notes.at(-1).end - zero;
  const pitches = notes.map((note) => note.pitch), low = Math.min(...pitches) - 2, high = Math.max(...pitches) + 2;
  const step = height / (high - low + 1);
  for (let pitch = low; pitch <= high; pitch++) {
    // Siyah tuşların satırı biraz koyu, piyano gibi.
    if ([1, 3, 6, 8, 10].includes(pitch % 12)) { g.fillStyle = '#ffffff0a'; g.fillRect(0, (high - pitch) * step, width, step); }
    if (pitch % 12 === 0) { g.fillStyle = '#ffffff26'; g.fillRect(0, (high - pitch + 1) * step, width, 1); }
  }
  for (const note of notes) {
    const on = at >= note.start - zero && at < note.end - zero;
    g.fillStyle = on ? '#fff' : keyColor(key, 0.45 + (note.velocity / 127) * 0.55);
    g.beginPath();
    g.roundRect(((note.start - zero) / length) * width, (high - note.pitch) * step + 1, Math.max(3, ((note.end - note.start) / length) * width - 1), Math.max(3, step - 2), 3);
    g.fill();
  }
}

/** Notaları yumuşak bir tuşla çalar; `tick(saniye)` çizim için, bitince -1. */
export function playNotes(notes, tick) {
  const ctx = context(), start = ctx.currentTime + 0.06, zero = notes[0].start, end = notes.at(-1).end - zero;
  const master = new GainNode(ctx, { gain: 0.5 });
  master.connect(ctx.destination);
  const tones = notes.map((note) => {
    const from = start + note.start - zero, to = start + note.end - zero;
    const tone = new OscillatorNode(ctx, { type: 'triangle', frequency: 440 * 2 ** ((note.pitch - 69) / 12) }), level = new GainNode(ctx, { gain: 0 });
    level.gain.setValueAtTime(0, from);
    level.gain.linearRampToValueAtTime(note.velocity / 160, from + 0.01);
    level.gain.setTargetAtTime(0, Math.max(from + 0.02, to - 0.03), 0.03);
    tone.connect(level).connect(master);
    tone.start(from);
    tone.stop(to + 0.2);
    return tone;
  });
  let frame;
  const handle = { playing: true, stop() {
    if (!handle.playing) return;
    handle.playing = false;
    cancelAnimationFrame(frame);
    for (const tone of tones) try { tone.stop(); } catch { /* bitmiş */ }
    setTimeout(() => master.disconnect(), 80);
    tick(-1);
  } };
  takeOver(handle);
  const draw = () => { const at = ctx.currentTime - start; if (at > end + 0.1) return handle.stop(); tick(at); frame = requestAnimationFrame(draw); };
  draw();
  return handle;
}
