/** Skin: renkler, yazılar, CSS ve biçim bir arada. Dosyası bugünkü Bounce'unkiyle aynıdır (.bounce-tema). */
import { call } from './backend.js';
import * as frame from './frame.js';
import { checked, dress, EMPTY, READY, surfaces } from './look.js';
import * as shape from './browser/shape.js';
import { t } from './words.js';

let look = { ...EMPTY, mine: {} };
export const now = (key) => look[key];
export const worn = (name) => Object.entries({ ...EMPTY, ...READY[name] }).every(([key, value]) => look[key] === value);

/** Açılışta renk zıplamasın diye son hâlin resimsizi hemen okunabilen yerde de durur. */
const glance = () => { try { localStorage.setItem('look', JSON.stringify({ ...look, image: '', mine: {} })); } catch { /* yer yoksa yalnızca renk geç gelir */ } };
function store() {
  dress(look);
  glance();
  call('data_save', { name: 'look', value: look });
  frame.write({ skin: frame.tokens(look) });
}
export async function start() {
  try { dress({ ...look, ...JSON.parse(localStorage.getItem('look') ?? '{}') }); } catch { /* bozuk kayıt */ }
  const [saved] = await Promise.all([call('data_load', { name: 'look' }), shape.ready, frame.read().catch(console.warn)]);
  if (saved) look = { ...look, ...saved };
  else {
    // İlk sekme: kurulumda seçilen renkler pencerenin üstündedir, sayfa da onu giyer.
    const picked = Object.values(READY).find((one) => frame.tokens({ ...EMPTY, ...one }) === frame.frame('skin'));
    look = { ...look, ...picked };
    store();
    if (frame.here()) { shape.change({ tabs: frame.frame('layout') === frame.LAYOUTS.yan ? 'yan' : 'ust' }); frame.write(frame.toFrame(shape.shape)); }
  }
  dress(look);
  glance();
  shape.change(Object.fromEntries(Object.entries(frame.fromFrame(shape.shape)).filter(([, value]) => value !== undefined)));
}

export function set(values) { look = { ...look, ...values }; store(); }
export function shapeTo(values) { shape.change(values); frame.write(frame.toFrame(shape.shape)); }
export const rescue = () => set(EMPTY);

/** Paneldeki kartlar: [ad, renkleriyle tema, kullanıcının mı]. */
export const looks = () => [...Object.entries(READY).map(([name, theme]) => [name, theme, false]), ...Object.entries(look.mine).map(([name, theme]) => [name, theme, true])].map(([name, theme, mine]) => { const tones = surfaces(theme.ground ?? EMPTY.ground); return [name, { ...theme, ink: tones.text, line: tones.line }, mine]; });
const skin = () => ({ ...Object.fromEntries(Object.keys(EMPTY).map((key) => [key, look[key]])), web: shape.all(), frame: { layout: frame.frame('layout'), right: frame.frame('right'), zen: frame.frame('zen') } });
function wearSkin({ web, frame: window, ...theme }) {
  set({ ...EMPTY, ...theme });
  if (web) shapeTo({ ...shape.USUAL, ...shape.checked(web) });
  // Düzenin ayrıntısı yalnızca Chromium sürümünde vardır; eski dosyada bulunmaz.
  if (Object.values(frame.LAYOUTS).includes(window?.layout)) frame.write({ layout: window.layout });
  for (const key of ['right', 'zen']) if (typeof window?.[key] === 'boolean') frame.write({ [key]: window[key] });
}
export const wearLook = (name, mine) => (mine ? wearSkin(look.mine[name]) : set({ ...EMPTY, ...READY[name] }));
export const keep = (name) => set({ mine: { ...look.mine, [name]: skin() } });
export const drop = (name) => { const { [name]: _, ...mine } = look.mine; set({ mine }); };
export const skinFile = () => JSON.stringify({ bounceTema: 2, ...skin() });
export async function wearFile(file) {
  let found;
  try { found = JSON.parse(await file.text()); } catch { /* JSON değil */ }
  if (![1, 2].includes(found?.bounceTema)) throw t('Bu bir Bounce skini değil');
  wearSkin({ ...checked(found), web: found.web, frame: found.frame });
}
