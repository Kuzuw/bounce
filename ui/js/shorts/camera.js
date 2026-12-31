/** Kamera çekimi: şarkı çalar, sen söylersin; çekim şarkının hangi anında başladığını bilir. */
import { tx, locale } from '../words.js';
import { call, writeFile } from '../backend.js';
import { context, takeOver } from '../audio.js';
import { attempt, el, time, toast } from '../dom.js';
import { writeMp4 } from './mp4.js';

/** Müzikten bu kadar önce kayıt başlar; kesim tam başa gelirse görüntüsü olur. */
const LEAD = 1;
const COUNT = 3;

/**
 * host: { stage, track, part, buffer, lines(from, to), close(), done({ path, name }, at) }
 * Dönen işlev ekranı kapatır.
 */
export function openCamera({ stage, track, part, buffer, lines, close, done }) {
  let stream, running = null, closed = false, whole = false;
  const video = el('video', { muted: true, playsInline: true, autoplay: true });
  const words = el('div.prompter'), count = el('div.count', { hidden: true }), clock = el('span.dim');
  const cameras = el('select', { ariaLabel: tx('Kamera'), onchange: () => start(cameras.value) });
  const shoot = el('button.main', { disabled: true, onclick: () => (running ? running.stop() : record()) }, tx('Çekime başla'));
  const note = el('p.dim', {}, tx('Kulaklıkla dinle ya da hoparlörden çal, fark etmez: kaydedilen yalnızca görüntü, ses şarkının kendisi. Her çekim ayrı klip olur, istediğin kadar tekrar et.'));

  async function start(deviceId) {
    stream?.getTracks().forEach((one) => one.stop());
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
    } catch (error) {
      note.textContent = error.name === 'NotFoundError' ? tx('Kamera bulunamadı. Telefonla çekip klip olarak ekle, şarkının neresinde olduğunu ben bulurum.') : error.name === 'NotAllowedError' ? tx('Kamera izni yok. Windows Ayarlar, Gizlilik, Kamera bölümünden masaüstü uygulamalarına izin ver.') : tx('Kamera açılamadı. Başka bir program kullanıyor olabilir.');
      return;
    }
    if (closed) return stream.getTracks().forEach((one) => one.stop());
    video.srcObject = stream;
    await video.play().catch(() => {});
    shoot.disabled = false;
    const list = (await navigator.mediaDevices.enumerateDevices()).filter((one) => one.kind === 'videoinput');
    const now = stream.getVideoTracks()[0].getSettings().deviceId;
    cameras.replaceChildren(...list.map((one, i) => el('option', { value: one.deviceId, selected: one.deviceId === now }, one.label || tx`Kamera ${i + 1}`)));
    cameras.hidden = list.length < 2;
  }

  async function record() {
    const range = whole ? { start: 0, end: track.analysis.seconds } : part;
    const ctx = context();
    const [width, height] = [video.videoWidth, video.videoHeight].map((size) => size - (size % 2));
    if (!width) return;
    const parts = { scale: 1000, samples: [], video: { width, height }, store: { parts: [], flush() {} } };
    let failure, first = null, last = 0, handle = 0, frames = 0;
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        parts.store.parts.push(new Blob([bytes]));
        parts.samples.push({ size: bytes.length, at: chunk.timestamp / 1000, key: chunk.type === 'key' });
        const description = meta?.decoderConfig?.description;
        if (description) parts.video.description = new Uint8Array(description.buffer ?? description);
      },
      error(error) { failure = error; },
    });
    const config = { codec: 'avc1.640028', width, height, framerate: 30, bitrate: 10_000_000, latencyMode: 'realtime', avc: { format: 'avc' } };
    const fast = { ...config, hardwareAcceleration: 'prefer-hardware' };
    encoder.configure((await VideoEncoder.isConfigSupported(fast)).supported ? fast : config);

    const source = new AudioBufferSourceNode(ctx, { buffer });
    const volume = new GainNode(ctx);
    source.connect(volume).connect(ctx.destination);
    const begins = ctx.currentTime + COUNT;
    source.start(begins, range.start, range.end - range.start);
    /** Verilen anda hoparlörden çıkan şarkı saniyesi; ses kartının gecikmesi de hesapta. */
    const songAt = (now) => {
      const { contextTime, performanceTime } = ctx.getOutputTimestamp();
      // Ses kartı ilk örneği çalana dek ikisi de 0 gelir.
      const [heard, when] = performanceTime > 0 ? [contextTime, performanceTime] : [ctx.currentTime - (ctx.outputLatency || 0), performance.now()];
      return range.start + heard + (now - when) / 1000 - begins;
    };

    const shown = lines(range.start, range.end);
    let ended;
    const finished = new Promise((resolve) => { ended = resolve; });
    running = { stop() { if (running) { running = null; ended(); } } };
    takeOver(running);
    shoot.textContent = tx('Bitir');
    const take = (now, meta) => {
      if (!running || closed) return;
      handle = video.requestVideoFrameCallback(take);
      const caught = meta.captureTime ?? now;
      const at = songAt(caught);
      const left = Math.ceil(range.start - songAt(performance.now()));
      count.hidden = left <= 0;
      count.textContent = left;
      clock.textContent = `${time(Math.max(range.start, at), 1)} / ${time(range.end, 1)}`;
      const line = shown.findLast((one) => one[0].start <= at + 0.6);
      const next = shown[shown.indexOf(line) + 1];
      words.replaceChildren(el('b', {}, line ? line.map((word) => word.text).join(' ') : ''), el('span', {}, next ? next.map((word) => word.text).join(' ') : ''));
      if (at < range.start - LEAD) return;
      if (at > range.end || failure) return running.stop();
      first ??= caught;
      const stamp = Math.max(last + 1, Math.round(caught - first));
      if (frames && stamp <= last) return;
      last = stamp;
      const frame = new VideoFrame(video, { timestamp: (frames ? stamp : 0) * 1000 });
      if (encoder.encodeQueueSize < 8) { encoder.encode(frame, { keyFrame: frames % 30 === 0 }); frames++; }
      frame.close();
    };
    handle = video.requestVideoFrameCallback(take);
    await finished;
    video.cancelVideoFrameCallback(handle);
    volume.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
    source.stop(ctx.currentTime + 0.08);
    count.hidden = true;
    shoot.textContent = tx('Yeniden çek');
    const at = first === null ? 0 : songAt(first);
    await encoder.flush().catch((error) => { failure ??= error; });
    if (encoder.state !== 'closed') encoder.close();
    if (closed) return;
    if (failure) return toast(tx('Çekim kaydedilemedi'), { error: true });
    if (frames < 15) return toast(tx('Çekim çok kısa sürdü, kaydetmedim'));
    parts.samples.forEach((sample, i) => { sample.duration = Math.max(1, Math.round((parts.samples[i + 1]?.at ?? sample.at + 33) - sample.at)); });
    shoot.disabled = true;
    const saved = await attempt(async () => {
      const folder = await call('takes_folder');
      const name = tx`${track.name.replace(/\.[^.]+$/, '')} çekim ${new Date().toLocaleString(locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).replace(/[:/]/g, '.')}.mp4`;
      const path = await writeFile(folder, name, writeMp4([parts]));
      const [file] = await call('media_allow', { paths: [path] });
      return file;
    });
    shoot.disabled = false;
    if (saved && !closed) { toast(tx('Çekim eklendi, dudakların sözle tutacak')); done(saved, at); }
  }

  const leave = () => {
    closed = true;
    running?.stop();
    stream?.getTracks().forEach((one) => one.stop());
  };
  stage.replaceChildren(el('div.camera', {},
    el('div.row', {}, el('button', { onclick: () => { leave(); close(); } }, tx('Geri')), cameras,
      el('select', { ariaLabel: tx('Çekilecek yer'), onchange() { whole = this.value === 'hepsi'; } }, el('option', { value: 'bolum' }, tx`Seçtiğin bölüm (${Math.round(part.end - part.start)} sn)`), el('option', { value: 'hepsi' }, tx('Bütün şarkı'))),
      el('span.grow'), clock, shoot),
    el('div.camera-view', {}, video, count, words), note));
  start();
  return leave;
}
