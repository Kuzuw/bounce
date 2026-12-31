# Copyright 2026 Kuzuw and Bounce contributors. GPL-3.0-only, see LICENSE.
"""python -m unittest discover engine/chromium/tests

Every key in here is made for one test run and thrown away with it.
"""

import subprocess
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import appcast  # noqa: E402

NS = {'s': appcast.SPARKLE}
ED = f'{{{appcast.SPARKLE}}}edSignature'


def throwaway_key(folder, name='key.pem', algorithm='ed25519'):
    path = Path(folder, name)
    subprocess.run(['openssl', 'genpkey', '-algorithm', algorithm, '-out', path], check=True, capture_output=True)
    return path


class Appcast(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.packages = self.root / 'packages'
        self.packages.mkdir()
        self.key = throwaway_key(self.root)
        self.public = appcast.public_key(self.key)

    def package(self, version='3.23.4.1', arch='x64', kind='mini-installer.exe', data=b'MZ installer'):
        path = self.packages / f'bounce-browser_{version}_{arch}-{kind}'
        path.write_bytes(data)
        return path

    def build(self, **more):
        return appcast.build_feed(self.packages, 'engine-v3.23.4.1', self.key, self.public, **more)

    def test_feed(self):
        path = self.package()
        self.package(kind='installer.exe')
        self.package(kind='windows.zip')
        item, = ET.fromstring(self.build()).findall('channel/item')
        self.assertEqual(item.find('s:version', NS).text, '3.23.4.1')
        file, = item.findall('enclosure')
        self.assertEqual(file.get('url'), 'https://github.com/Kuzuw/bounce/releases/download/engine-v3.23.4.1/'
                                          'bounce-browser_3.23.4.1_x64-mini-installer.exe')
        self.assertEqual(file.get(f'{{{appcast.SPARKLE}}}os'), 'windows-x64')
        self.assertEqual(file.get('length'), str(path.stat().st_size))
        appcast.verify(path, file.get(ED), self.public)

    def test_changed_file_or_other_key_is_not_accepted(self):
        path = self.package()
        signature = appcast.sign(path, self.key)
        other = appcast.public_key(throwaway_key(self.root, 'other.pem'))
        with self.assertRaises(appcast.Refused):
            appcast.verify(path, signature, other)
        path.write_bytes(b'MZ something else')
        with self.assertRaises(appcast.Refused):
            appcast.verify(path, signature, self.public)

    def test_key_must_match_the_one_in_the_browser(self):
        self.package()
        self.public = appcast.public_key(throwaway_key(self.root, 'other.pem'))
        with self.assertRaisesRegex(appcast.Refused, 'does not belong'):
            self.build()

    def test_only_ed25519(self):
        with self.assertRaisesRegex(appcast.Refused, 'not an Ed25519'):
            appcast.public_key(throwaway_key(self.root, 'x.pem', 'x25519'))

    def test_never_older_or_the_same(self):
        self.package()
        out = self.build()
        with self.assertRaisesRegex(appcast.Refused, 'not newer'):
            self.build(previous=out)
        (self.packages / 'bounce-browser_3.23.4.1_x64-mini-installer.exe').unlink()
        self.package('3.23.10.1')
        self.assertIn('3.23.10.1', self.build(previous=out))

    def test_two_processors_one_version(self):
        self.package()
        self.package(arch='arm64')
        self.assertEqual(len(ET.fromstring(self.build()).findall('channel/item/enclosure')), 2)
        self.package('3.23.5.1', 'arm64')
        (self.packages / 'bounce-browser_3.23.4.1_arm64-mini-installer.exe').unlink()
        with self.assertRaisesRegex(appcast.Refused, 'one version'):
            self.build()

    def test_nothing_to_publish(self):
        with self.assertRaisesRegex(appcast.Refused, 'none'):
            self.build()

    def test_command_line(self):
        self.package()
        out = self.root / 'appcast-win.xml'
        args = ['feed', '--packages', str(self.packages), '--tag', 'engine-v3.23.4.1', '--key', str(self.key),
                '--public-key', self.public, '--out', str(out)]
        self.assertEqual(appcast.main(args), 0)
        self.assertNotIn('PRIVATE', out.read_text())


if __name__ == '__main__':
    unittest.main()
