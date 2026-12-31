# Bounce's own engines

Bounce opens pages with the WebView2 that ships with Windows. That engine is Microsoft's: we cannot change
its window, its updates or its rules, and it does not exist on a Mac. This folder tracks the move to browsers we compile ourselves.

## Decisions

| | |
|---|---|
| Main edition | Chromium, compiled from source |
| Second edition | Firefox (Gecko), compiled from source, a separate download |
| Chromium base | [Helium](https://github.com/imputnet/helium) (GPL-3.0) on top of [ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium) (BSD) |
| Why that base | It keeps full uBlock Origin alive, removes Google's services, already has vertical tabs, a compact and a Zen-like mode, containers and split view, and its build can pause every six hours, so it fits free runners. Security fixes arrive by moving one commit. |
| Firefox base | [Zen](https://github.com/zen-browser/desktop) (MPL-2.0): spaces, compact mode, glance and split view are already there |
| Our layer | `engine/chromium/prepare.py` (name, icon, identifiers, no Helium servers) and `engine/chromium/patches/bounce/`; `engine/firefox/prepare.py` for the Firefox edition |
| New tab and first run | `engine/chromium/page/`: `yeni-sekme` is a built-in extension that replaces the new tab page, `kurulum` takes the place of Helium's onboarding at `chrome://setup`, `ortak` is shared by both. The look comes straight from `ui/` (`style.css`, `browser.css`, `js/look.js`, `js/browser/shape.js` and a few more, listed in `prepare.py`), so a change there changes both editions |
| Inspiration for the look | Helium for the calm, small chrome. [Zen](https://github.com/zen-browser/desktop) (MPL-2.0) for side tabs, spaces, compact mode and glance |
| The studio | Stays the Rust program it is today. The browser opens it, and it opens links in the browser |
| After Windows | macOS, from the same patches |

## Rules

- Original authors keep their copyright notices, and Helium, ungoogled-chromium, Chromium, Firefox and Zen are named wherever we name ourselves.
- We never use Helium's, Zen's or Mozilla's names, logos or servers.
- Nothing is published before `try-it` passes on real Windows and a person has used the build.
- An engine without fast security updates is worse than none: a release needs a working updater first.

## Order

1. [ ] Chromium edition compiles on GitHub's free runners (`engine-chromium.yml`)
2. [ ] Smoke test passes, screenshots reviewed (`engine-results` branch)
3. [ ] Firefox edition compiles (`engine-firefox.yml`)
4. [ ] Bounce look: colours, new tab, customise panel and `.bounce-tema` skins in the new shell (written and tested as an unpacked extension in plain Chromium; the window's side waits for a real build)
5. [ ] Studio and browser talk to each other
6. [ ] Moving favourites, history and passwords from today's Bounce
7. [ ] Updates: signed appcast from our own releases, weekly Chromium bump by workflow
8. [ ] Extension installs: Helium proxies the store through its own server; we need our own answer (direct download, with a clear note)
9. [ ] Search engine icons: Helium's `nonfree-search-engines-data` must be checked or replaced before release
10. [ ] First public preview
11. [ ] macOS: Chromium edition (`engine-mac.yml`, Apple silicon and Intel), then the Firefox edition, then the studio

## Working on patches locally

A partial clone of `chromium/chromium` at the tag in `chromium_version.txt`, sparse-checked-out to the files the
patches touch, is enough to apply everything (about 170 MB). Files from sub-repositories (V8, DevTools, BoringSSL, Skia) are missing there; those 15 patches are only proven by a real build.

## How a skin reaches the window

The new tab page writes the browser's own settings through `chrome.settingsPrivate`: tab layout, address bar, buttons, bookmarks bar.
Colours go into one setting, `helium.browser.bounce_skin` (tab strip, toolbar, text, dim text, accent), which `new-tab-page.patch`
teaches `ThemeService` to wear. Parts of a skin file that this window cannot follow yet (tab shape and width, bar height, own mark,
the studio's wave) are kept in the file and come out unchanged when it is saved again.

## Firefox edition: still to do

- Updates are off on purpose. Builds embed a throwaway signing key, never Zen's. A real key belongs to the owner of this repository.
- The mods marketplace and tab sharing depend on Zen's servers. Their buttons are hidden; skins need our own answer.
- `Assets.car` (macOS icon) was dropped because it held Zen's logo.

## macOS: what is different

- Without an Apple Developer account (99 USD a year) the app is only ad-hoc signed. macOS will block the first launch until the user allows it in System Settings > Privacy & Security. Notarisation needs the owner's account.
- The studio is a Windows program today: tray, hotkeys, WebView2 extensions and the DirectML engines need Mac counterparts.
