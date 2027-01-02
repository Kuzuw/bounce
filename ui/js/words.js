/**
 * Arayüzün dili. Yazılar kodda Türkçe durur; İngilizcede en.js'teki karşılığı görünür, yoksa Türkçesi kalır.
 * Dili Rust söyler (BOUNCE_LANG). Söylemezse: eskiden beri kullanan Türkçede kalır, yeni kuranınki Windows'unki gibi olur.
 */
const page = globalThis.document;
// İş parçacığında sayfa da kayıt da yok; dili, onu açan sayfa adına yazar.
const told = globalThis.BOUNCE_LANG || (page ? localStorage.getItem('dil') || (localStorage.length ? 'tr' : navigator.language) : globalThis.name);
export const lang = /^tr\b/i.test(told) ? 'tr' : 'en';
if (page) {
  localStorage.setItem('dil', lang);
  page.documentElement.lang = lang;
}
/** Mac'te pencere düğmeleri solda ve sistemindir; kısayollar ⌘ ile çalışır. */
export const mac = /Mac/.test(navigator.userAgent);
page?.documentElement.classList.toggle('mac', mac);
/** Sayı, tarih ve saat biçimi. */
export const locale = lang === 'tr' ? 'tr-TR' : 'en-GB';
const EN = lang === 'en' ? (await import('./en.js')).default : {};

/** tx('Kaydet') ya da tx`${ad} hazır`; şablonun anahtarı "{0} hazır"dır. */
export function tx(text, ...values) {
  if (typeof text === 'string') return EN[text] ?? text;
  const key = text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  return (EN[key] ?? key).replace(/\{(\d+)\}/g, (_, i) => values[i]);
}

let shapes;
/** Rust'tan gelen hazır yazı: içinde ad ya da sayı olabilir. */
export function heard(text) {
  if (lang === 'tr' || typeof text !== 'string') return text;
  if (EN[text]) return EN[text];
  shapes ??= Object.entries(EN).filter(([key]) => /\{\d+\}/.test(key) && key.replace(/\{\d+\}/g, '').trim().length > 5)
    .map(([key, value]) => [new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{(\d+)\\\}/g, '(.*?)')}$`, 's'), value]).sort((a, b) => b[1].length - a[1].length);
  for (const [shape, value] of shapes) {
    const found = shape.exec(text);
    if (found) return value.replace(/\{(\d+)\}/g, (_, i) => heard(found[Number(i) + 1]));
  }
  return text;
}

/** index.html'deki yazılar. */
if (page && lang === 'en') {
  for (const node of document.querySelectorAll('[title], [aria-label]')) for (const name of ['title', 'aria-label']) if (node.hasAttribute(name)) node.setAttribute(name, tx(node.getAttribute(name)));
  for (const node of document.querySelectorAll('span, button')) if (!node.children.length && node.textContent.trim()) node.textContent = tx(node.textContent.trim());
}

/** LYNX SHARE'in Bounce'taki adı; yalnızca burada ve en.js'te yazar. */
export const DAW = tx('Beste');
