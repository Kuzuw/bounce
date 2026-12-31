#!/usr/bin/env python3
# Copyright 2026 Kuzuw and Bounce contributors. GPL-3.0-only, see LICENSE.
"""Signs a finished build and writes the update list that installed copies read.

    python appcast.py feed --packages DIR --tag engine-v3.23.4.1 --key KEY.pem \\
        --public-key BASE64 --out appcast-win.xml [--previous OLD.xml]
    python appcast.py public-key KEY.pem

The key is an Ed25519 private key in PEM form, as `openssl genpkey -algorithm ed25519` writes it.
It belongs to the owner of the repository and never to the repository. This script does not create
one. Needs OpenSSL 3 on the PATH and nothing else. The whole design is in docs/engine/UPDATES.md.
"""

import argparse
import base64
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from email.utils import formatdate
from pathlib import Path

SPARKLE = 'http://www.andymatuschak.org/xml-namespaces/sparkle'
RELEASES = 'https://github.com/Kuzuw/bounce/releases'
# The browser runs the update with Chromium's own switches, which only the mini installer knows.
PACKAGE = re.compile(r'bounce-browser_(\d+(?:\.\d+){3})_(x64|arm64)-mini-installer\.exe')
TAG = re.compile(r'[A-Za-z0-9._-]+')


class Refused(Exception):
    """The feed would be wrong or unsafe."""


def openssl(*args, data=None):
    result = subprocess.run(['openssl', *map(str, args)], input=data, capture_output=True, check=False)
    if result.returncode:
        raise Refused(f"openssl {args[0]}: {result.stderr.decode(errors='replace').strip()}")
    return result.stdout


def public_key(key):
    """The 32 bytes that go into the browser as WINSPARKLE_ED_KEY, in base64."""
    der = openssl('pkey', '-in', key, '-pubout', '-outform', 'DER')
    # A fixed 12 byte header that names Ed25519, then the key.
    if len(der) != 44 or der[:12] != bytes.fromhex('302a300506032b6570032100'):
        raise Refused(f'{key}: not an Ed25519 key')
    return base64.b64encode(der[12:]).decode()


def sign(path, key):
    return base64.b64encode(openssl('pkeyutl', '-sign', '-rawin', '-inkey', key, '-in', path)).decode()


def verify(path, signature, public):
    """The same check that the browser makes before it runs the file."""
    raw = base64.b64decode(public, validate=True)
    if len(raw) != 32:
        raise Refused('The public key has to be 32 bytes in base64')
    with tempfile.TemporaryDirectory() as folder:
        der, sig = Path(folder, 'key.der'), Path(folder, 'sig')
        der.write_bytes(bytes.fromhex('302a300506032b6570032100') + raw)
        sig.write_bytes(base64.b64decode(signature, validate=True))
        openssl('pkeyutl', '-verify', '-rawin', '-pubin', '-keyform', 'DER', '-inkey', der,
                '-in', path, '-sigfile', sig)


def number(version):
    return tuple(int(part) for part in version.split('.'))


def feed_version(text):
    found = [one.text.strip() for one in ET.fromstring(text).iter(f'{{{SPARKLE}}}version')]
    if not found:
        raise Refused('The previous feed has no version')
    return max(found, key=number)


def build_feed(packages, tag, key, public, previous=None, now=None):
    """Returns the XML text. One version, one file for each processor type."""
    if not TAG.fullmatch(tag):
        raise Refused(f'Not a tag: {tag!r}')
    if public_key(key) != public:
        raise Refused('This key does not belong to the browser that is out there. Nobody could update.')

    files = {}
    for path in sorted(Path(packages).iterdir()):
        match = PACKAGE.fullmatch(path.name)
        if match:
            files[match[2]] = (match[1], path)
    versions = {version for version, _ in files.values()}
    if len(versions) != 1:
        raise Refused(f'Expected mini installers of one version, found {sorted(versions) or "none"}')
    version = versions.pop()
    if previous is not None and number(version) <= number(feed_version(previous)):
        raise Refused(f'{version} is not newer than {feed_version(previous)}, which is already out')

    ET.register_namespace('sparkle', SPARKLE)
    rss = ET.Element('rss', {'version': '2.0'})
    channel = ET.SubElement(rss, 'channel')
    ET.SubElement(channel, 'title').text = 'Bounce'
    item = ET.SubElement(channel, 'item')
    ET.SubElement(item, 'title').text = f'Bounce {version}'
    ET.SubElement(item, 'pubDate').text = formatdate(now, usegmt=True)
    ET.SubElement(item, 'link').text = f'{RELEASES}/tag/{tag}'
    ET.SubElement(item, f'{{{SPARKLE}}}version').text = version
    for arch, (_, path) in files.items():
        signature = sign(path, key)
        verify(path, signature, public)
        ET.SubElement(item, 'enclosure', {
            'url': f'{RELEASES}/download/{tag}/{path.name}',
            f'{{{SPARKLE}}}edSignature': signature,
            f'{{{SPARKLE}}}os': f'windows-{arch}',
            'length': str(path.stat().st_size),
            'type': 'application/octet-stream',
        })
    ET.indent(rss)
    return '<?xml version="1.0" encoding="utf-8"?>\n' + ET.tostring(rss, encoding='unicode') + '\n'


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    feed = commands.add_parser('feed')
    for name in ('--packages', '--tag', '--key', '--public-key', '--out'):
        feed.add_argument(name, required=True)
    feed.add_argument('--previous')
    commands.add_parser('public-key').add_argument('key')
    args = parser.parse_args(argv)
    try:
        if args.command == 'public-key':
            print(public_key(args.key))
            return 0
        previous = Path(args.previous).read_text(encoding='utf-8') if args.previous else None
        text = build_feed(args.packages, args.tag, args.key, args.public_key, previous)
    except Refused as error:
        print(error, file=sys.stderr)
        return 1
    Path(args.out).write_text(text, encoding='utf-8', newline='\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
