/** Yazılar Türkçe durur; tarayıcı başka bir dildeyse İngilizcesi görünür. */
const told = globalThis.chrome?.i18n?.getUILanguage?.() || navigator.language || 'en';
export const lang = /^tr\b/i.test(told) ? 'tr' : 'en';
/** Saat ve gün, tarayıcının kendi dilindeki gibi yazılır (en-GB 24 saat). */
export const locale = lang === 'tr' ? 'tr' : /^en\b/i.test(told) ? told : 'en';

export const EN = {
  // ui/ ile ortak dosyalardan
  "Bir şeyler ters gitti": "Something went wrong", "az önce": "just now", "Vikipedi": "Wikipedia", "Klasik": "Classic", "Hap": "Pill", "Altı çizili": "Underlined", "Üstüne gelince": "On hover", "Hiç": "Never", "Bu yazı tipi dosyası açılamadı": "This font file couldn’t be opened", "Senin yazı tiplerin": "Your fonts", "TTF, OTF ya da WOFF dosyası": "TTF, OTF or WOFF file", "Dosyadan ekle": "Add from file",
  'Yeni sekme': 'New tab', 'Ara ya da adres yaz': 'Search or type an address', Ara: 'Search', Aç: 'Open', Ad: 'Name', Adres: 'Address', 'ornek.com': 'example.com', Vazgeç: 'Cancel', Kaydet: 'Save', Ekle: 'Add', Kaldır: 'Remove', Düzenle: 'Edit',
  'Klasör boş': 'Empty folder', 'Yeni sekmede aç': 'Open in new tab', 'Öne al': 'Move left', 'Bu bir adrese benzemiyor': 'That doesn’t look like an address', 'Klasörü düzenle': 'Edit folder', 'Favoriyi düzenle': 'Edit favourite', 'Favori ekle': 'Add favourite',
  'Görünüm ilk hâline döndü': 'The look is back to its original', Özelleştir: 'Customise', Stüdyo: 'Studio', 'Stüdyo açılamadı': 'Couldn’t open the studio', 'Favoriler çubuğu': 'Favourites bar', 'Bu bir Bounce skini değil': 'This isn’t a Bounce skin',
  // Panel
  Skin: 'Skin', Renkler: 'Colours', 'Renk {0}': 'Colour {0}', '{0}: kaldır': 'Remove {0}', 'Vurgu rengi': 'Accent', Zemin: 'Background', 'Kendi vurgu rengin': 'Your own accent', 'Kendi zemin rengin': 'Your own background',
  Kömür: 'Coal', Siyah: 'Black', Lacivert: 'Navy', Mürdüm: 'Plum', Kahve: 'Coffee', Orman: 'Forest', Bordo: 'Burgundy', Petrol: 'Petrol', Gri: 'Grey', 'Toz pembe': 'Dusty pink', 'Buz mavisi': 'Ice blue', Krem: 'Cream', Beyaz: 'White',
  Bounce: 'Bounce', 'Gece yolu': 'Night road', Buz: 'Ice', Terminal: 'Terminal', Kor: 'Ember', Kulüp: 'Club', Kaset: 'Cassette', Beton: 'Concrete', Karabasan: 'Nightmare', Dergi: 'Magazine', Şeker: 'Candy', Kâğıt: 'Paper', Pamuk: 'Cotton', Mürekkep: 'Ink',
  'Yazı ve köşeler': 'Type and corners', 'Yazı tipi': 'Font', 'Başlıkların yazısı': 'Heading font', 'Aynı yazı': 'Same font', 'Bilgisayarında kurulu başka bir yazı': 'Another font installed on your computer', 'Yazı tipinin adı': 'Font name', Köşeler: 'Corners', keskin: 'sharp', 'Harf arası': 'Letter spacing', 'Animasyonları kapat': 'Turn animations off',
  Düz: 'Sans', 'Dar ve afiş': 'Narrow and poster', Tırnaklı: 'Serif', 'Daktilo ve piksel': 'Typewriter and pixel', Gelecek: 'Future', 'El yazısı': 'Handwriting', 'Gotik ve bozuk': 'Gothic and broken', Windows: 'Windows',
  'Kendi CSS’in': 'Your own CSS', 'Yeni sekmenin her yerini değiştirir. Renkler: --lime, --ink, --rail, --raised, --hover, --line, --text, --dim. Bir şey bozulursa Ctrl+Shift+F9 görünümü sıfırlar.': 'Changes anything on the new tab page. Colours: --lime, --ink, --rail, --raised, --hover, --line, --text, --dim. If something breaks, Ctrl+Shift+F9 resets the look.',
  'Arama kutusu': 'Search box', 'Kutunun eni': 'Box width', 'Kutunun biçimi': 'Box shape', 'Her şey nerede dursun': 'Where everything sits', Saat: 'Clock', 'Saatin boyu': 'Clock size', 'Karşılayan yazı': 'Greeting', 'Bugün ne yapıyoruz?': 'What are we making today?',
  'Başka arka plan': 'Another picture', 'Arka plan resmi': 'Background picture', Karartma: 'Dimming', 'Yeni sekmede bunun yerine açılsın': 'Open this in new tabs instead', 'Bu paneli geri getirmek için adres kutusuna bounce://newtab/#ozellestir yaz.': 'To get this panel back, type bounce://newtab/#ozellestir in the address bar.',
  Yuvarlak: 'Round', Köşeli: 'Square', Çerçeveli: 'Outline', Zeminsiz: 'Bare', Yukarıda: 'Top', Ortada: 'Middle', Aşağıda: 'Bottom', Yok: 'None', 'Saat ve gün': 'Clock and date',
  Kutucuklar: 'Tiles', 'Yeni sekmede kutucuklar': 'Tiles on the new tab', 'Ne görünsün': 'What to show', Favorilerim: 'My favourites', 'Sık gittiklerim': 'Most visited', 'Kutucuğun biçimi': 'Tile shape', Boyu: 'Size', 'Yan yana': 'Per row', 'En çok': 'At most', 'Adları görünsün': 'Show names', 'Adresin altında favoriler çubuğu': 'Favourites bar under the address',
  Kutu: 'Box', Daire: 'Circle', Kart: 'Card', Gizli: 'Hidden', 'Yeni sekmede': 'On new tabs', Hep: 'Always',
  Sekmeler: 'Tabs', Yeri: 'Position', Üstte: 'Top', 'Tek satır': 'One row', Yanda: 'Side', Solda: 'Left', Akıllı: 'Smart', 'Sekmeler başlık çubuğunda, adres altında.': 'Tabs in the title bar, address below.', 'Sekmeler ve adres aynı satırda, sayfaya daha çok yer kalır.': 'Tabs and address share a row, which leaves more room for the page.', 'Sekmeler pencerenin yanında alt alta.': 'Tabs stacked along the side of the window.', 'Sekme azken tek satır, çoğalınca iki satır.': 'One row with few tabs, two rows with many.',
  'Sağ yanda dursun': 'On the right side', 'Çubuklar gizlensin, kenara gidince çıksın': 'Hide the bars until I reach the edge',
  'Adres çubuğu': 'Address bar', 'Kutunun yeri': 'Box position', 'Adresin tamamı yazsın': 'Show the full address', 'Geri ve ileri': 'Back and forward', Yenile: 'Reload', 'Ana sayfa': 'Home', 'Uzantı düğmeleri': 'Extension buttons', 'Ana sayfa adresi': 'Home page address', 'Boşsa yeni sekme': 'New tab if empty',
  Arama: 'Search', 'Arama motorunu değiştir': 'Change search engine', 'Kısa yollar: “yt travis type beat” gibi': 'Shortcuts, like “yt travis type beat”', 'Ad ve adres yaz. Aranan sözün yerine %s koyabilirsin.': 'Type a name and an address. Put %s where the search words go.', 'ornek.com/ara?q=%s': 'example.com/search?q=%s', 'Arama adresi': 'Search address',
  'Sakla ve paylaş': 'Save and share', 'Skin dosyası renkleri, yazıları, CSS’i ve buradaki bütün ayarları taşır. Arkadaşın dosyayı açınca Bounce’u seninki gibi olur.': 'A skin file carries the colours, fonts, CSS and every setting here. When a friend opens it, their Bounce looks like yours.',
  'Temana ad ver': 'Name your theme', '{0} kaydedildi': '{0} saved', Skinim: 'My skin', 'Dosya olarak kaydet': 'Save as a file', 'Skin dosyası indirilenlerde': 'The skin file is in your downloads', 'Skin dosyası aç': 'Open a skin file', 'Skin giyildi': 'Skin applied', 'Her şeyi ilk hâline döndür': 'Reset everything', 'Bounce ilk hâline döndü': 'Bounce is back to its original', 'Paneli kapat': 'Close panel',
  // Kurulum
  'Bounce’a hoş geldin': 'Welcome to Bounce', 'Bir dakikada sana göre olsun. Hepsini sonra ayarlardan değiştirebilirsin.': 'Make it yours in a minute. You can change all of it later in settings.', 'Reklam engelleyici uBlock Origin hazır geldi, bir şey yapman gerekmiyor.': 'The uBlock Origin ad blocker is already on. There’s nothing to set up.',
  'Eski tarayıcın gelsin': 'Bring your old browser along', 'Favorilerini ve geçmişini alır. Şifrelerine bakmaz, hiçbir şey bu bilgisayardan çıkmaz.': 'Takes your favourites and history. It never looks at your passwords, and nothing leaves this computer.', 'Tarayıcılara bakılıyor…': 'Looking for browsers…', 'Bu bilgisayarda başka tarayıcı bulamadım.': 'No other browser found on this computer.', Al: 'Bring', 'Alınıyor…': 'Bringing…', Geldi: 'Done', 'Alınamadı. O tarayıcıyı kapatıp yeniden dene.': 'That didn’t work. Close that browser and try again.',
  'Nerede arayalım?': 'Where should we search?', 'Adres kutusuna yazdıkların burada aranır.': 'Whatever you type in the address bar is searched here.', 'Arama motoru': 'Search engine', 'Sekmeler nerede dursun?': 'Where should tabs go?', 'Pencereye bak, seçtiğin anda değişir.': 'Watch the window. It changes as you pick.',
  'Rengini seç': 'Pick your colour', 'Pencere de yeni sekme de bunu giyer. Daha fazlası Özelleştir’de.': 'The window and the new tab both wear it. There’s more in Customise.', Görünüm: 'Look',
  'Varsayılan tarayıcın olsun mu?': 'Make it your default browser?', 'Başka programlarda tıkladığın bağlantılar Bounce’ta açılır. Son onayı bilgisayarın kendi ayarlarında ister.': 'Links you click in other apps open in Bounce. Your computer asks for the final yes in its own settings.', 'Varsayılan yap': 'Make default', 'Bounce zaten varsayılan tarayıcın.': 'Bounce is already your default browser.',
  Geri: 'Back', 'Kurmadan geç': 'Skip setup', Başlayalım: 'Let’s start', Devam: 'Next', 'Bounce’u aç': 'Open Bounce',
};
export const t = (text, ...args) => ((lang === 'en' && EN[text]) || text).replace(/\{(\d)\}/g, (_, i) => args[i]);

/** ui/js/words.js ile aynı adlar: ortak dosyalar (dom.js, look.js…) bunları kullanır. */
export const tx = (text, ...values) => (typeof text === 'string' ? t(text) : t(text.reduce((all, part, i) => `${all}{${i - 1}}${part}`), ...values));
export const heard = (text) => t(text);

/** Yazıları kendi içinde Türkçe kuran ortak parçaların (yazı tipi seçimi gibi) görünen yerlerini çevirir. */
export function turn(node) {
  if (lang === 'en') for (const group of node.querySelectorAll('optgroup')) group.label = t(group.label);
  return node;
}
