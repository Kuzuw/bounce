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

HERE = Path(__file__).resolve().parent
NAME, FULL, BINARY = 'Bounce', 'Bounce Gecko', 'bouncegecko'
VERSION = '3.0a1'
HOME = 'https://github.com/Kuzuw/bounce'
NOWHERE = 'bounce-has-no-servers.qjz9zk'
SKIP = ('/tests/', '/@types/', 'external-patches')
ZEN_SITE = re.compile(r'https?://(?:[\w-]+\.)?zen-browser\.app[^\s"\'`<>)]*')


def swap(path, *pairs):
    text = path.read_text(encoding='utf-8')
    for old, new in pairs:
        if old not in text:
            sys.exit(f'{path}: not found: {old!r}')
        text = text.replace(old, new)
    path.write_text(text, encoding='utf-8', newline='\n')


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
    swap(zen / 'src/build/moz-build.patch', ('updates.zen-browser.app', NOWHERE))
    swap(zen / 'src/browser/installer/windows/nsis/uninstaller-nsi.patch',
         ('https://links.zen-browser.app/uninstall-feedback?', HOME + '/issues?'))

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
    path.write_text(new, encoding='utf-8', newline='\n')


def main():
    zen = Path(sys.argv[1]).resolve()
    if '--tools' in sys.argv:
        return tools(zen)
    identity(zen)
    words(zen)
    servers(zen)
    print('Bounce Gecko tree is ready.')


if __name__ == '__main__':
    main()
