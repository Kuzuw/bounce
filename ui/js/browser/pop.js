/** Sekmenin üstünde açılan kutu. Kutu ayrı bir sayfadır; burada ne göstereceği ve seçilince ne olacağı durur. */
import { call, listen } from '../backend.js';
import { attempt } from '../dom.js';

let mine = null;
const ROW = 36, LINE = 9, PAD = 6;
/** Kutunun boyunu satırları belirler. */
const tall = (rows) => rows.reduce((sum, row) => sum + (row ? (row.tall ? 52 : ROW) : LINE), PAD * 2 + 2);

/**
 * `rows`: { icon, text, note, hint, on, tall } ya da null (çizgi). `pick(sıra, düğme)` seçilince çağrılır.
 * `chosen`: klavyeyle üstünde durulan satır. `keep`: seçince kapanmaz.
 */
export function show(place, rows, pick, { chosen = -1, keep = false, gone } = {}) {
  const again = mine?.owner === place.owner && mine;
  mine = { owner: place.owner, pick, keep, gone };
  const height = Math.min(tall(rows), innerHeight - place.top - 12), width = Math.min(place.width, innerWidth - 16);
  const left = Math.max(8, Math.min(place.left, innerWidth - width - 8));
  const look = document.documentElement.getAttribute('style') ?? '';
  attempt(() => call('pop_show', { place: { left, top: place.top, width, height }, data: { rows, chosen, look: again ? null : look, scheme: document.documentElement.style.colorScheme } }));
}
export const isOpen = (owner) => Boolean(mine) && (!owner || mine.owner === owner);
export function hide() {
  if (!mine) return;
  const { gone } = mine;
  mine = null;
  call('pop_hide').catch(() => {});
  gone?.();
}
/** Bir düğmenin altında menü; açıkken yeniden basınca kapanır. */
export function menuUnder(button, rows, { width = 250, align = 'left', owner = button.id } = {}) {
  if (isOpen(owner)) return hide();
  const box = button.getBoundingClientRect(), list = rows.filter((row) => row !== false && row !== undefined);
  show({ owner, left: align === 'right' ? box.right - width : box.left, top: box.bottom + 6, width }, list.map((row) => row && { ...row, run: undefined }), (at) => list[at]?.run?.());
}
listen('pop-pick', ({ row, part }) => {
  if (!mine) return;
  const { pick, keep } = mine;
  if (!keep) hide();
  pick(row, part);
});
listen('pop-gone', () => { if (mine) { const { gone } = mine; mine = null; gone?.(); } });
// Sayfaya ya da başka programa geçilince menü kapanır; kutunun kendisine tıklanınca önce seçim gelsin.
addEventListener('blur', () => { const was = mine; setTimeout(() => { if (was && mine === was && !document.hasFocus()) hide(); }, 180); });
addEventListener('resize', hide);
addEventListener('pointerdown', (event) => { if (mine && !event.target.closest('[data-pop]')) hide(); }, true);
