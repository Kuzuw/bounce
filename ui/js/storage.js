/** İnen paketler: söz modelleri, montaj masası, klipler. Nereye ineceklerini kullanıcı seçer. */
import { tx, heard, locale, DAW } from './words.js';
import { call, listen } from './backend.js';
import { attempt, el, toast } from './dom.js';
import { begin } from './jobs.js';

export const sizeName = (mb) => (mb >= 1000 ? `${(mb / 1000).toLocaleString(locale, { maximumFractionDigits: 1 })} GB` : `${Math.round(mb)} MB`);

const CRAFTS = { photocraft: [tx('Fotoğraf'), tx('Fotoğraf ve kapak düzenleme, PSD.')], lightcraft: [tx('Renk'), tx('Fotoğraf arşivi, renk ve RAW.')], effectcraft: [tx('Efekt'), tx('Hareketli grafik ve efekt.')] };
let onMove = () => {}, onStep = () => {};
listen('storage-progress', (percent) => onMove(percent));
listen('lyrics-progress', ([step, percent]) => onStep(step, percent));

/** Klasör seçtirir ve eskileri oraya taşır; seçilmezse false. */
export async function choosePlace(kind, say = () => {}) {
  const path = await attempt(() => call('folder_pick'));
  return path ? setPlace(kind, path, say) : false;
}
async function setPlace(kind, path, say = () => {}) {
  onMove = (percent) => say(tx`Dosyalar taşınıyor, %${percent}`);
  say(tx('Klasör hazırlanıyor…'));
  const done = await attempt(async () => { await call('storage_set', { kind, path }); return true; });
  onMove = () => {};
  say('');
  return Boolean(done);
}

const freeText = ({ path, free_mb: free }) => `${path}${free === null ? '' : tx`, ${sizeName(free)} boş`}`;

/** İndirmeden önce boyutu ve yeri gösterir; başka disk seçilebilir. Onaylanırsa true. */
export async function confirmDownload(title, megabytes, extra = 0) {
  let state = await attempt(() => call('storage_get'));
  if (!state) return false;
  return new Promise((resolve) => {
    let agreed = false;
    const box = el('dialog.pick.small', { onclose() { box.remove(); resolve(agreed); } });
    const note = el('p.dim');
    const draw = () => {
      const { models, drives } = state;
      const short = models.free_mb !== null && models.free_mb < megabytes + extra + 300;
      const roomy = drives.filter((drive) => drive.free_mb > megabytes + extra + 300).sort((a, b) => b.free_mb - a.free_mb)[0];
      box.replaceChildren(...[
        el('h2', {}, title),
        el('p', {}, tx`${sizeName(megabytes)} inecek. Bir kez iner, sonra internet gerekmez.`),
        el('div.list-row', {}, el('span.grow', {}, freeText(models)), el('button', { onclick: change }, tx('Başka yer seç'))),
        short ? el('p.warn', {}, tx`Bu diskte yer yetmiyor.${roomy ? tx` ${roomy.name} diskinde ${sizeName(roomy.free_mb)} boş yer var, orayı seç.` : tx(' Önce yer açman gerek.')}`) : null,
        note,
        el('div.row', {}, el('span.grow'), el('button', { onclick: () => box.close() }, tx('Vazgeç')), el('button.main', { disabled: short, autofocus: true, onclick: () => { agreed = true; box.close(); } }, tx('İndir')))].filter(Boolean));
    };
    const change = async () => {
      await choosePlace('models', (text) => { note.textContent = text; });
      state = await attempt(() => call('storage_get')) ?? state;
      draw();
    };
    draw();
    document.body.append(box);
    box.showModal();
  });
}

/** Ayarlar sayfasındaki bölüm. */
export function section() {
  const box = el('div.settings');
  let state, busy = null;
  const say = el('p.dim');
  const meter = el('progress', { max: 100, value: 0 });
  const working = el('div.panel', { hidden: true }, say, meter, el('div', {}, el('button', { onclick: () => call('lyrics_cancel') }, tx('Durdur'))));

  let home = null;
  async function load() {
    [state, home] = await Promise.all([attempt(() => call('storage_get')), attempt(() => call('home_state'))]);
    if (home?.failed) toast(home.failed, { error: true });
    if (state && box.isConnected !== false) draw();
  }
  async function run(name, work) {
    if (busy) return toast(tx('Önce süren iş bitsin'));
    busy = name;
    working.hidden = false;
    meter.value = 0;
    say.textContent = name;
    const job = begin(name, () => call('lyrics_cancel'));
    onStep = (step, percent) => { meter.value = percent; say.textContent = step === 'check' ? tx('İnen dosya doğrulanıyor…') : tx`${name}, %${percent}`; job.step(percent, step === 'check' ? say.textContent : undefined); };
    const done = await attempt(async () => { await work(); return true; });
    onStep = () => {};
    job.end();
    busy = null;
    working.hidden = true;
    await load();
    return done;
  }
  const place = (kind, title, about, one) => el('div.list-row', {},
    el('div.grow', {}, el('div', {}, title), el('div.dim', {}, freeText(one)), el('div.dim', {}, tx`${sizeName(one.used_mb)} kullanıyor. ${about}`)),
    el('button', { onclick: () => attempt(() => call('track_reveal', { path: one.path })) }, tx('Klasörü aç')),
    one.chosen && el('button', { onclick: async () => { if (await setPlace(kind, null, (text) => { say.textContent = text; working.hidden = !text; })) load(); } }, tx('Eski yerine al')),
    el('button', { onclick: async () => {
      if (await choosePlace(kind, (text) => { say.textContent = text; working.hidden = !text; })) toast(kind === 'models' ? tx('Paketler yeni yerine taşındı') : tx('Yeni klipler artık oraya inecek'));
      load();
    } }, tx('Yerini değiştir')));

  /** Bounce açıkken site verisi taşınamaz; kapanır, taşır, kendisi açılır. */
  function moveHome(path) {
    say.textContent = tx('Bounce kapanıyor. Taşıma bitince kendisi açılır, birkaç dakika sürebilir; o sırada elle açma.');
    working.hidden = false;
    return attempt(() => call('home_move', { path }));
  }
  /** Diski dolmak üzere olana tek düğme: ne varsa boş yeri en çok olan diske. */
  function bigMove() {
    if (!home) return null;
    const letter = (path) => path.slice(0, 2).toUpperCase();
    const parts = [['models', state.models], ['clips', state.clips], ['home', home]];
    const full = state.drives.find((drive) => drive.name === letter(home.path) && drive.free_mb < 15000);
    const roomy = full && state.drives.filter((drive) => drive !== full && drive.free_mb > 20000).sort((a, b) => b.free_mb - a.free_mb)[0];
    const left = roomy ? parts.filter(([, one]) => letter(one.path) === full.name) : [];
    if (!left.length) return null;
    const size = left.filter(([kind]) => kind !== 'clips').reduce((sum, [, one]) => sum + one.used_mb, 0);
    return el('div.list-row', {},
      el('div.grow', {}, el('div', {}, tx`${full.name} diskinde az yer kaldı`), el('div.dim', {}, tx`Bounce’un oradaki her şeyi (${sizeName(size)}) ${roomy.name} diskine geçer, yeni inenler de oraya iner. Bounce bir kez kapanıp açılır.`)),
      el('button.main', { disabled: Boolean(busy), async onclick() {
        this.disabled = true;
        const tell = (text) => { say.textContent = text; working.hidden = !text; };
        for (const [kind] of left) {
          if (kind === 'home') return moveHome(`${roomy.name}\\`);
          if (!await setPlace(kind, `${roomy.name}\\`, tell)) return load();
        }
        toast(tx`Hepsi ${roomy.name} diskinde`);
        load();
      } }, tx`Hepsini ${roomy.name} diskine taşı`));
  }

  function draw() {
    const { files, montage, crafts, lynx } = state;
    // Kaliteler: hangi işe hangi dosyalar gerekiyor.
    const byName = (part) => files.find((file) => file.file.includes(part));
    const [splitter, parts, timer, large, turbo, small] = ['roformer', 'htdemucs', 'harf-', 'large-v3-q5', 'turbo', 'small'].map(byName);
    const packs = [
      { name: tx('En doğru sözler'), about: tx('Vokali ayırır, büyük modelle üç ayrı biçimde dinler, kelimeleri sese oturtur. Müzik için önerilen bu.'), id: 'usta', parts: [splitter, large, timer] },
      { name: tx('Dengeli sözler'), about: tx('Aynısı, daha küçük modelle. İki kat hızlı.'), id: 'denge', parts: [splitter, turbo, timer] },
      { name: tx('Hızlı sözler'), about: tx('Ayırma yapmaz, en küçük model. Konuşma ve sakin vokalde iyi.'), id: 'hizli', parts: [small] },
      { name: tx('Kelime zamanlayıcı'), about: tx('Her kelimeyi vokalde harf harf arar, tam söylendiği ana oturtur.'), id: 'zaman', parts: [splitter, timer] },
      { name: tx('Vokal ayırıcı'), about: tx('Şarkıyı vokal ve altyapı diye ikiye böler.'), id: 'ayirma', parts: [splitter] },
      { name: tx('Dört parçaya ayırıcı'), about: tx('Şarkıyı vokal, davul, bas ve melodi diye böler.'), id: 'parcalar', parts: [splitter, parts] },
    ];
    const row = (pack) => {
      const missing = pack.parts.filter((part) => !part.ready);
      const left = missing.reduce((sum, part) => sum + part.megabytes, 0);
      const started = missing.reduce((sum, part) => sum + part.part_mb, 0);
      return el('div.list-row', {},
        el('div.grow', {}, el('div', {}, pack.name), el('div.dim', {}, pack.about)),
        el('span', { className: missing.length ? 'dim' : 'good' }, missing.length ? `${started ? `${sizeName(started)} / ` : ''}${sizeName(left)}` : tx('Hazır')),
        missing.length > 0 && el(started ? 'button.main' : 'button', { disabled: Boolean(busy), onclick: () => run(tx`${pack.name} iniyor`, () => call('lyrics_download', { id: pack.id })) }, started ? tx('Kaldığı yerden sürdür') : tx('İndir')));
    };
    const models = files.filter((file) => file.ready || file.part_mb);
    const remove = async (name, work) => { if (await attempt(async () => { await work(); return true; })) toast(tx`${name} silindi`); load(); };
    box.replaceChildren(
      el('h2', {}, tx('Disklerin')),
      el('div.disks', {}, state.drives.map((drive) => el('div', {}, el('div.row', {}, el('b.grow', {}, drive.name), el('span', { className: drive.free_mb < 3000 ? 'warn' : 'dim' }, tx`${sizeName(drive.free_mb)} boş`)), el('progress', { max: drive.total_mb, value: drive.total_mb - drive.free_mb })))),
      ...[bigMove()].filter(Boolean),
      el('h2', {}, tx('Nerede dursun?')),
      el('div', {}, place('models', tx('Söz modelleri ve montaj masası'), tx('Yerini değiştirince inenler de taşınır.'), state.models), place('clips', tx('Klip paketleri'), tx('İnmiş paketler eski yerinde çalışmaya devam eder.'), state.clips),
        home && el('div.list-row', {},
          el('div.grow', {}, el('div', {}, tx('Kayıtların ve site verisi')), el('div.dim', {}, freeText(home)), el('div.dim', {}, tx`${sizeName(home.used_mb)} kullanıyor. Sözlerin, çalışmaların, sitelerdeki oturumların. Taşırken Bounce kapanıp açılır.`)),
          home.chosen && el('button', { onclick: () => moveHome(null) }, tx('Eski yerine al')),
          el('button', { async onclick() { const path = await attempt(() => call('folder_pick')); if (path) moveHome(path); } }, tx('Yerini değiştir')))),
      working,
      el('h2', {}, tx('Paketler')),
      el('div', {}, packs.map(row),
        el('div.list-row', {}, el('div.grow', {}, el('div', {}, tx('Montaj masası')), el('div.dim', {}, tx('Editör > Video. Çok kanallı kurgu, geçiş, efekt, yazı, renk.'))),
          el('span', { className: montage.ready ? 'good' : 'dim' }, montage.ready ? tx('Hazır') : sizeName(montage.megabytes)),
          montage.ready ? el('button', { onclick: () => remove(tx('Montaj masası'), () => call('montage_remove')) }, tx('Sil'))
            : el('button', { disabled: Boolean(busy), onclick: () => run(tx('Montaj masası iniyor'), () => call('montage_download')) }, tx('İndir'))),
        crafts.map(({ id, ready, megabytes }) => el('div.list-row', {}, el('div.grow', {}, el('div', {}, CRAFTS[id][0]), el('div.dim', {}, CRAFTS[id][1])),
          el('span', { className: ready ? 'good' : 'dim' }, ready ? tx('Hazır') : sizeName(megabytes)),
          ready ? el('button', { onclick: () => remove(CRAFTS[id][0], () => call('craft_remove', { id })) }, tx('Sil'))
            : el('button', { disabled: Boolean(busy), onclick: () => run(tx`${CRAFTS[id][0]} iniyor`, () => call('craft_download', { id, name: CRAFTS[id][0] })) }, tx('İndir')))),
        lynx && el('div.list-row', {}, el('div.grow', {}, el('div', {}, DAW), el('div.dim', {}, tx('FL Studio projelerini açan DAW (LYNX SHARE).'))),
          el('span', { className: lynx.ready ? 'good' : 'dim' }, lynx.own ? tx('Kendi kurduğun') : lynx.ready ? tx('Hazır') : sizeName(lynx.megabytes)),
          !lynx.own && (lynx.ready ? el('button', { onclick: () => remove(DAW, () => call('lynx_remove')) }, tx('Sil'))
            : el('button', { disabled: Boolean(busy), onclick: () => run(tx`${DAW} iniyor`, () => call('lynx_download')) }, tx('İndir'))))),
      el('h2', {}, tx('Söz motorunu dene')),
      el('p.dim', {}, tx('Altı saniyelik bir sesle gerçekten çalıştırır; ekran kartının kullanılıp kullanılmadığını ve bir sorun varsa nedenini söyler.')),
      tester(),
      models.length > 0 && el('h2', {}, tx('İnmiş dosyalar')),
      el('div', {}, models.map((file) => el('div.list-row', {}, el('span.grow', {}, heard(file.use_for)), el('span.dim', {}, file.ready ? sizeName(file.megabytes) : tx`yarım, ${sizeName(file.part_mb)} / ${sizeName(file.megabytes)}`),
        el('button', { onclick: () => remove(file.use_for, () => call('model_remove', { file: file.file })) }, tx('Sil'))))));
  }

  function tester() {
    const out = el('div.panel');
    const button = el('button', { async onclick() {
      button.disabled = true;
      out.replaceChildren(el('p.dim', {}, tx('Deneniyor, bir dakika sürebilir…')));
      const found = await attempt(() => call('engine_check'));
      button.disabled = false;
      if (!found) return out.replaceChildren();
      const seconds = (value) => tx`${value.toLocaleString(locale, { maximumFractionDigits: 1 })} saniye`;
      const lines = [
        found.device && el('p.good', {}, tx`Vokal ayırıcı çalışıyor: ${heard(found.device)}, ${seconds(found.split_seconds)}`),
        found.ear && el('p.good', {}, tx`Söz modeli çalışıyor: ${seconds(found.ear_seconds)}`),
        ...found.problems.map((text) => el('p.warn', {}, text)),
        !found.device && !found.ear && !found.problems.length && el('p.dim', {}, tx('Programlar yerinde ama model inmemiş. Önce yukarıdan bir paket indir.')),
        found.problems.length > 0 && found.log && el('details', {}, el('summary', {}, tx('Motorun yazdıkları')), el('pre.log', {}, found.log)),
      ];
      out.replaceChildren(...lines.filter(Boolean));
    } }, tx('Dene'));
    return el('div.panel', {}, el('div', {}, button), out);
  }
  load();
  return box;
}
