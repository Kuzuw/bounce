# Copyright 2026 Kuzuw and Bounce contributors. MPL-2.0, like the tree it changes.
"""Bounce's look for the Firefox edition: lime on near black, our welcome, our words and skins.

Called by prepare.py. Every change names the text it replaces and stops the build when that text is gone.
"""

import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIME, INK, PAPER = '#D4F53C', '#14151A', '#F7F7F8'
IDS = re.compile(r'^(-?[a-zA-Z][\w-]*) *=', re.M)


def swap(path, *pairs):
    text = path.read_text(encoding='utf-8')
    for old, new in pairs:
        if old not in text:
            sys.exit(f'{path}: not found: {old!r}')
        text = text.replace(old, new)
    path.write_text(text, encoding='utf-8', newline='\n')


def cut(path, start, end, new=''):
    text = path.read_text(encoding='utf-8')
    if start not in text or end not in text[text.index(start):]:
        sys.exit(f'{path}: not found: {start!r}')
    i = text.index(start)
    path.write_text(text[:i] + new + text[text.index(end, i) + len(end):], encoding='utf-8', newline='\n')


def append(path, text):
    if not path.is_file():
        sys.exit(f'{path}: gone')
    with path.open('a', encoding='utf-8', newline='\n') as file:
        file.write(text)


def prefs(zen):
    folder = zen / 'prefs'
    swap(folder / 'zen/theme.yaml', ('value: "AccentColor"', f'value: "{LIME}"'))
    swap(folder / 'zen/view.yaml', ('- name: zen.view.window.scheme\n  value: 2', '- name: zen.view.window.scheme\n  value: 0'))
    # The previews poll Google, Notion and Figma every minute. Whoever wants them turns them on.
    swap(folder / 'zen/integrations.yaml', ('- name: zen.integrations.enabled\n  value: true', '- name: zen.integrations.enabled\n  value: false'))
    # Mozilla's experiments and the new tab's pictures come from Mozilla's server.
    swap(folder / 'firefox/browser.yaml', ('- name: browser.preferences.experimental\n  value: true', '- name: browser.preferences.experimental\n  value: false'))
    swap(folder / 'firefox/newtab.yaml', *((f'- name: {name}\n  value: true', f'- name: {name}\n  value: false') for name in (
        'browser.newtabpage.activity-stream.newtabWallpapers.enabled', 'browser.newtabpage.activity-stream.newtabWallpapers.v2.enabled')))
    names = lambda path: re.findall(r'^- name: (\S+)', path.read_text(encoding='utf-8'), re.M)
    ours = folder / 'zen/bounce.yaml'
    taken = {name for path in folder.rglob('*.yaml') if path != ours for name in names(path)} & set(names(ours))
    if taken:
        sys.exit(f'Zen now sets these itself: {sorted(taken)}')


def colours(zen):
    src = zen / 'src/zen'
    swap(src / 'spaces/ZenGradientGenerator.mjs',
         ('''    if (this.isDarkMode) {
      // If the theme is dark, we want to use a lighter color
''', '''    if (
      this.isDarkMode &&
      (dim ||
        Services.prefs.getStringPref("zen.theme.accent-color") ===
          "AccentColor")
    ) {
      // If the theme is dark, we want to use a lighter color
'''),
         # Zen judges text on a colour the user typed in by the dimmed accent. Keep that.
         ('  getNativeAccentColor() {', '  getNativeAccentColor(dim = false) {'),
         ('return this.getNativeAccentColor();', 'return this.getNativeAccentColor(true);'),
         ('''  getGradient(colors, forToolbar = false) {
''', f'''  /** Bounce: the ground of a space without a colour of its own. */
  get groundColor() {{
    const own = Services.prefs.getStringPref("zen.theme.ground-color", "");
    if (
      /^#[0-9a-f]{{6}}$/i.test(own) &&
      this.luminance(this.hexToRgb(own)) > 0.3 !== this.isDarkMode
    ) {{
      return own;
    }}
    return this.isDarkMode ? "{INK}" : "{PAPER}";
  }}

  getGradient(colors, forToolbar = false) {{
'''),
         ('return forToolbar ? this.getToolbarModifiedBase() : getBrowserBg();', 'return this.groundColor;'),
         ('colors.length ? null : this.getNativeAccentColor(),', 'colors.length ? null : [this.getNativeAccentColor(), this.groundColor],'),
         ('    [9, 9, 29],\n    [21, 9, 28],', '    [20, 21, 26],\n    [33, 34, 39],'),
         ('    [224, 224, 238],\n    [248, 233, 228],', '    [247, 247, 248],\n    [240, 234, 221],'))
    cut(src / 'spaces/ZenGradientGenerator.mjs', '      const getBrowserBg = () => {', '      };\n')

    swap(src / 'common/styles/zen-theme.css',
         ('light-dark(rgb(235, 235, 235), #1b1b1b)', f'light-dark({PAPER}, {INK})'),
         ('light-dark(var(--zen-branding-bg), #171717)', f'light-dark(var(--zen-branding-bg), {INK})'),
         ('light-dark(rgb(244, 244, 244), rgb(31, 31, 31))', 'light-dark(rgb(244, 244, 244), #212227)'),
         ('rgb(24, 24, 24) 96%', '#1a1b21 96%'))
    swap(src / 'common/styles/zen-tokens.css',
         ('--zen-branding-dark: #101010', f'--zen-branding-dark: {INK}'),
         ('--zen-branding-paper: #e2e2e2', '--zen-branding-paper: #edebe5'),
         ('--zen-compact-mode-toolbar-background: light-dark(#e9e9e9, #101010)', f'--zen-compact-mode-toolbar-background: light-dark(#ececee, {INK})'),
         ('--zen-glance-browser-background: light-dark(#ffffff, #101010)', f'--zen-glance-browser-background: light-dark(#ffffff, {INK})'),
         ('--zen-settings-background: light-dark(#f3f3f4, #1e1e1e)', f'--zen-settings-background: light-dark(#f3f3f4, {INK})'),
         ('--zen-welcome-start-button-background: rgb(62, 115, 62)', f'--zen-welcome-start-button-background: {LIME}'),
         ('--zen-welcome-mock-browser-background: light-dark(#e2e2e2, #202020)', '--zen-welcome-mock-browser-background: light-dark(#e2e2e2, #2c2d31)'))
    swap(src / 'common/styles/zen-omnibox.css',
         ('rgb(26 26 26)', '#212227'), ('rgba(26, 26, 26, .85)', 'rgba(33, 34, 39, .92)'))
    # Lime keeps its brightness in dark windows, with dark text on it.
    swap(src / 'common/styles/zen-buttons.css',
         ('clamp(0.7, l, 0.85)', 'clamp(0.7, l, 0.92)'), ('clamp(0.55, l, 0.7)', 'clamp(0.55, l, 0.92)'),
         ('''    background: var(--zen-accent-button-background);
    color: white;''', '''    background: var(--zen-accent-button-background);
    color: contrast-color(var(--zen-accent-button-background));'''),
         ('color: var(--zen-big-accent-button-primary-active-color);', 'color: contrast-color(var(--zen-accent-button-background));'))

    settings = src / 'settings/zen-settings-window.css'
    swap(settings,
         ('--zen-settings-sidebar-background: light-dark(#e9e9eb, #262626)', '--zen-settings-sidebar-background: light-dark(#e9e9eb, #0f1014)'),
         ('rgba(38, 38, 38, 0.4)', 'rgba(15, 16, 20, 0.6)'),
         ('--zen-settings-sticky-background: light-dark(#fcfcfc, #282829)', '--zen-settings-sticky-background: light-dark(#fcfcfc, #212227)'))
    scheme = '''
/* Bounce: these windows are as dark or light as the browser's own. */
@media -moz-pref("zen.view.window.scheme", 0) {
  :root {
    color-scheme: dark;
  }
}
@media -moz-pref("zen.view.window.scheme", 1) {
  :root {
    color-scheme: light;
  }
}
'''
    append(settings, scheme)
    append(src / 'about/zen-about.css', scheme)


def welcome(zen):
    """Our mark drops in once instead of Zen's film, and nothing is looked up before the user asks."""
    folder = zen / 'src/zen/welcome'
    page = folder / 'ZenWelcome.mjs'
    cut(page, '<html:video id="zen-welcome-video"', '</html:video>', '<html:div id="zen-welcome-video"></html:div>')
    swap(page,
         ('''    const video = document.getElementById("zen-welcome-video");
    video.play().catch(() => {});
''', ''),
         ('        video.pause();\n', ''),
         ('          <html:h1 id="zen-welcome-title"></html:h1>', '''          <html:div id="bounce-mark">
            <html:div class="no-squircles"></html:div>
            <html:div class="no-squircles"></html:div>
          </html:div>
          <html:h1 id="zen-welcome-title"></html:h1>'''),
         ('"#zen-welcome-title .zen-welcome-char, #zen-welcome-start-button"', '"#bounce-mark, #zen-welcome-title .zen-welcome-char, #zen-welcome-start-button"'),
         ('    fetchAdBlocker();\n    clearBrowserElements();', '    clearBrowserElements();'),
         ('''          // The lookup is warmed at startup, so this usually settled long ago.
          if ((await fetchAdBlocker()) === null && content.isConnected) {
            pages.next();
          }
''', ''),
         ('''        async render(content, pages) {
          content.appendChild(
            createOption({
              id: "zen-welcome-block-ads-yes",''', '''        render(content) {
          content.appendChild(
            createOption({
              id: "zen-welcome-block-ads-yes",'''),
         ('''          if (gChoices.blockAds && _adBlocker) {
            installAddons([_adBlocker]);
          }''', '''          if (gChoices.blockAds) {
            fetchAdBlocker().then(found => found && installAddons([found]));
          }'''))
    # Zen files the pages it opens under "zen basics". We open none.
    cut(page, '      let tabsToGroup = [];\n', '        label: "zen basics",\n      });\n')

    swap(folder / 'jar.inc.mn',
         ('        content/browser/zen-videos/welcome-background.webm                      (../../zen/welcome/welcome-background.webm)\n', ''))
    (folder / 'welcome-background.webm').unlink()
    css = folder / 'zen-welcome.css'
    swap(css, ('light-dark(#ffffff, #1c1c1e)', f'light-dark(#ffffff, {INK})'), ('light-dark(#f6f6f8f5, #2b2b30ed)', 'light-dark(#f6f6f8, #1c1d22)'),
         ('light-dark(#ececee, #333338)', 'light-dark(#ececee, #2c2d31)'), ('    fill: white !important;\n', f'    fill: {INK} !important;\n'),
         ('  object-fit: cover;\n  pointer-events: none;\n  will-change: opacity;\n', f'  background: {INK};\n  pointer-events: none;\n  will-change: opacity;\n'))
    append(css, (HERE / 'welcome.css').read_text(encoding='utf-8'))


def words(zen):
    ids = lambda path: IDS.findall(path.read_text(encoding='utf-8'))
    for lang in ('en-US', 'tr'):
        ours, theirs = HERE / 'words' / lang, zen / 'locales' / lang / 'browser/browser'
        page = theirs / 'zen-welcome.ftl'
        if sorted(ids(ours / page.name)) != sorted(ids(page)):
            sys.exit(f'{page}: other messages than ours: {sorted(set(ids(ours / page.name)) ^ set(ids(page)))}')
        shutil.copy(ours / page.name, page)
        for name in ('zen-settings.ftl', 'zen-about.ftl', 'zen-general.ftl', 'zen-migration.ftl'):
            both = set(ids(ours / name)) & set(ids(theirs / name))
            if both:
                sys.exit(f'{theirs / name}: already there: {both}')
            append(theirs / name, '\n' + (ours / name).read_text(encoding='utf-8'))
    # "Bounce" ends in a hard s in Turkish, so what follows it changes too.
    ending, count = {'e': 'a', 'de': 'ta', 'den': 'tan', 'in': 'un', 'i': 'u'}, 0
    for path in (zen / 'locales/tr').rglob('zen*.ftl'):
        text, n = re.subn(r"(Bounce|\{ -brand-short-name \})['’](e|de|den|in|i)\b", lambda m: f'{m[1]}’{ending[m[2]]}', path.read_text(encoding='utf-8'))
        path.write_text(text, encoding='utf-8', newline='\n')
        count += n
    if count < 5:
        sys.exit(f'Only {count} Turkish endings changed')
    swap(zen / 'src/browser/locales/en-US/installer/custom-properties.patch', ('Tell Zen´s Team why', 'Tell us why'))
    swap(zen / 'src/browser/components/preferences/zen-settings.js', ('"Export Zen Mods"', '"Export mods"'))


def skins(zen):
    settings = zen / 'src/zen/settings'
    swap(settings / 'moz.build', ('    "ZenSettings.sys.mjs",', '    "BounceSkin.sys.mjs",\n    "ZenSettings.sys.mjs",'))
    names = sorted(path.name for path in (HERE / '../../skins').resolve().glob('*.bounce-tema'))
    section = (settings / 'sections/BounceSettingsSkin.mjs').read_text(encoding='utf-8')
    missing = [name for name in names if f'"{name.removesuffix(".bounce-tema")}"' not in section]
    if missing or not names:
        sys.exit(f'BounceSettingsSkin.mjs does not know these skins: {missing or "none found"}')
    lines = '        content/browser/zen-components/windows/settings/sections/BounceSettingsSkin.mjs         (../../zen/settings/sections/BounceSettingsSkin.mjs)\n'
    (settings / 'skins').mkdir()
    for name in names:
        shutil.copy(HERE / '../../skins' / name, settings / 'skins' / name)
        lines += f'        content/browser/bounce-skins/{name}        (../../zen/settings/skins/{name})\n'
    append(settings / 'jar.inc.mn', lines)
    swap(settings / 'ZenSettingsWindow.mjs',
         ('import { ZenSettingsAppearance }', 'import { BounceSettingsSkin } from "./sections/BounceSettingsSkin.mjs";\nimport { ZenSettingsAppearance }'),
         ('      appearance: new ZenSettingsAppearance(this),', '      appearance: new ZenSettingsAppearance(this),\n      bounceSkin: new BounceSettingsSkin(this),'))
    top = 'role="tabpanel" data-pane="appearance" hidden="hidden">\n'
    swap(settings / 'panes/appearance.inc.xhtml', (top, top + '''          <html:div class="zen-settings-group">
            <html:h2 id="bounce-skin-header" data-l10n-id="bounce-skin-header"/>
            <html:div class="zen-settings-card">
              <html:div class="zen-settings-row">
                <html:div id="bounce-skins" role="group" aria-labelledby="bounce-skin-header"/>
              </html:div>
              <html:div class="zen-settings-row">
                <html:span class="zen-settings-row-text">
                  <html:span data-l10n-id="bounce-skin-file"/>
                  <html:span id="bounce-skin-note" class="zen-settings-row-description" role="status" data-l10n-id="bounce-skin-file-note"/>
                </html:span>
                <html:button class="zen-settings-button" data-action="open-skin" data-l10n-id="bounce-skin-open"/>
              </html:div>
            </html:div>
          </html:div>
'''))
    append(settings / 'zen-settings-window.css', '''
/* Bounce: skins */

#bounce-skins {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: var(--zen-space-10);
  padding-block: var(--zen-space-6);
}

.bounce-skin {
  appearance: none;
  box-sizing: border-box;
  height: 56px;
  margin: 0;
  padding: var(--zen-space-8);
  border: 1px solid var(--zen-settings-separator-color);
  font: inherit;
  font-size: var(--zen-settings-font-size-small);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
  text-align: start;

  &::after {
    content: "";
    width: 22px;
    height: 4px;
    border-radius: 2px;
    background: var(--accent);
  }

  &[aria-pressed="true"] {
    outline: 2px solid AccentColor;
    outline-offset: 2px;
  }

  &:focus-visible {
    outline: var(--focus-outline);
    outline-offset: 2px;
  }
}
''')
    # The mods page is the door to Zen's store. Skins take its place.
    swap(zen / 'src/browser/components/preferences/preferences-xhtml.patch', ('+        view="paneZenMarketplace"', '+        hidden="true" view="paneZenMarketplace"'))


def updates(zen):
    """No update server yet: no rows that can only fail."""
    ask = 'Services.prefs.getBoolPref("bounce.updates.enabled", false)'
    swap(zen / 'src/zen/about/zen-about.js', ('    if (!lazy.AppConstants.MOZ_UPDATER) {', f'    if (!lazy.AppConstants.MOZ_UPDATER || !{ask}) {{'))
    swap(zen / 'src/zen/settings/sections/ZenSettingsGeneral.mjs', ('      !lazy.AppConstants.MOZ_UPDATER ||\n', f'      !lazy.AppConstants.MOZ_UPDATER ||\n      !{ask} ||\n'))
    # "Update complete" is no news on the very first start.
    swap(zen / 'src/zen/common/modules/ZenUpdates.mjs', ('    version === lastVersion ||\n', '    !lastVersion ||\n    version === lastVersion ||\n'))


def look(zen):
    """After the name is changed everywhere, so that "Based on Zen" survives."""
    for path in sorted((HERE / 'tree').rglob('*')):
        if path.is_file():
            target = zen / path.relative_to(HERE / 'tree')
            if target.suffix == '.webp' and not target.is_file():
                sys.exit(f'{target}: Zen has no such picture any more')
            if target.suffix == '.patch' and target.is_file():
                sys.exit(f'{target}: Zen changes this file too now')
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(path, target)
    prefs(zen)
    colours(zen)
    welcome(zen)
    words(zen)
    skins(zen)
    updates(zen)
