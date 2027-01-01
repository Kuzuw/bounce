#!/usr/bin/env python3
# Copyright 2026 Kuzuw and Bounce contributors. GPL-3.0-only, see LICENSE.
"""Turns a helium-windows checkout into the Bounce engine tree.

    python prepare.py <helium-windows or helium-macos checkout>

Bounce is built on Helium and ungoogled-chromium. This script gives the build its own name,
icon, install location and Windows identifiers, and makes sure it never talks to Helium's
servers. Copyright notices of the original authors are left untouched. Every replacement
must match: when upstream changes, the build stops here instead of hours later.
"""

import configparser
import hashlib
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
# A release that only holds the signed update lists. See docs/engine/UPDATES.md.
FEED = 'https://github.com/Kuzuw/bounce/releases/download/engine-feed/'
# Files in chromium/ that take the place of one of Helium's, with the checksum of the original they
# were written against. A different one means that Helium changed it: look before replacing it.
SETTINGS = 'chrome/browser/resources/settings/privacy_page'
REPLACED = {
    f'{SETTINGS}/services_page.html': '1fe3c17c28233e4282aa189ed7bbad8fef4c8bf248df8bc0cd1a7ae755b83c9c',
    f'{SETTINGS}/services_page.ts': '781fa842f81a0cf7732e10d64a02fa7177f4334b8a57f5beb465d0694ec41671',
}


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
    # Helium only builds its updater when it also has a certificate. We have none: the EdDSA signature
    # is enough, see patches/bounce/updates-by-signature.patch. No key means no updater at all.
    swap(win / 'scripts/gn.py',
         ('import os\n', 'import base64\nimport os\n'),
         ('    if winsparkle_ed_key and authenticode_org:\n',
          '    if winsparkle_ed_key:\n'
          '        if len(base64.b64decode(winsparkle_ed_key, validate=True)) != 32:\n'
          "            raise ValueError('WINSPARKLE_ED_KEY is not a public Ed25519 key')\n"
          # Once a day is enough for weekly releases, Helium asks every hour.
          "        gn_flags += 'winsparkle_check_interval=86400\\n'\n"))


    # Free runners have 28 GB left on C: and 147 GB on D:. The source tree alone needs more than the first.
    for name, count in (('stage/index.js', 10), ('package/action.yml', 1), ('prepare-environment/action.yml', 1)):
        path = win / '.github/actions' / name
        text = path.read_text(encoding='utf-8')
        if text.count('helium-windows') < count:
            sys.exit(f'{path}: build folder not found')
        path.write_text(re.sub(r'C:(\\+)helium-windows', r'D:\1helium-windows', text), encoding='utf-8', newline='\n')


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
         ('https://updates.helium.computer/', FEED),
         # Release assets have no folders.
         ('"mac/appcast-"', '"appcast-mac-"'), ('"win/appcast.xml"', '"appcast-win.xml"'),
         ('https://components.helium.computer/', f'https://{NOWHERE}/'))
    patches = core / 'patches/helium/core'
    swap(patches / 'crash-reporting-prefs.patch', ('https://crash.helium.computer/', f'https://{NOWHERE}/'))
    swap(patches / 'proxy-extension-downloads.patch', ('"helium.computer"', f'"{NOWHERE}"'))
    # The name goes into the registry path and the user agent of update checks.
    swap(core / 'chromium/chrome/browser/win/winsparkle_glue.cc',
         ('win_sparkle_set_app_details(L"Helium", L"Helium"', f'win_sparkle_set_app_details(L"{COMPANY}", L"{NAME}"'))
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
    swap(common / 'importer_constants.h', (last, last + 'inline constexpr char kBounceStudio[] = "Bounce Studio";\n'))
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


def files(core):
    """Whole files of ours that replace one of Helium's."""
    for path, original in REPLACED.items():
        target = core / 'chromium' / path
        if hashlib.sha256(target.read_bytes()).hexdigest() != original:
            sys.exit(f'{target}: Helium changed this file. Compare it with ours, then update REPLACED.')
        shutil.copy(HERE / 'chromium' / path, target)
    # Helium downloads the search engines' own logos; their licence is unclear. Ours are plain letters, in chromium/.
    deps = core / 'deps.ini'
    text, found = re.subn(r'\[search_engines_data\]\n(?:[^\[\n].*\n|\n)+', '', deps.read_text(encoding='utf-8'))
    if found != 1:
        sys.exit('deps.ini: search_engines_data not found')
    deps.write_text(text, encoding='utf-8', newline='\n')
    shutil.copytree(HERE / 'chromium/third_party', core / 'chromium/third_party', dirs_exist_ok=True)


def filters(core):
    """Give uBlock Origin the public addresses of its lists. The packaged one has none for the default lists."""
    text = (HERE / 'ublock/lists.json').read_bytes()
    json.loads(text)
    deps = configparser.RawConfigParser()
    deps.read(core / 'deps.ini', encoding='utf-8')
    if deps['ublock_origin']['version'] != (HERE / 'ublock/version.txt').read_text().strip():
        print('Warning: uBlock Origin was updated. Run ublock/update_lists.py to refresh lists.json.')
    # uBlock keeps what it read under the name of the file, so new contents need a new name.
    name = f'bounce-{hashlib.sha256(text).hexdigest()[:8]}'
    target = core / f'chromium/third_party/ublock/assets/{name}.json'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(text)
    return name


def strings(core):
    """Texts of ours, in English and Turkish. The English ones must be the same in patches/bounce/."""
    source_path, turkish_path = core / 'i18n/source.gen.json', core / 'i18n/translations/tr.json'
    source = json.loads(source_path.read_text(encoding='utf-8'))
    turkish = json.loads(turkish_path.read_text(encoding='utf-8'))
    ours = json.loads((HERE / 'strings.json').read_text(encoding='utf-8'))
    known = {(one['name'], one['source']) for one in source}
    added = ''.join(path.read_text(encoding='utf-8') for path in (HERE / 'patches/bounce').glob('*.patch'))
    for one in ours:
        # Either Helium has it, or one of our patches brings it.
        if (one['name'], one['source']) not in known and f'+      <message name="{one["name"]}"' not in added:
            sys.exit(f"{source_path}: not found: {one['name']}")
    names_ = {one['name'] for one in ours}
    source = [one for one in source if one['name'] not in names_]
    turkish = [one for one in turkish if one and one['name'] not in names_]
    for one in ours:
        source.append({'name': one['name'], 'source': one['source'], 'context': 'Bounce', 'message': one['en']})
        turkish.append({'name': one['name'], 'source': one['en'], 'message': one['tr']})
    for path, data in ((source_path, source), (turkish_path, turkish)):
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')


UI = HERE.parents[1] / 'ui'
# The pages share these with today's app; they come from ui/ so that both always look the same.
SHARED = ['style.css', 'browser.css', 'js/dom.js', 'js/look.js', 'js/browser/address.js', 'js/browser/plate.js',
          'js/browser/shape.js', 'js/typefaces.js']
SETUP_FONTS = {'InstrumentSans', 'Manrope', 'YoungSerif', 'JetBrainsMono'}


def gather(name, shared, fonts, target):
    """Puts one page together in `target`; returns its files in the order of the .grd."""
    target.mkdir(parents=True, exist_ok=True)
    for source in (HERE / 'page/ortak', HERE / 'page' / name):
        shutil.copytree(source, target, dirs_exist_ok=True)
    for one in shared:
        (target / one).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(UI / one, target / one)
    faces = (UI / 'fonts.css').read_text(encoding='utf-8').splitlines(keepends=True)
    used = lambda line: not line.startswith('@font-face') or fonts is None or re.search(r'fonts/(\w+)\.', line)[1] in fonts
    (target / 'fonts.css').write_text(''.join(filter(used, faces)), encoding='utf-8', newline='\n')
    (target / 'fonts').mkdir(exist_ok=True)
    for font in sorted((UI / 'fonts').iterdir()):
        if fonts is None or re.sub(r'(-OFL)?\.\w+$', '', font.name) in fonts:
            shutil.copy(font, target / 'fonts' / font.name)
    build = {'BUILD.gn', 'extension_ids.h', 'helium_onboarding_localized_strings.h', 'helium_onboarding_strings.grdp'}
    files = sorted(path.relative_to(target).as_posix() for path in target.rglob('*') if path.is_file())
    files = [one for one in files if one not in build]
    swap(target / 'BUILD.gn', ('[ "@FILES@" ]', '[\n' + ''.join(f'    "{one}",\n' for one in files) + '  ]'))
    return files


def new_tab(target):
    return gather('yeni-sekme', SHARED, None, target)


def setup(target):
    return gather('kurulum', [one for one in SHARED if 'browser/' not in one and 'typefaces' not in one], SETUP_FONTS, target)


def pages(core):
    """The new tab page (a component extension) and the first-run page (in the place of Helium's onboarding)."""
    new_tab(core / 'chromium/components/bounce_page')
    setup(core / 'chromium/components/helium_onboarding')

    # The onboarding archive is not downloaded any more, and nothing of it is left to prune or translate.
    deps = core / 'deps.ini'
    text, cuts = re.subn(r'\[onboarding\]\n(?:.+\n)+\n?', '', deps.read_text(encoding='utf-8'))
    pruning = core / 'pruning.list'
    lines = pruning.read_text(encoding='utf-8').splitlines(keepends=True)
    left = [line for line in lines if not line.startswith('components/helium_onboarding/')]
    words = core / 'i18n/source.gen.json'
    strings = json.loads(words.read_text(encoding='utf-8'))
    ours = [one for one in strings if 'components/helium_onboarding/' not in one['source']]
    if cuts != 1 or len(left) == len(lines) or len(ours) == len(strings):
        sys.exit('Helium changed how its onboarding page arrives')
    deps.write_text(text, encoding='utf-8', newline='\n')
    pruning.write_text(''.join(left), encoding='utf-8', newline='\n')
    words.write_text(json.dumps(ours, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')

    # Later patches carry the name of the .pak as context, so it changes everywhere or nowhere.
    named = [path for path in core.glob('patches/**/*.patch') if 'helium_onboarding_generated' in path.read_text(encoding='utf-8')]
    if core / 'patches/helium/core/onboarding-page.patch' not in named:
        sys.exit('onboarding-page.patch no longer names its .pak')
    for path in named:
        swap(path, ('helium_onboarding_generated.pak', 'helium_onboarding_resources.pak'))
    swap(core / 'chromium/chrome/browser/ui/webui/onboarding/onboarding_page_ui.cc',
         ('grit/helium_onboarding_generated.h', 'grit/helium_onboarding_resources.h'),
         ('grit/helium_onboarding_generated_map.h', 'grit/helium_onboarding_resources_map.h'),
         ('kHeliumOnboardingGenerated,', 'kHeliumOnboardingResources,'))


def patches(core, lists):
    """Bounce's own patches go last."""
    series = core / 'patches/series'
    own = [line for line in (HERE / 'patches/series').read_text().split() if line]
    for name in own:
        target = core / 'patches' / name
        target.parent.mkdir(parents=True, exist_ok=True)
        text = (HERE / 'patches' / name).read_text(encoding='utf-8').replace('@LISTS@', lists)
        target.write_text(text, encoding='utf-8', newline='\n')
    with series.open('a', encoding='utf-8', newline='\n') as file:
        file.write('\n' + ''.join(f'{name}\n' for name in own))


def main():
    tree = Path(sys.argv[1]).resolve()
    core = tree / 'helium-chromium'
    names(core)
    mac(tree) if (tree / 'sign_and_package_app.sh').exists() else windows(tree)
    files(core)
    servers(core)
    moving(core)
    strings(core)
    brand(core)
    pages(core)
    patches(core, filters(core))
    print('Bounce engine tree is ready.')


if __name__ == '__main__':
    main()
