/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

const lazy = {};

ChromeUtils.defineESModuleGetters(lazy, {
  BounceSkin: "resource:///modules/zen/settings/BounceSkin.sys.mjs",
});

/** The skins that come with Bounce, by file name. "" is Bounce's own look. */
const kSkins = [
  "",
  "night-road",
  "good-morning",
  "terminal",
  "sunset",
  "candy",
  "nightmare",
  "side-a",
  "forest",
  "blank-page",
];

export class BounceSettingsSkin {
  #cards = document.getElementById("bounce-skins");
  #note = document.getElementById("bounce-skin-note");

  constructor(settings) {
    this.#fill();
    settings.watchPrefs(["bounce.skin.name"], () => this.#mark());
  }

  get actions() {
    return { "open-skin": () => this.#open() };
  }

  async #fill() {
    const cards = await Promise.all(
      kSkins.map(async id => {
        const skin = id
          ? await (
              await fetch(`chrome://browser/content/bounce-skins/${id}.bounce-tema`)
            ).json()
          : {};
        const { accent, ground, radius, text } = lazy.BounceSkin.colors(skin);
        const card = document.createElement("button");
        card.className = "bounce-skin";
        card.dataset.skin = id;
        card.style.cssText = `background: ${ground}; color: ${text}; border-radius: ${radius}px; --accent: ${accent};`;
        const name = document.createElement("span");
        document.l10n.setAttributes(name, `bounce-skin-${id || "usual"}`);
        card.append(name);
        card.addEventListener("click", () =>
          this.#wear(() =>
            id ? lazy.BounceSkin.wear(skin, id) : lazy.BounceSkin.takeOff()
          )
        );
        return card;
      })
    );
    this.#cards.replaceChildren(...cards);
    this.#mark();
  }

  #mark() {
    const { name } = lazy.BounceSkin;
    for (const card of this.#cards.children) {
      card.setAttribute("aria-pressed", card.dataset.skin == name);
    }
  }

  async #wear(change) {
    let note = "bounce-skin-file-note";
    try {
      if (await change()) {
        note = "bounce-skin-css-left-out";
      }
    } catch (ex) {
      console.error(ex);
      note = "bounce-skin-not-a-skin";
    }
    document.l10n.setAttributes(this.#note, note);
  }

  async #open() {
    const picker = Cc["@mozilla.org/filepicker;1"].createInstance(
      Ci.nsIFilePicker
    );
    const [title, kind] = await document.l10n.formatValues([
      "bounce-skin-pick",
      "bounce-skin-kind",
    ]);
    picker.init(window.browsingContext, title, Ci.nsIFilePicker.modeOpen);
    picker.appendFilter(kind, "*.bounce-tema");
    const result = await new Promise(resolve => picker.open(resolve));
    if (result != Ci.nsIFilePicker.returnOK) {
      return;
    }
    const { file } = picker;
    await this.#wear(async () =>
      lazy.BounceSkin.wear(await IOUtils.readJSON(file.path), file.leafName)
    );
  }
}
