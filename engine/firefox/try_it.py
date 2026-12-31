"""Starts the freshly built Firefox edition on a real Windows desktop and writes down what it does.

    python try_it.py <folder with the packages> <results folder>
"""

import json
import re
import subprocess
import sys
import time
import zipfile
from pathlib import Path

from marionette_driver.marionette import Marionette
from PIL import ImageGrab

packages, results = Path(sys.argv[1]), Path(sys.argv[2])
results.mkdir(exist_ok=True)
found = []


def check(name, ok, detail=''):
    found.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:2000]})
    print('OK ' if ok else 'BAD', name, str(detail)[:300], flush=True)


with zipfile.ZipFile(next(packages.glob('*.zip'))) as file:
    file.extractall('acik')
program = next(Path('acik').rglob('bouncegecko.exe')).resolve()
log = (results / 'ag').resolve()
Path('profil').mkdir(exist_ok=True)
browser = subprocess.Popen([str(program), '--marionette', '--no-remote', '--profile', str(Path('profil').resolve())],
                           env={**__import__('os').environ, 'MOZ_LOG': 'nsHostResolver:5', 'MOZ_LOG_FILE': str(log)})
try:
    client = Marionette(host='127.0.0.1', port=2828)
    client.start_session(timeout=90)
    check('Browser starts', True, client.session_capabilities)
    time.sleep(8)
    ImageGrab.grab().save(results / 'ilk-acilis.png')
    with client.using_context('chrome'):
        client.execute_script("Services.prefs.setBoolPref('zen.welcome-screen.seen', true)")
        name = client.execute_script("return [Services.appinfo.name, Services.appinfo.vendor, Services.appinfo.ID, Services.appinfo.platformVersion, document.title]")
    check('Calls itself Bounce', 'Zen' not in str(name) and 'Bounce' in str(name), name)
    for url, shot in (('about:home', 'yeni-sekme'), ('about:preferences', 'ayarlar'), ('about:addons', 'eklentiler'),
                      ('about:support', 'destek'), ('https://example.com', 'site')):
        try:
            client.navigate(url)
            time.sleep(4)
            text = client.execute_script('return document.title + "\\n" + (document.body?.innerText ?? "")')
        except Exception as error:
            text = f'!{error}'
        ImageGrab.grab().save(results / f'{shot}.png')
        check(f'{shot}: opens and never says Zen', text[:1] != '!' and not re.search(r'\bZen\b', text), text[:400])
    time.sleep(15)
finally:
    subprocess.run(['taskkill', '/F', '/T', '/PID', str(browser.pid)], capture_output=True)
    time.sleep(2)
    hosts = set()
    for path in results.glob('ag*'):
        hosts |= set(re.findall(r'Resolving host \[([\w.-]+)\]|\bhost \[([\w.-]+)\]', path.read_text(errors='replace')) and
                     [a or b for a, b in re.findall(r'Resolving host \[([\w.-]+)\]|\bhost \[([\w.-]+)\]', path.read_text(errors='replace'))])
        path.unlink()
    check('Never calls Zen', not [h for h in hosts if 'zen' in h], sorted(hosts))
    (results / 'result.json').write_text(json.dumps(found, indent=1, ensure_ascii=False), encoding='utf-8')
sys.exit(not all(one['ok'] for one in found))
