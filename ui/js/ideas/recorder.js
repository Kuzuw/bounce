/** Mikrofondan kayıt: ham ses, sonunda 24 bit WAV. Kayıt bitene kadar her şey bellekte durur. */
import { tx } from '../words.js';
import { context, takeOver } from '../audio.js';

let ready;
/**
 * `heard(tepe)` her küçük parçada ses düzeyini bildirir. `click`: metronom BPM'i.
 * Dönen: { rate, seconds(), stop() -> { blob, seconds } | null, device, devices }
 */
export async function record({ deviceId, click, heard }) {
  let stream;
  try {
    // Telefon görüşmesi süzgeçleri müziği bozar, hepsi kapalı.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (error) {
    throw { NotFoundError: tx('Mikrofon bulunamadı'), NotAllowedError: tx('Mikrofon izni yok. Windows Ayarlar, Gizlilik, Mikrofon bölümünden masaüstü uygulamalarına izin ver.'), OverconstrainedError: tx('Seçtiğin mikrofon takılı değil') }[error.name] ?? tx('Mikrofon açılamadı. Başka bir program kullanıyor olabilir.');
  }
  const ctx = context();
  // Çalan şarkı kayda karışmasın.
  takeOver({ stop() {} });
  ready ??= ctx.audioWorklet.addModule('js/ideas/recorder-worklet.js');
  await ready;
  const source = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'kayit', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
  const parts = [];
  let size = 0, timer, beats = 0;
  node.port.onmessage = ({ data }) => {
    parts.push(data);
    size += data.length;
    heard(data.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0));
  };
  source.connect(node);
  if (click) {
    const start = ctx.currentTime + 0.1, gap = 60 / click;
    const plan = () => {
      for (; start + beats * gap < ctx.currentTime + 0.3; beats++) {
        const at = start + beats * gap, tone = new OscillatorNode(ctx, { frequency: beats % 4 ? 1000 : 1500 }), level = new GainNode(ctx, { gain: 0 });
        level.gain.setValueAtTime(0.25, at);
        level.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
        tone.connect(level).connect(ctx.destination);
        tone.start(at);
        tone.stop(at + 0.06);
      }
    };
    plan();
    timer = setInterval(plan, 100);
  }
  return {
    device: stream.getAudioTracks()[0].getSettings().deviceId,
    devices: (await navigator.mediaDevices.enumerateDevices()).filter((one) => one.kind === 'audioinput'),
    seconds: () => size / ctx.sampleRate,
    stop() {
      clearInterval(timer);
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      for (const one of stream.getTracks()) one.stop();
      return size ? { blob: wav(parts, size, ctx.sampleRate), seconds: size / ctx.sampleRate } : null;
    },
  };
}

function wav(parts, size, rate) {
  const bytes = new Uint8Array(44 + size * 3), view = new DataView(bytes.buffer);
  const text = (at, letters) => { for (let i = 0; i < letters.length; i++) bytes[at + i] = letters.charCodeAt(i); };
  text(0, 'RIFF'); view.setUint32(4, 36 + size * 3, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 3, true); view.setUint16(32, 3, true); view.setUint16(34, 24, true);
  text(36, 'data'); view.setUint32(40, size * 3, true);
  let at = 44;
  for (const part of parts) {
    for (const value of part) {
      const whole = Math.round(Math.max(-1, Math.min(1, value)) * 8388607);
      bytes[at++] = whole; bytes[at++] = whole >> 8; bytes[at++] = whole >> 16;
    }
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
