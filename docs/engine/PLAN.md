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
3. [x] Firefox edition compiles (`engine-firefox.yml`)
4. [ ] Bounce look: colours, new tab, customise panel and `.bounce-tema` skins in the new shell (written and tested as an unpacked extension in plain Chromium; the window's side waits for a real build)
5. [ ] Studio and browser talk to each other ([STUDIO.md](STUDIO.md): studio side and Chromium side written, Firefox side described; not tried in a build)
6. [ ] Moving favourites, history and looks from today's Bounce ([STUDIO.md](STUDIO.md))
7. [ ] Updates: signed appcast from our own releases ([UPDATES.md](UPDATES.md), prepared, waits for the owner's key), weekly Chromium bump by workflow
8. [ ] Extension installs straight from the Chrome Web Store, with a switch and a clear note ([CONNECTIONS.md](CONNECTIONS.md)). Written, not tried in a build
9. [ ] Search engine icons: Helium's `nonfree-search-engines-data` must be checked or replaced before release
10. [ ] First public preview
11. [ ] macOS: Chromium edition (`engine-mac.yml`, Apple silicon and Intel), then the Firefox edition, then the studio
    - Studio: `studio-mac.yml` builds and tries it on Apple silicon (engines, downloader, pages). Missing: editing desk, extensions, saving video with sound on macOS older than 26, Apple signature.

## Before a release

- The Windows build downloads its speed profile from `pgo.helium.computer` (`scripts/gn.py`). The browser itself never contacts it, but we should not lean on Helium's server: use Chromium's own published profile or train one.
- All three installers create a shortcut called Bounce. The studio's needs a name of its own.

## Working on patches locally

A partial clone of `chromium/chromium` at the tag in `chromium_version.txt`, sparse-checked-out to the files the
patches touch, is enough to apply everything (about 170 MB). Files from sub-repositories (V8, DevTools, BoringSSL, Skia) are missing there; those 15 patches are only proven by a real build.

## How a skin reaches the window

The new tab page writes the browser's own settings through `chrome.settingsPrivate`: tab layout, address bar, buttons, bookmarks bar.
Colours go into one setting, `helium.browser.bounce_skin` (tab strip, toolbar, text, dim text, accent), which `new-tab-page.patch`
teaches `ThemeService` to wear. Parts of a skin file that this window cannot follow yet (tab shape and width, bar height, own mark,
the studio's wave) are kept in the file and come out unchanged when it is saved again.

## Firefox edition: how it is put together

- `prepare.py` gives the Zen checkout our name, icon and addresses; `look.py` gives it our colours, welcome, words and skins. Files under `tree/` are copied as they are, `words/` holds our English and Turkish texts. Each replacement stops the build when Zen's text changed.
- The profile folder is `bouncegecko`. Builds from before 31 December 2026 used `zen`, the folder of a real Zen install.
- Updates are off on purpose. Builds embed a throwaway signing key, never Zen's. A real key belongs to the owner of this repository. The update rows come back with `bounce.updates.enabled`.
- Mozilla's fox is drawn over with our mark: `pictures.py` and `pictures/list.txt`. Look for new pictures whenever Firefox moves on.
- What it connects to by itself is in [CONNECTIONS.md](CONNECTIONS.md). Mozilla's messages and experiments are off.
- The mods marketplace and tab sharing depend on Zen's servers. Their buttons are hidden.
- `Assets.car` (macOS icon) is made on the Mac runner from our icon. Without it the build tool fills in the icon of Mozilla's test builds.
- Macs: `engine-firefox-mac.yml` compiles on Linux and signs on a Mac.
- To try packages of an earlier run again without compiling, start `engine-firefox.yml` with that run's number.

### Skins (`.bounce-tema`)

Settings > Appearance wears the ready skins or a file. `BounceSkin.sys.mjs` turns a skin into preferences and one stylesheet, `chrome/zen-themes.css` in the profile. Nothing runs at startup.

| In the file | In the Firefox edition |
|---|---|
| `accent`, `ground` | Accent, window ground, panels, form controls. Light or dark follows from the ground |
| `radius`, `gap`, `calm` | Corners, letter spacing, reduced motion |
| `font` | Used when it is installed on the computer; our 45 fonts are not packed yet |
| `image` with `dim`, `blur` | Picture behind the whole window |
| `css` | Applied to the browser window. Refused when it wants something from the internet or its braces do not match. It needs `!important` to win over the built-in styles, and class names of the WebView2 shell mean nothing here |
| `web.tabs` | `yan`: one sidebar with everything. `ust`: address bar above the page; there is no tab strip on top in this edition |
| `web.tabLook`, `tabClose: yok` | Tab shape, no close buttons |
| `web.whereLook`, `whereWidth`, `whereSide`, `fullUrl` | Address bar shape, width, place, whole address |
| `web.steps`, `reload`, `star`, `downloads`, `exts`, `favbar` | Which buttons show, bookmarks bar |
| `web.backdrop` with `backdropDim` | Picture behind an empty tab |

Not carried over: `head`, `dense`, `zoom`, `follow`, clock, greeting, tiles, waveform, `tabWidth`, `sideWidth`, `barHeight`, own mark, home and new tab addresses. There is no saving a skin from this edition yet. A space with a colour of its own keeps it over the skin's ground.

## macOS: what is different

- Without an Apple Developer account (99 USD a year) the app is only ad-hoc signed. macOS will block the first launch until the user allows it in System Settings > Privacy & Security. Notarisation needs the owner's account.
- The studio is a Windows program today: tray, hotkeys, WebView2 extensions and the DirectML engines need Mac counterparts.
