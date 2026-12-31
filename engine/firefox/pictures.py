# Copyright 2026 Kuzuw and Bounce contributors. MPL-2.0, like the tree it changes.
"""Mozilla's fox does not appear in Bounce: our mark stands where Firefox draws its mascot or its own logo.

`pictures/list.txt` was picked by eye from Firefox 162: kind, size and path of each picture. `mark` is our icon,
`glyph` a one-colour version for toolbars and menus, `blank` nothing. The build tool lays files in src/ over
Firefox's own, so nothing has to be patched. When Firefox moves on, look for new ones:

    find <firefox source> -name '*fox*' -o -name '*kit*' -o -name '*mascot*'

Logos that name another product, such as Firefox in the import list, stay.
"""

import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def drawing(kind, width, height):
    head = f'<svg xmlns="http://www.w3.org/2000/svg" width="{width:g}" height="{height:g}" viewBox="0 0 {width:g} {height:g}"'
    if kind == 'blank':
        return f'{head}/>\n'
    if kind == 'glyph':
        scale = min(width, height) / 16
        return (f'{head} fill="context-fill" fill-opacity="context-fill-opacity"><g transform="translate({width / 2 - 8 * scale:g} {height / 2 - 8 * scale:g}) scale({scale:g})">'
                '<rect x="2" y="1" width="3" height="14" rx="1.5"/><circle cx="10.25" cy="10.75" r="4.25"/></g></svg>\n')
    # The same shapes as branding/content/about-logo.svg.
    size = min(width, height) * .84
    return (f'{head}><g transform="translate({(width - size) / 2:g} {(height - size) / 2:g}) scale({size / 480:g}) translate(-16 -16)">'
            '<rect x="16" y="16" width="480" height="480" rx="116" fill="#d4f53c"/>'
            '<rect x="119" y="104" width="68" height="300" rx="34" fill="#14151a"/><circle cx="303" cy="306" r="98" fill="#14151a"/></g></svg>\n')


def pictures(zen):
    ready = {'.png': HERE / 'branding/content/about-logo.png', '.gif': HERE / 'pictures/mark.gif'}
    for line in (HERE / 'pictures/list.txt').read_text(encoding='utf-8').splitlines():
        kind, size, name = line.split()
        target = zen / 'src' / name
        if target.exists():
            sys.exit(f'{target}: Zen has its own picture here now')
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.suffix in ready:
            shutil.copy(ready[target.suffix], target)
        else:
            target.write_text(drawing(kind, *map(float, size.split('x'))), encoding='utf-8', newline='\n')
