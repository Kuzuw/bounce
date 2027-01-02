/** Kendi penceresiyle çalışan programlar (Rust'taki embed.rs): penceresi, sayfadaki bir kutunun tam üstünde durur. */
import { call, listen } from './backend.js';

const hearers = new Map();
listen('guest', ([id, state]) => hearers.get(id)?.(state));
/** `heard(state)`: "aciliyor", "icinde", "ayri" ya da "yok". Her programın tek dinleyicisi olur. */
export const onGuest = (id, heard) => hearers.set(id, heard);
export const stateOf = (id) => call('guest_state', { id });

/** Yeri en son isteyen. */
let holder = null;
/** Programı `box`ın üstünde tutar; dönen işlev saklar. Kutu görünmüyorsa ya da üstünde bir pencere açıksa program çekilir. */
export function hold(id, box) {
  const mine = holder = { id };
  let last = '', over = false;
  const put = () => {
    const { left, top, width, height } = box.getBoundingClientRect();
    const free = !over && width > 0 && document.body.dataset.front === 'studio' && !document.querySelector('dialog[open], .menu');
    const spot = free ? { left, top, width, height } : null, now = JSON.stringify(spot);
    if (now === last) return;
    last = now;
    call('guest_place', { id, spot }).catch(() => { last = ''; });
  };
  const size = new ResizeObserver(put), page = new MutationObserver(put);
  size.observe(box);
  // Sol menü daralınca kutunun boyu değil yeri değişebilir; gövde de izlenir.
  size.observe(document.body);
  page.observe(document.body, { childList: true, attributes: true, attributeFilter: ['data-front', 'class'] });
  put();
  return () => {
    over = true;
    size.disconnect();
    page.disconnect();
    // Sayfa aynı programla hemen yeniden çizilirse saklanmaz: gizlenen pencere klavyeyi Bounce'a bırakır.
    setTimeout(() => { if (holder === mine || holder.id !== id) put(); });
  };
}
