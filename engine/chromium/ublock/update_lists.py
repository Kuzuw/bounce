#!/usr/bin/env python3
# Copyright 2026 Kuzuw and Bounce contributors. GPL-3.0-only, see LICENSE.
"""Writes lists.json: where uBlock Origin gets its filter lists in Bounce.

    python update_lists.py <checkout of github.com/imputnet/uBlock> <its tag>

The packaged extension has no addresses for the lists that are on by default, because Helium's
own server hands them out. Bounce has no server, so it ships the addresses that uBlock Origin
itself uses. Run this when `[ublock_origin] version` in Helium's deps.ini changes.
"""

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def is_remote(url):
    return '://' in url


def convert(assets):
    """The addresses stay as they are, except for what Helium controls."""
    out = {}
    for name, entry in assets.items():
        # The catalogue itself and Helium's own lists come with the browser instead of its repository.
        if name == 'assets.json' or name.startswith('helium-'):
            entry = {**entry, 'contentURL': [u for u in entry['contentURL'] if not is_remote(u)]}
            if not entry['contentURL']:
                sys.exit(f'{name}: no local copy')
        out[name] = entry
    return out


def main():
    source, version = Path(sys.argv[1]), sys.argv[2]
    assets = json.loads((source / 'assets/assets.json').read_text(encoding='utf-8'))
    text = json.dumps(convert(assets), indent='\t', ensure_ascii=False) + '\n'
    (HERE / 'lists.json').write_text(text, encoding='utf-8', newline='\n')
    (HERE / 'version.txt').write_text(version + '\n', encoding='utf-8', newline='\n')
    print(f'{len(assets)} entries from uBlock Origin {version}')


if __name__ == '__main__':
    main()
