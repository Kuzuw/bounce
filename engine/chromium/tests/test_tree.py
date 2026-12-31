# Copyright 2026 Kuzuw and Bounce contributors. GPL-3.0-only, see LICENSE.
"""Things that have to agree with each other, checked without a Chromium checkout."""

import json
import re
import unittest
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parents[1]
OWN = HERE / 'patches/bounce'


class Strings(unittest.TestCase):
    def test_english_texts_are_the_ones_in_the_patches(self):
        added = {line[1:].strip() for path in OWN.glob('*.patch')
                 for line in path.read_text(encoding='utf-8').splitlines() if line.startswith('+')}
        for one in json.loads((HERE / 'strings.json').read_text(encoding='utf-8')):
            self.assertIn(escape(one['en']), added, one['name'])
            self.assertTrue(one['tr'].strip(), one['name'])
            self.assertNotIn('Helium', one['en'] + one['tr'])


class Patches(unittest.TestCase):
    def test_series_lists_every_patch_once(self):
        listed = [line for line in (HERE / 'patches/series').read_text().split() if line.startswith('bounce/')]
        self.assertEqual(sorted(listed), sorted(f'bounce/{path.name}' for path in OWN.glob('*.patch')))


class Studio(unittest.TestCase):
    def test_browser_offers_what_the_studio_takes(self):
        gate = (HERE.parents[1] / 'core/src/gate.rs').read_text(encoding='utf-8')
        arms = re.findall(r'^\s*((?:"\w+" \| )+"\w+") => Some\(Kind::(?:Song|Picture)\)', gate, re.M)
        patch = (OWN / 'studio.patch').read_text(encoding='utf-8')
        self.assertEqual(len(arms), 2)
        self.assertEqual(sorted(re.findall(r'"(\w+)"', ' '.join(arms))), sorted(set(re.findall(r'L"\.(\w+)"', patch)) - {'exe'}))


class Lists(unittest.TestCase):
    """uBlock Origin only updates a list that has a public address."""

    def setUp(self):
        self.lists = json.loads((HERE / 'ublock/lists.json').read_text(encoding='utf-8'))

    @staticmethod
    def urls(entry):
        urls = entry.get('contentURL', [])
        return [urls] if isinstance(urls, str) else urls

    def test_default_lists_can_be_updated(self):
        for name, entry in self.lists.items():
            if name == 'assets.json' or name.startswith('helium-') or entry.get('off'):
                continue
            self.assertTrue([u for u in self.urls(entry) if u.startswith('https://')], name)

    def test_catalogue_stays_the_one_we_ship(self):
        self.assertEqual([u for u in self.urls(self.lists['assets.json']) if '://' in u], [])

    def test_nobody_unexpected_is_asked(self):
        for name, entry in self.lists.items():
            for url in [*self.urls(entry), *(entry.get('cdnURLs') or []), *(entry.get('patchURLs') or [])]:
                self.assertNotRegex(url, r'imput|helium\.computer|google|gstatic|^http:', name)

    def test_placeholder_is_used(self):
        used = [path.name for path in OWN.glob('*.patch') if re.search(r'^\+.*@LISTS@', path.read_text(), re.M)]
        self.assertEqual(used, ['services-without-servers.patch'])


if __name__ == '__main__':
    unittest.main()
