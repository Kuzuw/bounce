/** chrome.send ile C++ arasındaki köprü: yanıt bekleyen çağrılar ve tarayıcının haberleri (window.cr). */
const waiting = new Map(), hears = new Map();
let count = 0;
export const send = (name, ...args) => chrome.send(name, args);
export const ask = (name, ...args) => new Promise((resolve, reject) => { const id = `${name}_${++count}`; waiting.set(id, { resolve, reject }); chrome.send(name, [id, ...args]); });
export function hear(event, run) {
  if (!hears.has(event)) hears.set(event, new Set());
  hears.get(event).add(run);
  return () => hears.get(event).delete(run);
}
window.cr = {
  webUIResponse(id, fine, answer) { const one = waiting.get(id); waiting.delete(id); if (fine) one?.resolve(answer); else one?.reject(answer); },
  webUIListenerCallback(event, ...args) { for (const run of [...(hears.get(event) ?? [])]) run(...args); },
};
