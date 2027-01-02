/**
 * Uzun işin arasında arayüze sıra verir. Pencere tepsideyken zamanlayıcılar saniyede bire, sonra dakikada bire
 * düşer; orada sıra ileti kanalından verilir, iş aynı hızda sürer.
 */
const waiting = [], { port1, port2 } = new MessageChannel();
port1.onmessage = () => waiting.shift()?.();
export const breathe = () => new Promise((resolve) => {
  if (!globalThis.document?.hidden) return void setTimeout(resolve);
  waiting.push(resolve);
  port2.postMessage(0);
});
