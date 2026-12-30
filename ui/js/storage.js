/** İnen paketler: söz modelleri, montaj masası, klipler. Nereye ineceklerini kullanıcı seçer. */
import { call, listen } from './backend.js';
import { attempt, el, toast } from './dom.js';

export const sizeName = (mb) => (mb >= 1000 ? `${(mb / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} GB` : `${Math.round(mb)} MB`);

let onMove = () => {}, onStep = () => {};
listen('storage-progress', (percent) => onMove(percent));
listen('lyrics-progress', ([step, percent]) => onStep(step, percent));

/** Klasör seçtirir ve eskileri oraya taşır; seçilmezse false. */
export async function choosePlace(kind, say = () => {}) {
  const path = await attempt(() => call('folder_pick'));
  return path ? setPlace(kind, path, say) : false;
}
async function setPlace(kind, path, say = () => {}) {
  onMove = (percent) => say(`Dosyalar taşınıyor, %${percent}`);
  say('Klasör hazırlanıyor…');
  const done = await attempt(async () => { await call('storage_set', { kind, path }); return true; });
  onMove = () => {};
  say('');
  return Boolean(done);
}

const freeText = ({ path, free_mb: free }) => `${path}${free === null ? '' : `, ${sizeName(free)} boş`}`;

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
        el('p', {}, `${sizeName(megabytes)} inecek. Bir kez iner, sonra internet gerekmez.`),
        el('div.list-row', {}, el('span.grow', {}, freeText(models)), el('button', { onclick: change }, 'Başka yer seç')),
        short ? el('p.warn', {}, `Bu diskte yer yetmiyor.${roomy ? ` ${roomy.name} diskinde ${sizeName(roomy.free_mb)} boş yer var, orayı seç.` : ' Önce yer açman gerek.'}`) : null,
        note,
        el('div.row', {}, el('span.grow'), el('button', { onclick: () => box.close() }, 'Vazgeç'), el('button.main', { disabled: short, autofocus: true, onclick: () => { agreed = true; box.close(); } }, 'İndir'))].filter(Boolean));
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
  const working = el('div.panel', { hidden: true }, say, meter, el('div', {}, el('button', { onclick: () => call('lyrics_cancel') }, 'Durdur')));

  let home = null;
  async function load() {
    [state, home] = await Promise.all([attempt(() => call('storage_get')), attempt(() => call('home_state'))]);
    if (home?.failed) toast(home.failed, { error: true });
    if (state && box.isConnected !== false) draw();
  }
  async function run(name, work) {
    if (busy) return toast('Önce süren iş bitsin');
    busy = name;
    working.hidden = false;
    meter.value = 0;
    say.textContent = name;
    onStep = (step, percent) => { meter.value = percent; say.textContent = step === 'check' ? 'İnen dosya doğrulanıyor…' : `${name}, %${percent}`; };
    const done = await attempt(async () => { await work(); return true; });
    onStep = () => {};
    busy = null;
    working.hidden = true;
    await load();
    return done;
  }
  const place = (kind, title, about, one) => el('div.list-row', {},
    el('div.grow', {}, el('div', {}, title), el('div.dim', {}, freeText(one)), el('div.dim', {}, `${sizeName(one.used_mb)} kullanıyor. ${about}`)),
    el('button', { onclick: () => attempt(() => call('track_reveal', { path: one.path })) }, 'Klasörü aç'),
    one.chosen && el('button', { onclick: async () => { if (await setPlace(kind, null, (text) => { say.textContent = text; working.hidden = !text; })) load(); } }, 'Eski yerine al'),
    el('button', { onclick: async () => {
      if (await choosePlace(kind, (text) => { say.textContent = text; working.hidden = !text; })) toast(kind === 'models' ? 'Paketler yeni yerine taşındı' : 'Yeni klipler artık oraya inecek');
      load();
    } }, 'Yerini değiştir'));

  /** Bounce açıkken site verisi taşınamaz; kapanır, taşır, kendisi açılır. */
  function moveHome(path) {
    say.textContent = 'Bounce kapanıyor. Taşıma bitince kendisi açılır, birkaç dakika sürebilir; o sırada elle açma.';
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
      el('div.grow', {}, el('div', {}, `${full.name} diskinde az yer kaldı`), el('div.dim', {}, `Bounce’un oradaki her şeyi (${sizeName(size)}) ${roomy.name} diskine geçer, yeni inenler de oraya iner. Bounce bir kez kapanıp açılır.`)),
      el('button.main', { disabled: Boolean(busy), async onclick() {
        this.disabled = true;
        const tell = (text) => { say.textContent = text; working.hidden = !text; };
        for (const [kind] of left) {
          if (kind === 'home') return moveHome(`${roomy.name}\\`);
          if (!await setPlace(kind, `${roomy.name}\\`, tell)) return load();
        }
        toast(`Hepsi ${roomy.name} diskinde`);
        load();
      } }, `Hepsini ${roomy.name} diskine taşı`));
  }

  function draw() {
    const { files, montage } = state;
    // Kaliteler: hangi işe hangi dosyalar gerekiyor.
    const byName = (part) => files.find((file) => file.file.includes(part));
    const [splitter, timer, large, turbo, small] = ['roformer', 'harf-', 'large-v3-q5', 'turbo', 'small'].map(byName);
    const packs = [
      { name: 'En doğru sözler', about: 'Vokali ayırır, büyük modelle üç ayrı biçimde dinler, kelimeleri sese oturtur. Müzik için önerilen bu.', id: 'usta', parts: [splitter, large, timer] },
      { name: 'Dengeli sözler', about: 'Aynısı, daha küçük modelle. İki kat hızlı.', id: 'denge', parts: [splitter, turbo, timer] },
      { name: 'Hızlı sözler', about: 'Ayırma yapmaz, en küçük model. Konuşma ve sakin vokalde iyi.', id: 'hizli', parts: [small] },
      { name: 'Kelime zamanlayıcı', about: 'Her kelimeyi vokalde harf harf arar, tam söylendiği ana oturtur.', id: 'zaman', parts: [splitter, timer] },
      { name: 'Vokal ayırıcı', about: 'Şarkıyı vokal ve altyapı diye ikiye böler.', id: 'ayirma', parts: [splitter] },
    ];
    const row = (pack) => {
      const missing = pack.parts.filter((part) => !part.ready);
      const left = missing.reduce((sum, part) => sum + part.megabytes, 0);
      const started = missing.reduce((sum, part) => sum + part.part_mb, 0);
      return el('div.list-row', {},
        el('div.grow', {}, el('div', {}, pack.name), el('div.dim', {}, pack.about)),
        el('span', { className: missing.length ? 'dim' : 'good' }, missing.length ? `${started ? `${sizeName(started)} / ` : ''}${sizeName(left)}` : 'Hazır'),
        missing.length > 0 && el(started ? 'button.main' : 'button', { disabled: Boolean(busy), onclick: () => run(`${pack.name} iniyor`, () => call('lyrics_download', { id: pack.id })) }, started ? 'Kaldığı yerden sürdür' : 'İndir'));
    };
    const models = files.filter((file) => file.ready || file.part_mb);
    const remove = async (name, work) => { await attempt(work); toast(`${name} silindi`); load(); };
    box.replaceChildren(
      el('h2', {}, 'Disklerin'),
      el('div.disks', {}, state.drives.map((drive) => el('div', {}, el('div.row', {}, el('b.grow', {}, drive.name), el('span', { className: drive.free_mb < 3000 ? 'warn' : 'dim' }, `${sizeName(drive.free_mb)} boş`)), el('progress', { max: drive.total_mb, value: drive.total_mb - drive.free_mb })))),
      ...[bigMove()].filter(Boolean),
      el('h2', {}, 'Nerede dursun?'),
      el('div', {}, place('models', 'Söz modelleri ve montaj masası', 'Yerini değiştirince inenler de taşınır.', state.models), place('clips', 'Klip paketleri', 'İnmiş paketler eski yerinde çalışmaya devam eder.', state.clips),
        home && el('div.list-row', {},
          el('div.grow', {}, el('div', {}, 'Kayıtların ve site verisi'), el('div.dim', {}, freeText(home)), el('div.dim', {}, `${sizeName(home.used_mb)} kullanıyor. Sözlerin, çalışmaların, sitelerdeki oturumların. Taşırken Bounce kapanıp açılır.`)),
          home.chosen && el('button', { onclick: () => moveHome(null) }, 'Eski yerine al'),
          el('button', { async onclick() { const path = await attempt(() => call('folder_pick')); if (path) moveHome(path); } }, 'Yerini değiştir'))),
      working,
      el('h2', {}, 'Paketler'),
      el('div', {}, packs.map(row),
        el('div.list-row', {}, el('div.grow', {}, el('div', {}, 'Montaj masası'), el('div.dim', {}, 'Editör > Video. Çok kanallı kurgu, geçiş, efekt, yazı, renk.')),
          el('span', { className: montage.ready ? 'good' : 'dim' }, montage.ready ? 'Hazır' : sizeName(montage.megabytes)),
          montage.ready ? el('button', { onclick: () => remove('Montaj masası', () => call('montage_remove')) }, 'Sil')
            : el('button', { disabled: Boolean(busy), onclick: () => run('Montaj masası iniyor', () => call('montage_download')) }, 'İndir'))),
      el('h2', {}, 'Söz motorunu dene'),
      el('p.dim', {}, 'Altı saniyelik bir sesle gerçekten çalıştırır; ekran kartının kullanılıp kullanılmadığını ve bir sorun varsa nedenini söyler.'),
      tester(),
      models.length > 0 && el('h2', {}, 'İnmiş dosyalar'),
      el('div', {}, models.map((file) => el('div.list-row', {}, el('span.grow', {}, file.use_for), el('span.dim', {}, file.ready ? sizeName(file.megabytes) : `yarım, ${sizeName(file.part_mb)} / ${sizeName(file.megabytes)}`),
        el('button', { onclick: () => remove(file.use_for, () => call('model_remove', { file: file.file })) }, 'Sil')))));
  }

  function tester() {
    const out = el('div.panel');
    const button = el('button', { async onclick() {
      button.disabled = true;
      out.replaceChildren(el('p.dim', {}, 'Deneniyor, bir dakika sürebilir…'));
      const found = await attempt(() => call('engine_check'));
      button.disabled = false;
      if (!found) return out.replaceChildren();
      const seconds = (value) => `${value.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} saniye`;
      const lines = [
        found.device && el('p.good', {}, `Vokal ayırıcı çalışıyor: ${found.device}, ${seconds(found.split_seconds)}`),
        found.ear && el('p.good', {}, `Söz modeli çalışıyor: ${seconds(found.ear_seconds)}`),
        ...found.problems.map((text) => el('p.warn', {}, text)),
        !found.device && !found.ear && !found.problems.length && el('p.dim', {}, 'Programlar yerinde ama model inmemiş. Önce yukarıdan bir paket indir.'),
        found.problems.length > 0 && found.log && el('details', {}, el('summary', {}, 'Motorun yazdıkları'), el('pre.log', {}, found.log)),
      ];
      out.replaceChildren(...lines.filter(Boolean));
    } }, 'Dene');
    return el('div.panel', {}, el('div', {}, button), out);
  }
  load();
  return box;
}
