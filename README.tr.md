<p align="right"><a href="README.md">English</a> · <b>Türkçe</b></p>

<p><img src="docs/page/hero-tr.svg" width="100%" alt="Bounce. Kendine göre yaptığın tarayıcı. İçinde müzik stüdyosu var."></p>

<p align="center">
<a href="../../releases/latest"><b>Windows için indir</b></a>&nbsp;&nbsp;&nbsp;&nbsp;
<a href="#skinini-yap">Skinini yap</a>&nbsp;&nbsp;&nbsp;&nbsp;
<a href="#stüdyo">Stüdyo</a>&nbsp;&nbsp;&nbsp;&nbsp;
<a href="#bunlar-olmasa-bounce-olmazdı">Teşekkürler</a>
</p>

Aşağıdakilerin hepsi aynı tarayıcı, aynı pencere. Tek fark, birinin on dakika oturup kendine göre yapması.

<p><img src="docs/page/skins.webp" width="100%" alt="Aynı tarayıcının on farklı görünümü arka arkaya"></p>

## Her şeyi değiştir

Yeni sekmede **Özelleştir**'e bas. Panel sağda açılır, sol tarafta gerçek tarayıcın değişir. Kaydet düğmesi yok, beğendiğin an bitmiştir.

<p><img src="docs/page/customize.webp" width="100%" alt="Özelleştir paneli yeni sekmenin yanında açık"></p>

| | |
|---|---|
| **Sekmeler** | Üstte ya da solda. Klasik, hap, kutu, altı çizili. Eni, kapatma düğmesi. |
| **Adres çubuğu** | Biçimi, yeri, eni, boyu. Hangi düğmeler dursun, ana sayfa olsun mu, altında favoriler çubuğu olsun mu. |
| **Yeni sekme** | Saat, karşılayan yazı, arka plan, kutucukların biçimi, boyu, sayısı. Ya da hepsini kapat, bomboş kalsın. |
| **Arama** | Kendi arama motorun, kendi kısa yolların. `yt travis type beat` yazınca YouTube'da arar. |
| **Renk ve yazı** | 15 hazır tema, 45 yazı tipi, kendi yazı tipin. Yetmezse harfleri kendin çiz, gerçek bir TTF olsun. |
| **CSS** | Bounce'a da, gezdiğin her siteye de. |
| **Simge** | Görev çubuğundaki simge dahil. Renk, harf, emoji ya da kendi resmin. |

<p><img src="docs/page/icons.webp" width="100%" alt="Uygulama simgesi örnekleri"></p>

### Skinini yap

Bitince **Sakla ve paylaş > Dosya olarak kaydet**. Renkler, yazılar, CSS, sekmelerin yeri, arka plan: hepsi tek bir `.bounce-tema` dosyasında. Arkadaşın dosyayı açınca Bounce'u seninki gibi olur.

Bunlar hazır, birini beğendiysen dosyasını indir, **Özelleştir > Sakla ve paylaş > Skin dosyası aç** de:

<table>
<tr>
<td align="center" width="33%"><a href="skins/night-road.bounce-tema"><img src="docs/page/skin/night-road.webp" alt="Gece yolu"><br><b>Gece yolu</b></a></td>
<td align="center" width="33%"><a href="skins/good-morning.bounce-tema"><img src="docs/page/skin/good-morning.webp" alt="Günaydın"><br><b>Günaydın</b></a></td>
<td align="center" width="33%"><a href="skins/terminal.bounce-tema"><img src="docs/page/skin/terminal.webp" alt="Terminal"><br><b>Terminal</b></a></td>
</tr>
<tr>
<td align="center" width="33%"><a href="skins/sunset.bounce-tema"><img src="docs/page/skin/sunset.webp" alt="Gün batımı"><br><b>Gün batımı</b></a></td>
<td align="center" width="33%"><a href="skins/candy.bounce-tema"><img src="docs/page/skin/candy.webp" alt="Şeker"><br><b>Şeker</b></a></td>
<td align="center" width="33%"><a href="skins/nightmare.bounce-tema"><img src="docs/page/skin/nightmare.webp" alt="Karabasan"><br><b>Karabasan</b></a></td>
</tr>
<tr>
<td align="center" width="33%"><a href="skins/forest.bounce-tema"><img src="docs/page/skin/forest.webp" alt="Orman"><br><b>Orman</b></a></td>
<td align="center" width="33%"><a href="skins/blank-page.bounce-tema"><img src="docs/page/skin/blank-page.webp" alt="Boş sayfa"><br><b>Boş sayfa</b></a></td>
<td align="center" width="33%"><a href="skins/side-a.bounce-tema"><img src="docs/page/skin/side-a.webp" alt="Yan A"><br><b>Yan A</b></a></td>
</tr>
</table>

Seninki de burada dursun: [skin eklemek](CONTRIBUTING.md#skin-eklemek).

## Önce düzgün bir tarayıcı

- **Engelleyicini sen seç.** Tam **uBlock Origin**, Bounce'un kendi hafif engelleyicisi ya da hiçbiri. İlk açılışta sorar.
- **Şifrelerin de senin bileceğin iş.** Bounce saklasın, **Bitwarden** saklasın ya da kimse saklamasın.
- **Uzantılar tek tıkla.** Dark Reader, SponsorBlock, Stylus ve diğerleri kendi geliştiricisinin GitHub'ından iner, özeti doğrulanır, kendiliğinden güncellenir. Listede olmayanı klasörden eklersin.
- **Takip ekleri silinir.** `utm`, `fbclid`, `gclid` sayfa açılmadan gider. Gizli sekmede de koruma sürer.
- **Sunucumuz yok.** Kullanım verisi toplanmaz. Bounce'un kendiliğinden yaptığı bütün bağlantılar Ayarlar'da **Bilgisayarından neler çıkar?** altında ve [gizlilik politikasında](PRIVACY.md#gizlilik-politikası) yazılı.
- Bakmadığın sekme uyur. Chrome, Edge, Brave, Opera, Vivaldi ve Yandex'teki favorilerin gelir.

> [!NOTE]
> Bugün sayfaları Windows'un içindeki WebView2 (Chromium) açar. Onun güncellemesini ve Windows'un tanılama verisini Bounce yönetemez. [Kendi derlediğimiz motorlara](docs/engine/PLAN.md) geçiyoruz: biri Chromium, biri Firefox.

## Stüdyo

Sol üstteki işarete bas. Bounce müzik yapan biri için doğdu, o kısım hâlâ içinde. İş kendi bilgisayarında yapılır; şarkı ancak sen yüklersen dışarı çıkar.

**Bir şarkıdan bir sürü short.** Şarkıyı seç, vuruşa kesilmiş, sözleri oturmuş dikey videolar çıksın.

<p><img src="docs/page/shorts.webp" width="100%" alt="Bounce’un aynı şarkıdan ürettiği beş dikey video yan yana oynuyor"></p>

**Visualizer.** [Signalform](https://github.com/Kuzuw/signalform) masası şarkıyla birlikte hareket eder, 1080p 60 kare video verir.

<p><img src="docs/page/visualizer.webp" width="100%" alt="Şarkıyla hareket eden üç görsel"></p>

**Kütüphane.** Export klasörünü izler. BPM, ton, LUFS ve tepe seviyesini kendisi bulur.

<p><img src="docs/page/library.webp" width="100%" alt="Kütüphane: şarkılar, dalgaları, BPM ve tonları"></p>

<details>
<summary><b>Stüdyodaki her şey</b></summary>
<br>

| Yer | Ne yapar |
|---|---|
| **Editör** | Kes, böl, taşı, geçiş ver, döngüde dinle, tek kelimeyi sustur. Bas, orta, tiz, reverb, slowed ya da sped up ve LUFS hedefi, hepsi çalarken duyulur. Boşlukları ve bölümleri bulur. Orijinal dosyana dokunmaz. |
| **Sözler** | Vokali ayırır, dinler, her kelimeyi sese oturtur. LRC, SRT, düz metin. 4 GB ekran kartı yeter, yoksa işlemciyle sürer. |
| **Ayırma** | Şarkıyı vokal ve altyapı diye ya da vokal, davul, bas ve melodi diye böler. |
| **Dışa aktarma** | WAV ve MP3. Kapak, BPM, ton ve zamanlı sözler dosyanın içinde. |
| **Video editörü** | Görüntü, kesim ve kelime şeritleri. Vuruşla hareket, söz stilleri, bulanık zemin. |
| **Montaj masası** | [FilmCraft](https://github.com/storytold/filmcraft), Türkçe olarak içinde. |
| **Fotoğraf ve efekt** | Katman ve PSD için [PhotoCraft](https://github.com/storytold/photocraft), renk ve RAW için [LightCraft](https://github.com/storytold/lightcraft), hareketli grafik için [EffectCraft](https://github.com/storytold/effectcraft). İstediğin bir kez iner, Bounce'un içinde çalışır. |
| **GR8 Studio** | [LYNX SHARE](https://github.com/Ka1-S/LYNX-SHARE) FL Studio, Ableton ve MIDI projelerini açar. İstersen bir kez iner, kuruluysa seninki kullanılır. Web sürümü değil, programın kendisi Bounce'un içinde durur. Hâlâ beta. Şimdilik yalnızca Windows'ta. |
| **İndirici** | YouTube, Instagram, Twitter, TikTok ve SoundCloud'daki herkese açık gönderilerden MP3, WAV ya da MP4. Listeden seçtiklerini ya da yalnızca istediğin aralığı indirir, BPM ve tonu gösterir. Ses, video ve görsel dönüştürücü. Hepsi bilgisayarında çalışır. |
| **Beat** | Type beat videosu, başlık ve açıklama şablonları, yayın takvimi, satış kaydı, PDF sözleşme. |
| **Fikirler** | Sesli not. Mırıldandığın ezgi MIDI olur. |
| **Karşılaştır** | Aynı şarkının 2-4 sürümünü eşit sesle dinle. |
| **Kapak** | 3000 × 3000. |
| **SoundCloud ve YouTube** | Kendi anahtarınla bağla, kütüphaneden yükle. |

<p><img src="docs/page/shorts-wall.webp" width="100%" alt="Shorts duvarı"></p>
<p><img src="docs/page/video-editor.webp" width="100%" alt="Video editörü"></p>

</details>

## Kurulum

1. [Son sürümden](../../releases/latest) `-setup.exe` dosyasını indir, çalıştır.
2. Uygulama imzalı değil, o yüzden Windows "bilgisayarınızı korudu" diyebilir. **Ek bilgi > Yine de çalıştır**.

Windows 10 ve 11'de çalışır. Arayüzü Türkçe.

<details>
<summary><b>Kısayollar</b></summary>
<br>

| Tuş | İş |
|---|---|
| `Ctrl+T` `Ctrl+W` `Ctrl+Shift+T` | Yeni sekme, kapat, geri aç |
| `Ctrl+L` `Ctrl+D` `Ctrl+H` `Ctrl+J` | Adres, favori, geçmiş, indirilenler |
| `Ctrl+Tab` `Ctrl+1…9` | Sekme değiştir |
| `Ctrl+Shift+N` `F11` | Gizli sekme, tam ekran |
| `Ctrl+Shift+B` | Stüdyo ile tarayıcı arasında geç |
| `Ctrl+Alt+B` | Bounce'u her yerden aç ya da gizle (değişir) |
| `Ctrl+Alt+M` | Mini pencere (değişir) |
| `Ctrl+Alt+F` | Fikir kaydet (değişir) |
| `Ctrl+Shift+F9` | Kendi CSS'in ortalığı dağıttıysa görünümü sıfırla |

</details>

## Kendin derle

Rust, Tauri 2 ve düz JavaScript. Arayüzde derleme adımı yok: `ui/` içindeki dosyayı değiştir, yeniden başlat.

```sh
cargo install tauri-cli --version "^2"
cd src-tauri
cargo tauri dev
```

Söz motoru, vokal ayırıcı ve MP3 motoru ayrıca derlenir. Tam sıra [`.github/workflows/build.yml`](.github/workflows/build.yml) içinde.

| Yer | İş |
|---|---|
| [`ui/`](ui) | Bütün arayüz |
| [`src-tauri/src/`](src-tauri/src) | Pencere, sekmeler, uzantılar, gizlilik, söz motoru |
| [`core/`](core) | Ses hesapları, bağımlılıksız Rust |
| [`scripts/e2e.py`](scripts/e2e.py) | Kurulu uygulamayı gerçek Windows'ta deneyen sınama |
| [`skins/`](skins) | Skin dosyaları |

Katkı yapmak istersen [CONTRIBUTING.md](CONTRIBUTING.md).

## Bunlar olmasa Bounce olmazdı

Bounce bu insanların işinin üstünde duruyor. Hiçbiri Bounce'u yapmadı, desteklemedi ya da onaylamadı; onlar kendi işlerini açık bıraktı, biz de üstüne koyduk.

<table>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/gorhill/uBlock"><img src="https://github.com/gorhill.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/gorhill/uBlock">uBlock Origin</a></b><br><a href="https://github.com/gorhill">@gorhill</a><br><sub>Reklam engelleyici<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/uBlockOrigin/uAssets"><img src="https://github.com/uBlockOrigin.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/uBlockOrigin/uAssets">uAssets</a></b><br><a href="https://github.com/uBlockOrigin">@uBlockOrigin</a><br><sub>uBlock listeleri ve Lite sürümü<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/easylist/easylist"><img src="https://github.com/easylist.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/easylist/easylist">EasyList</a></b><br><a href="https://github.com/easylist">@easylist</a><br><sub>Bounce Kalkan’ın listeleri<br>GPL-3.0 / CC BY-SA 3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/bitwarden/clients"><img src="https://github.com/bitwarden.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/bitwarden/clients">Bitwarden</a></b><br><a href="https://github.com/bitwarden">@bitwarden</a><br><sub>Şifre kasası<br>GPL-3.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/darkreader/darkreader"><img src="https://github.com/darkreader.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/darkreader/darkreader">Dark Reader</a></b><br><a href="https://github.com/darkreader">@darkreader</a><br><sub>Koyu siteler<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/ajayyy/SponsorBlock"><img src="https://github.com/ajayyy.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/ajayyy/SponsorBlock">SponsorBlock</a></b><br><a href="https://github.com/ajayyy">@ajayyy</a><br><sub>Sponsor atlama<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/Anarios/return-youtube-dislike"><img src="https://github.com/Anarios.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Anarios/return-youtube-dislike">Return YouTube Dislike</a></b><br><a href="https://github.com/Anarios">@Anarios</a><br><sub>Beğenmeme sayısı<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/openstyles/stylus"><img src="https://github.com/openstyles.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/openstyles/stylus">Stylus</a></b><br><a href="https://github.com/openstyles">@openstyles</a><br><sub>Site görünümleri<br>GPL-3.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/OhMyGuus/I-Still-Dont-Care-About-Cookies"><img src="https://github.com/OhMyGuus.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/OhMyGuus/I-Still-Dont-Care-About-Cookies">I still don’t care about cookies</a></b><br><a href="https://github.com/OhMyGuus">@OhMyGuus</a><br><sub>Çerez pencereleri<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/sad/scam"><img src="https://github.com/sad.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/sad/scam">scam</a></b><br><a href="https://github.com/sad">@sad</a><br><sub>SoundCloud hesap değiştiricinin aslı<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/storytold/filmcraft"><img src="https://github.com/storytold.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/storytold/filmcraft">FilmCraft</a></b><br><a href="https://github.com/storytold">@storytold</a><br><sub>Montaj masası<br>MIT / Apache-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/yt-dlp/yt-dlp"><img src="https://github.com/yt-dlp.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/yt-dlp/yt-dlp">yt-dlp</a></b><br><a href="https://github.com/yt-dlp">@yt-dlp</a><br><sub>İndirici<br>Unlicense</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/FFmpeg/FFmpeg"><img src="https://github.com/FFmpeg.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/FFmpeg/FFmpeg">FFmpeg</a></b><br><a href="https://github.com/FFmpeg">@FFmpeg</a><br><sub>Dosya dönüştürücü<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/denoland/deno"><img src="https://github.com/denoland.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/denoland/deno">Deno</a></b><br><a href="https://github.com/denoland">@denoland</a><br><sub>İndiricinin betik motoru<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/ggml-org/whisper.cpp"><img src="https://github.com/ggml-org.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/ggml-org/whisper.cpp">whisper.cpp</a></b><br><a href="https://github.com/ggml-org">@ggml-org</a><br><sub>Söz motoru<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/openai/whisper"><img src="https://github.com/openai.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/openai/whisper">Whisper</a></b><br><a href="https://github.com/openai">@openai</a><br><sub>Söz modeli<br>MIT</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/betweentwomidnights/stems.cpp"><img src="https://github.com/betweentwomidnights.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/betweentwomidnights/stems.cpp">stems.cpp</a></b><br><a href="https://github.com/betweentwomidnights">@betweentwomidnights</a><br><sub>Vokal ayırma<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/KimberleyJensen/Mel-Band-Roformer-Vocal-Model"><img src="https://github.com/KimberleyJensen.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/KimberleyJensen/Mel-Band-Roformer-Vocal-Model">Mel-Band RoFormer</a></b><br><a href="https://github.com/KimberleyJensen">@KimberleyJensen</a><br><sub>Vokal modeli<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/facebookresearch/omnilingual-asr"><img src="https://github.com/facebookresearch.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/facebookresearch/omnilingual-asr">Omnilingual ASR</a></b><br><a href="https://github.com/facebookresearch">@facebookresearch</a><br><sub>Kelime zamanları<br>Apache-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/facebookresearch/demucs"><img src="https://github.com/facebookresearch.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/facebookresearch/demucs">Demucs</a></b><br><a href="https://github.com/facebookresearch">@facebookresearch</a><br><sub>Hafif vokal modeli<br>MIT</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/k2-fsa/sherpa-onnx"><img src="https://github.com/k2-fsa.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/k2-fsa/sherpa-onnx">sherpa-onnx</a></b><br><a href="https://github.com/k2-fsa">@k2-fsa</a><br><sub>Modelin ONNX hâli<br>Apache-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/microsoft/onnxruntime"><img src="https://github.com/microsoft.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/microsoft/onnxruntime">ONNX Runtime</a></b><br><a href="https://github.com/microsoft">@microsoft</a><br><sub>Model çalıştırıcı<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/Vanilagy/mediabunny"><img src="https://github.com/Vanilagy.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Vanilagy/mediabunny">Mediabunny</a></b><br><a href="https://github.com/Vanilagy">@Vanilagy</a><br><sub>Video okuyucu<br>MPL-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/tauri-apps/tauri"><img src="https://github.com/tauri-apps.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/tauri-apps/tauri">Tauri, wry, tao</a></b><br><a href="https://github.com/tauri-apps">@tauri-apps</a><br><sub>Uygulama kabuğu<br>MIT / Apache-2.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/wravery/webview2-rs"><img src="https://github.com/wravery.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/wravery/webview2-rs">webview2-rs</a></b><br><a href="https://github.com/wravery">@wravery</a><br><sub>Motorun Rust bağı<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/pdeljanov/Symphonia"><img src="https://github.com/pdeljanov.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/pdeljanov/Symphonia">Symphonia</a></b><br><a href="https://github.com/pdeljanov">@pdeljanov</a><br><sub>Ses açıcı<br>MPL-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/notify-rs/notify"><img src="https://github.com/notify-rs.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/notify-rs/notify">notify</a></b><br><a href="https://github.com/notify-rs">@notify-rs</a><br><sub>Klasör izleme<br>CC0-1.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/serde-rs/serde"><img src="https://github.com/serde-rs.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/serde-rs/serde">Serde</a></b><br><a href="https://github.com/serde-rs">@serde-rs</a><br><sub>Kayıt biçimi<br>MIT / Apache-2.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/imputnet/helium"><img src="https://github.com/imputnet.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/imputnet/helium">Helium</a></b><br><a href="https://github.com/imputnet">@imputnet</a><br><sub>Kendi motorumuzun temeli (hazırlanıyor)<br>GPL-3.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/ungoogled-software/ungoogled-chromium"><img src="https://github.com/ungoogled-software.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/ungoogled-software/ungoogled-chromium">ungoogled-chromium</a></b><br><a href="https://github.com/ungoogled-software">@ungoogled-software</a><br><sub>Google’sız Chromium (hazırlanıyor)<br>BSD-3-Clause</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/zen-browser/desktop"><img src="https://github.com/zen-browser.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/zen-browser/desktop">Zen</a></b><br><a href="https://github.com/zen-browser">@zen-browser</a><br><sub>Firefox sürümünün temeli (hazırlanıyor)<br>MPL-2.0</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/mozilla-firefox/firefox"><img src="https://github.com/mozilla-firefox.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/mozilla-firefox/firefox">Firefox</a></b><br><a href="https://github.com/mozilla-firefox">@mozilla-firefox</a><br><sub>Gecko motoru (hazırlanıyor)<br>MPL-2.0</sub></td>
</tr>
<tr>
<td align="center" valign="top" width="25%"><a href="https://github.com/Kuzuw/signalform"><img src="https://github.com/Kuzuw.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Kuzuw/signalform">Signalform</a></b><br><a href="https://github.com/Kuzuw">@Kuzuw</a><br><sub>Visualizer<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/Kuzuw/scam"><img src="https://github.com/Kuzuw.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/Kuzuw/scam">scam (Bounce’taki hâli)</a></b><br><a href="https://github.com/Kuzuw">@Kuzuw</a><br><sub>SoundCloud hesap değiştirici<br>MIT</sub></td>
<td align="center" valign="top" width="25%"><a href="https://github.com/google/fonts"><img src="https://github.com/google.png?size=120" width="60" height="60" alt=""></a><br><b><a href="https://github.com/google/fonts">Google Fonts</a></b><br><a href="https://github.com/google">@google</a><br><sub>45 yazı tipi<br>OFL-1.1</sub></td>
</tr>
</table>

Ayrıca: MP3 için [LAME](https://lame.sourceforge.io) (LGPL, ayrı program), arayüzün yazısı [Instrument Sans](https://github.com/Instrument/instrument-sans). Helium karşılama ekranımıza da ilham verdi.

Hangi işin nerede durduğu [THIRD-PARTY.md](THIRD-PARTY.md) içinde, lisans metinlerinin tamamı (264 Rust kasasıyla birlikte) [LICENSES.txt](LICENSES.txt) içinde.

## Lisans

[GPL-3.0](LICENSE). Al, değiştir, dağıt. Değiştirdiğini dağıtırsan kodunu da aynı lisansla aç.

Sekmelerde açılan siteler ve adı geçen markalar kendi sahiplerinindir, Bounce'un onlarla bağlantısı yoktur.

<p align="center"><sub><a href="https://github.com/Kuzuw">@Kuzuw</a> tarafından, <a href="https://claude.com/claude-code">Claude</a> ile birlikte yapıldı.</sub></p>
