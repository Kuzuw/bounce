#!/usr/bin/env python3
# Copyright 2026 Kuzuw and Bounce contributors. MPL-2.0, like the tree it changes.
"""Turns a zen-browser/desktop checkout into Bounce's Firefox edition.

    python prepare.py <zen checkout>            before `npm ci`
    python prepare.py <zen checkout> --tools    after `npm ci`: the build tool has addresses of its own

The edition is built on Zen (MPL-2.0) and Firefox (MPL-2.0). It gets its own name, icon and
identifiers, and never talks to Zen's servers. Internal names (zen-*.ftl, zen.* prefs) stay
as they are, so moving to a newer Zen stays a one-line change.
"""

import json
import re
import shutil
import sys
from pathlib import Path

from look import cut, look, swap
from pictures import pictures
from studio import studio

HERE = Path(__file__).resolve().parent
NAME, FULL, BINARY = 'Bounce', 'Bounce Gecko', 'bouncegecko'
VERSION = '3.0a1'
HOME = 'https://github.com/Kuzuw/bounce'
NOWHERE = 'bounce-has-no-servers.qjz9zk'
SKIP = ('/tests/', '/@types/', 'external-patches')
ZEN_SITE = re.compile(r'https?://(?:[\w-]+\.)?zen-browser\.app[^\s"\'`<>)]*')


def files(root, *suffixes):
    for path in sorted(root.rglob('*')):
        name = path.as_posix()
        if path.is_file() and path.suffix in suffixes and not any(skip in name for skip in SKIP):
            yield path


def identity(zen):
    surfer = json.loads((zen / 'surfer.json').read_text())
    surfer.update(name=FULL, vendor='Kuzuw', appId=BINARY, binaryName=BINARY, updateHostname=NOWHERE)
    release = surfer['brands']['release']
    release.update(backgroundColor='#14151A', brandShorterName=NAME, brandShortName=NAME, brandFullName=FULL)
    release['release'].update(displayVersion=VERSION, github={'repo': 'Kuzuw/bounce'})
    surfer['brands'] = {'release': release}
    (zen / 'surfer.json').write_text(json.dumps(surfer, indent=2) + '\n')
    shutil.rmtree(zen / 'configs/branding/twilight')
    swap(zen / 'configs/common/mozconfig',
         ('app-basename=Zen', 'app-basename=BounceGecko'), ('MOZ_APP_BASENAME=Zen', 'MOZ_APP_BASENAME=BounceGecko'),
         ('app.zen-browser', 'io.github.kuzuw.bounce'), ('https://github.com/zen-browser/desktop', HOME))
    # Zen forces LTO on Intel Macs. It does not fit a free runner.
    swap(zen / 'configs/macos/mozconfig', ('  if test "$ZEN_RELEASE"; then\n    # override LTO settings', '  if test "$ZEN_RELEASE" && ! test "$ZEN_DISABLE_LTO"; then\n    # override LTO settings'))
    swap(zen / 'src/build/moz-build.patch', ('updates.zen-browser.app', NOWHERE))
    swap(zen / 'src/browser/installer/windows/nsis/uninstaller-nsi.patch',
         ('https://links.zen-browser.app/uninstall-feedback?', HOME + '/issues?'))
    # The profile folder is named after these. With Zen's name we would open Zen's own profiles.
    swap(zen / 'src/toolkit/moz-configure.patch', ('default="zen"', f'default="{BINARY}"'), ('default="Zen Team"', 'default="Kuzuw"'),
         ('return "zen"', f'return "{BINARY}"'), ('default="app.zen-browser"', 'default="io.github.kuzuw.bounce"'))

    brand = zen / 'configs/branding/release'
    shutil.rmtree(brand)
    shutil.copytree(HERE / 'branding', brand)


def words(zen):
    """The visible name, in every language."""
    changed = 0
    for path in zen.glob('locales/*/**/zen*.ftl'):
        text = path.read_text(encoding='utf-8')
        new = re.sub(r'\bZen\b', NAME, text)
        if new != text:
            path.write_text(new, encoding='utf-8', newline='\n')
            changed += 1
    if changed < 10:
        sys.exit(f'Only {changed} language files changed')


def buttons(zen):
    """Donations are Zen's, and mods and sharing need Zen's servers. Credit stays, dead buttons go."""
    swap(zen / 'src/zen/about/zen-about.inc.xhtml',
         ('<html:a id="zen-about-donate" href="https://www.zen-browser.app/donate" data-l10n-id="zen-about-donate"/>',
          '<html:a href="https://github.com/zen-browser/desktop" data-l10n-id="bounce-based-on"/>'),
         ('data-l10n-name="github-link" href="https://github.com/zen-browser/desktop"', f'data-l10n-name="github-link" href="{HOME}"'),
         ('https://github.com/zen-browser/desktop/issues', HOME + '/issues'))
    side = zen / 'src/zen/settings/sidebar.inc.xhtml'
    for action in ('open-donate', 'open-mods'):
        cut(side, f'<html:button class="zen-settings-category" data-action="{action}">', '</html:button>')
    cut(zen / 'src/zen/library/ZenLibrary.mjs',
        '''      {
        image: "chrome://browser/skin/zen-icons/heart-circle-fill.svg",
        l10nId: "library-footer-donate-button",''', '''        },
      },
''')
    cut(zen / 'src/zen/common/modules/ZenUpdates.mjs',
        '''      {
        url: "https://www.zen-browser.app/donate",''', '''      },
''')
    swap(zen / 'src/zen/boosts/zen-boost-editor.inc.xhtml',
         ('<button id="zen-boost-share"', '<button id="zen-boost-share" style="display: none"'))
    with (zen / 'src/zen/common/styles/zen-popup.css').open('a', encoding='utf-8', newline='\n') as file:
        file.write('''
/* Bounce has no sharing server. */
#context_zenShareWorkspace,
#context_zenShareFolder,
#context_zenShareSplitView {
  display: none !important;
}
''')


def servers(zen):
    swap(zen / 'prefs/zen/share.yaml', ('https://share.zen-browser.app', f'https://{NOWHERE}'))
    swap(zen / 'prefs/zen/mods.yaml', ('https://zen-browser.app/*', f'https://{NOWHERE}/*'))
    swap(zen / 'src/zen/mods/ZenMods.mjs', ('https://zen-browser.github.io/theme-store/themes/', f'https://{NOWHERE}/'))
    for path in files(zen / 'src', '.mjs', '.js', '.xhtml', '.html', '.css', '.patch', '.cpp', '.ftl'):
        text = path.read_text(encoding='utf-8')
        new = ZEN_SITE.sub(HOME, text)
        if new != text:
            path.write_text(new, encoding='utf-8', newline='\n')
    left = [f'{path}: {found}' for folder in ('src', 'prefs', 'configs') for path in files(zen / folder, '.mjs', '.js', '.xhtml', '.html', '.patch', '.cpp', '.yaml', '')
            for found in re.findall(r'(?:https?|wss?)://[\w.-]*zen-browser\.(?:app|github\.io)\S*', path.read_text(encoding='utf-8', errors='ignore'))]
    if left:
        sys.exit('Zen addresses left:\n' + '\n'.join(left))


def tools(zen):
    path = zen / 'node_modules/@zen-browser/surfer/dist/commands/patches/branding-patch.js'
    text = path.read_text(encoding='utf-8')
    new, count = ZEN_SITE.subn(HOME, text)
    new = new.replace('https://github.com/zen-browser/desktop/issues', HOME + '/issues')
    if count < 8:
        sys.exit(f'{path}: only {count} addresses found')
    # A new profile must not open web pages nobody asked for.
    new, count = re.subn(r'(pref\("startup\.homepage_(?:override_url|welcome_url(?:\.additional)?)", ")[^"]*"', r'\1"', new)
    if count != 3:
        sys.exit(f'{path}: {count} start pages found, not 3')
    path.write_text(new, encoding='utf-8', newline='\n')


def main():
    zen = Path(sys.argv[1]).resolve()
    if '--tools' in sys.argv:
        return tools(zen)
    identity(zen)
    words(zen)
    buttons(zen)
    look(zen)
    studio(zen)
    pictures(zen)
    servers(zen)
    print('Bounce Gecko tree is ready.')


if __name__ == '__main__':
    main()
