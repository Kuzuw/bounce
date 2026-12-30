/** Takvimin bildirimleri tek kayıtta durur; beat'ler ve videolar birbirininkini silmez. */
import { call } from './backend.js';

let queue = Promise.resolve();
/** `list`: [{ at, title }] */
export function remind(kind, list) {
  queue = queue.catch(() => {}).then(async () => {
    // İlk sürümlerde tür yazılmıyordu; onlar beat'lere ait.
    const others = ((await call('data_load', { name: 'plan' })) ?? []).filter((one) => (one.kind ?? 'beat') !== kind);
    await call('data_save', { name: 'plan', value: [...others, ...list.map((one) => ({ ...one, kind }))] });
  });
  return queue;
}
