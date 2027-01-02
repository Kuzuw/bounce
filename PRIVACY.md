# Privacy policy

[Türkçe](#gizlilik-politikası)

Last updated: 1 January 2027. Written for Bounce 2.4.0.

**In short:** Bounce has no server and no accounts of its own. We don't collect your history, your songs, your passwords or how you use the app. What Bounce saves stays on your computer. It does connect to other companies' services for some features, and this page lists them.

"We" means the maintainer of the open source project at [github.com/Kuzuw/bounce](https://github.com/Kuzuw/bounce).

## What stays on your computer

- **Browsing:** history (the last 4,000 pages), favourites, open tabs, cookies and cache. Private tabs are not written to your history.
- **Passwords and form entries:** only if you let Bounce keep them. They are stored by the browser engine and locked with your Windows account. You can choose Bitwarden or nobody instead.
- **Studio:** your settings, song analysis, lyrics, notes and voice recordings. Your original song files stay where they are.
- **Connected accounts:** the access keys for SoundCloud and YouTube, if you connect them. You sign in on their own pages, so Bounce never sees those passwords. On Windows the keys are encrypted with your Windows account. **In the Mac preview they are not encrypted yet.**
- **SoundCloud account switcher:** a built-in extension that saves your SoundCloud sign-in so you can switch accounts. The saved sign-in is kept in SoundCloud's site data on your computer without extra encryption, and is only sent to SoundCloud. Remove an account from its menu to delete it, or turn the extension off under Extensions.
- **Problem log:** a small file with recent errors. It is never sent by itself. "Report a problem" shows you the text, leaves out song names and your Windows user name, and you decide whether to copy it.

The camera and microphone are used only when you start a recording in the studio, or when a website asks and you allow it.

## What Bounce connects to by itself

| What | When | Who sees it | Can you turn it off? |
|---|---|---|---|
| Search suggestions | While you type in the address bar. Never in private tabs. | The search engine you chose (Google unless you change it) | Yes, in Browser settings |
| Checking for a new Bounce | At start and every 4 hours. A new version is downloaded, but installed only when you click. | GitHub | Not yet |
| Updating extensions you added with one click | Once a day | GitHub | Yes, by removing the extension |
| Icon of a favourite | Once per favourite, if it has none | That website | No |

These services see what every website sees: your IP address and the name and version of the app.

Bounce turns off Microsoft SmartScreen, so the addresses you visit are not sent to Microsoft for checking. This also means you get no "this site may be fake" warning. Check addresses yourself.

On Windows, pages are shown by Microsoft's WebView2, which is part of Windows. Bounce can't control its updates or the diagnostic data that Windows sends. See the [Microsoft privacy statement](https://privacy.microsoft.com/privacystatement).

## What Bounce connects to when you ask

| You do this | What is sent | To whom |
|---|---|---|
| Open a website | What any browser sends | That website and the services it uses |
| Connect SoundCloud | Your access key, to show your profile, feed, likes, playlists and recently played songs, and to like or follow when you press the button | SoundCloud |
| Upload a song to SoundCloud | The song, its details and cover | SoundCloud |
| Connect YouTube or upload a video | Your access key, the video, its details and cover | Google (YouTube) |
| Search for stock clips | Your search words, and your own key for Pixabay and Pexels | Pixabay, Pexels or Wikimedia Commons |
| Paste a link in the downloader | A request for that link | The website in the link |
| Use lyrics, the downloader, the editing desk, PhotoCraft, LightCraft or EffectCraft for the first time | A download request | Hugging Face or GitHub |
| Add an extension | A download request | GitHub |

Lyrics, vocal separation and song analysis run on your own computer. Your audio is not sent anywhere for them.

Extensions have their own rules. SponsorBlock and Return YouTube Dislike, for example, contact their own servers, and uBlock Origin downloads its filter lists. Extensions can see the pages you visit, so add only those you trust.

## YouTube

Uploading to YouTube uses **YouTube API Services**. By using it you also agree to the [YouTube Terms of Service](https://www.youtube.com/t/terms), and the [Google Privacy Policy](http://www.google.com/policies/privacy) applies.

- **What Bounce reads:** your channel's ID, name and picture, to show which channel is connected.
- **What Bounce sends:** the videos you choose to upload, with their title, description, tags, settings and cover.
- **What it does with it:** nothing else. It stays on your computer and is not shared with us or anyone else.
- **How to stop:** remove the channel in Bounce to delete the saved key from your computer. Then also remove Bounce's access in your [Google security settings](https://security.google.com/settings/security/permissions).

## Preview editions

The Firefox and Chromium based previews make a few connections of their own, mostly to Mozilla or Google for security lists and extensions. They are listed one by one in [CONNECTIONS.md](docs/engine/CONNECTIONS.md). We receive nothing from them either.

## What we can see

- How many times each file was downloaded from GitHub. Not who downloaded it.
- What you choose to write in public, such as a GitHub issue or a message on our Discord server. Those places have their own privacy policies.

We don't show ads in Bounce and don't sell or share data, because we don't have any. The websites you visit may show ads and use cookies of their own.

## Deleting your data

- History, cookies and cache: Browser settings > Privacy. You can also have Bounce start clean every time.
- Everything: uninstall Bounce, then delete the folders `%APPDATA%\io.github.kuzuw.bounce` and `%LOCALAPPDATA%\io.github.kuzuw.bounce`. If you moved Bounce's data to another disk, delete that folder too. Your voice notes are in `Music\Bounce Fikirleri`.

We hold no copy, so we can't see, recover or delete anything for you.

## Changes and contact

If this policy changes, the new text and date appear on this page, and older versions stay in the file's history on GitHub.

Questions or complaints: [open an issue](https://github.com/Kuzuw/bounce/issues). Issues are public, so don't put private information in them.

---

# Gizlilik politikası

Son güncelleme: 1 Ocak 2027. Bounce 2.4.0 için yazıldı.

**Kısaca:** Bounce'un sunucusu ve kendi hesabı yok. Geçmişini, şarkılarını, şifrelerini ya da uygulamayı nasıl kullandığını toplamıyoruz. Bounce'un kaydettikleri senin bilgisayarında kalır. Bazı özellikler için başka şirketlerin hizmetlerine bağlanır, hepsi bu sayfada yazılı.

"Biz" dediğimiz, [github.com/Kuzuw/bounce](https://github.com/Kuzuw/bounce) adresindeki açık kaynak projeyi yürüten kişi.

## Bilgisayarında kalanlar

- **Gezinme:** geçmiş (son 4.000 sayfa), favoriler, açık sekmeler, çerezler ve önbellek. Gizli sekmeler geçmişe yazılmaz.
- **Şifreler ve form bilgileri:** yalnızca Bounce'un saklamasına izin verirsen. Tarayıcı motoru saklar, Windows hesabınla kilitlidir. Bunun yerine Bitwarden'ı ya da hiçbirini seçebilirsin.
- **Stüdyo:** ayarların, şarkı analizleri, sözler, notlar ve ses kayıtların. Orijinal şarkı dosyaların yerinden oynamaz.
- **Bağlı hesaplar:** bağlarsan SoundCloud ve YouTube'un erişim anahtarları. Girişi onların kendi sayfasında yaparsın, Bounce o şifreleri hiç görmez. Anahtarlar Windows'ta hesabınla şifrelenir. **Mac deneme sürümünde henüz şifrelenmiyor.**
- **SoundCloud hesap değiştirici:** hesaplar arasında geçebilmen için SoundCloud girişini saklayan hazır bir uzantı. Giriş bilgisi bilgisayarında, SoundCloud'un site verisinde ek bir şifreleme olmadan durur ve yalnızca SoundCloud'a gider. Silmek için hesabı menüsünden kaldır ya da Uzantılar'dan uzantıyı kapat.
- **Hata günlüğü:** son hataların yazıldığı küçük bir dosya. Kendiliğinden hiçbir yere gitmez. "Sorun bildir" metni sana gösterir, şarkı adlarını ve Windows kullanıcı adını çıkarır, kopyalayıp kopyalamamak sana kalır.

Kamera ve mikrofon yalnızca stüdyoda kayıt başlattığında ya da bir site isteyip sen izin verdiğinde kullanılır.

## Bounce'un kendiliğinden bağlandıkları

| Ne | Ne zaman | Kim görür | Kapatılır mı? |
|---|---|---|---|
| Arama önerileri | Adres çubuğuna yazarken. Gizli sekmede hiç. | Seçtiğin arama motoru (değiştirmezsen Google) | Evet, Tarayıcı ayarları'ndan |
| Yeni Bounce sürümü var mı | Açılışta ve 4 saatte bir. Yeni sürüm iner ama ancak sen tıklayınca kurulur. | GitHub | Henüz hayır |
| Tek tıkla eklediğin uzantıların yenisi | Günde bir | GitHub | Evet, uzantıyı kaldırarak |
| Favorinin simgesi | Simgesi yoksa, favori başına bir kez | O site | Hayır |

Bu hizmetler her sitenin gördüğünü görür: IP adresini, uygulamanın adını ve sürümünü.

Bounce, Microsoft SmartScreen'i kapatır. Gittiğin adresler kontrol için Microsoft'a gitmez, ama "bu site sahte olabilir" uyarısı da çıkmaz. Adrese kendin bak.

Windows'ta sayfaları Microsoft'un WebView2'si gösterir, Windows'un bir parçasıdır. Onun güncellemesini ve Windows'un gönderdiği tanılama verisini Bounce yönetemez. Bak: [Microsoft gizlilik bildirimi](https://privacy.microsoft.com/privacystatement).

## Sen isteyince bağlandıkları

| Sen ne yaparsan | Ne gider | Kime |
|---|---|---|
| Bir site açarsan | Her tarayıcının gönderdiği | O siteye ve kullandığı hizmetlere |
| SoundCloud'u bağlarsan | Erişim anahtarın. Profilini, akışını, beğenilerini, listelerini ve son dinlediklerini göstermek, düğmesine basınca beğenmek ya da takip etmek için | SoundCloud |
| SoundCloud'a şarkı yüklersen | Şarkı, bilgileri ve kapağı | SoundCloud |
| YouTube'u bağlarsan ya da video yüklersen | Erişim anahtarın, video, bilgileri ve kapağı | Google (YouTube) |
| Hazır klip ararsan | Aradığın kelimeler, Pixabay ve Pexels için kendi anahtarın | Pixabay, Pexels ya da Wikimedia Commons |
| İndiriciye bağlantı yapıştırırsan | O bağlantı için istek | Bağlantıdaki site |
| Sözleri, indiriciyi, montaj masasını, PhotoCraft'ı, LightCraft'ı ya da EffectCraft'ı ilk kez kullanırsan | İndirme isteği | Hugging Face ya da GitHub |
| Uzantı eklersen | İndirme isteği | GitHub |

Söz çıkarma, vokal ayırma ve şarkı analizi kendi bilgisayarında çalışır. Bunlar için sesin hiçbir yere gönderilmez.

Uzantıların kendi kuralları vardır. Örneğin SponsorBlock ve Return YouTube Dislike kendi sunucularına bağlanır, uBlock Origin filtre listelerini indirir. Uzantılar gittiğin sayfaları görebilir, yalnızca güvendiğini ekle.

## YouTube

YouTube'a yükleme **YouTube API Hizmetleri**'ni kullanır. Kullanınca [YouTube Hizmet Şartları](https://www.youtube.com/t/terms)'nı da kabul etmiş olursun ve [Google Gizlilik Politikası](http://www.google.com/policies/privacy) geçerli olur.

- **Bounce'un okuduğu:** hangi kanalın bağlı olduğunu göstermek için kanalının kimliği, adı ve resmi.
- **Bounce'un gönderdiği:** yüklemeyi seçtiğin videolar, başlığı, açıklaması, etiketleri, ayarları ve kapağı.
- **Başka ne yapar:** hiçbir şey. Bilgiler bilgisayarında kalır, bizimle ya da başkasıyla paylaşılmaz.
- **Nasıl durdurursun:** kanalı Bounce'tan kaldır, kayıtlı anahtar bilgisayarından silinir. Sonra [Google güvenlik ayarları](https://security.google.com/settings/security/permissions)'ndan da Bounce'un erişimini kaldır.

## Deneme sürümleri

Firefox ve Chromium tabanlı deneme sürümleri kendiliğinden birkaç yere daha bağlanır, çoğu güvenlik listeleri ve uzantılar için Mozilla ya da Google'dır. Hepsi [CONNECTIONS.md](docs/engine/CONNECTIONS.md) dosyasında tek tek yazılı (İngilizce). Bize onlardan da bir şey gelmez.

## Bizim görebildiğimiz

- Her dosyanın GitHub'dan kaç kez indirildiği. Kimin indirdiği değil.
- GitHub'daki bir konu ya da Discord sunucumuzdaki bir mesaj gibi, herkese açık yazmayı seçtiğin şeyler. Oraların kendi gizlilik politikaları var.

Bounce'ta reklam göstermiyoruz, veri satmıyoruz, paylaşmıyoruz, çünkü elimizde veri yok. Gittiğin siteler kendi reklamlarını gösterebilir ve çerez kullanabilir.

## Verini silmek

- Geçmiş, çerez ve önbellek: Tarayıcı ayarları > Gizlilik. İstersen Bounce her açılışta temiz başlar.
- Hepsi: Bounce'u kaldır, sonra `%APPDATA%\io.github.kuzuw.bounce` ve `%LOCALAPPDATA%\io.github.kuzuw.bounce` klasörlerini sil. Bounce'un verisini başka diske taşıdıysan o klasörü de sil. Sesli notların `Müzik\Bounce Fikirleri` klasöründe.

Bizde kopyası yok, o yüzden senin yerine bir şeyi göremeyiz, geri getiremeyiz ya da silemeyiz.

## Değişiklikler ve iletişim

Bu politika değişirse yeni metin ve tarihi bu sayfada yazar, eskileri dosyanın GitHub'daki geçmişinde durur.

Soru ya da şikayet: [GitHub'da konu aç](https://github.com/Kuzuw/bounce/issues). Konular herkese açıktır, özel bilgilerini yazma.
