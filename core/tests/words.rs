//! Söz motorunun gerçekte yaptığı hatalar taklit edilir, düzeltmeler ölçülür.

use bounce_core::words::{
    agree, distance, invented, join, lay, pieces, place, plain, rows, scrub, settle, sung, vote,
    Token, Word,
};
use bounce_core::Audio;

fn said(text: &str, start: f64, each: f64, sure: f32) -> Vec<Word> {
    text.split_whitespace()
        .enumerate()
        .map(|(i, word)| Word {
            text: word.into(),
            start: start + i as f64 * each,
            end: start + (i as f64 + 0.9) * each,
            sure,
            maybe: Vec::new(),
        })
        .collect()
}
fn texts(rows: &[Vec<Word>]) -> Vec<String> {
    rows.iter()
        .map(|row| {
            row.iter()
                .map(|word| word.text.as_str())
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect()
}

const HOOK: &str = "Yolu gözlemekten yandı bu lamba\nNapıcağımı anlatmıyorum yandı bu lamba";

#[test]
fn yapistirilan_soz_birebir_kalir_zaman_sarkidan_gelir() {
    // Motorun duyduğu: yakın ama yanlış.
    let mut heard = said("yolu gözle mekten kandı bu amba", 10.0, 0.3, 0.6);
    heard.extend(said(
        "ne yapacağımı anlatmıyorum yandın mu lamba",
        12.5,
        0.3,
        0.6,
    ));
    let (rows, fit) = place(&heard, HOOK, |_, _| 0.0);
    assert_eq!(texts(&rows), HOOK.lines().collect::<Vec<_>>());
    assert!(fit > 0.7, "{fit}");
    assert!((rows[0][0].start - 10.0).abs() < 1e-6);
    // "gözle mekten" iki parçaydı: tek kelime ikisini de kaplar.
    assert!((rows[0][1].start - 10.3).abs() < 1e-6 && (rows[0][1].end - 10.87).abs() < 0.01);
    assert!((rows[1][0].start - 12.5).abs() < 1e-6);
    assert!((rows[1][4].start - 14.0).abs() < 1e-6);
}

#[test]
fn bir_kez_yazilan_nakarat_her_gelisinde_kullanilir() {
    let song = "Geceler uzun yollar karanlık\nBir ben kaldım bir de duman\nYolu gözlemekten yandı bu lamba\nNapıcağımı anlatmıyorum yandı bu lamba\nŞehir sustu ben susmadım\nAdını duvara yazdım";
    let mut heard = said("geceler uzun yollar karanlık", 5.0, 0.4, 0.9);
    heard.extend(said("bir ben kaldım birde duman", 7.0, 0.4, 0.8));
    let hook = |at: f64| {
        let mut words = said("yolu gözlemekten yandı bu lamba", at, 0.4, 0.7);
        words.extend(said(
            "napacağımı anlatmıyorum yandı bu lamba",
            at + 2.4,
            0.4,
            0.7,
        ));
        words
    };
    heard.extend(hook(10.0));
    heard.extend(said("şehir sustu ben susmadım", 20.0, 0.4, 0.8));
    heard.extend(said("adını duvara yazdım", 22.0, 0.4, 0.8));
    heard.extend(hook(25.0));
    let (rows, _) = place(&heard, song, |_, _| 0.0);
    let lines: Vec<&str> = song.lines().collect();
    let want = [0, 1, 2, 3, 4, 5, 2, 3].map(|i| lines[i]);
    assert_eq!(texts(&rows), want);
    assert!((rows[6][0].start - 25.0).abs() < 1e-6);
    // Zaman hiç geri gitmez.
    let starts: Vec<f64> = rows.iter().flatten().map(|word| word.start).collect();
    assert!(
        starts.windows(2).all(|pair| pair[1] >= pair[0]),
        "{starts:?}"
    );
}

#[test]
fn duyulmayan_kelimeler_araya_yerlesir_soylenmeyen_satir_atlanir() {
    let mut heard = said("yolu yandı", 10.0, 1.2, 0.8);
    heard.extend(said("lamba", 12.4, 0.4, 0.8));
    let (rows, _) = place(&heard, "Yolu gözlemekten yandı bu lamba", |_, _| 0.0);
    assert_eq!(texts(&rows), ["Yolu gözlemekten yandı bu lamba"]);
    let row = &rows[0];
    assert!(row[1].start >= row[0].end - 1e-9 && row[1].end <= row[2].start + 1e-9);

    let mut heard = said("geceler uzun yollar karanlık", 5.0, 0.3, 0.9);
    heard.extend(said("adını duvara yazdım", 6.2, 0.3, 0.9));
    let (rows, _) = place(&heard, "[Verse]\nGeceler uzun yollar karanlık\nBunu hiç kimse söylemedi burada\nAdını duvara yazdım", |_, _| 0.0);
    assert_eq!(
        texts(&rows),
        ["Geceler uzun yollar karanlık", "Adını duvara yazdım"]
    );
}

#[test]
fn alakasiz_soz_anlasilir() {
    let heard = said("geceler uzun yollar karanlık şehir uyumuyor", 5.0, 0.4, 0.9);
    let (_, fit) = place(
        &heard,
        "hello darkness my old friend\nwe meet again tonight",
        |_, _| 0.0,
    );
    assert!(fit < 0.35, "{fit}");
}

#[test]
fn nakaratlar_birbirini_duzeltir() {
    let mut all = vec![
        said("yolu gözlemekten yandı bu lamba", 10.0, 0.4, 0.9),
        said("yolu gözlemekten yandı bu lamba", 30.0, 0.4, 0.9),
        said("yolu gözlemekten kandı mu amba", 50.0, 0.4, 0.9),
        said("geceler uzun yollar hep karanlık", 60.0, 0.4, 0.3),
    ];
    all[2][2].sure = 0.4;
    all[2][3].sure = 0.3;
    all[2][4].sure = 0.35;
    agree(&mut all);
    assert_eq!(texts(&all)[2], "yolu gözlemekten yandı bu lamba");
    assert_eq!(texts(&all)[3], "geceler uzun yollar hep karanlık");
    assert!((all[2][4].start - 51.6).abs() < 1e-9);
    // Emin olunan fark bilerek yapılmıştır.
    let mut all = vec![
        said("bu gece benim için bitti", 10.0, 0.4, 0.9),
        said("bu gece senin için bitti", 20.0, 0.4, 0.9),
    ];
    agree(&mut all);
    assert_eq!(texts(&all)[1], "bu gece senin için bitti");
}

#[test]
fn heceler_kelime_olur_isaretler_duser() {
    let token = |text: &str, start: f64, sure: f32| Token {
        text: text.into(),
        start,
        end: start + 0.2,
        sure,
    };
    let words = join(
        &[
            token("[_BEG_]", 0.0, 1.0),
            token(" Nap", 1.0, 0.8),
            token("ıcağ", 1.2, 0.6),
            token("ımı", 1.4, 0.7),
            token(",", 1.6, 0.1),
            token(" bil", 2.0, 0.9),
            token("miyorum", 2.2, 0.9),
            token(" [Müzik]", 3.0, 0.5),
            token(" (alkış", 4.0, 0.5),
            token(" sesleri)", 4.2, 0.5),
        ],
        100.0,
    );
    assert_eq!(words.len(), 2);
    assert_eq!(words[0].text, "Napıcağımı,");
    assert!((words[0].start - 101.0).abs() < 1e-9 && (words[0].end - 101.6).abs() < 1e-9);
    assert!((words[0].sure - 0.7).abs() < 1e-3);
}

#[test]
fn takilma_ve_uydurma_atilir_gercek_tekrar_kalir() {
    let stuck = said(&"hey ".repeat(20), 5.0, 0.02, 0.8);
    assert_eq!(rows(stuck).concat().len(), 1);
    let real = said(&"hey ".repeat(8), 5.0, 0.4, 0.8);
    assert_eq!(rows(real).concat().len(), 8);
    assert!(rows(said("Altyazı M.K.", 0.0, 0.5, 0.9)).is_empty());
    assert!(rows(said("İzlediğiniz için teşekkür ederim.", 0.0, 0.5, 0.9)).is_empty());
}

/// Cümle cümle bağıran, aralarda susan yapay vokal.
fn vocal(spans: &[(f64, f64)], seconds: f64) -> Audio {
    let rate = 16_000;
    let samples = (0..(seconds * f64::from(rate)) as usize)
        .map(|i| {
            let t = i as f64 / f64::from(rate);
            let on = spans.iter().any(|&(from, to)| t >= from && t < to);
            let voice = (t * 220.0 * std::f64::consts::TAU).sin() as f32;
            voice * if on { 0.4 } else { 0.0005 }
        })
        .collect();
    Audio {
        rate,
        channels: 1,
        samples,
    }
}

#[test]
fn parcalar_30_saniyeyi_asmaz_ve_nefeste_bolunur() {
    // 90 saniye boyunca 3 saniye söyle, 0,5 sus; 24. saniyede uzun nefes.
    let mut spans = Vec::new();
    let mut t = 1.0;
    while t < 90.0 {
        spans.push((t, t + 3.0));
        t += if (22.0..24.0).contains(&t) { 4.6 } else { 3.5 };
    }
    let found = pieces(&vocal(&spans, 95.0));
    assert!(found.len() >= 4);
    for piece in &found {
        assert!(piece.end - piece.start <= 27.6, "{piece:?}");
    }
    for &(from, to) in &spans {
        let inside = found
            .iter()
            .any(|piece| piece.start <= from + 0.02 && piece.end >= to - 0.02);
        assert!(inside, "{from}-{to} bölünmüş: {found:?}");
    }
    // Hiç susmayan vokal de bölünür, arada boşluk kalmaz.
    let found = pieces(&vocal(&[(0.5, 70.0)], 71.0));
    assert!(found.iter().all(|piece| piece.end - piece.start <= 27.6));
    assert!(found
        .windows(2)
        .all(|pair| (pair[0].end - pair[1].start).abs() < 0.02));
    assert!(pieces(&vocal(&[], 10.0)).is_empty());
}

#[test]
fn kelime_basi_vokale_oturur_sessizdeki_atilir() {
    let audio = vocal(&[(1.0, 1.4), (2.0, 2.9)], 8.0);
    let mut words = vec![
        Word {
            text: "bir".into(),
            start: 1.09,
            end: 1.3,
            sure: 0.9,
            maybe: Vec::new(),
        },
        Word {
            text: "iki".into(),
            start: 1.93,
            end: 2.3,
            sure: 0.9,
            maybe: Vec::new(),
        },
        Word {
            text: "hayalet".into(),
            start: 5.0,
            end: 5.4,
            sure: 0.9,
            maybe: Vec::new(),
        },
    ];
    settle(&mut words, &audio);
    assert_eq!(words.len(), 2);
    assert!((words[0].start - 1.0).abs() < 0.03, "{words:?}");
    assert!((words[1].start - 2.0).abs() < 0.03, "{words:?}");
    assert!(
        (words[0].end - 1.4).abs() < 0.12 && (words[1].end - 2.9).abs() < 0.12,
        "{words:?}"
    );
}

#[test]
fn turkce_benzerlik() {
    assert_eq!(plain("NAPICAĞIMI!"), plain("napıcağımı"));
    assert_eq!(plain("İstanbul"), "istanbul");
    assert!(distance("lamba", "amba") < 0.25);
    assert!(distance("napicagimi", "neyapacagimi") < 0.45);
    assert!(distance("lamba", "duvar") > 0.6);
}

#[test]
fn bozuk_zamanlar_cokertmez() {
    let audio = vocal(&[(1.0, 1.4), (2.0, 2.9)], 4.0);
    let word = |start: f64, end: f64| Word {
        text: "a".into(),
        start,
        end,
        sure: 0.5,
        maybe: Vec::new(),
    };
    let mut words = vec![
        word(2.1, 1.2),
        word(1.05, 1.0),
        word(2.1, 2.1),
        word(3.99, 9.0),
        word(50.0, 40.0),
    ];
    settle(&mut words, &audio);
    assert!(
        words.windows(2).all(|pair| pair[0].start <= pair[1].start),
        "{words:?}"
    );
    assert!(words.iter().all(|word| word.end > word.start), "{words:?}");
    settle(&mut Vec::new(), &audio);
    settle(&mut vec![word(0.0, 1.0)], &vocal(&[], 0.0));
}

#[test]
fn aradaki_satirlar_yalnizca_vokal_varsa_dolar() {
    let song =
        "Yolu gözlemekten yandı bu lamba\nŞehir sustu ben susmadım\nDön bana ya da unut beni";
    let mut heard = said("yolu gözlemekten yandı bu lamba", 1.0, 0.4, 0.9);
    heard.extend(said("dön bana ya da unut beni", 6.0, 0.4, 0.9));
    let silent = vocal(&[(1.0, 3.0), (6.0, 8.4)], 9.0);
    let (rows, _) = place(&heard, song, sung(&silent));
    assert_eq!(texts(&rows).len(), 2, "{rows:?}");
    let missed = vocal(&[(1.0, 3.0), (3.4, 5.8), (6.0, 8.4)], 9.0);
    let (rows, _) = place(&heard, song, sung(&missed));
    assert_eq!(texts(&rows)[1], "Şehir sustu ben susmadım");
}

#[test]
fn satirlar_nefese_gore_bolunur() {
    let mut words = said("geceler uzun yollar karanlık", 1.0, 0.3, 0.9);
    words.extend(said("bir ben kaldım bir de duman", 2.55, 0.3, 0.9));
    words.extend(said("yolu gözlemekten yandı bu lamba", 4.75, 0.3, 0.9));
    let lines = texts(&rows(words));
    assert_eq!(
        lines,
        [
            "geceler uzun yollar karanlık",
            "bir ben kaldım bir de duman",
            "yolu gözlemekten yandı bu lamba"
        ]
    );
    let long = rows(said(
        &"a b c d e f g h i j k l m n o p".to_uppercase(),
        1.0,
        0.3,
        0.9,
    ));
    assert!(
        long.iter().all(|row| row.len() <= 9 && row.len() >= 3),
        "{long:?}"
    );
}

#[test]
fn altyazi_imzasi_taninir() {
    assert!(invented(&said("Altyazı M.K.", 0.0, 0.5, 0.8)));
    assert!(invented(&said("Altyazı M.K. Altyazı M.K.", 0.0, 0.5, 0.8)));
    assert!(invented(&said(
        "İzlediğiniz için teşekkür ederim.",
        0.0,
        0.5,
        0.8
    )));
    assert!(!invented(&said(
        "Yolu gözlemekten yandı bu lamba",
        0.0,
        0.5,
        0.8
    )));
    assert!(!invented(&[]));
}

/// Motor hiçbir şey duymasa da yapıştırılan söz vokalin olduğu yere, sırayla dağılır.
#[test]
fn duyulmayan_sarkida_soz_vokale_dagilir() {
    let rate = 16_000;
    let samples = (0..rate * 14)
        .map(|i| {
            let t = i as f32 / rate as f32;
            let loud = (2.0..6.0).contains(&t) || (8.0..12.0).contains(&t);
            if loud {
                (t * 1400.0).sin() * 0.4
            } else {
                0.0
            }
        })
        .collect();
    let vocal = Audio {
        rate: rate as u32,
        channels: 1,
        samples,
    };
    let rows = lay(HOOK, &vocal);
    assert_eq!(texts(&rows), HOOK.lines().collect::<Vec<_>>());
    let words: Vec<&Word> = rows.iter().flatten().collect();
    assert!((words[0].start - 2.0).abs() < 0.3, "{:?}", words[0]);
    assert!((7.5..9.6).contains(&rows[1][0].start), "{:?}", rows[1][0]);
    assert!(words.windows(2).all(|pair| pair[0].start < pair[1].start));
    assert!(words.iter().all(|w| w.end <= 12.4 && w.end > w.start));
    assert!(lay("", &vocal).is_empty());
}

/// Ağır bir türkü: kelimeler arası bir saniyeyi bulur, noktalama yok, dizeler büyük harfle başlar.
#[test]
fn agir_sarkida_satirlari_buyuk_harf_gosterir() {
    let mut words = Vec::new();
    for (line, at) in [
        ("Üsküdar'a giderken aldı da bir yağmur", 15.0),
        ("Üsküdar'a giderken aldı da bir yağmur", 22.4),
        ("Katibimin setresi uzun eteği çamur", 29.5),
        ("Katibimin setresi uzun eteği çamur", 36.4),
    ] {
        let mut row = said(line, at, 1.1, 0.9);
        for word in &mut row {
            word.end = word.start + 0.25;
        }
        words.extend(row);
    }
    let lines = texts(&rows(words));
    assert_eq!(lines.len(), 4, "{lines:?}");
    assert_eq!(lines[1], "Üsküdar'a giderken aldı da bir yağmur");
    assert_eq!(lines[2], "Katibimin setresi uzun eteği çamur");
}

/// "0.5 yandı 0.9, …" biçiminde: başlangıç, kelime, eminlik.
fn take(text: &str) -> Vec<Word> {
    let parts: Vec<&str> = text.split_whitespace().collect();
    parts
        .chunks(3)
        .map(|part| {
            let start: f64 = part[0].parse().unwrap();
            Word {
                text: part[1].into(),
                start,
                end: start + 0.3,
                sure: part[2].parse().unwrap(),
                maybe: Vec::new(),
            }
        })
        .collect()
}

fn joined(words: &[Word]) -> String {
    let texts: Vec<&str> = words.iter().map(|word| word.text.as_str()).collect();
    texts.join(" ")
}

#[test]
fn two_listens_outvote_a_wrong_first_one() {
    let words = vote(vec![
        take("1.0 yolumu 0.7 1.5 görmüyorum 1.0 2.5 gemiler 0.5 3.0 görmüyorum 0.95 4.0 hepsi 1.0"),
        take("1.0 ölümü 0.6 1.5 görmüyorum 0.9 2.5 balalar 0.5 3.0 görüyorum 0.9 4.0 hepsi 1.0"),
        take("1.0 yılımı 0.6 1.5 görmüyorum 0.9 2.5 gebiler 0.5 3.0 görüyorum 0.8 4.0 hepsi 1.0"),
    ]);
    // İkisinin birleştiği kelime değişir, herkesin ayrı duyduğu işaretlenip seçenekleri saklanır.
    assert_eq!(joined(&words), "yolumu görmüyorum gemiler görüyorum hepsi");
    assert!(
        words[3].sure < 0.5 && words[3].maybe == ["görmüyorum"],
        "{words:?}"
    );
    assert!(
        words[0].sure < 0.5 && words[0].maybe == ["ölümü", "yılımı"],
        "{words:?}"
    );
    assert!(words[4].sure > 0.9 && words[4].maybe.is_empty());
}

#[test]
fn a_firm_first_listen_is_only_questioned() {
    let words = vote(vec![
        take("1.0 Camlar 1.0 1.5 kırılır, 0.99 2.5 biletler 0.94 3.0 atılır, 0.99"),
        take("1.0 Tatlar 0.9 1.5 kırıldı 0.9 2.5 biletler 0.9 3.0 atıldı 0.9"),
        take("1.0 Tatlar 0.9 1.5 kırıldı 0.9 2.5 biletler 0.9 3.0 atıldı 0.9"),
    ]);
    assert_eq!(joined(&words), "Camlar kırılır, biletler atılır,");
    assert!(
        words[0].sure < 0.5 && words[0].maybe == ["Tatlar"],
        "{words:?}"
    );
    assert!(words[2].sure > 0.9);
}

#[test]
fn missed_words_come_back_and_made_up_ones_leave() {
    let words = vote(vec![
        take("1.0 yandı 0.9 2.0 lamba 0.9 3.0 falan 0.3"),
        take("1.0 yandı 0.9 1.5 bu 0.9 2.0 lamba 0.9"),
        take("1.0 yandı 0.9 1.5 bu 0.8 2.0 lamba 0.9"),
    ]);
    assert_eq!(joined(&words), "yandı bu lamba");
}

#[test]
fn a_silent_first_listen_is_replaced() {
    assert_eq!(
        joined(&vote(vec![Vec::new(), take("1.0 lamba 0.9")])),
        "lamba"
    );
    assert_eq!(joined(&vote(vec![take("1.0 lamba 0.9")])), "lamba");
    assert!(vote(Vec::new()).is_empty());
}

#[test]
fn subtitle_signatures_are_cut_out_of_real_lyrics() {
    let mut words = take(
        "1.0 Bardağı 0.7 2.0 Çeviri 0.7 2.2 ve 0.9 2.4 altyazı 0.9 2.6 M.K. 0.9 5.0 kırdım 0.9",
    );
    scrub(&mut words);
    assert_eq!(joined(&words), "Bardağı kırdım");
    // "ve" tek başına sözdür.
    let mut words = take("1.0 sen 0.9 1.3 ve 0.9 1.6 ben 0.9");
    scrub(&mut words);
    assert_eq!(joined(&words), "sen ve ben");
}
