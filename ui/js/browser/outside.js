/** Kendi derlediğimiz tarayıcı kuruluysa siteler onda açılır. Kurulu değilse `away()` hep `false` kalır, hiçbir şey değişmez. */
import { tx } from '../words.js';
import { call } from '../backend.js';
import { toast } from '../dom.js';

export const NAMES = { bounce: tx('Bounce’un kendi motoru'), gecko: 'Bounce Gecko', eski: tx('Eski yerleşik tarayıcı') };
/** `list`: kurulu tarayıcılarımız. `now`: siteleri şimdi açan. */
export const outside = { list: [], now: 'eski' };
const hears = new Set();
export const onchange = hears;

export async function look() {
  const found = await call('browsers_get').catch(() => null), was = JSON.stringify(outside);
  Object.assign(outside, { list: found?.list ?? [], now: found?.now ?? 'eski' });
  if (was !== JSON.stringify(outside)) for (const run of hears) run();
}
export const ready = look();
// Bounce açıkken kurulan ya da kaldırılan tarayıcı, pencereye dönünce fark edilir.
addEventListener('focus', look);
export const away = () => outside.now !== 'eski';

/** Siteyi tarayıcımızda açar; adres boşsa yeni pencere. Açılamazsa `instead` ile eski yoldan gidilir. */
export async function leave(url, secret, instead) {
  try {
    await call('browsers_open', { url, secret });
  } catch {
    // Kaldırılmış olabilir: bu açılışta eski tarayıcıyla sürer.
    outside.now = 'eski';
    for (const run of hears) run();
    toast(tx('Yeni tarayıcı açılmadı, sayfa burada açıldı'), { error: true });
    instead();
  }
}
