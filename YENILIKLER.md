# Yenilikler

Her sürümün notu Bounce'un içinde de görünür. Yeni sürüm çıkarmak için: `src-tauri/tauri.conf.json`,
`src-tauri/Cargo.toml` ve `src-tauri/Cargo.lock` içindeki sürümü artır, buraya aynı numarayla başlık aç,
derlemeyi başlat. Denemeler geçerse yayın kendiliğinden çıkar.

## 2.5.1

- **Fotoğraf**, **Renk** ve **Efekt** artık tarayıcı sürümüyle değil, kendi Windows programlarıyla Bounce'un içinde çalışıyor. Bir kez daha inmeleri gerekiyor. İstersen "Ayrı pencere" ile dışarı alıyorsun.
- Sayfanın içinde çalışan programlar açılınca klavyeyi her seferinde alıyor.

## 2.5.0

- Üç yeni sayfa: **Fotoğraf** (PhotoCraft), **Renk** (LightCraft) ve **Efekt** (EffectCraft). Her biri istediğinde bir kez iniyor, Bounce'un içinde çalışıyor. Kapak sayfasından Fotoğraf'a tek düğmeyle geçiliyor.
- Yeni sayfa: **GR8 Studio** (LYNX SHARE). FL Studio (.flp), Ableton ve MIDI projelerini açan ücretsiz DAW. İstersen bir kez iner, kuruluysa seninkini kullanır, Bounce'un içinde kendi hızında çalışır. Hâlâ beta, projenin yedeğini tut.
- Stüdyonun sol menüsü bölümlere ayrıldı: Müzik, Video, Görsel ve İnternet. Başlığına tıklayınca bölüm kapanıyor. Ayarlar > Menü'den kaldırdıkların yine "Daha fazla"nın altında.
- Editörde **Şarkının sesi**: bas, orta, tiz, reverb, hız ve düzey. Slowed, Slowed + reverb ve Sped up tek tık; -14, -11 ve -9 LUFS düğmeleri var. Çalarken duyuyorsun, dışa aktarınca dosyaya da işliyor.
- Editörde döngü (L), çoğaltma (Ctrl+D), yerinde susturma (M), köşeden çekilen yumuşak giriş ve çıkış.
- **Dört parçaya ayır**: vokal, davul, bas ve melodi ayrı dosya oluyor.
- Uzun işler sayfadan çıkınca da sürüyor. Sol menüden ilerlemesini görüyor, durdurabiliyorsun.
- Shorts'ta bölümü kenarından sürükleyerek ya da saniyesini yazarak seçiyorsun, 1 saniyeden bütün şarkıya kadar.
- Shorts'a ses ayarları geldi. Önizlemede duyduğun, kaydedilen videodakinin aynısı.
- Shorts'tan montaja gönderince görüntüler de gidiyor.
- Uzun videolardan daha çok klip çıkıyor.
- Şarkı çalarken arayüz çok daha az işlemci kullanıyor, adres önerileri ve yeni şarkıların ölçümü hızlandı.
- İndirici bağlantıda ne olduğunu önceden gösteriyor. Listeden seçtiklerini ya da yalnızca istediğin aralığı indiriyor, BPM ve tonu yazıyor.

## 2.4.0

- Yeni sayfa: **İndirici**. YouTube, Instagram, Twitter, TikTok, SoundCloud ve benzerlerinden MP3, WAV ya da MP4 indiriyor. Herkese açık gönderilerde çalışıyor.
- Aynı sayfada dosya dönüştürücü: ses, video ve görseller. Mesela videodan MP3, WAV'dan FLAC, videodan GIF.
- Bir sitedeyken adres çubuğunun yanındaki düğmeyle sayfadan çıkmadan indiriyorsun.
- Hepsi bilgisayarında çalışıyor, dosyan hiçbir sunucuya gitmiyor. İndirici ilk kullanımda bir kez kuruluyor.
- Bounce artık İngilizce de var: Ayarlar > Görünüm > Dil. Yeni kuranlarda Windows'un dilini alıyor, sende Türkçe kalıyor.

## 2.3.1

- Visualizer'da ve öteki sayfalarda şarkı açılırken çıkan "number of channels" hatası düzeldi.
- Bir uzantı Bounce'un kendi içindeki bağlantısını kesse bile şarkılar, kapaklar ve yazı tipleri açılıyor, videoların kaydoluyor.
- Şarkının sesi yine de bozuk gelirse ne yapacağını Türkçe söylüyor. Nedeni sorun raporuna yazılıyor.

## 2.3.0

- Yeni sekme sade geliyor. Alttaki dalga kapalı, isteyen açıyor.
- Yeni **Özelleştir** paneli: yeni sekmenin sağ altında ve ⋯ menüsünde. Değiştirdiğin her şey o anda görünüyor.
  - Sekmeler üstte ya da solda; klasik, hap, kutu ya da altı çizili; eni ve kapatma düğmesi sana kalmış.
  - Adres çubuğunun biçimi, yeri, eni, boyu ve düğmeleri; istersen ana sayfa düğmesi ve favoriler çubuğu.
  - Yeni sekmede saat, karşılayan yazı, arka plan resmi, favorilerin biçimi, boyu ve sayısı; ya da bambaşka bir adres.
  - Kendi arama motorun, kendi kısa yolların, her açılışta açılacak sayfalar.
- Uygulama simgesini değiştirebiliyorsun: hazır renkler, bir harf ya da emoji, ya da kendi resmin.
- Skin dosyası artık her şeyi taşıyor: renkler, yazılar, CSS ve tarayıcının biçimi.
- Uzantılar sayfası: uBlock Origin, Bitwarden, Dark Reader, SponsorBlock ve başkaları tek tıkla geliyor, kendiliğinden güncelleniyor. Kutuları çubuktaki düğmelerinden açılıyor.
- Karşılamada reklam engelleyicini ve şifrelerini kimin saklayacağını seçiyorsun.
- Koyu zeminde kaybolan siyah site simgelerine altlık geldi.
- Bounce açık kaynak oldu: GPL-3.0. Kodu ve hazır skinler artık GitHub'da.
- Güncelleme için GitHub anahtarı gerekmiyor. Eskiden bağladığın anahtar kendiliğinden siliniyor.
- Emeği geçen herkesin adı ve lisansı kurulum klasöründe ve Ayarlar'da.

## 2.2.1

- Bağlantılardaki takip ekleri (utm, fbclid, gclid gibi) sayfa açılmadan siliniyor.
- Her siteye "verilerimi satma, paylaşma" isteği gidiyor (Global Privacy Control).
- Reklam engelleme bir siteyi bozarsa o sitedeyken ⋯ menüsünden yalnızca orada kapatıyorsun.
- Gizli sekmede de engelleyici çalışıyor, izleme koruması orada hep en sıkı düzeyde. İlk açtığın sayfa da buna dahil.
- Tarayıcı ayarları > Gizlilik: sıkı izleme koruması ve her açılışta temiz başlama.
- Motorun çökme dökümü ve ağ hata raporu kapandı, tıkladığın bağlantılar arkadan ayrıca bildirilmiyor.
- "Bilgisayarından neler çıkar?" listesi: Bounce'un kendiliğinden yaptığı bağlantılar tek yerde.

## 2.1.0

- Bounce'u ilk kez açanı kısa bir karşılama ekranı alıyor: favoriler, arama motoru, reklam engelleme, renk, müzik klasörü ve varsayılan tarayıcı. İstediğin adımı geçersin.
- Eskiden beri kullanıyorsan: Tarayıcı ayarları > Karşılama ekranı.

## 2.0.0

- Bounce artık sade bir tarayıcı: üstte sekmeler, altında tek adres kutusu, gerisi sayfa. Stüdyo en soldaki logoda, tarayıcıya karışmıyor.
- Adres kutusu hem adres hem arama: bildiği siteyi tamamlıyor, açık sekmeleri, geçmişi, favorileri ve kütüphanendeki şarkıları buluyor. "yt travis type beat" yazınca YouTube'da arıyor.
- Yeni sekme: arama kutusu, favorilerin ve altta son şarkının dalgası.
- Reklam ve izleyici engelleme hazır geliyor, ayarlardan kapanıyor.
- Geri, ileri, geçmiş, indirilenler, gizli sekme, sabit sekme, kapatılanı geri açma, sekme sürükleme, tam ekran ve bilinen bütün kısayollar.
- İndirdiğin şarkı tek tıkla kütüphaneye geçiyor.
- Sitelere giriş yaparken şifreni saklamayı teklif ediyor.
- Chrome, Edge, Brave ve Opera'daki favorilerin geliyor; istersen Bounce varsayılan tarayıcın oluyor.
- Stüdyodaki şarkın siteler arasında gezerken sürüyor, yukarıdan durduruyorsun. Site ses çıkarınca susuyor.
- Kapattığında açık olan sekmeler geri geliyor. Bakmadıkların uyuyor.
- Site görünümleri (skin) artık sekmeye değil siteye bağlı.

## 1.4.0

- Shorts kesimleri artık duyulan kick ve clap'in tam başına oturuyor. Hızlı şarkılarda ölçünün başı yanlış yerden sayılıyordu, o da düzeldi.
- Aynı görüntü tekrar düşmüyor: paketteki bütün yerler birer kez görünmeden hiçbiri ikinci kez gelmiyor.
- Kasma gitti: çıkan videoda kare tekrar etmiyor, önizleme saniyede 7 kare yerine görüntünün kendi hızında akıyor. Film taranırken uygulama da donmuyor.
- "En iyi yer" artık nakaratı buluyor.
- Viral tarifler: karaoke, vurgulu söz, drop'u bekle, müzik kartı, üçlü ekran, ayna, phonk, sinematik.
- Dört yeni söz stili, dört yeni geçiş, ekranı bölme, geri sayım, kanca cümleleri, ses dalgası ve ilerleme çizgisi.
- Şarkıda seçtiğin yeri, daha video üretmeden oracıkta dinliyorsun.
- Kusursuz döngü, saniyede 60 kare kaydetme, en kısa kesim ayarı, davula göre kesme.
- Yeni sayfa: Visualizer. Signalform Bounce'un içinde: 20 görünüm, 12 hazır sahne, hepsi şarkının vuruşunu dinliyor.
- Görünümü seç, rengi ve tepkiyi ayarla, dikey, kare ya da yatay videoyu tek düğmeyle kaydet. Saniyede 60 kareye kadar.
- Kaydettiğin görüntüyü tek tıkla Shorts'ta klip olarak kullan.
- Gelişmiş kipte Signalform'un tam masası: katmanlar, efekt rafı, zaman çizelgesi.

## 1.3.0

- Kelimeler artık harf harf sesten bulunuyor: doğru zamanı bilinen altı şarkıda kelimelerin yarısı 0,04 saniyeden az şaştı.
- Söz çıkarırken şarkı üç ayrı biçimde dinleniyor, iki dinleyiş birleşince yanlış duyulan kelime düzeliyor.
- Emin olunmayan kelimeye tıklayınca öbür duyulanlar çıkıyor, doğrusunu seçiyorsun.
- Zamanları düzelt: yazıya dokunmadan eski sözlerin zamanlarını sese oturtur.
- Bir satırı düzeltince aynı satır şarkının her yerinde düzeliyor; kelime düzeltmek artık zamanları bozmuyor.
- Boşlukla basılan sözler vokale yapışıyor.
- Nakaratta karışan kelime sırası ve sona eklenen "Çeviri ve altyazı" düzeldi.
- Bounce'un bütün verisi tek düğmeyle başka diske taşınıyor: Ayarlar > Paketler ve depolama.

## 1.2.1

- Düzeltildi: şarkı düzenleyicideki "Sözleri çıkar" düğmesi basılınca hiçbir şey yapmıyordu, kalite kutusu da boştu.
- Kesimin kıl payı dışında başlayan söz satırı artık "kesildi" sayılmıyor, tekrarlara da kopyalanıyor.
- Küçük pencerede kesilen düğmeler düzeldi: Beat, Montaj, Shorts, Araçlar, Ayarlar.
- Kaydırma çubukları inceldi, temanın rengini alıyor.

## 1.2.0

- Bounce artık kendini günceller: yeni sürüm arkada iner, tek tıkla kurulur.
- Sorun bildir: son hataları toplar, kopyalayıp gönderirsin. Şarkı adların ve kullanıcı adın girmez.
- Menü kısaldı. Az kullanılanlar "Daha fazla"nın altında; hangisi menüde dursun, Ayarlar'dan seçersin.
- Şarkıya tıklayınca yanında panel açılır: düzenle, short yap, beat hazırla, MP3 çıkar, yükle.
- Üstünde çalıştığın şarkı menüde açık durur, istediğin an geri dönersin.
- Basit ve gelişmiş tek anahtar oldu; Shorts ve Beat birlikte uyar.
- Ayarlar kısaldı, ayrıntılar kapalı duruyor.
