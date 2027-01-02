/** Editörün sağındaki "Ses" bölümü: bütün şarkıya uygulanan tını, reverb, hız ve ses yüksekliği. */
import { tx } from './words.js';
import { call } from './backend.js';
import { attempt, bpmName, el, keyName, lufsName, toast } from './dom.js';
import { keyAt, PLAIN, soundOf } from './sound.js';

const signed = (value) => `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
const ROWS = [
  ['bass', tx('Bas'), -12, 12, 0.5, signed],
  ['mid', tx('Orta sesler'), -12, 12, 0.5, signed],
  ['treble', tx('Tiz'), -12, 12, 0.5, signed],
  ['reverb', 'Reverb', 0, 1, 0.01, (value) => tx`%${Math.round(value * 100)}`],
  ['speed', tx('Hız'), 0.5, 1.5, 0.01, (value) => `${value.toFixed(2)}x`],
  ['gain_db', tx('Düzey'), -24, 24, 0.1, signed],
];
const READY = [
  ['Slowed', { speed: 0.85, reverb: 0 }], ['Slowed + reverb', { speed: 0.85, reverb: 0.35 }], ['Sped up', { speed: 1.25, reverb: 0 }],
];
const TARGETS = [[-14, tx('Spotify ve YouTube bu yüksekliğe getirir')], [-11, tx('Dengeli')], [-9, tx('Yüksek, trap ve rap master’ları gibi')]];

/**
 * `editor`: { track, clips, sound, try(sound), set(sound) }. `try` yalnızca duyurur, `set` kaydeder ve geri alınabilir.
 */
export function soundPanel(editor) {
  let turn = 0, waiting, closed = false, shown, working = false;
  const current = () => ({ ...PLAIN, ...editor.sound });
  const rows = Object.fromEntries(ROWS.map(([key, name, min, max, step, say]) => {
    const output = el('output');
    const input = el('input', {
      type: 'range', min, max, step, title: tx('Çift tıklayınca sıfırlanır'),
      oninput() {
        output.textContent = say(Number(this.value));
        // Hız değişince kesimlerin yeri yeniden hesaplanır; sürüklerken değil, bırakınca duyulur.
        if (key !== 'speed') editor.try(soundOf({ ...current(), [key]: Number(this.value) }));
      },
      onchange() { set({ [key]: Number(this.value) }); },
      ondblclick() { set({ [key]: PLAIN[key] }); },
    });
    return [key, { input, output, say, box: el('label.slider', {}, name, input, output) }];
  }));
  const result = el('p.dim'), moved = el('p.dim');
  const bypass = el('input', { type: 'checkbox', onchange() { editor.try(shownSound()); } });
  const reset = el('button.quiet', { onclick: () => { bypass.checked = false; editor.set(null); } }, tx('Sıfırla'));
  const targets = TARGETS.map(([lufs, title]) => el('button', { title, onclick: () => match(lufs) }, `${lufs} LUFS`));
  const original = el('label.check', { title: tx('Çalarken ayarsız hali duyulur; hız aynı kalır') }, bypass, tx('Aslını dinle'));

  /** "Aslını dinle" açıkken hoparlöre giden. */
  const shownSound = () => (bypass.checked ? null : editor.sound);
  const set = (values) => {
    bypass.checked = false;
    editor.set(soundOf({ ...current(), ...values }));
  };

  async function match(target) {
    if (working) return;
    working = true;
    refresh();
    result.textContent = tx('Ölçülüyor…');
    const mine = ++turn, { clips, sound } = editor;
    const found = await attempt(() => call('sound_level', { path: editor.track.path, clips, sound, target }));
    working = false;
    if (closed) return;
    shown = undefined;
    // Ölçüm sürerken kesim ya da ayar değiştiyse bulunan düzey artık ona ait değildir.
    if (!found || mine !== turn || editor.clips !== clips || editor.sound !== sound) return refresh();
    if (found.lufs == null) { refresh(); return toast(tx('Burada ölçülecek ses yok')); }
    set({ gain_db: Math.round(found.gain_db * 10) / 10 });
    if (Math.abs(found.lufs - target) > 0.5) toast(tx`En çok ${lufsName(found)} LUFS’a çıkabildi, fazlası sesi bozar`);
  }

  function measure() {
    clearTimeout(waiting);
    const mine = ++turn, { clips, sound } = editor;
    if (shown?.clips === clips && shown?.sound === sound) return;
    shown = { clips, sound };
    result.textContent = '';
    if (!sound) return;
    result.textContent = tx('Ölçülüyor…');
    waiting = setTimeout(async () => {
      const found = await call('sound_level', { path: editor.track.path, clips, sound, target: null }).catch(() => null);
      if (closed || mine !== turn) return;
      result.textContent = found ? tx`Çıkacak ses: ${lufsName(found)} LUFS, tepe ${found.peak_db.toFixed(1)} dB` : '';
    }, 700);
  }

  function refresh() {
    const sound = current(), can = editor.ready && !working;
    for (const [key, { input, output, say }] of Object.entries(rows)) {
      input.disabled = !can;
      input.value = sound[key];
      output.textContent = say(sound[key]);
    }
    for (const button of [...targets, ...ready]) button.disabled = !can;
    const { tempo, key } = editor.track.analysis ?? {};
    moved.hidden = sound.speed === 1 || bpmName(tempo) === '–';
    moved.textContent = moved.hidden ? '' : tx`Yeni hali: ${Math.round(tempo.bpm * sound.speed)} BPM, ${keyName(keyAt(key, sound.speed))}`;
    reset.hidden = original.hidden = !editor.sound;
    if (!working) measure();
  }

  const ready = READY.map(([name, values]) => el('button', { onclick: () => set(values) }, name));
  const element = el('div.sound', {},
    el('div.row', {}, el('h2.grow', {}, tx('Şarkının sesi')), original, reset),
    el('div.row.wrap', {}, ready),
    ...Object.values(rows).map(({ box }) => box),
    el('div.row.wrap', {}, targets),
    moved, result);
  return { element, refresh, heard: shownSound, close() { closed = true; clearTimeout(waiting); } };
}
