"""Starts the freshly built browser on a real Windows desktop and writes down what it does.

    python try_it.py <folder with the packages> <results folder>
"""

import itertools
import json
import re
import subprocess
import sys
import time
import urllib.request
import winreg
import zipfile
from pathlib import Path

import websocket
from PIL import ImageGrab

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

PORT = 9333
PAGE, UBLOCK = 'gimjdokmhchomddhbgcigkmnfkneejig', 'blockjmkbacgjkknlgpkjjiijinjdanf'
packages, results = Path(sys.argv[1]), Path(sys.argv[2])
results.mkdir(exist_ok=True)
found, numbers = [], itertools.count(1)


def check(name, ok, detail=''):
    found.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:2000]})
    print('OK ' if ok else 'BAD', name, str(detail)[:300], flush=True)


def ask(path, method='GET'):
    request = urllib.request.Request(f'http://127.0.0.1:{PORT}{path}', method=method)
    return json.load(urllib.request.urlopen(request, timeout=10))


def cdp(target, method, **params):
    link = websocket.create_connection(target['webSocketDebuggerUrl'], timeout=20, suppress_origin=True)
    try:
        number = next(numbers)
        link.send(json.dumps({'id': number, 'method': method, 'params': params}))
        while (answer := json.loads(link.recv())).get('id') != number:
            pass
        return answer.get('result', answer)
    finally:
        link.close()


def js(target, code):
    return cdp(target, 'Runtime.evaluate', expression=code, awaitPromise=True, returnByValue=True).get('result', {}).get('value')


def visit(url, name, wait=5):
    target = ask(f'/json/new?{url}', 'PUT')
    time.sleep(wait)
    ImageGrab.grab().save(results / f'{name}.png')
    text = cdp(target, 'Runtime.evaluate', expression='document.title + "\\n" + (document.body?.innerText ?? "")')
    return target, text.get('result', {}).get('value', '')


archive = next(packages.glob('*-windows.zip'))
with zipfile.ZipFile(archive) as file:
    file.extractall('acik')
program = next(Path('acik').rglob('chrome.exe')).resolve()
profile, log = Path('profil').resolve(), (results / 'ag.json').resolve()
browser = subprocess.Popen([str(program), f'--user-data-dir={profile}', f'--remote-debugging-port={PORT}',
                            '--remote-allow-origins=*', f'--log-net-log={log}', '--start-maximized'])
try:
    for _ in range(60):
        try:
            about = ask('/json/version')
            break
        except OSError:
            time.sleep(1)
    else:
        raise SystemExit('The browser did not open its door in a minute')
    check('Browser starts', True, about)
    time.sleep(8)
    ImageGrab.grab().save(results / 'ilk-acilis.png')
    check('First page is our setup', any('setup' in t['url'] for t in ask('/json')), [t['url'] for t in ask('/json')])
    for url, name in (('chrome://newtab', 'yeni-sekme'), ('chrome://settings', 'ayarlar'),
                      ('chrome://settings/appearance', 'gorunum'), ('chrome://settings/help', 'hakkinda'),
                      ('chrome://extensions', 'uzantilar')):
        _, text = visit(url, name)
        check(f'{name}: opens and never says Helium', text and 'Helium' not in text, text[:600])
    target, _ = visit('chrome://newtab', 'yeni-sekme-bounce')
    check('New tab is our own page', js(target, "document.querySelector('.stage') ? chrome.runtime.id : ''") == PAGE)
    check('Our page reads the window layout', js(target, "import('/js/frame.js').then((m) => m.here() && m.frame('layout') !== undefined)"))
    check('No studio, no studio button', js(target, "import('/js/frame.js').then((m) => m.studio()).then((yes) => !yes && !document.querySelector('.to-studio'))"))
    # Stands in for the studio's own key (src-tauri/src/browsers.rs). Nothing is started.
    studio = r'Software\Classes\bounce-studio\shell\open\command'
    winreg.SetValue(winreg.HKEY_CURRENT_USER, studio, winreg.REG_SZ, f'"{sys.executable}" --kapi "%1"')
    target, _ = visit('chrome://newtab', 'yeni-sekme-studyo')
    check('With a studio the button shows', js(target, "Boolean(document.querySelector('.to-studio'))"))
    winreg.DeleteKey(winreg.HKEY_CURRENT_USER, studio)
    for name, file in (('Şeker', 'skin-seker'), ('Kulüp', 'skin-kulup'), ('Bounce', 'skin-bounce')):
        js(target, f"import('/js/skin.js').then((m) => m.wearLook('{name}', false))")
        time.sleep(3)
        ImageGrab.grab().save(results / f'{file}.png')
        same = js(target, "import('/js/frame.js').then((m) => new Promise((done) => chrome.settingsPrivate.getPref(m.SKIN, (pref) => done(pref.value === m.frame('skin')))))")
        check(f'The window wears {name}', same, 'compare the tab strip in the picture')
    target, text = visit('https://example.com', 'site')
    check('A site opens', 'Example Domain' in text, text[:200])
    agent = cdp(target, 'Runtime.evaluate', expression='navigator.userAgent')['result']['value']
    check('Looks like a normal browser to sites', 'Chrome/' in agent and 'Bounce' not in agent, agent)
    blockers = [t['url'] for t in ask('/json') if t['url'].startswith(f'chrome-extension://{UBLOCK}')]
    check('uBlock Origin is inside', blockers, blockers)
    time.sleep(20)
finally:
    subprocess.run(['taskkill', '/IM', 'chrome.exe'], capture_output=True)
    time.sleep(5)
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(browser.pid)], capture_output=True)

    time.sleep(2)
    hosts = sorted(set(re.findall(r'"(?:https?|wss?)://([\w.-]+)', log.read_text(errors='replace')))) if log.exists() else []
    log.unlink(missing_ok=True)
    # Ends in .qjz9zk: an address that exists nowhere, put in place of a switched off service; the browser refuses to open it.
    nosy = [h for h in hosts if not h.endswith('.qjz9zk') and re.search(r'helium|imput|google|gstatic|doubleclick', h)]
    check('Calls neither Google nor Helium on its own', hosts and not nosy, {'all': hosts, 'unwanted': nosy})
    (results / 'result.json').write_text(json.dumps(found, indent=1, ensure_ascii=False), encoding='utf-8')
sys.exit(not all(one['ok'] for one in found))
