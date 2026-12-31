"""Starts the freshly built Firefox edition on a real Windows desktop and writes down what it does.

    python try_it.py <folder with the packages> <results folder>
"""

import json
import os
import re
import subprocess
import sys
import time
import zipfile
from pathlib import Path

from marionette_driver.marionette import Marionette
from PIL import ImageGrab

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

EXE = 'bouncegecko.exe'
packages, results = Path(sys.argv[1]), Path(sys.argv[2])
results.mkdir(exist_ok=True)
found = []


def check(name, ok, detail=''):
    found.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:2000]})
    print('OK ' if ok else 'BAD', name, str(detail)[:300], flush=True)


def shot(name):
    ImageGrab.grab().save(results / f'{name}.png')


def unpack():
    """The build leaves other zips next to the browser: a JavaScript shell and .xpt files."""
    for path in sorted(packages.glob('*.zip')):
        with zipfile.ZipFile(path) as file:
            inside = [name for name in file.namelist() if name.split('/')[-1] == EXE]
            if inside:
                file.extractall('acik')
                return (Path('acik') / inside[0]).resolve()
    sys.exit(f'No {EXE} in any zip: {[path.name for path in packages.iterdir()]}')


class Browser:
    """One run with its own profile. Marionette may only touch the browser's own window with the variable below."""

    def __init__(self, program, name, prefs=()):
        profile = Path(f'profil-{name}').resolve()
        profile.mkdir(exist_ok=True)
        (profile / 'user.js').write_text(''.join(f'user_pref("{key}", {json.dumps(value)});\n' for key, value in prefs), encoding='utf-8')
        env = {**os.environ, 'MOZ_REMOTE_ALLOW_SYSTEM_ACCESS': '1', 'MOZ_LOG': 'nsHostResolver:5', 'MOZ_LOG_FILE': str((results / f'ag-{name}').resolve())}
        subprocess.Popen([str(program), '--marionette', '--no-remote', '--profile', str(profile)], env=env)
        self.client = Marionette(host='127.0.0.1', port=2828)

    def __enter__(self):
        self.client.start_session(timeout=120)
        time.sleep(10)
        return self

    def __exit__(self, *_):
        subprocess.run(['taskkill', '/F', '/T', '/IM', EXE], capture_output=True)
        time.sleep(3)

    def inside(self, script):
        with self.client.using_context('chrome'):
            return self.client.execute_script(script)

    def inside_async(self, script):
        with self.client.using_context('chrome'):
            return self.client.execute_async_script(f'const done = arguments[arguments.length - 1]; (async () => {{ {script} }})().then(done, error => done("!" + error));', script_timeout=30000)


def first_run(program):
    with Browser(program, 'ilk') as browser:
        check('Browser starts', True, browser.client.session_capabilities)
        shot('ilk-acilis')
        text = browser.inside("return document.getElementById('zen-welcome')?.textContent ?? ''")
        check('Welcome is ours', 'Bounce' in text.replace('\n', '') and 'Zen' not in text, text)
        name = browser.inside('return [Services.appinfo.name, Services.appinfo.vendor, Services.appinfo.ID, Services.appinfo.platformVersion, document.title]')
        check('Calls itself Bounce', 'Zen' not in str(name) and 'Bounce' in str(name), name)
        folder = browser.inside("return Services.dirsvc.get('UAppData', Ci.nsIFile).path")
        check('Has a profile folder of its own', Path(folder).name.lower() == 'bouncegecko', folder)
        tabs = browser.inside('return gBrowser.tabs.map(tab => tab.linkedBrowser.currentURI.spec)')
        check('Opens no web page by itself', not any(url.startswith('http') for url in tabs), tabs)


def pages(program):
    with Browser(program, 'sayfa', [('zen.welcome-screen.seen', True)]) as browser:
        shot('pencere')
        for url, name in (('about:home', 'yeni-sekme'), ('about:preferences', 'ayarlar'), ('about:addons', 'eklentiler'),
                          ('about:support', 'destek'), ('https://example.com', 'site')):
            try:
                browser.client.navigate(url)
                time.sleep(4)
                text = browser.client.execute_script('return document.title + "\\n" + (document.body?.innerText ?? "")')
            except Exception as error:
                text = f'!{error}'
            shot(name)
            check(f'{name}: opens and never says Zen', text[:1] != '!' and not re.search(r'\bZen\b', text), text[:400])
        for skin in ('forest', 'good-morning', 'sunset'):
            error = browser.inside_async(f'''
                const {{ BounceSkin }} = ChromeUtils.importESModule("resource:///modules/zen/settings/BounceSkin.sys.mjs");
                const file = await fetch("chrome://browser/content/bounce-skins/{skin}.bounce-tema");
                await BounceSkin.wear(await file.json(), "{skin}");
                await new Promise(resolve => setTimeout(resolve, 1500));
                return document.documentElement.getAttribute("style").includes("--zen-primary-color") && getComputedStyle(document.documentElement).getPropertyValue("--ink") ? "" : "!not worn";''')
            shot(f'skin-{skin}')
            check(f'Skin {skin} is worn', error == '', error)
        browser.inside_async('''
            ChromeUtils.importESModule("resource:///modules/zen/settings/BounceSkin.sys.mjs").BounceSkin.takeOff();
            ChromeUtils.importESModule("resource:///modules/zen/settings/ZenSettings.sys.mjs").ZenSettings.open("appearance");
            await new Promise(resolve => setTimeout(resolve, 3000));''')
        shot('ayar-penceresi')
        cards = browser.inside('return Services.wm.getMostRecentWindow("Zen:Settings")?.document.querySelectorAll(".bounce-skin").length ?? 0')
        check('Settings show the skins', cards == 10, cards)
        time.sleep(15)


def hosts():
    names = set()
    for path in results.glob('ag-*'):
        names |= set(re.findall(r'\bhost \[([\w.-]+)\]', path.read_text(errors='replace')))
        path.unlink()
    check('Never calls Zen', not [name for name in names if 'zen' in name], sorted(names))


try:
    program = unpack()
    for part in (first_run, pages):
        try:
            part(program)
        except Exception as error:
            shot(f'hata-{part.__name__}')
            check(f'{part.__name__} finishes', False, repr(error))
    hosts()
finally:
    (results / 'result.json').write_text(json.dumps(found, indent=1, ensure_ascii=False), encoding='utf-8')
sys.exit(not found or not all(one['ok'] for one in found))
