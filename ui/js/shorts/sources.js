import { tx } from '../words.js';
/** Hazır paketlerin listesi. Görüntüler burada değil; kullanıcı seçince kaynağından iner. */

/**
 * Telifi bitmiş ya da serbest lisanslı filmler (Wikimedia Commons).
 * `files`: ilk bulunan kullanılır; `all` ise hepsi. `calm`: durgun görüntü de işe yarar.
 */
export const FILMS = [
  { id: 'souls', name: tx('Ruhların Karnavalı'), mood: '1962, siyah beyaz korku', files: ['Carnival of Souls (1962) by Herk Harvey.webm'] },
  { id: 'dead', name: tx('Yaşayan Ölüler'), mood: '1968, zombi', files: ['Night of the Living Dead (1968).webm'] },
  { id: 'nosferatu', name: 'Nosferatu', mood: '1922, gotik', files: ['Nosferatu (1922).webm', 'Nosferatu (1922) 1995 restoration.webm', 'Nosferatu (1922, English titles 1947).webm'] },
  { id: 'caligari', name: 'Dr. Caligari', mood: tx('1920, çarpık'), files: ['The Cabinet of Dr. Caligari (1920).webm', 'The Cabinet of Dr. Caligari.webm', 'Das Cabinet des Dr. Caligari.webm'] },
  { id: 'vertov', name: tx('Kameralı Adam'), mood: tx('1929, şehir ve tren'), files: ['Man with a Movie Camera (1929) by Dziga Vertov.webm', 'Man With A Movie Camera (Dziga Vertov, 1929).webm'] },
  { id: 'charge', name: 'Charge', mood: 'Blender, aksiyon', files: ['Charge - Blender Open Movie-full movie.webm'] },
  { id: 'steel', name: 'Tears of Steel', mood: 'Blender, robotlar', files: ['Tears of Steel 1080p.webm', 'Tears of Steel in 4k - Official Blender Foundation release.webm'] },
  { id: 'singularity', name: 'Singularity', mood: 'Blender filmi', files: ['SINGULARITY - Blender Open Movie-full movie.webm'] },
  { id: 'sintel', name: 'Sintel', mood: 'Blender, fantastik', files: ['Sintel movie 4K.webm'] },
  { id: 'spring', name: 'Spring', mood: 'Blender, masal', files: ['Spring - Blender Open Movie.webm'] },
  { id: 'hero', name: 'Hero', mood: tx('Blender, çizim'), files: ['HERO - Blender Open Movie-full movie.webm'] },
  { id: 'elephants', name: 'Elephants Dream', mood: 'Blender, makineler', files: ['Elephants Dream (2006) 1080p24.webm', 'Elephants Dream (2006).webm'] },
  { id: 'wingit', name: 'Wing It', mood: tx('Blender, çizgi film'), files: ['WING IT! - Blender Open Movie-full movie.webm'] },
  { id: 'coffee', name: 'Coffee Run', mood: tx('Blender, koşu'), files: ['Coffee Run - Blender Open Movie-full movie.webm'] },
  { id: 'gunes', name: tx('Güneş'), mood: 'NASA, patlamalar', all: true, calm: true, files: [
    'Sun Emits X1 5 Flare on May 10, 2022 (SVS14160 - 20220510 FlareX15 131A 4k ProRes).webm', 'Sun Emits X1 5 Flare on May 10, 2022 (SVS14160 - 20220510 FlareX15 304A 4k ProRes).webm',
    'Largest Flare yet from Solar Cycle 25 (SVS14592 - 20240514 AR13664X87 171A 4k).webm', 'Largest Flare yet from Solar Cycle 25 (SVS14592 - 20240514 AR13664X87 304A 4k).webm',
    'Sun Produces Sparkling Flare on May 19, 2022 (SVS14163 - 20220519 AR13017M56 131 4k).webm', 'Strong Solar Flare Erupts from Sun on April 30, 2022 (SVS14152).webm',
  ] },
  { id: 'derin', name: tx('Derin Deniz'), mood: tx('Denizanaları'), all: true, calm: true, files: [
    'Jellyfish- 2016 Deepwater Exploration of the Marianas.webm', 'Jellyfish Species- Hidden Ocean 2016- Chukchi Borderlands.webm', 'VIDEO Warty comb jelly Aquarium of the Pacific (July 2023).webm',
    "VIDEO Lion's mane jelly Aquarium of the Pacific July 2023.webm", 'Okeanos Explorer PR and USVI Dive 8- Psychedelic Medusa-NOAA-1280x720.webm',
  ] },
  { id: 'shibuya', name: 'Shibuya', mood: tx('Tokyo, kalabalık'), all: true, calm: true, files: [
    'Shibuya Crossing, Tokyo, Japan (video).webm', 'Shibuya crossing time-lapse 2019-01-05.webm', 'Tokyo Shibuya Crossing Scramble & Shibuya 109 Roads View - 4K Japan Travel.webm',
  ] },
];

/** Stok video sitesinde aranacak temalar: [kimlik, ad, hava, aramalar, durgun mu]. */
export const THEMES = [
  ['soyut', 'Soyut', tx('Avangart'), ['black and white silhouette', 'surreal portrait', 'avant garde fashion', 'shadow dance']],
  ['kamera', tx('El Kamerası'), 'Samimi', ['friends flash night', 'girls laughing night', 'friends having fun city', 'vintage camcorder']],
  ['dus', tx('Gündüz Düşü'), tx('Hülyalı'), ['sunlight through leaves', 'dreamy woman field', 'soft light curtain', 'sun flare water'], true],
  ['yeralti', tx('Yeraltı'), tx('Kirli'), ['dark alley man', 'punk concert', 'rapper dark', 'smoke dark portrait']],
  ['kalabalik', tx('Kalabalıkta'), tx('Parti'), ['party crowd', 'festival crowd', 'friends dancing party', 'confetti party']],
  ['gecehayati', tx('Gece Hayatı'), tx('Işıltılı'), ['nightclub', 'woman neon light', 'bar night', 'city nightlife']],
  ['sentetik', 'Sentetik', tx('Hipnotik'), ['neon abstract', 'kaleidoscope', 'liquid colors', 'psychedelic']],
  ['kirlikaset', tx('Kirli Kaset'), tx('Grenli'), ['green light portrait', 'strobe light face', 'dark room woman', 'red light portrait']],
  ['sinema', tx('Sinema'), tx('Hüzünlü'), ['cinematic portrait', 'lonely man night', 'woman car window rain', 'couple silhouette']],
  ['parazit', tx('Parazit'), 'Bozuk', ['tv static', 'glitch effect', 'light trails dark', 'sparks dark']],
  ['liminal', 'Liminal', tx('Tuhaf boşluk'), ['empty corridor', 'empty subway', 'parking garage empty', 'escalator empty'], true],
  ['cayir', tx('Çayır'), tx('Rüya gibi'), ['woman dress field', 'running through meadow', 'wildflowers wind', 'grass sunset'], true],
  ['anilar', tx('Dijital Anılar'), tx('Geri sar'), ['friends beach sunset', 'couple hugging', 'road trip friends', 'birthday party']],
  ['siber', tx('Siber Uzay'), tx('Retro gelecek'), ['hacker computer screens', 'retro computer', 'virtual reality neon', 'server room']],
  ['simli', 'Simli', tx('Pırıltılı'), ['glitter', 'disco ball', 'sequin dress', 'sparkle bokeh']],
  ['sdkart', tx('SD Kart'), tx('Flaşlı'), ['selfie friends night', 'streetwear', 'couple flash photo', 'hip hop dance']],
  ['kaset', tx('Geri Sarma'), tx('Eski usul'), ['retro car street', 'basketball street', 'roller skating', 'boombox']],
  ['dunya', tx('Dijital Dünya'), tx('Fütüristik'), ['eye macro', 'earth from space', 'hologram', 'particles technology']],
  ['kaykay', tx('Kaykay'), 'Sokak', ['skateboarding', 'skate park', 'bmx', 'skateboard night']],
  ['araba', tx('Araba'), 'Turbo', ['sports car night', 'car interior night', 'car wheels', 'luxury car driving']],
  ['gotik', tx('Gotik'), tx('Karanlık'), ['candles dark', 'gothic church', 'raven', 'cemetery fog'], true],
  ['cicek', tx('Çiçek'), tx('Açan'), ['flower blooming', 'daisies wind', 'roses dark', 'tulips field'], true],
  ['drift', 'Drift', tx('Lastik dumanı'), ['car drift smoke', 'burnout tires', 'race track car', 'motorsport']],
  ['moda', tx('Moda'), tx('Podyum'), ['fashion show runway', 'fashion model studio', 'high fashion portrait', 'photoshoot model']],
  ['hiper', tx('Süper Araba'), tx('Egzotik'), ['lamborghini', 'ferrari', 'supercar', 'porsche']],
  ['gece', tx('Gece'), 'Neon', ['night city aesthetic', 'neon signs', 'night street walking', 'city lights rain']],
  ['surus', tx('Sürüş'), tx('Gece yolu'), ['driving at night', 'highway night', 'tunnel driving', 'road pov']],
  ['kulup', tx('DJ ve Kulüp'), tx('Yoğun'), ['dj mixing', 'laser lights club', 'concert lights', 'rave']],
  ['isik', tx('Işık'), tx('Parlak'), ['light leaks', 'bokeh lights', 'abstract light', 'prism light'], true],
  ['newyork', 'New York', tx('Elektrikli'), ['new york city night', 'times square', 'brooklyn bridge', 'nyc subway']],
  ['kar', tx('Kar'), 'Sessiz', ['snow falling', 'snow forest', 'snowstorm', 'winter street night'], true],
  ['gok', tx('Gökyüzü'), tx('Ferah'), ['clouds timelapse', 'sunset sky', 'lightning storm', 'sky birds'], true],
  ['luks', tx('Lüks'), tx('Gösterişli'), ['luxury watch', 'yacht', 'champagne', 'money counting']],
  ['studyo', tx('Stüdyo'), 'Analog', ['recording studio', 'synthesizer', 'vinyl record', 'singer microphone']],
  ['ucus', tx('Uçuş'), tx('Ağırlıksız'), ['airplane window', 'airplane takeoff', 'flying over clouds', 'paragliding'], true],
  ['uzay', tx('Uzay'), tx('Kozmik'), ['galaxy', 'astronaut', 'stars timelapse', 'moon'], true],
  ['mahalle', tx('Mahalle'), tx('Nostaljik'), ['suburb street sunset', 'kids playing street', 'old neighborhood', 'bicycle street']],
  ['tokyo', 'Tokyo', 'Neon', ['tokyo night', 'japan street', 'tokyo train', 'shinjuku']],
  ['orman', tx('Orman'), tx('Toprak'), ['forest fog', 'forest sunlight', 'waterfall forest', 'deer forest'], true],
  ['tarla', tx('Tarla'), tx('Altın'), ['wheat field', 'golden hour field', 'sunflower field', 'horse running field'], true],
  ['okyanus', tx('Okyanus'), tx('Uçsuz'), ['ocean waves', 'underwater', 'surfing', 'jellyfish'], true],
  ['tropik', tx('Tropik'), tx('Yeşil'), ['palm trees', 'tropical beach', 'jungle', 'tropical rain'], true],
].map(([id, name, mood, words, calm = false]) => ({ id, name, mood, words, calm }));
