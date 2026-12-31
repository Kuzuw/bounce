# What the Chromium edition connects to by itself

Bounce has no servers. The switches are in Settings > Privacy and security > Connections, and every address is in
`components/helium_services/helium_services_helpers.cc` (`patches/bounce/services-without-servers.patch`) or in
`engine/chromium/ublock/lists.json`.

| What | When | Who is asked | Switch |
|---|---|---|---|
| Installing an extension | You press install in the store, import extensions, or repair one | `clients2.google.com`, for import and repair also `chromewebstore.googleapis.com` | On |
| Updating extensions | At start and every few hours, only if you installed one from the store | `update.googleapis.com`, then the download address that it answers with | same switch |
| uBlock Origin's lists | Every few days per list | The authors of the lists: mostly `ublockorigin.github.io`, its mirrors on `pages.dev` and `cdn.jsdelivr.net`, `filters.adtidy.org`, `malware-filter.gitlab.io`, `pgl.yoyo.org`, `publicsuffix.org` | On |
| Spell checking dictionaries | You turn on a language without a dictionary | `redirector.gvt1.com` (Google) | Off |
| Browser updates | Once a day | `github.com` | Only in builds with an update key, see [UPDATES.md](UPDATES.md) |

- An update check names the extensions you installed from the store, their versions and Chromium's main version. It has no
  cookies, no usage counts and no details of the computer. "Windows, x64" is sent for everybody.
- Extensions that other programs put into the Windows registry for Chrome are not fetched from the store.
- Extensions that name a server of their own are updated from that server, as in every Chromium browser.
- When the list switch is off, lists that are on by default are the ones that came with Bounce. Optional lists, such as the
  one for your language, are still downloaded.
- Not available, because they need a server: push notifications, !bangs, component updates (with them Widevine and
  certificate revocation lists), sign-in page detection on public Wi-Fi, crash reports.

# What the Firefox edition connects to by itself

Seen in the first real build (31 December 2026) by logging every name the browser looked up.

| What | When | Who is asked | Now |
|---|---|---|---|
| Lists that keep the browser safe: revoked certificates, blocked extensions, trackers, fixes for sites and search engines | Shortly after the start, then once a day | `firefox.settings.services.mozilla.com`, its files from `firefox-settings-attachments.cdn.mozilla.net`, the certificate they are signed with from `content-signature-2.cdn.mozilla.net` (all Mozilla) | On |
| Widevine, for films and music with copy protection | You agree on a page that needs it, or tick it in Settings; from then on also its updates | `aus5.mozilla.org`, `update.googleapis.com`, `dl.google.com` | Off until then (`media.eme.enabled`) |
| Cisco's H.264 encoder for video calls | Never | `aus5.mozilla.org`, `ciscobinary.openh264.org` | Off (`media.gmp-gmpopenh264.visible` and `.enabled`) |
| Mozilla's messages, experiments and remote changes of settings, wallpapers for the new tab | Never | Parts of the lists above | Off |

- The three Mozilla addresses get no name, no account and no usage counts, only what any download shows: your address and the browser's version.
  Without them stolen certificates and harmful extensions would stay trusted until the next Bounce update.
- `try_it.py` fails when the browser looks up any other name.
- The installer adds Firefox's daily "default browser agent" task to Windows. It is told to stop before it does anything
  (`default-browser-agent.enabled`).
