/**
 * Sesi kalınlaştırmadan yavaşlatma (WSOLA): şarkı 45 milisaniyelik parçalara bölünür, parçalar
 * dalgaları en iyi örtüşen yerden üst üste bindirilir. Tarayıcının kendi yavaşlatması 0,5'in
 * altında sesi tamamen keser, bu 0,2'ye kadar iner.
 */
const GRAIN = 0.046, SEEK = 0.012;

/** `rate` hızında üretir; her çağrı sıradaki `hops` parçayı kanal kanal verir. */
export function stretcher(channels, sourceRate, rate, from, speed) {
  const half = Math.round((rate * GRAIN) / 2), reach = Math.round(rate * SEEK), ratio = sourceRate / rate, size = channels[0].length;
  const window = Float32Array.from({ length: half * 2 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / half));
  const read = (data, at) => { const p = at * ratio, i = Math.floor(p); return i < 0 || i + 1 >= size ? 0 : data[i] + (data[i + 1] - data[i]) * (p - i); };
  const guide = channels[0], other = channels[1] ?? channels[0];
  const mono = (at) => read(guide, at) + read(other, at);
  const tails = channels.map(() => new Float32Array(half));
  // Üst üste binen parçaların ortası, o an duyulması gereken yere denk gelir.
  const first = from * rate - half * (1 - speed), wanted = new Float32Array(Math.ceil(half / 4));
  let hop = 0, last = null;
  /** Öncekinin doğal devamına en çok benzeyen yer; ritim kaymasın diye yalnızca 12 ms aranır. */
  function best(ideal) {
    if (last === null) return ideal;
    let energy = 0;
    for (let i = 0; i < wanted.length; i++) { wanted[i] = mono(last + half + i * 4); energy += wanted[i] ** 2; }
    if (energy < 1e-6) return ideal;
    let found = ideal, most = -Infinity;
    const score = (at) => { let sum = 0, own = 1e-6; for (let i = 0; i < wanted.length; i++) { const value = mono(at + i * 4); sum += value * wanted[i]; own += value * value; } return sum / Math.sqrt(own); };
    for (let shift = -reach; shift <= reach; shift += 6) { const now = score(ideal + shift); if (now > most) [most, found] = [now, ideal + shift]; }
    for (let shift = -5; shift <= 5; shift++) { const now = score(found + shift); if (now > most) { most = now; found += shift; break; } }
    return found;
  }
  return (hops) => {
    const out = channels.map(() => new Float32Array(half * hops));
    for (let h = 0; h < hops; h++, hop++) {
      const at = best(Math.round(first + hop * half * speed));
      channels.forEach((data, c) => {
        const target = out[c], tail = tails[c], base = h * half;
        for (let i = 0; i < half; i++) {
          // İlk parça kısılarak değil, olduğu gibi başlar.
          target[base + i] = tail[i] + read(data, at + i) * (hop ? window[i] : 1);
          tail[i] = read(data, at + half + i) * window[half + i];
        }
      });
      last = at;
    }
    return out;
  };
}

/** Çalmaya başlar. `now`: şu an duyulan saniye. Sona gelince `onend`. */
export function playSlow(ctx, buffer, { from, to = buffer.duration, speed, onend = () => {} }) {
  const out = new GainNode(ctx, { gain: 0 });
  out.gain.setTargetAtTime(1, ctx.currentTime + 0.07, 0.004);
  out.connect(ctx.destination);
  const rate = ctx.sampleRate, channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i));
  const make = speed === 1 ? null : stretcher(channels, buffer.sampleRate, rate, from, speed);
  const begun = ctx.currentTime + 0.08, total = (to - from) / speed, nodes = new Set();
  // Ses hoparlöre bu kadar geç ulaşır; basılan an duyulan andır.
  const late = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
  let made = 0, over = false;
  if (!make) {
    const node = new AudioBufferSourceNode(ctx, { buffer });
    node.connect(out);
    node.start(begun, from, to - from);
    nodes.add(node);
  }
  const fill = () => {
    // Arayüz takılmasın diye her seferinde azar azar üretilir.
    for (let n = 0; n < 6 && make && !over && made < total && begun + made < ctx.currentTime + 1.6; n++) {
      const parts = make(4);
      const piece = new AudioBuffer({ length: parts[0].length, numberOfChannels: parts.length, sampleRate: rate });
      parts.forEach((data, i) => piece.copyToChannel(data, i));
      const node = new AudioBufferSourceNode(ctx, { buffer: piece });
      node.connect(out);
      node.start(begun + made);
      node.onended = () => nodes.delete(node);
      nodes.add(node);
      made += piece.length / rate;
    }
    if (ctx.currentTime > begun + total && !over) { handle.stop(); onend(); }
  };
  const timer = setInterval(fill, 150);
  const handle = {
    get now() { return Math.min(to, from + Math.max(0, ctx.currentTime - begun - late) * speed); },
    stop() {
      if (over) return;
      over = true;
      clearInterval(timer);
      // Birden susarsa tık sesi çıkar.
      out.gain.cancelScheduledValues(ctx.currentTime);
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.004);
      for (const node of nodes) { node.onended = null; node.stop(ctx.currentTime + 0.03); }
    },
  };
  fill();
  return handle;
}
