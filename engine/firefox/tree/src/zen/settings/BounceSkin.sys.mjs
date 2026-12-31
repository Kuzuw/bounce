/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * Wears a .bounce-tema file: the same skins as in Bounce's own shell (ui/js/theme.js and
 * ui/js/browser/shape.js). Colours and layout become preferences, the rest becomes one
 * stylesheet for the browser window. Both outlive a restart, so nothing runs at startup.
 */

const HEX = /^#[0-9a-f]{6}$/i;
const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const FONT = /^[\p{L}\p{N} ._-]{1,60}$/u;

/** Every field we read, with the value it has when a file leaves it out. */
const USUAL = {
  accent: "#d4f53c",
  ground: "#14151a",
  font: "Instrument Sans",
  gap: 0,
  radius: 8,
  image: "",
  dim: 60,
  blur: 0,
  calm: false,
  css: "",
};
const USUAL_WEB = {
  tabs: "ust",
  tabLook: "klasik",
  tabClose: "her",
  whereLook: "hap",
  whereSide: "orta",
  whereWidth: 860,
  fullUrl: false,
  steps: true,
  reload: true,
  star: true,
  downloads: true,
  exts: true,
  favbar: "yok",
  backdrop: "",
  backdropDim: 35,
};
const RANGES = {
  gap: [-1, 4],
  radius: [0, 40],
  dim: [0, 95],
  blur: [0, 40],
  whereWidth: [320, 2400],
  backdropDim: [0, 90],
};
const PICKS = {
  tabs: ["ust", "yan"],
  tabLook: ["klasik", "hap", "kutu", "cizgi"],
  tabClose: ["her", "ustunde", "yok"],
  whereLook: ["hap", "kose", "cizgi", "duz"],
  whereSide: ["sol", "orta"],
  favbar: ["yok", "yeni", "her"],
};

const PREFS = [
  "zen.theme.accent-color",
  "zen.theme.ground-color",
  "zen.theme.border-radius",
  "zen.view.window.scheme",
  "zen.view.use-single-toolbar",
  "zen.view.sidebar-expanded",
  "zen.urlbar.show-domain-only-in-sidebar",
  "browser.toolbars.bookmarks.visibility",
  "ui.accentcolor",
  "ui.accentcolortext",
  "ui.accentcolor.dark",
  "ui.accentcolortext.dark",
  "ui.prefersReducedMotion",
  "bounce.skin.name",
];

const parts = color =>
  [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16));

/** How bright the eye sees it, 0 to 1. */
const light = color => {
  const [r, g, b] = parts(color).map(one => (one / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const mix = (a, b, share) => {
  const other = parts(b);
  return `#${parts(a)
    .map((one, i) =>
      Math.round(one + (other[i] - one) * share)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
};

const inkOn = color => (light(color) > 0.2 ? "#14151a" : "#ffffff");

/** Every surface comes from the ground; on a light one the text turns dark. */
function surfaces(ground) {
  const day = light(ground) > 0.3;
  const far = day ? "#1a1b20" : "#ffffff";
  return {
    day,
    raised: day ? mix(ground, "#ffffff", 0.6) : mix(ground, far, 0.055),
    hover: mix(ground, far, 0.1),
    line: mix(ground, far, day ? 0.15 : 0.115),
    rail: mix(ground, "#000000", day ? 0.045 : 0.28),
    text: day ? "#1b1c21" : "#edebe5",
    dim: day ? "#5d5f69" : "#a0a2ad",
  };
}

/** Only known fields of the right type and size get in. */
function known(values, usual) {
  return Object.fromEntries(
    Object.entries(usual).map(([key, fallback]) => {
      const value = values?.[key];
      const fine =
        typeof value == typeof fallback &&
        !(fallback === "" && key != "css" && value && !PICTURE.test(value)) &&
        !(String(fallback).startsWith("#") && !HEX.test(value)) &&
        !(key == "font" && !FONT.test(value)) &&
        !(PICKS[key] && !PICKS[key].includes(value));
      if (!fine) {
        return [key, fallback];
      }
      const [least, most] = RANGES[key] ?? [];
      return [
        key,
        least === undefined ? value : Math.min(most, Math.max(least, value)),
      ];
    })
  );
}

/**
 * A skin's own CSS runs in the browser's window, so it may not fetch anything
 * and may not leave its block. Backslashes can hide either, so they are out too.
 */
function safeCSS(css) {
  const bare = css.replace(/\/\*[^]*?\*\//g, " ");
  if (
    /url\s*\(|src\s*\(|image-set|@import|\\/i.test(
      bare.replace(/url\(\s*(["']?)data:[^"')\\]*\1\s*\)/gi, "")
    )
  ) {
    return "";
  }
  let depth = 0;
  for (const one of bare.replace(/"[^"\n]*"|'[^'\n]*'/g, "")) {
    depth += { "{": 1, "}": -1 }[one] ?? 0;
    if (depth < 0 || one == '"' || one == "'") {
      return "";
    }
  }
  return depth ? "" : bare;
}

const inWindow = css =>
  `@-moz-document url("chrome://browser/content/browser.xhtml") {\n${css}\n}\n`;

const veiled = (ground, dim, picture) =>
  `linear-gradient(${ground}${Math.round(dim * 2.55)
    .toString(16)
    .padStart(2, "0")} 0 0), url("${picture}") center / cover no-repeat`;

/** The stylesheet of a checked skin. */
function sheet({ theme, web }) {
  const { day, ...tones } = surfaces(theme.ground);
  const names = {
    ...tones,
    lime: theme.accent,
    on: inkOn(theme.accent),
    ink: theme.ground,
    radius: `${theme.radius}px`,
    "zen-branding-dark": day ? tones.text : theme.ground,
    "zen-branding-paper": day ? theme.ground : tones.text,
    "arrowpanel-background": tones.raised,
  };
  const rules = [
    `:root { ${Object.entries(names)
      .map(([name, value]) => `--${name}: ${value} !important;`)
      .join(" ")} }`,
  ];
  if (theme.font != USUAL.font) {
    rules.push(
      `:root { font-family: "${theme.font}", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif !important; }`
    );
  }
  if (theme.gap) {
    rules.push(`:root { letter-spacing: ${theme.gap}px !important; }`);
  }

  const tab = { hap: 999, kutu: 0 }[web.tabLook] ?? theme.radius;
  rules.push(
    `:root, #navigator-toolbox, .toolbarbutton-1, .urlbar-page-action, .identity-box-button {
  --tab-border-radius: ${tab}px !important;
  --border-radius-medium: ${tab}px !important;
  --toolbarbutton-border-radius: ${theme.radius}px !important;
}`
  );
  if (web.tabLook == "cizgi") {
    rules.push(`.tabbrowser-tab[selected] .tab-background {
  background: transparent !important;
  box-shadow: inset 0 -2px 0 ${theme.accent} !important;
}`);
  }
  if (web.tabClose == "yok") {
    rules.push(".tab-close-button { display: none !important; }");
  }

  const bar = "#urlbar:not([breakout-extend]) .urlbar-background";
  rules.push(
    {
      hap: `${bar} { border-radius: 999px !important; }`,
      kose: `${bar} { border-radius: 0 !important; }`,
      cizgi: `${bar} { background: transparent !important; outline: 1px solid ${tones.line} !important; outline-offset: -1px !important; }`,
      duz: `${bar} { background: transparent !important; }`,
    }[web.whereLook]
  );
  rules.push(`:root:not([zen-single-toolbar="true"]) #urlbar-container {
  max-width: ${web.whereWidth}px !important;
  margin-inline: ${web.whereSide == "orta" ? "auto" : "0 auto"} !important;
}`);

  const hidden = [
    [web.steps, "#back-button, #forward-button"],
    [web.reload, "#stop-reload-button"],
    [web.star, "#star-button-box"],
    [web.downloads, "#downloads-button"],
    [web.exts, "#unified-extensions-button, .unified-extensions-item"],
  ].flatMap(([shown, what]) => (shown ? [] : [what]));
  if (hidden.length) {
    rules.push(`${hidden.join(", ")} { display: none !important; }`);
  }

  if (theme.image) {
    const blur = theme.blur
      ? ` filter: blur(${theme.blur}px) !important; inset: -${theme.blur * 2}px !important;`
      : "";
    rules.push(
      `#zen-browser-background::after { background: ${veiled(theme.ground, theme.dim, theme.image)} !important;${blur} }`
    );
  }
  if (web.backdrop) {
    rules.push(
      `:root[zen-has-empty-tab="true"] #zen-browser-background::after { background: ${veiled(theme.ground, web.backdropDim, web.backdrop)} !important; }`
    );
  }

  let css = inWindow(rules.join("\n"));
  if (theme.css) {
    css += inWindow(theme.css);
  }
  // The style backend takes bytes, so everything outside ASCII is escaped.
  return css.replace(
    /[^\0-\x7f]/gu,
    one => `\\${one.codePointAt(0).toString(16)} `
  );
}

class nsBounceSkin {
  get name() {
    return Services.prefs.getStringPref("bounce.skin.name", "");
  }

  /** The colours a skin's card needs. */
  colors(skin) {
    const { accent, ground, radius } = known(skin, USUAL);
    return { accent, ground, radius, text: surfaces(ground).text };
  }

  /**
   * Checks a file and turns it into what gets applied. Throws if it is not a skin.
   *
   * @param {object} skin The parsed file.
   */
  read(skin) {
    if (![1, 2].includes(skin?.bounceTema)) {
      throw new Error("Not a Bounce skin");
    }
    const theme = known(skin, USUAL);
    const web = known(skin.web, USUAL_WEB);
    const css = safeCSS(theme.css);
    const cssLeftOut = !!theme.css.trim() && !css;
    theme.css = css;
    return { theme, web, cssLeftOut, css: sheet({ theme, web }) };
  }

  /**
   * @param {object} skin The parsed file.
   * @param {string} name What Settings shows as worn.
   * @returns {Promise<boolean>} Whether the skin's own CSS was left out.
   */
  async wear(skin, name) {
    const { theme, web, css, cssLeftOut } = this.read(skin);
    const { day } = surfaces(theme.ground);
    const { prefs } = Services;
    prefs.setStringPref("zen.theme.accent-color", theme.accent);
    prefs.setStringPref("zen.theme.ground-color", theme.ground);
    prefs.setIntPref("zen.theme.border-radius", Math.min(theme.radius, 20));
    prefs.setBoolPref("zen.view.sidebar-expanded", true);
    // There is no tab strip on top here: "on top" keeps the address bar over the page.
    prefs.setBoolPref("zen.view.use-single-toolbar", web.tabs == "yan");
    prefs.setBoolPref("zen.urlbar.show-domain-only-in-sidebar", !web.fullUrl);
    prefs.setStringPref(
      "browser.toolbars.bookmarks.visibility",
      { yok: "never", yeni: "newtab", her: "always" }[web.favbar]
    );
    // On white the accent is darkened until it can be read.
    const deep =
      light(theme.accent) > 0.25
        ? mix(theme.accent, "#000000", 0.5)
        : theme.accent;
    prefs.setStringPref("ui.accentcolor", deep);
    prefs.setStringPref("ui.accentcolortext", inkOn(deep));
    prefs.setStringPref("ui.accentcolor.dark", theme.accent);
    prefs.setStringPref("ui.accentcolortext.dark", inkOn(theme.accent));
    if (theme.calm) {
      prefs.setIntPref("ui.prefersReducedMotion", 1);
    } else {
      prefs.clearUserPref("ui.prefersReducedMotion");
    }
    prefs.setStringPref("bounce.skin.name", name);
    prefs.setIntPref("zen.view.window.scheme", day ? 1 : 0);
    await this.#style(css);
    return cssLeftOut;
  }

  /** Back to Bounce's own look. */
  async takeOff() {
    for (const pref of PREFS) {
      Services.prefs.clearUserPref(pref);
    }
    await this.#style("");
  }

  /** The sheet Zen loads into the browser's own windows; its mods store is gone here. */
  async #style(css) {
    const folder = PathUtils.join(PathUtils.profileDir, "chrome");
    await IOUtils.makeDirectory(folder);
    await IOUtils.writeUTF8(PathUtils.join(folder, "zen-themes.css"), css);
    Cc["@mozilla.org/zen/mods-backend;1"]
      .getService(Ci.nsIZenModsBackend)
      .rebuildModsStyles(css);
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (!win.closed && win.gZenThemePicker?.promiseInitialized) {
        win.gZenThemePicker.handleDarkModeChange();
      }
    }
  }
}

export const BounceSkin = new nsBounceSkin();
