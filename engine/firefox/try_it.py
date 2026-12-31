"""Starts the freshly built Firefox edition on a real Windows desktop and writes down what it does.

    python try_it.py <folder with the packages> <results folder>
"""

import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
import winreg
import zipfile
from pathlib import Path

from marionette_driver.marionette import Marionette
from PIL import ImageGrab

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

EXE = 'bouncegecko.exe'
HERE = Path(__file__).resolve().parent
# What docs/engine/CONNECTIONS.md lists for this edition, and the page that the test opens.
LISTED = {'firefox.settings.services.mozilla.com', 'firefox-settings-attachments.cdn.mozilla.net', 'content-signature-2.cdn.mozilla.net', 'example.com'}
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
        note = browser.inside('return document.querySelector("zen-sidebar-notification")?.textContent ?? ""')
        check('No news of an update at the first start', note == '', note)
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


STUDIO = r'Software\Classes\bounce-studio\shell\open\command'
ADDRESS = 'https://example.com/sarki?x=1&y=%C5%9F'
MENU = '''
    // A menu of the same name: Firefox fills its own only from a real right click.
    const target = document.createXULElement("menupopup");
    target.id = "contentAreaContextMenu";
    target.append(document.createXULElement("menuitem"));
    target.firstChild.id = "context-copylink";
    document.documentElement.append(target);
    window.gContextMenu = { onLink: true, linkURL: arguments0 };
    target.dispatchEvent(new CustomEvent("popupshowing", { bubbles: true }));
    window.gContextMenu = null;
    // Stays in the window: an item outside it ignores doCommand().
    target.id = "";
    const item = target.querySelector(".bounce-studio-send");'''


def studio(program):
    """The bridge to the studio, with a pretend studio that writes down how it was called."""
    here = Path('studyo ş').resolve()
    here.mkdir(exist_ok=True)
    told = here / 'called.json'
    pretend = here / 'bounce.exe'
    build = subprocess.run([r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe', '/nologo', '/target:winexe', f'/out:{pretend}', str(HERE / 'test/pretend.cs')], capture_output=True, text=True)
    if build.returncode:
        return check('A pretend studio for the test', False, build.stdout + build.stderr)
    seen = "const { BounceStudio } = ChromeUtils.importESModule('resource:///modules/BounceStudio.sys.mjs');"

    with Browser(program, 'studyosuz', [('zen.welcome-screen.seen', True)]) as browser:
        state = browser.inside(seen + 'return [BounceStudio.program?.path ?? null, !!document.getElementById("bounce-studio-button")]')
        check('Without the studio there is no button', state == [None, False], state)

    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, STUDIO) as key:
        winreg.SetValueEx(key, '', 0, winreg.REG_SZ, f'"{pretend}" --kapi "%1"')
    moved = Path(os.environ['LOCALAPPDATA']) / 'io.github.kuzuw.bounce/tasinma'
    try:
        moving_house(moved)
        with Browser(program, 'studyolu', [('zen.welcome-screen.seen', True)]) as browser:
            shot('studyo')
            spot = browser.inside('''
                const button = document.getElementById("bounce-studio-button");
                return button && [button.parentElement.id, button.getAttribute("label"), button.getBoundingClientRect().width > 0, button.getAttribute("removable")];''')
            check('Studio button stands in the sidebar', spot == ['zen-sidebar-foot-buttons', 'Studio', True, 'true'], spot)
            calls = []
            for script in ('document.getElementById("bounce-studio-button").doCommand();',
                           MENU.replace('arguments0', json.dumps(ADDRESS)) + 'item.doCommand();'):
                told.unlink(missing_ok=True)
                error = browser.inside_async(script)
                for _ in range(20):
                    if told.exists():
                        break
                    time.sleep(.5)
                calls.append(json.loads(told.read_text(encoding='utf-8')) if told.exists() else f'not called: {error}')
            check('Studio is called with nothing, then with the link', calls == [[], ['--al', ADDRESS]], calls)
            hidden = browser.inside(MENU.replace('arguments0', '"mailto:a@b.c"') + 'return item.hidden')
            check('Nothing but web links is offered', hidden is True, hidden)
            pages = browser.inside_async('''
                const { MigrationUtils } = ChromeUtils.importESModule("moz-src:///browser/components/migration/MigrationUtils.sys.mjs");
                const migrator = await MigrationUtils.getMigrator("bounce");
                const [profile] = await migrator.getSourceProfiles();
                for (const resource of await migrator.getResources(profile)) {
                    if (!await new Promise(done => resource.migrate(done))) return "!import failed: " + resource.type;
                }
                const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
                const page = await PlacesUtils.history.fetch("https://example.com/eski");
                const mark = await PlacesUtils.bookmarks.fetch({ url: "https://example.com/favori" });
                return [profile.name, page?.title, mark?.title];''')
            check('History and favourites come over from the studio', pages == ['Bounce', 'Eski sayfa', 'Favori ş'], pages)
    finally:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, STUDIO)
        shutil.rmtree(moved, ignore_errors=True)


def moving_house(folder):
    """The same tables and files as core/src/handover.rs writes."""
    (folder / 'Default').mkdir(parents=True, exist_ok=True)
    (folder / 'Local State').write_text('{"profile":{"info_cache":{"Default":{"name":"Bounce"}},"last_used":"Default"}}', encoding='utf-8')
    now = int((time.time() + 11_644_473_600) * 1_000_000)
    empty = {'children': [], 'type': 'folder', 'name': 'x', 'id': '9', 'date_added': str(now)}
    mark = {'type': 'url', 'id': '10', 'name': 'Favori ş', 'url': 'https://example.com/favori', 'date_added': str(now)}
    (folder / 'Default/Bookmarks').write_text(json.dumps({'version': 1, 'roots': {'bookmark_bar': {**empty, 'children': [mark]}, 'other': empty, 'synced': empty}}), encoding='utf-8')
    (folder / 'Default/History').unlink(missing_ok=True)
    base = sqlite3.connect(folder / 'Default/History')
    base.execute('CREATE TABLE urls(id INTEGER PRIMARY KEY,url LONGVARCHAR,title LONGVARCHAR,visit_count INTEGER DEFAULT 0 NOT NULL,typed_count INTEGER DEFAULT 0 NOT NULL,last_visit_time INTEGER NOT NULL,hidden INTEGER DEFAULT 0 NOT NULL)')
    base.execute('CREATE TABLE visits(id INTEGER PRIMARY KEY,url INTEGER NOT NULL,visit_time INTEGER NOT NULL,from_visit INTEGER,transition INTEGER DEFAULT 0 NOT NULL)')
    base.execute('INSERT INTO urls VALUES(1,?,?,1,0,?,0)', ('https://example.com/eski', 'Eski sayfa', now))
    base.execute('INSERT INTO visits VALUES(1,1,?,0,805306368)', (now,))
    base.commit()
    base.close()


def hosts():
    names = set()
    for path in results.glob('ag-*'):
        names |= set(re.findall(r'\bhost \[([\w.-]+)\]', path.read_text(errors='replace')))
        path.unlink()
    check('Never calls Zen', not [name for name in names if 'zen' in name], sorted(names))
    check('Calls nobody who is not listed', names <= LISTED, sorted(names - LISTED))


try:
    program = unpack()
    for part in (first_run, pages, studio):
        try:
            part(program)
        except Exception as error:
            shot(f'hata-{part.__name__}')
            check(f'{part.__name__} finishes', False, repr(error))
    hosts()
finally:
    (results / 'result.json').write_text(json.dumps(found, indent=1, ensure_ascii=False), encoding='utf-8')
sys.exit(not found or not all(one['ok'] for one in found))
