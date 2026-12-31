# Studio and browser as one product

Two programs, one Bounce. The studio is the Rust program in `src-tauri/`; the browser is one of the two editions
we compile. Either works without the other. Rules live in `core/` as plain functions with tests; `src-tauri/`
only reads the registry and starts programs.

## 1. The studio opens sites in our browser

| | Chromium edition | Firefox edition |
|---|---|---|
| Program | `%LOCALAPPDATA%\Kuzuw\Bounce\Application\chrome.exe`, or the same under `%ProgramFiles%` | `%ProgramFiles%\Bounce Gecko\bouncegecko.exe`, the user may pick another folder |
| Registry | `Software\Clients\StartMenuInternet\Bounce.<suffix>` (no suffix when system-wide) | `StartMenuInternet\Firefox-<hash>`, `App Paths\bouncegecko.exe` |
| Profile | `%LOCALAPPDATA%\Kuzuw\Bounce\User Data` | `%APPDATA%\bouncegecko` (`MOZ_APP_PROFILE`, set by `prepare.py`) |
| Called with | `<url>`, `--incognito` | `-osint -url <url>`, `-private-window` |

- Detection (`core/src/engines.rs`, `browsers.rs`): every `StartMenuInternet` command, then the known folders. A program counts only if its path on a local drive ends as above and the file exists. Keys are never matched by name, because Zen's installer still says "Firefox".
- `browser` in `settings.json`: empty (use ours if installed), `bounce`, `gecko` or `eski` (the built-in WebView2 tabs). With nothing installed the answer is always `eski` and no new control is shown.
- Only `http(s)` addresses without spaces or quotes reach a command line. If the browser does not start, the site opens in a built-in tab.
- Old tabs stay saved while sites open elsewhere and return with the old browser.
- Sign-in for SoundCloud and YouTube uploads still uses the Windows default browser.

## 2. Moving house

Settings > Tarayıcı > Hazırla writes `%LOCALAPPDATA%\io.github.kuzuw.bounce\tasinma`. Nobody's profile is touched;
the new browser reads the folder when the user asks it to.

| File | For |
|---|---|
| `Local State`, `Default\Bookmarks`, `Default\History` | A small Chromium profile. Both editions already have importers for this shape |
| `favoriler.html` | Favourites for any browser |
| `Bounce.bounce-tema` | Colours, fonts, CSS and the new tab's shape (`web`) |
| `bounce.json` | `engine`, `engines` and `words` (`{id: {name, url}}`, `%s` marks the query), `suggest` |

- History comes from our own `history.json`, not from WebView2's `History` file: that one still holds pages the user deleted one by one. `core/src/sqlite.rs` writes the database.
- Chromium edition: `moving()` in `engine/chromium/prepare.py` adds "Bounce Studio" to the importer list Helium took from Brave, so it also shows up on the browser's first-run page. Prepare the folder before that.
- Firefox edition: `BounceProfileMigrator` (`importer()` in `engine/firefox/studio.py`) adds "Bounce Studio" to the import list and the welcome page. It takes favourites and history from the folder.
- Passwords are never read, moved or written. The Chromium edition does not save passwords (Helium's policy), so the way is Bitwarden. The Firefox edition also has its own CSV import in `about:logins`. WebView2 offers no export; the built-in browser keeps filling the old ones.
- The folder holds history. It goes with "Dosyaları sil", with "Geçmişi sil", or by itself after a week.

## 3. The browser calls the studio

Two doors (`core/src/gate.rs`). The first word on the command line decides which; nothing after it can change that.

| Door | Who can use it | What it does |
|---|---|---|
| `bounce-studio:` runs `bounce.exe --kapi "%1"` | Any web page, after the browser's own question | Shows the window. The address is never read |
| `bounce.exe --al <file or link>...` | Programs on this computer | Offers the items in the studio. Nothing is stored until the user presses the button |

Accepted: up to 20 songs (wav, mp3, flac, aif, aiff, ogg, m4a), pictures (png, jpg, jpeg, webp) and `http(s)` links.
Refused: network and device paths, `..`, hidden streams (`a.txt:b.wav`), device names, everything else.

Native messaging was not chosen: it needs an extension and a second program for the same result. A local pipe or
port was not chosen: a port is reachable from web pages, a pipe needs its own checks on who is calling.

### For the browser side

- The studio writes `HKCU\Software\Classes\bounce-studio\shell\open\command` when it starts and one of our browsers is installed. The program is the first quoted part of that value. Missing key: try `%LOCALAPPDATA%\Bounce\bounce.exe`, otherwise hide the button.
- Studio button on the new tab page: start that program without arguments from browser code. A plain link to `bounce-studio:` also works but asks first.
- "Stüdyoya gönder" in the menu of a link, picture or finished download: start `<program> --al <full path or address>` from browser code (`base::LaunchProcess`, `nsIProcess`), with arguments as a list, never through a shell, and only after a user's click. Save a picture to a file first.
- Never let a page, an extension message or a URL parameter choose the arguments.

### In the Firefox edition

`BounceStudio.sys.mjs` does all of it: finds the program, checks what it is given and starts it with `CreateProcess` (`nsIProcess` with `noShell`).
`studio.py` puts it into Zen's tree.

- A "Stüdyo" button next to the library at the foot of the sidebar. It is a normal toolbar button: it can be moved or removed. If the studio is
  installed later, the button comes with the next browser window, at the end of the row.
- "Stüdyoya gönder" for a link on a page, and for a finished song or picture in the library, its media page, the list over the library button and
  Firefox's own downloads panel. Not in the separate "all downloads" page (`about:downloads`).
- Without the studio, and on a Mac, none of it exists.
- `node engine/firefox/test/studio.test.mjs` checks the rules without a browser, `try_it.py` calls a pretend studio on real Windows.

### In the Chromium edition

`patches/bounce/studio.patch`. Written, not tried in a build yet.

- `components/bounce_studio` finds the program (the key, then the known folder; only a local `.exe` that exists) and starts it. On macOS it always answers "not installed".
- The new tab page asks through `chrome.settingsPrivate.bounceStudio(open, callback)`. `open` is a yes or no and needs a click, the answer says whether the studio is installed.
- "Stüdyoya gönder" is in the menu of an `http(s)` link and in the download bubble's menu of a finished file of an accepted type. The `chrome://downloads` page and pictures on a page do not have it.
- `bounce.json` is not read. The importer only carries history, favourites and the like, and takes them from a helper process into the browser's own stores. The shortcuts live in our page's storage, so this needs a reader of its own.

## Open points

- All three installers create `Bounce.lnk` in the Start menu and on the desktop, so the last one installed wins. The studio's shortcut needs its own name, such as "Bounce Stüdyo".
- A system-wide Chromium edition and the studio both use the name `Bounce` under `RegisteredApplications` (machine and user). Windows' default apps page may show only one.
- macOS: detection, the address and the folder path are Windows only.
