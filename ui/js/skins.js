/** Site görünümleri (skin): SoundCloud, Spotify ve Twitter'ın renkleri; her sitede yazı, görüntü ayarı ve kendi CSS'in. */
import { tx } from './words.js';
import { call, saveFile } from './backend.js';
import { attempt, el, iconButton, toast } from './dom.js';
import { inkOn, mix, pickFile, shrink, slider, surfaces } from './theme.js';
import { FONTS, fontAdd, fontSelect, loadFonts } from './typefaces.js';
import { hostOf } from './browser/address.js';
import { books } from './browser/books.js';
import { isWeb, tabs } from './browser/tabs.js';

const PLAIN = {
  on: false, accent: '#ff5500', ground: '#121212', text: '', font: '', head: '', weight: 0, gap: 0, letters: '', zoom: 100, radius: 3, bar: '', shots: '', calm: false,
  image: '', dim: 70, blur: 0, glass: 100, light: 100, contrast: 100, color: 100, tint: 0, round: false, wave: true, night: false, links: false, hide: [], css: '',
};
/** Sayıların sınırları; dışarıdan gelen dosya bunları aşamaz. */
const LIMITS = { weight: [0, 1], gap: [-1, 4], zoom: [60, 170], radius: [0, 28], dim: [0, 95], blur: [0, 40], glass: [20, 100], light: [40, 150], contrast: [50, 160], color: [0, 220], tint: [0, 70] };
export const READY = {
  'Bounce': { accent: '#d4f53c', ground: '#14151a', radius: 8 }, 'Gece yolu': { accent: '#ff7ac8', ground: '#120d1f', radius: 14 }, 'Buz': { accent: '#8fe3ff', ground: '#0b141b', radius: 6 },
  'Terminal': { accent: '#5dff8f', ground: '#050805', font: 'JetBrains Mono', radius: 0, letters: 'kucuk' }, 'Kor': { accent: '#ff6a3d', ground: '#17100d', radius: 10 }, 'Plak': { accent: '#ffd23f', ground: '#17130f', head: 'Righteous', radius: 8, round: true },
  'Kâğıt': { accent: '#c8452d', ground: '#f0eadd', font: 'Georgia', radius: 4 }, 'Mürekkep': { accent: '#f1efe9', ground: '#000000', radius: 0 },
  'Kulüp': { accent: '#ff2e88', ground: '#08060f', font: 'Chakra Petch', head: 'Michroma', radius: 2, color: 130 }, 'Kaset': { accent: '#ff9f43', ground: '#1b1512', font: 'Space Mono', head: 'VT323', radius: 0, color: 80, contrast: 108 },
  'Dergi': { accent: '#d1121b', ground: '#f6f3ee', font: 'Instrument Serif', head: 'Gloock', radius: 0, shots: 'gri' }, 'Beton': { accent: '#ffffff', ground: '#1c1d1f', font: 'Archivo Narrow', head: 'Anton', letters: 'buyuk', radius: 0, color: 0 },
  'Piksel': { accent: '#7cff6b', ground: '#101426', font: 'VT323', head: 'Press Start 2P', radius: 0, bar: 'ince' }, 'Bulut': { accent: '#5b7cff', ground: '#eef1fb', font: 'Outfit', radius: 20 },
  'Orman': { accent: '#9bd17a', ground: '#0e1613', font: 'Manrope', head: 'Young Serif', radius: 12 }, 'Karabasan': { accent: '#c40018', ground: '#070506', head: 'Pirata One', radius: 0, color: 70, contrast: 112 },
};
/** Gizlenebilecek parçalar: [ad, seçiciler]. */
const PARTS = {
  soundcloud: { yan: [tx('Yan panel'), '.l-sidebar-right'], yorum: [tx('Yorumlar'), '.commentsList, .commentForm, .commentPopover, .waveformCommentsNode, .listenDetails__trackComments, .soundPlayer__comments'], sayi: [tx('Dinlenme ve beğeni sayıları'), '.sc-ministats, .soundStats, .infoStats'],
    afis: [tx('Üstteki duyuru şeridi'), '.banner'], uygulama: [tx('Uygulama indirme ve yasal bağlantılar'), '.mobileApps, .l-footer, .footer'] },
  spotify: { yan: [tx('Sağ panel'), '[data-testid="NPV_Panel_OpenDiv"], .Root__right-sidebar'], uygulama: [tx('Uygulama yükle düğmesi'), 'a[href="/download"]'] },
  twitter: { yan: [tx('Sağ sütun (gündem, öneriler)'), '[data-testid="sidebarColumn"], [data-app-frame] aside:not(.fixed)'], sayi: [tx('Beğeni ve görüntülenme sayıları'), '[data-testid="app-text-transition-container"], .x-engagement-pill > :not(svg):not(:first-child)'],
    grok: ['Grok', '[data-testid="GrokDrawer"], a[href="/i/grok"], a[href^="/i/grok"], button[aria-label*="Grok"]'], premium: [tx('Premium çağrıları'), 'a[href^="/i/premium"], a[href^="/i/verified"], [data-testid="super-upsell-UpsellCardRenderProperties"]'] },
};
export function kindOf(url) {
  const { host } = new URL(url);
  if (host.endsWith('soundcloud.com')) return 'soundcloud';
  if (host === 'open.spotify.com') return 'spotify';
  return /(^|\.)(x|twitter)\.com$/.test(host) ? 'twitter' : '';
}

/** Renk çarkındaki yer, derece. */
function hue(color) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
  const top = Math.max(r, g, b), span = top - Math.min(r, g, b);
  if (!span) return null;
  return ((top === r ? (g - b) / span : top === g ? 2 + (b - r) / span : 4 + (r - g) / span) * 60 + 360) % 360;
}
const faint = (color, percent) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
const rules = (vars) => Object.entries(vars).map(([name, value]) => `--${name}: ${value} !important;`).join(' ');

const picture = (skin, tones) => (skin.image ? `
html::before { content: ''; position: fixed; z-index: -2; inset: ${-skin.blur * 2}px; background: url("${skin.image}") center / cover; filter: blur(${skin.blur}px); }
html::after { content: ''; position: fixed; z-index: -1; inset: 0; background: ${tones.ink}; opacity: ${skin.dim / 100}; }
html { background: ${tones.ink} !important; }` : '');

const spin = '@keyframes bounce-plak { to { transform: rotate(360deg); } }';
const makers = {
  soundcloud(skin, tones) {
    const own = hue(skin.accent), on = inkOn(skin.accent), base = skin.image ? 'transparent' : tones.ink;
    const vars = { 'surface-color': tones.ink, 'background-surface-color': tones.ink, 'highlight-color': tones.raised, 'background-highlight-color': tones.raised, 'primary-color': tones.text, 'font-primary-color': tones.text, 'secondary-color': tones.dim, 'font-secondary-color': tones.dim, 'special-color': skin.accent, 'font-special-color': skin.accent, 'link-color': skin.accent, 'link-standard-color': skin.accent };
    return `body, body * { ${rules(vars)} }
body { background: ${base} !important; color: ${tones.text} !important; }
.l-container, .l-content, .l-main, .l-fixed-fluid, .l-fluid-fixed, .sc-background-white, .l-user-hero, .l-listen-wrapper, .l-listen-hero { ${skin.image ? 'background-color: transparent !important;' : ''} }
.header, .playControls__inner, .playControls__bg, .dropdownMenu, .queue { background: ${tones.panel} !important; ${tones.frost} }
.sc-input, .headerSearch__input, .sc-textarea, textarea, .commentForm__input, .sc-button-secondary, .shuffleControl { background-color: ${tones.hover} !important; color: ${tones.text} !important; border-color: ${tones.line} !important; }
.sc-button-cta, .sc-button-primary, .sc-button-play, .playButton, .sc-button-follow:not(.sc-button-selected) { background-color: ${skin.accent} !important; border-color: ${skin.accent} !important; color: ${on} !important; }
.sc-button-play svg path, .playButton svg path { fill: ${on} !important; }
.sc-button-selected, .playControls .m-shuffling, .playControls .m-one, .playControls .m-all { color: ${skin.accent} !important; }
.playbackTimeline__progressBar, .playbackTimeline__progressHandle, .volume__sliderProgress, .volume__sliderHandle { background-color: ${skin.accent} !important; border-color: ${skin.accent} !important; }
.sc-border-light, .sc-border-light-top, .sc-border-light-bottom { border-color: ${tones.line} !important; }
.sc-artwork, .image__full, .playableTile__image, .sc-button, .sc-input, .headerSearch__input, .dropdownMenu, .banner { border-radius: ${skin.radius}px !important; }
.playableTile__image, .sound__coverArt, .sc-artwork { overflow: hidden; }
${skin.wave && own !== null ? `.waveform canvas, .waveform__layer canvas { filter: hue-rotate(${Math.round(own - 20)}deg); }` : ''}
${skin.wave && own === null ? '.waveform canvas, .waveform__layer canvas { filter: grayscale(1) brightness(1.4); }' : ''}
${skin.round ? `.fullHero__artwork .sc-artwork, .fullHero__artwork .image__full, .playbackSoundBadge .sc-artwork, .sound__coverArt .sc-artwork { border-radius: 50% !important; }
.playbackSoundBadge .sc-artwork, .playbackSoundBadge .image__full { animation: bounce-plak 4s linear infinite; }
${spin}` : ''}`;
  },
  spotify(skin, tones) {
    const on = inkOn(skin.accent);
    return `.encore-dark-theme, .encore-dark-theme *, .encore-bright-accent-set, .encore-base-set { ${rules({ 'background-base': skin.image ? tones.sheer : tones.ink, 'background-highlight': tones.panel, 'background-press': tones.hover, 'background-elevated-base': tones.raised, 'background-elevated-highlight': tones.hover, 'background-tinted-base': tones.hover, 'text-base': tones.text, 'text-subdued': tones.dim, 'text-bright-accent': skin.accent, 'essential-bright-accent': skin.accent, 'essential-base': tones.text, 'decorative-base': tones.text })} }
body, .Root__top-container { background: ${skin.image ? 'transparent' : tones.ink} !important; }
[data-testid="play-button"] span, .encore-bright-accent-set { background-color: ${skin.accent} !important; color: ${on} !important; }
[data-testid="play-button"] svg { fill: ${on} !important; }
img, [data-testid="card-click-handler"], button { border-radius: ${skin.radius}px; }
${skin.round ? `[data-testid="now-playing-widget"] img { border-radius: 50% !important; animation: bounce-plak 4s linear infinite; } ${spin}` : ''}`;
  },
  /** X'in kendi renk adları; ikinci bölüm hâlâ eski arayüzü gören hesaplar için. */
  twitter(skin, tones) {
    const on = inkOn(skin.accent), base = skin.image ? 'transparent' : tones.ink, steps = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 40, 50, 60, 70, 80, 85, 90, 95, 100];
    const vars = {
      'x-bg-primary': skin.image ? tones.sheer : tones.ink, 'x-bg-secondary': tones.panel, 'x-bg-tertiary': tones.hover, 'x-bg-quaternary': faint(tones.text, 5), 'x-bg-inputs': tones.hover, 'x-bg-modal': tones.raised, 'x-bg-sheets': tones.raised, 'x-toast-bg': tones.raised,
      'x-fg-primary': tones.text, 'x-fg-secondary': tones.dim, 'x-fg-tertiary': mix(tones.dim, tones.ink, 0.35), 'x-fg-inverted': tones.ink, 'x-fg-brand': skin.accent, 'x-fg-on-brand': on,
      'x-btn-brand': skin.accent, 'x-btn-brand-hover': mix(skin.accent, tones.ink, 0.12), 'x-btn-brand-pressed': mix(skin.accent, tones.ink, 0.22), 'x-btn-primary': skin.accent, 'x-btn-primary-hover': mix(skin.accent, tones.ink, 0.12), 'x-btn-primary-pressed': mix(skin.accent, tones.ink, 0.22), 'x-btn-inverted': on,
      'x-btn-secondary': tones.hover, 'x-btn-secondary-hover': tones.line, 'x-btn-secondary-pressed': tones.line, 'x-border-normal': tones.line, 'x-border-divider': tones.line, 'x-border-elevated': tones.line, 'x-border-hover': tones.line,
      'x-radius-m': (skin.radius / 12).toFixed(2), 'x-ring': skin.accent,
      ...Object.fromEntries(steps.flatMap((step) => { const key = String(step).padStart(2, '0'); return [[`x-bg-alpha-${key}`, faint(tones.ink, step)], [`x-fg-alpha-${key}`, faint(tones.text, step)]]; })),
    };
    const blue = 'rgb(29, 155, 240)';
    return `:root, [data-theme] { ${rules(vars)} }
.x-button.text-inverted, .x-button.bg-btn-primary, .bg-btn-primary { color: ${on} !important; }
html { background-color: ${tones.ink} !important; } body { background-color: ${base} !important; color: ${tones.text}; }
.r-kemksi, .r-14lw9ot, .r-yfoy6g, .r-1ykxob0, [style*="background-color: rgb(0, 0, 0)"] { background-color: ${skin.image ? 'transparent' : tones.ink} !important; }
.r-g2wdr4, .r-1uaug3w, .r-x572qd, .r-gu4em3 { background-color: ${tones.panel} !important; }
[style*="color: rgb(231, 233, 234)"], [style*="color: rgb(15, 20, 25)"], [style*="color: rgb(247, 249, 249)"] { color: ${tones.text} !important; }
[style*="color: rgb(113, 118, 123)"], [style*="color: rgb(83, 100, 113)"], [style*="color: rgb(139, 152, 165)"] { color: ${tones.dim} !important; }
[style*="color: ${blue}"], .r-1cvl2hr { color: ${skin.accent} !important; }
[style*="background-color: ${blue}"], .r-l5o3uw { background-color: ${skin.accent} !important; }
.r-1kqtdi0, .r-1igl3o0, .r-2sztyj, .r-1roi411 { border-color: ${tones.line} !important; }
[data-testid="tweetPhoto"], [data-testid="videoPlayer"], [data-testid="card.wrapper"], [data-testid="tweetPhoto"] img { border-radius: ${skin.radius}px !important; }`;
  },
  '': (skin, tones) => [
    skin.links && `a:any-link, a:any-link * { color: ${skin.accent} !important; }`,
    skin.radius !== PLAIN.radius && `img, video, button, input, [role="button"] { border-radius: ${skin.radius}px !important; }`,
    skin.text && `body, body *:not(a, a *) { color: ${tones.text} !important; }`,
  ].filter(Boolean).join('\n'),
};

/** Bounce'un verdiği yazı tipi sayfada bu adla açılır; Windows'unkiler kendi adıyla. */
const family = (font) => `"Bounce ${font}", "${font}", "Segoe UI", sans-serif`;
const ICONLESS = ':not(i, svg, svg *, [class*="icon" i], [class*="fa-" i])';
const HEADS = 'h1, h2, h3, [role="heading"], .soundTitle__title, .sc-text-h1, .sc-text-h2, .sc-text-h3';
/** Hangi site olursa olsun geçerli ayarlar. */
function common(skin, kind) {
  const inverted = kind === '' && skin.night;
  const filters = [skin.light !== 100 && `brightness(${skin.light / 100})`, skin.contrast !== 100 && `contrast(${skin.contrast / 100})`, skin.color !== 100 && `saturate(${skin.color / 100})`, inverted && 'invert(0.92) hue-rotate(180deg)'].filter(Boolean);
  const media = 'img, video, canvas, picture, iframe, [style*="background-image"]';
  return [
    `:root { accent-color: ${skin.accent}; } ::selection { background: ${skin.accent}; color: ${inkOn(skin.accent)}; }`,
    filters.length && `html { filter: ${filters.join(' ')}; }`,
    inverted && `html { background: #111 !important; } ${media} { filter: invert(1) hue-rotate(180deg); }`,
    skin.font && `body, body *${ICONLESS} { font-family: ${family(skin.font)} !important; }`,
    skin.head && `body :is(${HEADS})${ICONLESS}, body :is(${HEADS}) *${ICONLESS} { font-family: ${family(skin.head)} !important; }`,
    skin.weight > 0 && `body { -webkit-text-stroke-width: ${skin.weight}px; }`,
    skin.gap !== 0 && `body, body * { letter-spacing: ${skin.gap}px !important; }`,
    skin.letters && `body, body *:not(input, textarea, code, pre, [contenteditable], [contenteditable] *) { text-transform: ${skin.letters === 'buyuk' ? 'uppercase' : 'lowercase'} !important; }`,
    skin.shots === 'gri' && `:is(${media}):not(:hover) { filter: grayscale(1); }`,
    skin.shots === 'hepgri' && `${media} { filter: grayscale(1); }`,
    skin.shots === 'soluk' && `:is(${media}):not(:hover) { opacity: 0.65; }`,
    skin.shots && `${media} { transition: filter 0.25s, opacity 0.25s; }`,
    skin.bar === 'ince' && `* { scrollbar-width: thin !important; scrollbar-color: ${skin.accent} transparent !important; }`,
    skin.bar === 'gizli' && '* { scrollbar-width: none !important; }',
    skin.calm && '*, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }',
    skin.tint > 0 && `body::after { content: '' !important; position: fixed !important; inset: 0; z-index: 2147483647; pointer-events: none; background: ${skin.accent}; mix-blend-mode: color; opacity: ${skin.tint / 100}; }`,
  ];
}

export function cssOf(skin, kind) {
  if (!skin.on) return '';
  const tones = surfaces(skin.ground);
  if (skin.text) Object.assign(tones, { text: skin.text, dim: mix(skin.text, skin.ground, 0.38) });
  // Saydam panel arkasındaki görseli gösterir, buzlu cam gibi bulanıklaştırır.
  Object.assign(tones, { panel: skin.glass < 100 ? faint(tones.raised, skin.glass) : tones.raised, sheer: skin.glass < 100 ? faint(tones.ink, Math.max(0, skin.glass - 40)) : 'transparent', frost: skin.glass < 100 ? 'backdrop-filter: blur(16px) !important;' : '' });
  const hidden = skin.hide.map((id) => PARTS[kind]?.[id]?.[1]).filter(Boolean);
  return [
    kind && `html { color-scheme: ${tones.day ? 'light' : 'dark'}; }`, kind && picture(skin, tones), makers[kind](skin, tones), ...common(skin, kind),
    hidden.length && `${hidden.join(', ')} { display: none !important; }`, skin.css,
  ].filter(Boolean).join('\n');
}
/** Siteye ve kayda giden hâli. */
export function made(skin, kind) {
  return { skin, css: cssOf(skin, kind), at: Date.now(), fonts: skin.on ? [...new Set([skin.font, skin.head].filter(Boolean))] : [], zoom: skin.on ? skin.zoom : 100 };
}

let kept = null;
/** Görünüm siteye bağlıdır, hangi sekmede açılırsa açılsın onu giyer. 1.4 ve öncesi sekmeye bağlardı. */
async function restore() {
  if (kept) return;
  kept = { mine: {}, ...await call('data_load', { name: 'skins' }).catch(() => null) };
  if (kept.hosts) return;
  const sites = (await call('settings_get').catch(() => null))?.sites ?? [];
  kept.hosts = Object.fromEntries(sites.filter(({ id }) => kept.sites?.[id]).map(({ id, url }) => [hostOf(url), kept.sites[id]]));
  delete kept.sites;
}
let timer;
function keep() { clearTimeout(timer); timer = setTimeout(() => attempt(() => call('data_save', { name: 'skins', value: kept })), 400); }
const fields = Object.keys(PLAIN).filter((key) => key !== 'on');
const CHOICES = { letters: ['', 'kucuk', 'buyuk'], bar: ['', 'ince', 'gizli'], shots: ['', 'gri', 'hepgri', 'soluk'] };
/** Dışarıdan gelen dosyadan yalnızca bilinen ve doğru türde alanlar alınır. */
export function checked(found) {
  const skin = {};
  for (const key of fields) {
    const value = found[key];
    if (typeof value !== typeof PLAIN[key] || (key === 'hide' && !Array.isArray(value))) continue;
    if (['accent', 'ground', 'text'].includes(key) && !(key === 'text' && value === '') && !/^#[0-9a-f]{6}$/i.test(value)) continue;
    if (['font', 'head'].includes(key) && !/^[\p{L}\p{N} ._-]{0,60}$/u.test(value)) continue;
    if (CHOICES[key] && !CHOICES[key].includes(value)) continue;
    if (key === 'image' && value && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) continue;
    skin[key] = LIMITS[key] ? Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], value)) : value;
  }
  return skin;
}

const any = (list) => list[Math.floor(Math.random() * list.length)];
/** Uyumlu bir sürpriz: koyu ya da açık zemin, ona oturan parlak vurgu, rastgele yazı. */
function surprise() {
  const paint = (h, s, l) => { const a = s * Math.min(l, 1 - l), at = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return `#${at(0)}${at(8)}${at(4)}`; };
  const h = Math.random() * 360, day = Math.random() < 0.2;
  const bundled = FONTS.slice(0, FONTS.indexOf('Segoe UI')).filter((font) => !['Nosifer', 'Monoton', 'Press Start 2P', 'Rubik Glitch', 'Rubik Wet Paint', 'Six Caps'].includes(font));
  return { accent: paint((h + any([0, 30, 150, 180, 210])) % 360, 0.85, day ? 0.42 : 0.66), ground: day ? paint(h, 0.35, 0.94) : paint(h, 0.3, 0.07), radius: any([0, 4, 8, 14, 22]), font: Math.random() < 0.6 ? any(bundled) : '', head: Math.random() < 0.5 ? any(bundled) : '' };
}

const WIDTH = 340;
/** Açık kalan bölümler, panel yeniden açılınca da öyle dursun. */
const unfolded = new Set();
/** Sitenin sağında açılır; her değişiklik sayfada hemen görünür. Kapatan işlevi döndürür. */
export async function openPanel(site, closed) {
  await Promise.all([restore(), loadFonts()]);
  const kind = kindOf(site.url);
  const home = hostOf(site.url);
  const skin = () => ({ ...PLAIN, ...kept.hosts[home]?.skin });
  const dress = (host, next) => {
    const one = kept.hosts[host] = made(next, kindOf(`https://${host}/`));
    for (const tab of tabs.list) if (tab.born && isWeb(tab) && hostOf(tab.url) === host) attempt(() => call('tab_style', { id: tab.id, skin: { at: one.at, css: one.css, fonts: one.fonts, zoom: one.zoom } }));
    keep();
  };
  const wear = (next) => dress(home, next);
  const set = (values, redraw = true) => { wear({ ...skin(), ...values, on: true }); if (redraw) draw(); };
  const panel = el('aside.skin-panel', { ariaLabel: tx`${site.title} görünümü` });
  const close = () => { panel.remove(); call('tab_frame', { side: 0 }); closed(); };

  function draw() {
    const now = skin(), top = panel.scrollTop, parts = PARTS[kind];
    /** Hazır görünüm seçilince de kalan seçimler. */
    const stays = () => { const { hide, zoom, css } = skin(); return { hide, zoom, css }; };
    const card = (name, theme, extra) => {
      const one = { ...PLAIN, ...theme }, tones = surfaces(one.ground);
      const button = el('button.theme-card', { onclick: () => set({ ...PLAIN, ...stays(), ...theme }) }, el('span', {}, name), el('i'), extra);
      Object.assign(button.style, { background: one.ground, color: tones.text, borderColor: tones.line, borderRadius: `${one.radius}px`, fontFamily: one.head || one.font ? `"${one.head || one.font}"` : '' });
      button.querySelector('i').style.background = one.accent;
      return button;
    };
    const section = (title, ...children) => el('details.skin-part', { open: unfolded.has(title), ontoggle() { this.open ? unfolded.add(title) : unfolded.delete(title); } }, el('summary', {}, title), el('div', {}, children.filter(Boolean)));
    const range = (title, key, step, say) => slider(title, now[key], [...LIMITS[key], step], say, (value) => set({ [key]: value }, false));
    const check = (title, key) => el('label.row', {}, el('input', { type: 'checkbox', checked: Boolean(now[key]), onchange() { set({ [key]: this.checked }, false); } }), title);
    const chips = (key, list) => el('div.chips', {}, list.map(([id, title]) => el('button', { ariaPressed: now[key] === id, onclick: () => set({ [key]: id }) }, title)));
    const ink = (title, key, value) => el('label.row', {}, el('span.grow', {}, title), el('input', { type: 'color', value, ariaLabel: title, oninput() { set({ [key]: this.value }, false); } }));
    const px = (value) => `${value} px`, percent = (value) => tx`%${value}`;
    const name = el('input', { placeholder: tx('Skin adı'), ariaLabel: tx('Skin adı'), maxLength: 24 });
    const only = () => { const last = skin(); return Object.fromEntries(fields.map((key) => [key, last[key]])); };
    panel.replaceChildren(...[
      el('div.row', {}, el('h2.grow', {}, tx`${site.title} görünümü`), iconButton('close', tx('Paneli kapat'), close)),
      el('div.row', {}, el('label.row.grow', {}, el('input', { type: 'checkbox', checked: now.on, onchange() { wear({ ...skin(), on: this.checked }); draw(); } }), tx('Görünüm açık')),
        el('button', { title: tx('Rastgele renk ve yazı'), onclick: () => set({ ...PLAIN, ...stays(), links: kind === '', ...surprise() }) }, tx('Şaşırt beni'))),
      !kind && el('p.dim', {}, tx('Bu sitenin renkleri tek tek boyanamıyor. Yazısını, tonunu, parlaklığını değiştirebilir ya da siteyi karartabilirsin.')),
      kind && el('div.themes', {}, Object.entries(READY).map(([title, theme]) => card(tx(title), theme)),
        Object.entries(kept.mine).map(([title, theme]) => el('div.own-theme', {}, card(title, theme), iconButton('close', tx`${title} skinini sil`, () => { delete kept.mine[title]; keep(); draw(); })))),
      section(tx('Renk'),
        ink(tx('Vurgu'), 'accent', now.accent), kind && ink(tx('Zemin'), 'ground', now.ground),
        ink(now.text ? tx('Yazı rengi') : tx('Yazı rengi (kendiliğinden)'), 'text', now.text || surfaces(now.ground).text), now.text && el('div', {}, el('button', { onclick: () => set({ text: '' }) }, tx('Yazı rengini Bounce seçsin'))),
        !kind && check(tx('Siteyi karart'), 'night'), !kind && check(tx('Bağlantıları vurgu rengine boya'), 'links'), kind === 'soundcloud' && check(tx('Dalga formunu da boya'), 'wave'),
        range(tx('Renk filtresi'), 'tint', 1, percent)),
      section(tx('Yazı'),
        el('label.field', {}, tx('Yazı tipi'), fontSelect(now.font, (font) => set({ font }, false), { none: tx('Sitenin kendi yazısı') })),
        el('label.field', {}, tx('Başlıkların yazısı'), fontSelect(now.head, (head) => set({ head }, false), { none: tx('Ötekilerle aynı'), label: tx('Başlıkların yazısı') })),
        el('div', {}, fontAdd((font) => set({ font }))),
        chips('letters', [['', 'Aa'], ['kucuk', tx('hepsi küçük')], ['buyuk', tx('HEPSİ BÜYÜK')]]),
        range(tx('Kalınlık'), 'weight', 0.05, (value) => (value ? `+${Math.round(value * 100)}` : 'normal')), range(tx('Harf arası'), 'gap', 0.1, px)),
      section(tx('Biçim'),
        range(tx('Büyüklük'), 'zoom', 5, percent), range(tx('Köşeler'), 'radius', 1, px),
        el('span.dim', {}, tx('Kaydırma çubuğu')), chips('bar', [['', tx('Sitenin')], ['ince', tx('İnce, renkli')], ['gizli', tx('Gizli')]]),
        el('span.dim', {}, tx('Kapaklar ve fotoğraflar')), chips('shots', [['', 'Normal'], ['gri', tx('Gri, üstüne gelince renkli')], ['hepgri', tx('Hep gri')], ['soluk', tx('Soluk')]]),
        ['soundcloud', 'spotify'].includes(kind) && check(tx('Çalan kapak plak gibi dönsün'), 'round'), check(tx('Animasyonları kapat'), 'calm')),
      kind && section(tx('Arka plan'),
        el('div.row.wrap', {}, el('button', { onclick: async () => { const file = await pickFile('image/*'); const image = await attempt(() => shrink(file, 1400)); if (image) set({ image, glass: now.glass === 100 ? 70 : now.glass }); } }, now.image ? tx('Başka görsel') : tx('Görsel seç')), now.image && el('button', { onclick: () => set({ image: '' }) }, tx('Kaldır'))),
        now.image && range(tx('Karartma'), 'dim', 1, percent), now.image && range(tx('Bulanıklık'), 'blur', 1, px),
        now.image && slider(tx('Saydamlık'), 100 - now.glass, [0, 80, 1], percent, (value) => set({ glass: 100 - value }, false))),
      section(tx('Görüntü ayarı'), range(tx('Parlaklık'), 'light', 1, percent), range(tx('Kontrast'), 'contrast', 1, percent), range(tx('Doygunluk'), 'color', 1, percent),
        el('div', {}, el('button', { onclick: () => set({ light: 100, contrast: 100, color: 100 }) }, tx('Sıfırla')))),
      parts && section(tx('Gizle'), ...Object.entries(parts).map(([id, [title]]) => el('label.row.check', {}, el('input', { type: 'checkbox', checked: now.hide.includes(id), onchange() { const { hide } = skin(); set({ hide: this.checked ? [...hide, id] : hide.filter((one) => one !== id) }, false); } }), title))),
      section(tx('Kendi CSS’in'), el('textarea.code', { rows: 8, spellcheck: false, value: now.css, ariaLabel: tx('Kendi CSS’in'), placeholder: '.header { display: none }', oninput() { set({ css: this.value }, false); } })),
      section(tx('Sakla ve paylaş'),
        el('div.row', {}, name, el('button', { onclick() { const title = name.value.trim(); if (!title) return name.focus(); kept.mine[title] = only(); keep(); draw(); toast(tx`${title} kaydedildi`); } }, tx('Kaydet'))),
        el('div.row.wrap', {}, el('button', { onclick: () => attempt(async () => { if (await saveFile(`${name.value.trim() || `${site.title} skin`}.bounce-skin`, JSON.stringify({ bounceSkin: 1, ...only() }))) toast(tx('Skin dosyası kaydedildi')); }) }, tx('Dosya olarak ver')),
          el('button', { onclick: async () => {
            const file = await pickFile('.bounce-skin,.css,.json');
            const found = await attempt(async () => { const text = await file.text(); if (/\.css$/i.test(file.name)) return { css: text }; const one = JSON.parse(text); if (one.bounceSkin !== 1) throw tx('Bu bir Bounce skini değil'); return checked(one); });
            if (found) set(found);
          } }, tx('Skin ya da CSS aç'))),
        el('button', { title: tx('Renkler, yazı ve biçim öteki sitelere de geçer; gizlediklerin ve CSS’in burada kalır'), onclick: () => attempt(async () => {
          const others = [...new Set([...books.favourites, ...tabs.list.filter(isWeb)].map(({ url }) => hostOf(url)))].filter((host) => host && host !== home);
          for (const other of others) { const old = kept.hosts[other]?.skin; dress(other, { ...PLAIN, ...only(), on: true, hide: old?.hide ?? [], css: old?.css ?? '' }); }
          toast(others.length ? tx`Görünüm ${others.length} siteye daha geçti` : tx('Favorilerinde ve sekmelerinde başka site yok'));
        }) }, tx('Favori sitelerime de giydir'))),
      el('button', { onclick: () => { wear({ ...PLAIN }); draw(); } }, tx('Sitenin kendi hâline dön')),
    ].filter(Boolean));
    panel.scrollTop = top;
  }
  draw();
  document.body.append(panel);
  await attempt(() => call('tab_frame', { side: WIDTH }));
  return close;
}
