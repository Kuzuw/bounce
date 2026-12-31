import { tx, locale } from '../words.js';
/** Beat bilgileri, şablonlar ve bunların doldurulması. */
export const PROFILE = {
  producer: '', contact: '', channels: [], currency: '$',
  title: '{type} Type Beat - "{name}" | {bpm} BPM {key}',
  description: '{name}\n{type} type beat\n\nBPM: {bpm}\nKey: {key}\nDetune: {detune} cent\nProd. {producer}\n\n{prices}\n\nContact: {contact}\n\n{hashtags}',
  tags: '{type} type beat, {type} type beat {year}, {type} instrumental, type beat, {bpm} bpm beat, {producer}',
  social: '{type} type beat "{name}" prod. {producer} {hashtags}',
  info: '{bpm} BPM   {key}   prod. {producer}',
  tag: null, tagEvery: 8, tagGain: 0.9,
  prices: [
    { name: 'MP3 Lease', price: 30, terms: tx('Etiketsiz MP3. En fazla 100.000 dinlenme, 1 klip, 12 ay.') },
    { name: 'WAV Lease', price: 50, terms: tx('Etiketsiz WAV ve MP3. En fazla 500.000 dinlenme, 1 klip, 24 ay.') },
    { name: 'Exclusive', price: 300, terms: tx('Bütün dosyalar. Sınırsız kullanım. Bu satıştan sonra beat başkasına satılmaz.') },
  ],
  contract: tx('# Beat lisans sözleşmesi\n\nTarih: {date}\n\nYapımcı: {producer}\nAlıcı: {buyer}\n\n# Eser\n\n"{name}" adlı enstrümantal eser. {bpm} BPM, {key}.\n\n# Lisans\n\n{license}\n{terms}\n\n# Ücret\n\n{price}. Lisans, ücretin tamamı ödenince geçerli olur.\n\n# Şartlar\n\nYapımcı, eserin bestecisi olarak kalır ve yayınlarda "prod. {producer}" biçiminde belirtilir. Alıcı eseri tek başına, üzerine söz ya da vokal eklemeden satamaz, dağıtamaz ve başkasına devredemez. Alıcı, eseri otomatik içerik tanıma sistemlerine kendi adına kaydettiremez.\n\n# İletişim\n\n{contact}\n\n\nYapımcı imzası: ______________________\n\n\nAlıcı imzası: ______________________'),
};
export const FIELDS = '{name} {type} {bpm} {key} {detune} {producer} {year} {prices} {contact} {hashtags}';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const KEYS = NOTES.flatMap((note) => [`${note} Major`, `${note} Minor`]);
export const longKey = (key) => (key ? `${NOTES[key.tonic]} ${key.minor ? 'Minor' : 'Major'}` : '');

export const typesOf = (beat) => beat.types.split(',').map((one) => one.trim()).filter(Boolean);
export const money = (value, currency) => `${Number(value || 0).toLocaleString(locale)} ${currency}`;

export function valuesOf(beat, profile) {
  const types = typesOf(beat);
  const tag = (text) => `#${text.toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]/gu, '')}`;
  return {
    name: beat.name, type: types.join(' x '), bpm: beat.bpm, key: beat.key, detune: Number(beat.detune) ? `${beat.detune > 0 ? '+' : ''}${beat.detune}` : '',
    producer: profile.producer, contact: profile.contact, year: new Date().getFullYear(),
    prices: profile.prices.filter((one) => one.name).map((one) => `${one.name}: ${money(one.price, profile.currency)}`).join('\n'),
    hashtags: [...types.map((type) => tag(`${type}typebeat`)), '#typebeat', '#producer'].join(' '),
  };
}

/** Değeri boş olan alan iz bırakmaz: satırda dolu alan kalmadıysa satır da gider. */
export function fill(template, values) {
  const lines = template.split('\n').flatMap((line) => {
    const used = [...line.matchAll(/\{(\w+)\}/g)].map(([, key]) => key).filter((key) => key in values);
    const full = used.filter((key) => String(values[key] ?? '').trim());
    if (used.length && !full.length) return [];
    return line.replace(/\{(\w+)\}/g, (whole, key) => (key in values ? values[key] ?? '' : whole))
      .replace(/\s*\|\s*(?=\||$)/g, '').replace(/(prod\.|"")\s*(?=$|#|\|)/gi, '').replace(/^\s*\|\s*/, '').replace(/ {2,}(?=\S)/g, (gap) => (template.includes('   ') ? gap : ' ')).trimEnd();
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Etiketlerde her "type" ayrı ayrı yazılır, tekrarlar atılır, YouTube'un 500 harf sınırı aşılmaz. */
export function tagsOf(template, beat, profile) {
  const types = typesOf(beat);
  const values = valuesOf(beat, profile);
  const list = template.split(',').flatMap((part) => (part.includes('{type}') ? types.map((type) => fill(part, { ...values, type })) : [fill(part, values)]));
  const out = [];
  let size = 0;
  for (const one of new Set(list.map((text) => text.trim().toLocaleLowerCase('en')).filter(Boolean))) {
    // YouTube boşluklu etiketi tırnak içinde sayar.
    const cost = one.length + (one.includes(' ') ? 2 : 0) + 1;
    if (size + cost > 500) break;
    size += cost;
    out.push(one);
  }
  return out.join(', ');
}

export function newBeat(track) {
  const { tempo, key } = track.analysis ?? {};
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, path: track.path,
    name: track.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\b(master|mix|final|v\d+)\b/gi, '').replace(/\s+/g, ' ').trim() || track.name,
    types: '', bpm: tempo?.confidence > 0.25 ? String(Math.round(tempo.bpm)) : '', key: longKey(key), detune: '', channel: '',
    source: 'gece', media: [], look: 'film', caption: 'gotik', framing: 'dikey', edit: 'sert', seed: 1, at: null, done: {}, own: {},
  };
}

export const textsOf = (beat, profile) => {
  const values = valuesOf(beat, profile);
  return {
    title: beat.own.title ?? fill(profile.title, values),
    description: beat.own.description ?? fill(profile.description, values),
    tags: beat.own.tags ?? tagsOf(profile.tags, beat, profile),
    social: beat.own.social ?? fill(profile.social, values),
  };
};
