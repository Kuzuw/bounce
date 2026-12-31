# How the Chromium edition updates itself

State: prepared, switched off. Nothing below runs until the owner makes a key (step 1). Builds without a key contain
no updater, make no update requests and hide the switch in settings.

## The parts

| Part | Where | What it does |
|---|---|---|
| WinSparkle 0.9.3 | downloaded by helium-windows, compiled into `WinSparkle.dll` | Reads the update list, downloads the installer, checks its signature |
| `chrome/browser/win/winsparkle_glue.cc` | Helium | Starts WinSparkle, shows progress in Settings > About, stages the update for the next start |
| `helium_update_helper.exe` | Helium | Only for installations for all users: runs elevated and checks the installer again before it runs it |
| `engine/chromium/appcast.py` | ours | Signs the installer and writes the update list |

The browser reads one address, set in `prepare.py` (`FEED`) and `helium_services_helpers.cc`:

    https://github.com/Kuzuw/bounce/releases/download/engine-feed/appcast-win.xml

`engine-feed` is a release that never changes its name and only holds update lists. It cannot be `releases/latest`:
that is the studio's release, and today's Bounce looks there for its own updates (`src-tauri/src/update.rs`). For the
same reason **every engine release has to be created with `--latest=false`**, or the studio would offer the browser as its update.

The list points at the installer in a normal release, for example `engine-v3.23.4.1`. It has to be the
`-mini-installer.exe`: the browser starts it with Chromium's `--do-not-launch-chrome`, which the NSIS installer does not know.

## Keys

One Ed25519 key pair. We have no other proof of who made an update, so this key is the whole security of it.

| Half | Name | Place |
|---|---|---|
| Private | `ENGINE_UPDATE_KEY` | Secret of the GitHub environment `engine-release`, plus an offline copy of the owner. Never in the repository, a log or a chat |
| Public | `WINSPARKLE_ED_KEY` | Repository variable. Compiled into the browser |

- **Lost private key:** installed copies can never update again. People have to install by hand.
- **Leaked private key:** whoever has it and can also change our releases can run code on every installation. Publish a last
  release, signed with the old key, whose browser contains a new public key. Then change both values.

## Why there is no certificate, and what replaces it

Helium builds the updater only when both `WINSPARKLE_ED_KEY` and `WINSPARKLE_AUTHENTICODE_ORG` are set. The second one is the
organisation name in a Windows code signing certificate, which costs money every year. This is where each check happens:

| Installation | WinSparkle, in the browser | Elevated helper |
|---|---|---|
| For one user (default) | EdDSA, always | not used |
| For all users | EdDSA, always | A trusted Authenticode signature, **and** either the right organisation or EdDSA |

So a single user installation never needed the certificate. For all users the helper would refuse every update of ours.
Leaving the name empty would be worse than refusing: an empty name equals the empty organisation of any trusted certificate that
has none, and such a file would pass without our signature.

`patches/bounce/updates-by-signature.patch` changes the helper: with no organisation compiled in, it skips Authenticode and
accepts only a valid EdDSA signature. The file is held open against writing while it is checked and started. An empty or
broken public key never verifies anything. With an organisation compiled in, Helium's rule applies unchanged, so
a certificate can be added later by setting `WINSPARKLE_AUTHENTICODE_ORG`.

What stays different without a certificate: the Windows prompt says "unknown publisher", SmartScreen warns on the first manual
download, and Smart App Control may block the installer completely.

## GN arguments

`scripts/gn.py` of helium-windows writes them, changed by `prepare.py`:

| Argument | From | Value |
|---|---|---|
| `enable_winsparkle` | `WINSPARKLE_ED_KEY` is set | `true`, otherwise it stays `false` |
| `winsparkle_ed_key` | `WINSPARKLE_ED_KEY` | 32 bytes in base64. Anything else stops the build at once |
| `winsparkle_authenticode_org` | `WINSPARKLE_AUTHENTICODE_ORG` | empty |
| `winsparkle_check_interval` | `prepare.py` | 86400, once a day. Helium asks every hour |
| `winsparkle_automatic_checks` | default | `true`, follows the switch in Settings > Privacy and security > Connections |

WinSparkle keeps its state in the registry under `Software\Kuzuw\Bounce\WinSparkle`.

## Switching it on

1. The owner makes the key on their own computer. Git Bash has OpenSSL.

       openssl genpkey -algorithm ed25519 -out bounce-update.pem
       python engine/chromium/appcast.py public-key bounce-update.pem

2. GitHub > Settings > Environments: create `engine-release`, require the owner's approval, allow only `main`, and add the
   contents of `bounce-update.pem` as the secret `ENGINE_UPDATE_KEY`. Keep the file somewhere safe that is not online.
3. GitHub > Settings > Variables: add the printed line as `WINSPARKLE_ED_KEY`. `engine-stage.yml` already passes it on.
4. Build. This is the first build that can update itself. Builds before it have to be replaced by hand.
5. Add the release job below, publish, and try an update from one real build to the next before telling anyone.

The release job, after `try-it` and after a person has used the build:

```yaml
release:
  needs: try-it
  runs-on: ubuntu-latest            # has OpenSSL 3
  environment: engine-release       # waits for the owner
  permissions: { contents: write }
  env: { GH_TOKEN: '${{ github.token }}', GH_REPO: '${{ github.repository }}' }
  steps:
    - uses: actions/checkout@v4
    - uses: actions/download-artifact@v4
      with: { name: bounce-browser, path: paket }
    - name: Sign
      env:
        KEY: ${{ secrets.ENGINE_UPDATE_KEY }}
        PUBLIC: ${{ vars.WINSPARKLE_ED_KEY }}
      run: |
        version=$(ls paket | sed -nE 's/^bounce-browser_([0-9.]+)_x64-mini-installer\.exe$/\1/p')
        echo "tag=engine-v$version" >> "$GITHUB_ENV"
        umask 077; printf '%s\n' "$KEY" > "$RUNNER_TEMP/key.pem"; trap 'rm -f "$RUNNER_TEMP/key.pem"' EXIT
        gh release view engine-feed >/dev/null 2>&1 || gh release create engine-feed --prerelease --latest=false \
          --title 'Update lists' --notes 'Read by installed browsers. Nothing to download here.'
        rm -rf old; previous=
        if gh release view engine-feed --json assets -q '.assets[].name' | grep -qx appcast-win.xml; then
          gh release download engine-feed -p appcast-win.xml -D old; previous='--previous old/appcast-win.xml'
        fi
        python engine/chromium/appcast.py feed --packages paket --tag "engine-v$version" --key "$RUNNER_TEMP/key.pem" \
          --public-key "$PUBLIC" --out appcast-win.xml $previous
    - name: Publish
      run: |
        gh release create "$tag" paket/* --prerelease --latest=false --title "Bounce browser ${tag#engine-v}" --generate-notes
        gh release upload engine-feed appcast-win.xml --clobber    # last: from here on browsers update
```

`appcast.py` refuses a key that does not match `WINSPARKLE_ED_KEY`, a version that is not newer than the one that is out, and
checks every signature again before it writes the list. A bad release is replaced by a newer one; WinSparkle does not go back.

The signature covers the installer, not the list. Somebody who can change the list but has no key can at most hold back
updates or offer an older, still correctly signed installer to a copy that is even older.

## macOS

Helium uses Sparkle there (`enable_sparkle`, `sparkle_ed_key` in `chrome/updater/sparkle.gni`), and the address is ready
(`appcast-mac-arm64.xml`, `appcast-mac-x86_64.xml` in the same release). It stays off: Sparkle also looks at the code signature
of the app, ours is only ad-hoc, and nobody has tried that combination yet.

## Not tried yet

Everything that needs a compiled browser: the updater itself, the elevated helper, and the redirect from GitHub's release
address inside WinSparkle. The script, its signatures and its refusals are covered by `engine/chromium/tests`, with keys that are
made for the test and thrown away.
