<p align="right"><b>English</b> · <a href="README.tr.md">Türkçe</a></p>

<p><img src="docs/page/hero.svg" width="100%" alt="Bounce. The browser you shape yourself. With a music studio inside."></p>

<p align="center">
<a href="../../releases/latest"><b>Download for Windows</b></a>&nbsp;&nbsp;&nbsp;&nbsp;
<a href="#make-your-skin">Make your skin</a>&nbsp;&nbsp;&nbsp;&nbsp;
<a href="#the-studio">The studio</a>&nbsp;&nbsp;&nbsp;&nbsp;
<a href="#bounce-stands-on-these">Credits</a>
</p>

Everything below is the same browser and the same window. The only difference is ten minutes of someone making it theirs.

<p><img src="docs/page/skins.webp" width="100%" alt="Ten looks of the same browser, one after another"></p>

> The interface is in Turkish for now. Translations are welcome.

## Change everything

Open a new tab and press **Özelleştir** (Customize). The panel opens on the right while your real browser changes on the left. There is no save button.

<p><img src="docs/page/customize.webp" width="100%" alt="The customize panel beside the new tab page"></p>

| | |
|---|---|
| **Tabs** | On top or on the left. Classic, pill, box or underlined. Width and close button. |
| **Address bar** | Shape, position, width, height, which buttons it has, and a favourites bar under it. |
| **New tab** | Clock, greeting, background, tile shape, size and count. Or turn it all off. |
| **Search** | Your own engines and your own shortcuts: `yt travis type beat` searches YouTube. |
| **Colour and type** | 15 themes, 45 typefaces, or your own. You can even draw the letters and get a real TTF. |
| **CSS** | For Bounce, and for every site you visit. |
| **App icon** | Taskbar included. A colour, a letter, an emoji or your own picture. |

<p><img src="docs/page/icons.webp" width="100%" alt="App icon examples"></p>

### Make your skin

When it feels right, open **Sakla ve paylaş** (Save and share) and press **Dosya olarak kaydet** (Save as file). Colours, type, CSS, layout and background travel in one `.bounce-tema` file. Whoever opens it gets your Bounce.

These are ready to wear. Download a file, then press **Skin dosyası aç** (Open skin file) in the same place:

<table>
<tr>
<td align="center" width="33%"><a href="skins/night-road.bounce-tema"><img src="docs/page/skin/night-road.webp" alt="Night road"><br><b>Night road</b></a></td>
<td align="center" width="33%"><a href="skins/good-morning.bounce-tema"><img src="docs/page/skin/good-morning.webp" alt="Good morning"><br><b>Good morning</b></a></td>
<td align="center" width="33%"><a href="skins/terminal.bounce-tema"><img src="docs/page/skin/terminal.webp" alt="Terminal"><br><b>Terminal</b></a></td>
</tr>
<tr>
<td align="center" width="33%"><a href="skins/sunset.bounce-tema"><img src="docs/page/skin/sunset.webp" alt="Sunset"><br><b>Sunset</b></a></td>
<td align="center" width="33%"><a href="skins/candy.bounce-tema"><img src="docs/page/skin/candy.webp" alt="Candy"><br><b>Candy</b></a></td>
<td align="center" width="33%"><a href="skins/nightmare.bounce-tema"><img src="docs/page/skin/nightmare.webp" alt="Nightmare"><br><b>Nightmare</b></a></td>
</tr>
<tr>
<td align="center" width="33%"><a href="skins/forest.bounce-tema"><img src="docs/page/skin/forest.webp" alt="Forest"><br><b>Forest</b></a></td>
<td align="center" width="33%"><a href="skins/blank-page.bounce-tema"><img src="docs/page/skin/blank-page.webp" alt="Blank page"><br><b>Blank page</b></a></td>
<td align="center" width="33%"><a href="skins/side-a.bounce-tema"><img src="docs/page/skin/side-a.webp" alt="Side A"><br><b>Side A</b></a></td>
</tr>
</table>

Yours belongs here too: [adding a skin](CONTRIBUTING.md#adding-a-skin).

## A proper browser first

- **Pick your blocker.** Full **uBlock Origin**, Bounce's own light one, or none. It asks on first run.
- **Pick who keeps your passwords.** Bounce, **Bitwarden**, or nobody.
- **One-click extensions.** They come from their developers' GitHub releases, are checked against the published digest, and update themselves. Anything else loads from a folder.
- **Tracking tags are removed** from links before the page opens, private tabs included.
- **No server, no usage data.** Every connection Bounce makes on its own is listed in Settings and in the [privacy policy](PRIVACY.md).
- Tabs you are not looking at go to sleep. Favourites come over from Chrome, Edge, Brave, Opera, Vivaldi and Yandex.

> [!NOTE]
> Today pages are rendered by WebView2, the Chromium engine inside Windows. Bounce cannot control its updates or Windows' own diagnostics. We are moving to [engines we compile ourselves](docs/engine/PLAN.md), a Chromium one and a Firefox one.

## The studio

Press the mark in the top left. Bounce began as a tool for someone who makes music, and that part is still inside. The work happens on your own computer; a song leaves it only when you upload it.

**A stack of shorts from one song**, cut to the beat with the lyrics in place.

<p><img src="docs/page/shorts.webp" width="100%" alt="Five vertical videos made from one song"></p>

**Visualizer**, powered by [Signalform](https://github.com/Kuzuw/signalform), up to 1080p at 60 frames.

<p><img src="docs/page/visualizer.webp" width="100%" alt="Three visuals moving with the song"></p>

**Library.** It watches your export folder and finds BPM, key, LUFS and peak on its own.

<p><img src="docs/page/library.webp" width="100%" alt="The library: songs with their waveforms, BPM and keys"></p>

<details>
<summary><b>Everything in the studio</b></summary>
<br>

| Place | What it does |
|---|---|
| **Editor** | Cut, split, move, fade, loop, mute a word. Bass, mids, treble, reverb, slowed or sped up, and a loudness target, all live. Finds silences and sections. Never touches your original file. |
| **Lyrics** | Separates the vocal, listens, and lines up every word. LRC, SRT or plain text. A 4 GB graphics card is enough, and it falls back to the processor. |
| **Separate** | Splits a song into vocal and instrumental, or into vocal, drums, bass and melody. |
| **Export** | WAV and MP3 with cover, BPM, key and timed lyrics inside the file. |
| **Video editor** | Footage, cuts and words on separate tracks. Motion on the beat, lyric styles, blurred backgrounds. |
| **Editing desk** | [FilmCraft](https://github.com/storytold/filmcraft), built in. |
| **Photos and effects** | [PhotoCraft](https://github.com/storytold/photocraft) for layers and PSD, [LightCraft](https://github.com/storytold/lightcraft) for colour and RAW, [EffectCraft](https://github.com/storytold/effectcraft) for motion graphics. Each downloads once when you want it and runs inside Bounce. |
| **GR8 Studio** | [LYNX SHARE](https://github.com/Ka1-S/LYNX-SHARE) opens FL Studio, Ableton and MIDI projects. It downloads once when you want it, or Bounce uses the one you have. It is a native program of its own, shown inside Bounce. Still a beta. Windows only for now. |
| **Downloader** | MP3, WAV or MP4 from public posts on YouTube, Instagram, Twitter, TikTok and SoundCloud. Takes a whole list or only the part you need, and shows the BPM and key. Converts sound, video and pictures. Everything runs on your computer. |
| **Beat** | Type beat videos, title and description templates, a release calendar, sales notes, PDF contracts. |
| **Ideas** | Voice notes. Hum a tune and it becomes MIDI. |
| **Compare** | Two to four versions of a song at matched loudness. |
| **Cover** | 3000 × 3000. |
| **SoundCloud and YouTube** | Connect with your own keys and upload from the library. |

<p><img src="docs/page/shorts-wall.webp" width="100%" alt="The wall of shorts"></p>
<p><img src="docs/page/video-editor.webp" width="100%" alt="The video editor"></p>

</details>

## Install

Download the `-setup.exe` from the [latest release](../../releases/latest). The app is not signed, so Windows may warn you: **More info > Run anyway**. Windows 10 and 11.

<details>
<summary><b>Shortcuts</b></summary>
<br>

| Keys | Action |
|---|---|
| `Ctrl+T` `Ctrl+W` `Ctrl+Shift+T` | New tab, close, reopen |
| `Ctrl+L` `Ctrl+D` `Ctrl+H` `Ctrl+J` | Address, favourite, history, downloads |
| `Ctrl+Tab` `Ctrl+1…9` | Switch tabs |
| `Ctrl+Shift+N` `F11` | Private tab, full screen |
| `Ctrl+Shift+B` | Switch between studio and browser |
| `Ctrl+Alt+B` | Show or hide Bounce from anywhere (can be changed) |
| `Ctrl+Alt+M` | Mini window (can be changed) |
| `Ctrl+Alt+F` | Record an idea (can be changed) |
| `Ctrl+Shift+F9` | Reset the look if your own CSS broke it |

</details>

## Build it yourself

```sh
cargo install tauri-cli --version "^2"
cd src-tauri
cargo tauri dev
```

Rust, Tauri 2 and plain JavaScript with no UI build step. The lyrics, separation and MP3 engines are built separately; the exact order is in [`build.yml`](.github/workflows/build.yml).

| Place | Job |
|---|---|
| [`ui/`](ui) | The whole interface |
| [`src-tauri/src/`](src-tauri/src) | Window, tabs, extensions, privacy, lyrics engine |
| [`core/`](core) | Audio analysis in Rust |
| [`scripts/e2e.py`](scripts/e2e.py) | Tests that drive the installed app on real Windows |
| [`skins/`](skins) | Skin files |

Want to help? [CONTRIBUTING.md](CONTRIBUTING.md).

## Bounce stands on these

None of these people made, sponsored or endorsed Bounce. They left their work open, and we built on it.

<table>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/gorhill/uBlock"><img src="https://github.com/gorhill.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/gorhill/uBlock">uBlock Origin</a></b><br><a href="https://github.com/gorhill">@gorhill</a><br><sub>Ad blocker<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/uBlockOrigin/uAssets"><img src="https://github.com/uBlockOrigin.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/uBlockOrigin/uAssets">uAssets</a></b><br><a href="https://github.com/uBlockOrigin">@uBlockOrigin</a><br><sub>uBlock lists and the Lite edition<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/easylist/easylist"><img src="https://github.com/easylist.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/easylist/easylist">EasyList</a></b><br><a href="https://github.com/easylist">@easylist</a><br><sub>Lists behind Bounce Kalkan<br>GPL-3.0 / CC BY-SA 3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/bitwarden/clients"><img src="https://github.com/bitwarden.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/bitwarden/clients">Bitwarden</a></b><br><a href="https://github.com/bitwarden">@bitwarden</a><br><sub>Password vault<br>GPL-3.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/darkreader/darkreader"><img src="https://github.com/darkreader.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/darkreader/darkreader">Dark Reader</a></b><br><a href="https://github.com/darkreader">@darkreader</a><br><sub>Dark sites<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/ajayyy/SponsorBlock"><img src="https://github.com/ajayyy.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/ajayyy/SponsorBlock">SponsorBlock</a></b><br><a href="https://github.com/ajayyy">@ajayyy</a><br><sub>Skips sponsors<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/Anarios/return-youtube-dislike"><img src="https://github.com/Anarios.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Anarios/return-youtube-dislike">Return YouTube Dislike</a></b><br><a href="https://github.com/Anarios">@Anarios</a><br><sub>Dislike counts<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/openstyles/stylus"><img src="https://github.com/openstyles.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/openstyles/stylus">Stylus</a></b><br><a href="https://github.com/openstyles">@openstyles</a><br><sub>Site styles<br>GPL-3.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/OhMyGuus/I-Still-Dont-Care-About-Cookies"><img src="https://github.com/OhMyGuus.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/OhMyGuus/I-Still-Dont-Care-About-Cookies">I still don’t care about cookies</a></b><br><a href="https://github.com/OhMyGuus">@OhMyGuus</a><br><sub>Cookie banners<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/sad/scam"><img src="https://github.com/sad.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/sad/scam">scam</a></b><br><a href="https://github.com/sad">@sad</a><br><sub>The original SoundCloud account switcher<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/storytold/filmcraft"><img src="https://github.com/storytold.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/storytold/filmcraft">FilmCraft</a></b><br><a href="https://github.com/storytold">@storytold</a><br><sub>Editing desk<br>MIT / Apache-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/yt-dlp/yt-dlp"><img src="https://github.com/yt-dlp.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/yt-dlp/yt-dlp">yt-dlp</a></b><br><a href="https://github.com/yt-dlp">@yt-dlp</a><br><sub>Downloader<br>Unlicense</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/FFmpeg/FFmpeg"><img src="https://github.com/FFmpeg.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/FFmpeg/FFmpeg">FFmpeg</a></b><br><a href="https://github.com/FFmpeg">@FFmpeg</a><br><sub>File converter<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/denoland/deno"><img src="https://github.com/denoland.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/denoland/deno">Deno</a></b><br><a href="https://github.com/denoland">@denoland</a><br><sub>Script engine of the downloader<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/ggml-org/whisper.cpp"><img src="https://github.com/ggml-org.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/ggml-org/whisper.cpp">whisper.cpp</a></b><br><a href="https://github.com/ggml-org">@ggml-org</a><br><sub>Lyrics engine<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/openai/whisper"><img src="https://github.com/openai.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/openai/whisper">Whisper</a></b><br><a href="https://github.com/openai">@openai</a><br><sub>Lyrics model<br>MIT</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/betweentwomidnights/stems.cpp"><img src="https://github.com/betweentwomidnights.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/betweentwomidnights/stems.cpp">stems.cpp</a></b><br><a href="https://github.com/betweentwomidnights">@betweentwomidnights</a><br><sub>Vocal separation<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/KimberleyJensen/Mel-Band-Roformer-Vocal-Model"><img src="https://github.com/KimberleyJensen.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/KimberleyJensen/Mel-Band-Roformer-Vocal-Model">Mel-Band RoFormer</a></b><br><a href="https://github.com/KimberleyJensen">@KimberleyJensen</a><br><sub>Vocal model<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/facebookresearch/omnilingual-asr"><img src="https://github.com/facebookresearch.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/facebookresearch/omnilingual-asr">Omnilingual ASR</a></b><br><a href="https://github.com/facebookresearch">@facebookresearch</a><br><sub>Word timing<br>Apache-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/facebookresearch/demucs"><img src="https://github.com/facebookresearch.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/facebookresearch/demucs">Demucs</a></b><br><a href="https://github.com/facebookresearch">@facebookresearch</a><br><sub>Light vocal model<br>MIT</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/k2-fsa/sherpa-onnx"><img src="https://github.com/k2-fsa.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/k2-fsa/sherpa-onnx">sherpa-onnx</a></b><br><a href="https://github.com/k2-fsa">@k2-fsa</a><br><sub>ONNX port of the model<br>Apache-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/microsoft/onnxruntime"><img src="https://github.com/microsoft.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/microsoft/onnxruntime">ONNX Runtime</a></b><br><a href="https://github.com/microsoft">@microsoft</a><br><sub>Model runtime<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/Vanilagy/mediabunny"><img src="https://github.com/Vanilagy.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Vanilagy/mediabunny">Mediabunny</a></b><br><a href="https://github.com/Vanilagy">@Vanilagy</a><br><sub>Video reader<br>MPL-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/tauri-apps/tauri"><img src="https://github.com/tauri-apps.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/tauri-apps/tauri">Tauri, wry, tao</a></b><br><a href="https://github.com/tauri-apps">@tauri-apps</a><br><sub>App shell<br>MIT / Apache-2.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/wravery/webview2-rs"><img src="https://github.com/wravery.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/wravery/webview2-rs">webview2-rs</a></b><br><a href="https://github.com/wravery">@wravery</a><br><sub>Rust bindings for the engine<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/pdeljanov/Symphonia"><img src="https://github.com/pdeljanov.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/pdeljanov/Symphonia">Symphonia</a></b><br><a href="https://github.com/pdeljanov">@pdeljanov</a><br><sub>Audio decoder<br>MPL-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/notify-rs/notify"><img src="https://github.com/notify-rs.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/notify-rs/notify">notify</a></b><br><a href="https://github.com/notify-rs">@notify-rs</a><br><sub>Folder watching<br>CC0-1.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/serde-rs/serde"><img src="https://github.com/serde-rs.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/serde-rs/serde">Serde</a></b><br><a href="https://github.com/serde-rs">@serde-rs</a><br><sub>Serialization<br>MIT / Apache-2.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/imputnet/helium"><img src="https://github.com/imputnet.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/imputnet/helium">Helium</a></b><br><a href="https://github.com/imputnet">@imputnet</a><br><sub>Base of our own engine (in the works)<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/ungoogled-software/ungoogled-chromium"><img src="https://github.com/ungoogled-software.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/ungoogled-software/ungoogled-chromium">ungoogled-chromium</a></b><br><a href="https://github.com/ungoogled-software">@ungoogled-software</a><br><sub>Chromium without Google (in the works)<br>BSD-3-Clause</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/zen-browser/desktop"><img src="https://github.com/zen-browser.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/zen-browser/desktop">Zen</a></b><br><a href="https://github.com/zen-browser">@zen-browser</a><br><sub>Base of the Firefox edition (in the works)<br>MPL-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/mozilla-firefox/firefox"><img src="https://github.com/mozilla-firefox.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/mozilla-firefox/firefox">Firefox</a></b><br><a href="https://github.com/mozilla-firefox">@mozilla-firefox</a><br><sub>The Gecko engine (in the works)<br>MPL-2.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/Kuzuw/signalform"><img src="https://github.com/Kuzuw.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Kuzuw/signalform">Signalform</a></b><br><a href="https://github.com/Kuzuw">@Kuzuw</a><br><sub>Visualizer<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/Kuzuw/scam"><img src="https://github.com/Kuzuw.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Kuzuw/scam">scam (as used in Bounce)</a></b><br><a href="https://github.com/Kuzuw">@Kuzuw</a><br><sub>SoundCloud account switcher<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/google/fonts"><img src="https://github.com/google.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/google/fonts">Google Fonts</a></b><br><a href="https://github.com/google">@google</a><br><sub>45 typefaces<br>OFL-1.1</sub></td>
</tr>
</table>

Also [LAME](https://lame.sourceforge.io) (LGPL, a separate program), [Instrument Sans](https://github.com/Instrument/instrument-sans) for the interface. Helium also inspired our welcome screen. Notices: [THIRD-PARTY.md](THIRD-PARTY.md), full texts including 264 Rust crates: [LICENSES.txt](LICENSES.txt).

## License

[GPL-3.0](LICENSE). Sites opened in tabs and the names mentioned here belong to their owners.

<p align="center"><sub>Made by <a href="https://github.com/Kuzuw">@Kuzuw</a> together with <a href="https://claude.com/claude-code">Claude</a>.</sub></p>
