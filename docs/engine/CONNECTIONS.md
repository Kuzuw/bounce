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
