#!/usr/bin/env python3
# Copyright 2026 Kuzuw and Bounce contributors. GPL-3.0-only, see LICENSE.
"""Turns a helium-windows checkout into the Bounce engine tree.

    python prepare.py <helium-windows or helium-macos checkout>

Bounce is built on Helium and ungoogled-chromium. This script gives the build its own name,
icon, install location and Windows identifiers, and makes sure it never talks to Helium's
servers. Copyright notices of the original authors are left untouched. Every replacement
must match: when upstream changes, the build stops here instead of hours later.
"""

import json
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAME = 'Bounce'
COMPANY = 'Kuzuw'
BUNDLE = 'io.github.kuzuw.bounce'
GUID = '{70193A29-C2EA-4E81-B512-E5A5754FD7B8}'
CLSIDS = {'E9852F6C': 'D6E2595C', '140DE20F': '7B159307', 'C89A04FF': 'AB75FA12'}
OLD_GUID = '{FB68A146-637A-48C2-A0C4-1565DE45FEBD}'
# Never resolves. Helium uses the same idea for "services are disabled".
NOWHERE = 'bounce-has-no-servers.qjz9zk'


def swap(path, *pairs):
    text = path.read_text(encoding='utf-8')
    for old, new in pairs:
        if old not in text:
            sys.exit(f'{path}: not found: {old!r}')
        text = text.replace(old, new)
    path.write_text(text, encoding='utf-8', newline='\n')


def names(core):
    """The strings step already renames Chromium to Helium; send it to Bounce instead."""
    swap(core / 'utils/name_substitution_utils.py',
         ("r'\\1helium://'", "r'\\1bounce://'"),
         ("(?!\\w)', r'Helium'),", f"(?!\\w)', r'{NAME}'),\n"
          "    (r'Helium Authors', r'Hel_ium Authors'),\n"
          "    (r'(\\b)helium://', r'\\1bounce://'),\n"
          f"    (r'Helium', r'{NAME}'),\n"
          "    (r'Hel_ium Authors', r'Helium Authors'),"))
    swap(core / 'utils/name_substitution.py',
         ("'helium://about'", "'bounce://about'"),
         ("' Helium  '", f"' {NAME}  '"),
         ("'Google Chrome', 'Helium'", f"'Google Chrome', '{NAME}'"),
         ("'Helium Helium Helium Helium'", f"'{' '.join([NAME] * 4)}'"),
         ("'Chrome', 'Helium'", f"'Chrome', '{NAME}'"),
         ("'Chromium', 'Helium'", f"'Chromium', '{NAME}'"))
    # Translations are matched by the English text, so both sides change together.
    for path in [core / 'i18n/source.gen.json', *(core / 'i18n/translations').glob('*.json')]:
        text = path.read_text(encoding='utf-8')
        json.loads(text)
        text = re.sub(r'Helium(?! Authors)', NAME, text).replace('helium://', 'bounce://')
        json.loads(text)
        path.write_text(text, encoding='utf-8', newline='\n')

    patches = core / 'patches/helium'
    swap(patches / 'core/override-chrome-protocol.patch',
         ('kHeliumUIScheme[] = "helium"', 'kHeliumUIScheme[] = "bounce"'),
         ('u"helium"', 'u"bounce"'))
    branding = patches / 'core/change-chromium-branding.patch'
    swap(branding,
         ('FULLNAME=The Helium Authors', f'FULLNAME={COMPANY}'),
         ('SHORTNAME=The Helium Authors', f'SHORTNAME={COMPANY}'),
         ('PRODUCT_FULLNAME=Helium', f'PRODUCT_FULLNAME={NAME}'),
         ('PRODUCT_SHORTNAME=Helium', f'PRODUCT_SHORTNAME={NAME}'),
         ('=Helium Installer', f'={NAME} Installer'),
         ('The Helium Authors. All', 'The Chromium, ungoogled-chromium, Helium and Bounce authors. All'),
         ('net.imput.helium', BUNDLE),
         ('+MAC_TEAM_ID=S4Q33XPHB4', '+MAC_TEAM_ID='),
         ('product_name = "Helium"', f'product_name = "{NAME}"'))
    windows = patches / 'windows/change-branding.patch'
    swap(windows,
         ('L"imput"', f'L"{COMPANY}"'),
         ('kProductPathName[] = L"Helium"', f'kProductPathName[] = L"{NAME}"'),
         ('kSafeBrowsingName[] = "helium"', 'kSafeBrowsingName[] = "bounce"'),
         ('app_name = L"Helium"', f'app_name = L"{NAME}"'),
         ('app_id = L"Helium"', f'app_id = L"{NAME}"'),
         ('L"HeliumHTM"', f'L"{NAME}HTM"'), ('L"HeliumPDF"', f'L"{NAME}PDF"'),
         ('L"Helium HTML', f'L"{NAME} HTML'), ('L"Helium PDF', f'L"{NAME} PDF'),
         ('scheme = "helium"', 'scheme = "bounce"'),
         ('Policies\\\\Helium', f'Policies\\\\{NAME}'),
         ('Policies\\\\\\\\Helium', f'Policies\\\\\\\\{NAME}'),
         ("'app_name': 'Helium'", f"'app_name': '{NAME}'"),
         ("': 'Helium", f"': '{NAME}"),
         (OLD_GUID, GUID),
         *((f'{old}', new) for old, new in CLSIDS.items()))

    swap(patches / 'macos/change-keychain-name.patch',
         ('"Helium Storage Key"', f'"{NAME} Storage Key"'), ('AccountName[] = "Helium"', f'AccountName[] = "{NAME}"'))
    swap(patches / 'macos/change-product-dir-name.patch', ('net.imput.helium', BUNDLE))

    # Our own version line: 3.<chromium - 136>.<helium patch>.<platform build>
    (core / 'version.txt').write_text('3\n')


def windows(win):
    swap(win / 'installer/helium.nsi',
         ('PRODUCT_NAME "Helium"', f'PRODUCT_NAME "{NAME}"'),
         ('PRODUCT_PUBLISHER "imput"', f'PRODUCT_PUBLISHER "{COMPANY}"'),
         ('PRODUCT_COMPANY_PATH "imput"', f'PRODUCT_COMPANY_PATH "{COMPANY}"'),
         (OLD_GUID, GUID),
         ('Copyright The Helium Authors"', 'Copyright The Helium and Bounce authors"'),
         ('$TEMP\\helium_install', '$TEMP\\bounce_engine_install'))
    swap(win / 'scripts/installer.py', ("f'helium_{version}", "f'bounce-browser_{version}"))


def mac(tree):
    """No Apple certificate yet: the app gets an ad-hoc signature, which Apple silicon requires to run at all."""
    swap(tree / 'sign_and_package_app.sh',
         ('Helium.app', f'{NAME}.app'), ('Helium Packaging', f'{NAME} Packaging'),
         ('Helium Framework', f'{NAME} Framework'), ('--volname Helium', f'--volname {NAME}'),
         ('net.imput.helium', BUNDLE),
         ('  --mkdir .background \\\n', ''),
         ('  --copy "$_root_dir/resources/dmg_background.png:/.background/dmg_background.png" \\\n', ''),
         ('  --copy "$_root_dir/resources/dmg_dsstore:/.DS_Store" \\\n', ''))
    script = tree / '.github/scripts/github_prepare_artifacts.sh'
    swap(script, ('_file_name="helium_', '_file_name="bounce-browser_'), ('out/Default/Helium.app', f'out/Default/{NAME}.app'))
    text = script.read_text()
    for start, end in (('  # Prepar the certificate', '  if ! [ -z "${PROD_MACOS_SPECIAL'),
                       ('  if [ "$_target_cpu" = "x86_64" ]; then\n    DELTA_ARG', '  ls -kahl release_asset/')):
        i = text.index(start)
        text = text[:i] + text[text.index(end, i):]
    script.write_text(text, newline='\n')
    shutil.copytree(HERE / 'branding-mac', tree / 'resources/assets', dirs_exist_ok=True)
    (tree / 'resources/assets/Assets.car').unlink()  # Compiled from AppIcon.icon on the build machine.


def servers(core):
    """Point every built-in Helium address at nowhere and keep the services off."""
    helpers = core / 'chromium/components/helium_services'
    swap(helpers / 'helium_services_helpers.h',
         ('https://services.helium.imput.net', f'https://{NOWHERE}'),
         ('wss://push.helium.computer/', f'wss://{NOWHERE}/'),
         ('http://heliumconnectivitycheck.com/', f'http://{NOWHERE}/'))
    swap(helpers / 'helium_services_helpers.cc',
         ('https://updates.helium.computer/', f'https://{NOWHERE}/'),
         ('https://components.helium.computer/', f'https://{NOWHERE}/'))
    patches = core / 'patches/helium/core'
    swap(patches / 'crash-reporting-prefs.patch', ('https://crash.helium.computer/', f'https://{NOWHERE}/'))
    swap(patches / 'proxy-extension-downloads.patch', ('"helium.computer"', f'"{NOWHERE}"'))
    swap(core / 'chromium/chrome/browser/resources/settings/privacy_page/services_page.html',
         ('https://services.helium.imput.net', 'https://'))
    swap(core / 'patches/helium/ui/crashes-webui-fixes.patch',
         ('github.com/imputnet/helium/issues', 'github.com/Kuzuw/bounce/issues'))
    for path in sorted(core.glob('patches/**/*.patch')):
        text = path.read_text(encoding='utf-8')
        if 'RegisterBooleanPref(prefs::kHeliumServicesEnabled, true)' in text:
            swap(path, ('kHeliumServicesEnabled, true)', 'kHeliumServicesEnabled, false)'))

    left = []
    host = re.compile(r'(?:https?|wss?)://[\w.-]*(?:helium\.computer|imput\.net|heliumconnectivity\w*\.com)')
    for path in [*core.glob('patches/**/*.patch'), *core.glob('chromium/**/*')]:
        if path.is_file() and 'linux/' not in path.as_posix():
            try:
                found = host.findall(path.read_text(encoding='utf-8'))
            except UnicodeDecodeError:
                continue
            left += [f'{path.relative_to(core)}: {one}' for one in found]
    if left:
        sys.exit('Helium addresses left:\n' + '\n'.join(left))


def moving(core):
    """"Import from Bounce": today's studio leaves a folder that looks like a small Chromium profile
    (src-tauri/src/handover.rs), and the importer Helium took from Brave lists it like any other browser."""
    common, browser = core / 'chromium/chrome/common/importer', core / 'chromium/chrome/browser/importer'
    end = 'base::FilePath GetBraveUserDataFolder();\n'
    swap(common / 'chrome_importer_utils.h',
         (end, end + '#if BUILDFLAG(IS_WIN)\nbase::FilePath GetBounceStudioFolder();\n#endif\n'))
    start = 'base::FilePath GetBraveUserDataFolder() {\n'
    swap(common / 'chrome_importer_utils_win.cc',
         (start, 'base::FilePath GetBounceStudioFolder() {\n'
          '  base::FilePath result;\n'
          '  if (!base::PathService::Get(base::DIR_LOCAL_APP_DATA, &result))\n'
          '    return base::FilePath();\n\n'
          f'  return result.AppendASCII("{BUNDLE}").AppendASCII("tasinma");\n'
          '}\n\n' + start))
    last = 'inline constexpr char kBraveBrowser[] = "Brave";\n'
    swap(common / 'importer_constants.h', (last, last + 'inline constexpr char kBounceStudio[] = "Eski Bounce";\n'))
    first = 'base::BlockingType::WILL_BLOCK);\n'
    swap(browser / 'chrome_importer_list.cc',
         (first, first + '#if BUILDFLAG(IS_WIN)\n'
          '  AddChromeToProfiles(\n'
          '      profiles,\n'
          '      GetChromeSourceProfiles(GetBounceStudioFolder().Append(\n'
          '          base::FilePath::StringType(FILE_PATH_LITERAL("Local State")))),\n'
          '      GetBounceStudioFolder(), kBounceStudio, user_data_importer::TYPE_CHROME);\n'
          '#endif\n'))


def brand(core):
    shutil.copytree(HERE / 'branding', core / 'resources/branding', dirs_exist_ok=True)


def patches(core):
    """Bounce's own patches go last."""
    series = core / 'patches/series'
    own = [line for line in (HERE / 'patches/series').read_text().split() if line]
    for name in own:
        target = core / 'patches' / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(HERE / 'patches' / name, target)
    with series.open('a', encoding='utf-8', newline='\n') as file:
        file.write('\n' + ''.join(f'{name}\n' for name in own))


def main():
    tree = Path(sys.argv[1]).resolve()
    core = tree / 'helium-chromium'
    names(core)
    mac(tree) if (tree / 'sign_and_package_app.sh').exists() else windows(tree)
    servers(core)
    moving(core)
    brand(core)
    patches(core)
    print('Bounce engine tree is ready.')


if __name__ == '__main__':
    main()
