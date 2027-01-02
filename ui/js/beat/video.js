/** Beat videosu: baştan sona yatay YouTube videosu ya da 30 saniyelik dikey parça. */
import { tx } from '../words.js';
import { load } from '../audio.js';
import { call } from '../backend.js';
import { importClip } from '../shorts/footage.js';
import { hitsIn, pulsesOf } from '../shorts/hits.js';
import { beatsOf, cutTimes, fillCuts, random } from '../shorts/plan.js';
import { layTag } from '../shorts/mix.js';
import { exportVersion } from '../shorts/render.js';
import { PACKS, sceneClip } from '../shorts/scenes.js';
import { SIZES, coverImage, packClips, proOf } from './pro.js';
import { fill, valuesOf } from './text.js';

const RATE = 48000;
const imported = new Map();

/** Seçilen kaynağın klipleri: hazır paket ya da kullanıcının dosyaları. */
export async function clipsOf(beat, progress) {
  const pro = proOf(beat);
  if (pro.packs.length) {
    const clips = await packClips(pro);
    if (clips.length) return clips;
  }
  if (beat.source !== 'benim' || !beat.media.length) {
    const [, , scenes] = PACKS.find(([id]) => id === beat.source) ?? PACKS[0];
    return scenes.map(sceneClip);
  }
  const files = await call('media_allow', { paths: beat.media.map(({ path }) => path) });
  const clips = [];
  for (const file of files) {
    if (!imported.has(file.path)) imported.set(file.path, await importClip(file, progress, 2));
    clips.push(imported.get(file.path));
  }
  if (!clips.length) throw tx('Seçtiğin görüntüler bulunamadı, taşınmış olabilir');
  return clips;
}

export async function loadTag(profile) {
  if (!profile.tag) return null;
  const buffer = await load({ path: profile.tag.path, modified: 0 }, { keep: false });
  return { buffer, gain: profile.tagGain };
}

/** Etiket ilk ölçüde ve her `tagEvery` ölçüde bir duyulur. */
export function tagTimes(profile, analysis, part, bars = 0) {
  const tempo = analysis.tempo?.confidence > 0.25 ? analysis.tempo : { bpm: 120, first_bar: 0 };
  const every = Math.max(1, bars || profile.tagEvery) * (240 / tempo.bpm);
  const times = [];
  for (let at = tempo.first_bar; at < part.end - 1; at += every) if (at >= part.start - 0.01) times.push(at - part.start);
  return times;
}

/** Çıkarılan görüntüler kesimlere hiç girmesin diye klibin yalnızca kalan parçaları verilir. */
function trimmed(clips, skip) {
  const out = new Set(skip);
  return clips.map((clip) => (clip.segments.some((_, i) => out.has(`${clip.id}:${i}`)) ? { ...clip, segments: clip.segments.map((segment, i) => (out.has(`${clip.id}:${i}`) ? null : segment)) } : clip));
}

/** Kısa videonun bölümü: elle seçilen yer ya da şarkının en vurucu yeri. */
function shortPart({ short }, { seconds, highlight_30: best }) {
  const length = Math.min(short.seconds, seconds);
  const middle = best ? (best.start + best.end) / 2 : length / 2;
  const start = Math.min(Math.max(0, short.start ?? (length === 30 && best ? best.start : middle - length / 2)), seconds - length);
  return { start, end: start + length };
}

export function build(beat, profile, analysis, clips, vertical, buffer = null) {
  const pro = proOf(beat);
  const part = vertical ? shortPart(pro, analysis) : { start: 0, end: analysis.seconds };
  const hits = hitsIn(buffer, part);
  const rand = random(beat.seed * 7919 + (vertical ? 1 : 0));
  const whole = trimmed(clips, pro.skip);
  // Kesimler yalnızca kalan parçalardan seçilir, ama parçanın asıl sırası korunur.
  const left = whole.map((clip) => ({ ...clip, segments: clip.segments.flatMap((segment, i) => (segment ? [{ ...segment, own: i }] : [])) }));
  const order = new Map(left.map((clip) => [clip.id, clip.segments.map(({ own }) => own)]));
  const cuts = fillCuts(cutTimes(vertical ? pro.shortPace : pro.pace, { analysis, part, hits }, rand), left, rand).map((cut) => ({ ...cut, segment: order.get(cut.clip)[cut.segment] }));
  const { mode, words, seconds: held, ...style } = pro.text;
  const values = valuesOf(beat, profile);
  const label = !vertical || !pro.hook.on ? '' : pro.hook.text ? fill(pro.hook.text, values) : values.type ? `${values.type} type beat` : '';
  const version = {
    ...style, seed: beat.seed, caption: beat.caption, look: beat.look, edit: beat.edit, size: style.size * (vertical ? 1 : 1.15), framing: vertical ? pro.shortFraming : beat.framing,
    back: pro.back, zoom: pro.zoom, tune: pro.tune, fx: pro.fx, wave: pro.wave, cover: pro.cover, progress: pro.progress, cuts,
    ...(label && { hook: { text: label, size: pro.hook.size } }),
  };
  const length = part.end - part.start;
  const name = words.trim() || beat.name;
  const scene = {
    part, beats: beatsOf(analysis, part).beats, ...(hits.length && { pulses: pulsesOf(hits) }), language: 'en', label,
    lines: name && mode !== 'yok' ? [[{ text: name, start: 0, end: mode === 'bas' ? Math.min(length, held) : length }]] : [],
    info: pro.info.on ? fill(pro.info.text || profile.info, values) : '', fade: pro.fade,
  };
  return { version, scene };
}
/** Dalga ve kapağın ihtiyacı: sesin örnekleri ve açılmış görsel. */
export async function dress(beat, scene, buffer) {
  const pro = proOf(beat);
  return { ...scene, cover: await coverImage(pro.cover), sound: buffer && { data: buffer.getChannelData(0), rate: buffer.sampleRate } };
}

export async function makeVideo(beat, profile, track, vertical, options) {
  const pro = proOf(beat);
  const clips = await clipsOf(beat);
  const buffer = await load(track);
  const { version, scene } = build(beat, profile, track.analysis, clips, vertical, buffer);
  const tag = pro.tag.on ? await loadTag(profile) : null;
  if (tag) Object.assign(tag, { times: tagTimes(profile, track.analysis, scene.part, pro.tag.every), gain: pro.tag.gain || tag.gain });
  return exportVersion(version, { ...await dress(beat, scene, buffer), buffer, tag }, clips, { ...options, size: vertical ? [1080, 1920] : SIZES[pro.quality] ?? SIZES[1080] });
}

export function wavOf(sound) {
  const { length, numberOfChannels: channels, sampleRate: rate } = sound;
  const view = new DataView(new ArrayBuffer(44 + length * channels * 2));
  const word = (at, text) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  word(0, 'RIFF'); view.setUint32(4, 36 + length * channels * 2, true); word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); word(36, 'data'); view.setUint32(40, length * channels * 2, true);
  const data = Array.from({ length: channels }, (_, channel) => sound.getChannelData(channel));
  for (let i = 0, at = 44; i < length; i++) for (const samples of data) { view.setInt16(at, Math.max(-1, Math.min(1, samples[i])) * 32767, true); at += 2; }
  return new Blob([view]);
}

/** Dinletmek için etiketli kopya. */
export async function taggedWav(profile, track) {
  const tag = await loadTag(profile);
  if (!tag) throw tx('Önce Ayarlar kısmından etiket sesini seç');
  const buffer = await load(track);
  const ctx = new OfflineAudioContext(2, Math.ceil(buffer.duration * RATE), RATE);
  const [volume, duck] = [new GainNode(ctx), new GainNode(ctx)];
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.connect(duck).connect(volume).connect(ctx.destination);
  layTag(ctx, volume, duck, { ...tag, times: tagTimes(profile, track.analysis, { start: 0, end: buffer.duration }) }, buffer.duration);
  source.start();
  return wavOf(await ctx.startRendering());
}
