//! Sözler: vokali parçalara ayırma, kelime zamanları, uydurmaları ayıklama,
//! nakaratları birbirine düzelttirme ve elde olan sözü şarkıya oturtma.
//! Dinleme işini söz motoru yapar; burada onun duyduğu düzene sokulur.

use crate::cut::{levels, phrases, Region, VocalOptions, STEP};
use crate::Audio;

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Word {
    pub text: String,
    pub start: f64,
    pub end: f64,
    /// Motorun kelimeden ne kadar emin olduğu, 0-1.
    pub sure: f32,
    /// Başka dinleyişlerde aynı yerde duyulan kelimeler; doğrusu bunlardan biri olabilir.
    #[cfg_attr(
        feature = "serde",
        serde(default, skip_serializing_if = "Vec::is_empty")
    )]
    pub maybe: Vec<String>,
}

/// Motorun ürettiği hece benzeri parça. Baştaki boşluk yeni kelime demektir.
#[derive(Clone, Debug)]
pub struct Token {
    pub text: String,
    pub start: f64,
    pub end: f64,
    pub sure: f32,
}

/// Motor 30 saniyelik pencerelerle dinler. Uzun şarkıyı bir kerede verince
/// tekrar eden nakaratları atlar; bu yüzden sessiz yerlerden bölünür.
const LONGEST: f64 = 27.0;
const SHORTEST: f64 = 9.0;

pub fn pieces(vocal: &Audio) -> Vec<Region> {
    let options = VocalOptions {
        min_silence: 0.25,
        min_region: 0.15,
        before: 0.15,
        after: 0.25,
    };
    let levels = levels(vocal);
    // Ayrılmış vokalde kalan fısıltı kadar ses, vokal değil beatin izidir.
    if percentile(&levels, 95) < -50.0 {
        return Vec::new();
    }
    // Hiç susmayan bölüm en sessiz anından bölünür.
    let mut parts: Vec<Region> = Vec::new();
    for region in phrases(vocal, &options) {
        let mut rest = region;
        while rest.end - rest.start > LONGEST {
            let from = ((rest.start + LONGEST * 0.55) / STEP) as usize;
            let to = ((rest.start + LONGEST - 0.5) / STEP) as usize;
            let quiet = (from..to.min(levels.len()))
                .min_by(|&a, &b| smooth(&levels, a).total_cmp(&smooth(&levels, b)))
                .map_or(rest.start + LONGEST * 0.8, |at| at as f64 * STEP);
            parts.push(Region {
                start: rest.start,
                end: quiet,
            });
            rest.start = quiet;
        }
        parts.push(rest);
    }

    let mut pieces: Vec<Region> = Vec::new();
    let mut first = 0;
    while first < parts.len() {
        let start = parts[first].start;
        let mut last = first;
        while last + 1 < parts.len()
            && parts[last + 1].end - start <= LONGEST
            // Uzun ara (solo, köprü) motoru uydurmaya iter; orada yeni parça başlar.
            && parts[last + 1].start - parts[last].end < 3.0
        {
            last += 1;
        }
        // Sığanların en uzun nefesinde bölmek, cümlenin ortasında bölmekten iyidir.
        if last + 1 < parts.len() && parts[last + 1].start - parts[last].end < 3.0 {
            let best = (first..=last)
                .filter(|&i| parts[i].end - start >= SHORTEST)
                .max_by(|&a, &b| {
                    let gap = |i: usize| parts[i + 1].start - parts[i].end;
                    gap(a).total_cmp(&gap(b))
                });
            last = best.unwrap_or(last);
        }
        pieces.push(Region {
            start,
            end: parts[last].end,
        });
        first = last + 1;
    }
    pieces
}

fn percentile(levels: &[f32], percent: usize) -> f32 {
    let mut sorted = levels.to_vec();
    sorted.sort_by(f32::total_cmp);
    sorted
        .get(sorted.len().saturating_sub(1) * percent / 100)
        .copied()
        .unwrap_or(f32::MIN)
}

fn smooth(levels: &[f32], at: usize) -> f32 {
    let part = &levels[at.saturating_sub(6)..(at + 7).min(levels.len())];
    part.iter().sum::<f32>() / part.len().max(1) as f32
}

/// Hece parçalarından kelimeler. `offset`: parçanın şarkıdaki başlangıcı.
pub fn join(tokens: &[Token], offset: f64) -> Vec<Word> {
    let mut words: Vec<Word> = Vec::new();
    let mut counts: Vec<f32> = Vec::new();
    for token in tokens {
        let text = token.text.trim();
        // [_BEG_], [_TT_120], [Müzik] gibi işaretler söz değildir.
        if text.is_empty() || text.starts_with("[_") || text.starts_with("<|") {
            continue;
        }
        let glued = !token.text.starts_with(' ') || text.chars().all(|c| !c.is_alphanumeric());
        match (words.last_mut(), counts.last_mut()) {
            (Some(word), Some(count)) if glued => {
                word.text.push_str(text);
                // Noktalama işaretinin süresi ve olasılığı kelimeyi etkilemez.
                if text.chars().any(char::is_alphanumeric) {
                    word.end = word.end.max(offset + token.end);
                    word.sure = (word.sure * *count + token.sure) / (*count + 1.0);
                    *count += 1.0;
                }
            }
            _ => {
                words.push(Word {
                    text: text.into(),
                    start: offset + token.start,
                    end: offset + token.end.max(token.start),
                    sure: token.sure,
                    maybe: Vec::new(),
                });
                counts.push(1.0);
            }
        }
    }
    words.retain(|word| word.text.chars().any(char::is_alphanumeric));
    // [Müzik], (alkış), *nefes* gibi açıklamalar birkaç kelimeye yayılabilir.
    let mut inside = false;
    words.retain(|word| {
        let opens = word.text.starts_with(['[', '(', '*', '♪']);
        let closes = word.text.ends_with([']', ')', '*', '♪']);
        let drop = inside || opens;
        inside = drop && !closes;
        !drop
    });
    words
}

/// Sessizliğe denk gelen kelimeyi motor uydurmuştur, atılır.
pub fn audible(words: &mut Vec<Word>, vocal: &Audio) {
    let levels = levels(vocal);
    if levels.is_empty() {
        return;
    }
    let silent = percentile(&levels, 95) - 34.0;
    let index = |at: f64| ((at / STEP).max(0.0) as usize).min(levels.len() - 1);
    words.retain(|word| {
        let span = &levels[index(word.start - 0.08)..=index(word.end.max(word.start) + 0.08)];
        span.iter().any(|&level| level > silent)
    });
}

/// Kelime başını vokaldeki gerçek vuruşa oturtur, sessizliğe denk gelen uydurmaları atar.
pub fn settle(words: &mut Vec<Word>, vocal: &Audio) {
    let levels = levels(vocal);
    if levels.is_empty() {
        return;
    }
    let silent = percentile(&levels, 95) - 34.0;
    // Motorun zamanları ara sıra geri gider ya da üst üste biner.
    words.sort_by(|a, b| a.start.total_cmp(&b.start));
    for word in words.iter_mut() {
        word.end = word.end.max(word.start + 0.05);
    }
    let index = |at: f64| ((at / STEP).max(0.0) as usize).min(levels.len() - 1);
    audible(words, vocal);
    let mut before = 0.0;
    for i in 0..words.len() {
        let next = words.get(i + 1).map_or(f64::MAX, |word| word.start);
        let start = words[i].start;
        // En dik yükseliş aranır; yumuşak girişte motorun zamanı korunur.
        let from = index((start - 0.12).max(before));
        let to = index((start + 0.16).min(next));
        let best = (from.max(2)..=to.min(levels.len().saturating_sub(3)))
            .map(|k| {
                let rise = levels[k + 2].max(silent) - levels[k - 2].max(silent);
                // Uzaktaki yükseliş ancak belirgin biçimde dikse seçilir.
                (rise - ((k as f64 * STEP - start).abs() * 30.0) as f32, k)
            })
            .max_by(|a, b| a.0.total_cmp(&b.0));
        if let Some((_, k)) = best.filter(|(rise, _)| *rise > 5.0) {
            words[i].start = k as f64 * STEP;
        }
        let limit = next.max(words[i].start + 0.05);
        words[i].end = words[i].end.max(words[i].start + 0.05);
        stretch(&mut words[i], &levels, silent, limit);
        before = words[i].start + 0.04;
    }
}

/// Uzatılan hece ses sürdükçe sürer; kelime `limit`i geçmez.
fn stretch(word: &mut Word, levels: &[f32], silent: f32, limit: f64) {
    let index = |at: f64| ((at / STEP).max(0.0) as usize).min(levels.len() - 1);
    let (from, to) = (index(word.start), index(word.end.min(limit)));
    let peak = levels[from..=to.max(from)]
        .iter()
        .copied()
        .fold(f32::MIN, f32::max);
    let mut end = index(word.end.max(word.start + 0.06));
    while end + 1 < levels.len()
        && (end as f64 * STEP) < limit.min(word.end + 1.5)
        && smooth(levels, end) > (peak - 16.0).max(silent)
    {
        end += 1;
    }
    word.end = (end as f64 * STEP).min(limit).max(word.start + 0.05);
}

/// Harflere oturtulmuş kelimelerin bitişi: son harf duyulduktan sonra ses sürüyorsa uzar.
/// Başlangıçlara dokunulmaz.
pub fn hold(words: &mut [Word], vocal: &Audio) {
    let levels = levels(vocal);
    if levels.is_empty() {
        return;
    }
    let silent = percentile(&levels, 95) - 34.0;
    for i in 0..words.len() {
        let next = words.get(i + 1).map_or(f64::MAX, |word| word.start);
        let limit = next.max(words[i].start + 0.05);
        stretch(&mut words[i], &levels, silent, limit);
    }
}

/// Bir aralıkta vokalin duyulduğu oran, 0-1.
pub fn sung(vocal: &Audio) -> impl Fn(f64, f64) -> f32 {
    let levels = levels(vocal);
    let silent = percentile(&levels, 95) - 26.0;
    move |from, to| {
        let at = |seconds: f64| ((seconds / STEP).max(0.0) as usize).min(levels.len());
        let span = &levels[at(from).min(at(to))..at(to)];
        span.iter().filter(|&&level| level > silent).count() as f32 / span.len().max(1) as f32
    }
}

/// Altyazı dosyalarından öğrenilmiş, sessiz yerde beliren kalıplar.
const INVENTED: [&str; 14] = [
    "ceviri ve altyazi mk",
    "ceviri ve altyazi",
    "altyazi mk",
    "altyazi",
    "izlediginiz icin tesekkur ederim",
    "izlediginiz icin tesekkurler",
    "abone olmayi unutmayin",
    "bir sonraki videoda gorusmek uzere",
    "videoyu begenmeyi unutmayin",
    "sesli betimleme",
    "thanks for watching",
    "thank you for watching",
    "subtitles by the amaraorg community",
    "please subscribe",
];

/// Motor şarkıyı çözemeyince altyazı imzası uydurur ve bundan emin görünür.
pub fn invented(words: &[Word]) -> bool {
    let text: Vec<String> = words.iter().map(|word| plain(&word.text)).collect();
    let mut text = text.join(" ");
    // Aynı imza arka arkaya da gelebilir. Uzun olanlar listede öncedir.
    for known in INVENTED {
        text = text.replace(known, "");
    }
    !words.is_empty() && text.trim().is_empty()
}

/// Gerçek sözün ucuna eklenmiş altyazı imzasını atar: "… beklerim. Altyazı M.K."
pub fn scrub(words: &mut Vec<Word>) {
    for known in INVENTED {
        // Kısa kalıplar gerçek sözün içinde de geçebilir.
        let known: Vec<&str> = known.split(' ').collect();
        if known.len() < 2 {
            continue;
        }
        let mut i = 0;
        while i + known.len() <= words.len() {
            let same = (0..known.len()).all(|k| plain(&words[i + k].text) == known[k]);
            if same {
                words.drain(i..i + known.len());
            } else {
                i += 1;
            }
        }
    }
}

/// İlk dinleyişin bundan emin olduğu kelime oyla değişmez, yalnızca işaretlenir: beatli ve
/// ağır dinleyiş aynı yanlışta birleşebiliyor.
const FIRM: f32 = 0.97;

/// Aynı yerin birkaç dinlenişi yan yana konur. İlk dinleyiş (temiz vokal) esastır; emin değilken
/// ötekilerden ikisi aynı kelimede birleşiyorsa onlarınki yazılır. Hiçbirinin desteklemediği
/// kelime emin sayılmaz, ötekilerin duydukları seçenek olarak yanında durur.
pub fn vote(mut takes: Vec<Vec<Word>>) -> Vec<Word> {
    let full = |take: &Vec<Word>| take.iter().map(|word| word.sure).sum::<f32>();
    if takes.first().is_some_and(Vec::is_empty) {
        takes.sort_by(|a, b| full(b).total_cmp(&full(a)));
    }
    let mut takes = takes.into_iter();
    let Some(base) = takes.next() else {
        return Vec::new();
    };
    let others: Vec<Vec<Word>> = takes.filter(|take| !take.is_empty()).collect();
    if others.is_empty() || base.is_empty() {
        return base;
    }
    let same = |a: &Word, b: &Word| plain(&a.text) == plain(&b.text);
    let pairs: Vec<Vec<Option<usize>>> = others.iter().map(|other| pair(&base, other)).collect();

    // İki dinleyişin duyup ilkinin kaçırdığı kelime, komşularının arasına girer.
    // `loose[k]`: (hangi temel kelimeden önce, dinleyişteki sırası) eşi olmayan kelimeler.
    let loose: Vec<Vec<(usize, usize)>> = others
        .iter()
        .zip(&pairs)
        .map(|(other, pair)| {
            let slot = |w: usize| {
                let before = pair.iter().rposition(|found| found.is_some_and(|v| v < w));
                before.map_or(0, |i| i + 1)
            };
            (0..other.len())
                .filter(|w| !pair.contains(&Some(*w)))
                .map(|w| (slot(w), w))
                .collect()
        })
        .collect();
    let missed: Vec<(usize, &Word)> = loose[0]
        .iter()
        .map(|&(slot, w)| (slot, &others[0][w]))
        .filter(|&(slot, word)| {
            // Aynı kelime hemen orada zaten yazılıysa kaçırılmış değildir.
            let written = |one: &Word| same(one, word) && (one.start - word.start).abs() < 0.6;
            !base.iter().any(written)
                && others[1..].iter().zip(&loose[1..]).any(|(other, loose)| {
                    loose
                        .iter()
                        .any(|&(at, v)| at == slot && same(&other[v], word))
                })
        })
        .collect();
    let fill = |out: &mut Vec<Word>, slot: usize| {
        for (_, word) in missed.iter().filter(|(at, _)| *at == slot) {
            // Yeri kabaca bellidir; sonradan sese oturur. Sıra bozulmasın yeter.
            let from = out.last().map_or(word.start, |last: &Word| last.end);
            let until = base.get(slot).map_or(f64::MAX, |next| next.start);
            let start = word.start.min(until).max(from);
            out.push(Word {
                start,
                end: start + (word.end - word.start).max(0.05),
                ..(*word).clone()
            });
        }
    };

    let mut out: Vec<Word> = Vec::with_capacity(base.len());
    for (i, word) in base.iter().enumerate() {
        fill(&mut out, i);
        let said: Vec<&Word> = others
            .iter()
            .zip(&pairs)
            .filter_map(|(other, pair)| Some(&other[pair[i]?]))
            .collect();
        let backed = said.iter().any(|other| same(other, word));
        let agreed = said.iter().enumerate().find_map(|(k, one)| {
            let twin = said[k + 1..].iter().find(|other| same(other, one))?;
            Some(if one.sure >= twin.sure { *one } else { *twin })
        });
        let mut chosen = word.clone();
        match agreed {
            Some(other) if !same(other, word) && word.sure < FIRM => {
                chosen.text.clone_from(&other.text);
                // Oyla değişen kelime de işaretli kalır, ilk duyulan seçeneklerde durur.
                chosen.sure = if word.sure < 0.5 { 0.6 } else { 0.45 };
            }
            _ if backed => chosen.sure = chosen.sure.max(0.7),
            // Yalnız kalan, üstüne kendisi de emin olmayan kelime uydurmadır.
            _ if said.is_empty() && others.len() >= 2 && word.sure < 0.5 => continue,
            _ => chosen.sure = chosen.sure.min(0.4),
        }
        for other in said.iter().copied().chain([word]) {
            let known = same(other, &chosen)
                || chosen
                    .maybe
                    .iter()
                    .any(|text| plain(text) == plain(&other.text));
            if !known {
                let text = other.text.trim_matches(|c: char| !c.is_alphanumeric());
                chosen.maybe.push(text.to_string());
            }
        }
        out.push(chosen);
    }
    fill(&mut out, base.len());
    out
}

/// `base`deki her kelimenin `other`daki karşılığı: hem sesi hem yeri yakın olan.
fn pair(base: &[Word], other: &[Word]) -> Vec<Option<usize>> {
    const ALONE: f32 = 0.8;
    let (n, m) = (base.len(), other.len());
    let sounds = |list: &[Word]| -> Vec<String> { list.iter().map(|w| plain(&w.text)).collect() };
    let (a, b) = (sounds(base), sounds(other));
    let match_cost = |i: usize, k: usize| {
        // Yer yalnızca aynı kelimenin tekrarlarını ayırt etmeye yarar.
        let far = ((base[i].start - other[k].start).abs() as f32 - 0.5).max(0.0);
        1.2 * distance(&a[i], &b[k]) + far.min(1.0) * 0.15
    };
    let wide = m + 1;
    let mut cost = vec![0f32; (n + 1) * wide];
    for i in 0..=n {
        for k in 0..=m {
            let mut best = if i + k == 0 { 0.0 } else { f32::MAX };
            if i > 0 {
                best = best.min(cost[(i - 1) * wide + k] + ALONE);
            }
            if k > 0 {
                best = best.min(cost[i * wide + k - 1] + ALONE);
            }
            if i > 0 && k > 0 {
                best = best.min(cost[(i - 1) * wide + k - 1] + match_cost(i - 1, k - 1));
            }
            cost[i * wide + k] = best;
        }
    }
    let mut found = vec![None; n];
    let (mut i, mut k) = (n, m);
    while i > 0 && k > 0 {
        let here = cost[i * wide + k];
        if here >= cost[(i - 1) * wide + k - 1] + match_cost(i - 1, k - 1) - 1e-4 {
            found[i - 1] = Some(k - 1);
            i -= 1;
            k -= 1;
        } else if here >= cost[(i - 1) * wide + k] + ALONE - 1e-4 {
            i -= 1;
        } else {
            k -= 1;
        }
    }
    found
}

/// Kelimeyi harflerine indirger: küçük harf, noktalama yok, ş→s gibi yakınlar aynı.
pub fn plain(text: &str) -> String {
    text.chars()
        .flat_map(|letter| match letter {
            'İ' | 'I' | 'ı' | 'î' | 'Î' => 'i'.to_lowercase(),
            other => other.to_lowercase(),
        })
        .filter_map(|letter| match letter {
            'ş' => Some('s'),
            'ç' => Some('c'),
            'ğ' => Some('g'),
            'ö' => Some('o'),
            'ü' | 'û' => Some('u'),
            'â' | 'á' | 'à' | 'ä' => Some('a'),
            'é' | 'è' | 'ê' | 'ë' => Some('e'),
            other if other.is_alphanumeric() => Some(other),
            _ => None,
        })
        .collect()
}

/// Yazılışı: küçük harf, noktalama yok; "oldum" ile "öldüm" ayrı kalır.
fn spelled(text: &str) -> String {
    text.replace('İ', "i")
        .replace('I', "ı")
        .to_lowercase()
        .chars()
        .filter(|letter| letter.is_alphanumeric())
        .collect()
}

/// Kulağa yakın gelen harfler tam hata sayılmaz.
fn swap(a: char, b: char) -> f32 {
    const NEAR: [&str; 12] = [
        "bp", "dt", "gk", "cj", "sz", "fv", "mn", "lr", "ae", "iu", "ou", "gy",
    ];
    if a == b {
        0.0
    } else if NEAR.iter().any(|pair| pair.contains(a) && pair.contains(b)) {
        0.35
    } else {
        1.0
    }
}

/// 0: aynı duyulur, 1: alakasız.
pub fn distance(a: &str, b: &str) -> f32 {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let longest = a.len().max(b.len());
    if longest == 0 {
        return 0.0;
    }
    let mut row: Vec<f32> = (0..=b.len()).map(|i| i as f32).collect();
    for (i, &x) in a.iter().enumerate() {
        let mut corner = row[0];
        row[0] = i as f32 + 1.0;
        for (k, &y) in b.iter().enumerate() {
            let best = (corner + swap(x, y))
                .min(row[k] + 1.0)
                .min(row[k + 1] + 1.0);
            corner = std::mem::replace(&mut row[k + 1], best);
        }
    }
    row[b.len()] / longest as f32
}

/// Aynı sözün takılıp kalması: motorun en sık hatası.
fn unloop(words: Vec<Word>) -> Vec<Word> {
    let mut out: Vec<Word> = Vec::with_capacity(words.len());
    let keys: Vec<String> = words.iter().map(|word| plain(&word.text)).collect();
    let mut i = 0;
    while i < words.len() {
        // 1-6 kelimelik kalıp art arda kaç kez geliyor?
        let found = (1..=6)
            .filter(|size| i + size <= words.len())
            .find_map(|size| {
                let mut times = 1;
                while i + (times + 1) * size <= words.len()
                    && (0..size).all(|k| keys[i + k] == keys[i + times * size + k])
                {
                    times += 1;
                }
                let count = times * size;
                let seconds = words[i + count - 1].end - words[i].start;
                // Gerçek tekrar şarkının hızında gelir; takılma imkânsız hızda ya da düşük güvenledir.
                let rushed = seconds / (count as f64) < 0.09;
                let unsure = words[i..i + count]
                    .iter()
                    .map(|word| word.sure)
                    .sum::<f32>()
                    / (count as f32)
                    < 0.35;
                (times >= 4 && (rushed || unsure)).then_some((size, count))
            });
        match found {
            Some((size, count)) => {
                out.extend_from_slice(&words[i..i + size]);
                i += count;
            }
            None => {
                out.push(words[i].clone());
                i += 1;
            }
        }
    }
    out
}

/// Kelimeleri okunur satırlara böler: noktalama, nefes arası ya da uzunluk.
pub fn rows(words: Vec<Word>) -> Vec<Vec<Word>> {
    let words = unloop(words);
    let mut gaps: Vec<f64> = words
        .windows(2)
        .map(|pair| (pair[1].start - pair[0].end).max(0.0))
        .collect();
    gaps.sort_by(f64::total_cmp);
    // Hızlı rapte nefes kısadır; şarkının kendi aralarına göre ölçülür.
    let breath = (gaps.get(gaps.len() / 2).copied().unwrap_or(0.0) * 3.0).clamp(0.22, 0.6);
    let mut paces: Vec<f64> = words.windows(2).map(|w| w[1].start - w[0].start).collect();
    paces.sort_by(f64::total_cmp);
    // Ağır şarkıda kelimeler arası da uzundur; satır sonu ondan belirgin uzun olmalı.
    let pause = (paces.get(paces.len() / 2).copied().unwrap_or(0.0) * 0.9).max(0.7);
    // Motor her dizeye büyük harfle başlıyorsa satırları o söylüyor demektir.
    let capital = |word: &Word| {
        let mut letters = word.text.chars();
        letters.next().is_some_and(char::is_uppercase)
            && !(word.text.starts_with('I') && matches!(letters.next(), None | Some('\'')))
    };
    let share =
        words.iter().filter(|word| capital(word)).count() as f64 / words.len().max(1) as f64;
    let led = words.len() >= 8 && (0.08..0.3).contains(&share);
    let mut rows: Vec<Vec<Word>> = vec![Vec::new()];
    for word in words {
        let row = rows.last_mut().expect("hiç boş kalmaz");
        let wrap = row.last().is_some_and(|previous| {
            let gap = word.start - previous.end;
            let said = if led {
                (capital(&word) && row.len() >= 2) || gap > pause.max(1.4)
            } else {
                gap > pause
                    || (gap > breath && row.len() >= 3)
                    || (capital(&word) && row.len() >= 3 && gap > 0.12)
            };
            said || previous.text.ends_with(['.', '!', '?'])
                || (previous.text.ends_with(',') && row.len() >= 4)
        });
        if wrap {
            rows.push(vec![word]);
        } else {
            row.push(word);
        }
    }
    let mut rows: Vec<Vec<Word>> = rows.into_iter().flat_map(shorten).collect();
    rows.retain(|row| !row.is_empty() && !invented(row));
    rows
}

/// Uzun satır, içindeki en uzun aradan ikiye ayrılır.
fn shorten(row: Vec<Word>) -> Vec<Vec<Word>> {
    if row.len() <= 9 {
        return vec![row];
    }
    let gap = |i: usize| row[i].start - row[i - 1].end;
    let middle = row.len() as f64 / 2.0;
    // Eşit aralarda ortaya yakın olan seçilir.
    let score = |i: usize| gap(i) - (i as f64 - middle).abs() * 0.01;
    let at = (3..row.len() - 2)
        .max_by(|&a, &b| score(a).total_cmp(&score(b)))
        .expect("en az on kelime var");
    let mut first = row;
    let second = first.split_off(at);
    let mut out = shorten(first);
    out.extend(shorten(second));
    out
}

/// Nakarat her gelişinde başka duyulabilir. Benzeyen satırlar karşılaştırılır,
/// emin olunmayan kelime emin olunanla değişir. Bilerek farklı söylenen satıra dokunulmaz.
pub fn agree(rows: &mut [Vec<Word>]) {
    let texts: Vec<Vec<String>> = rows
        .iter()
        .map(|row| row.iter().map(|word| spelled(&word.text)).collect())
        .collect();
    let sounds: Vec<String> = rows
        .iter()
        .map(|row| row.iter().map(|word| plain(&word.text)).collect())
        .collect();
    let before: Vec<Vec<Word>> = rows.to_vec();
    for (i, row) in rows.iter_mut().enumerate() {
        for (w, word) in row.iter_mut().enumerate() {
            // Aynı yerdeki kelimeye bütün benzer satırlar güvenleri kadar oy verir.
            let mut votes: Vec<(usize, f32)> = vec![(i, before[i][w].sure)];
            for (k, other) in texts.iter().enumerate() {
                let alike = k != i
                    && other.len() == texts[i].len()
                    && other.len() >= 3
                    && distance(&sounds[k], &sounds[i]) < 0.28;
                if alike {
                    match votes
                        .iter_mut()
                        .find(|(voter, _)| texts[*voter][w] == other[w])
                    {
                        Some(vote) => vote.1 += before[k][w].sure,
                        None => votes.push((k, before[k][w].sure)),
                    }
                }
            }
            let own = votes[0].1;
            let best = votes
                .iter()
                .copied()
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .expect("kendi oyu hep var");
            if best.0 != i && word.sure < 0.6 && best.1 > own + 0.25 {
                word.text.clone_from(&before[best.0][w].text);
                word.sure = before[best.0][w].sure;
                word.maybe.clone_from(&before[best.0][w].maybe);
            }
        }
    }
}

/// Duyulmayan kelimenin atlanması, sözde olmayan kelimenin duyulması, başka satıra sıçrama.
const SKIP: f32 = 0.5;
const EXTRA: f32 = 0.7;
/// Söylenmeyen satırları geçmek, geri dönüp nakarata sıçramaktan olağandır.
const PASS: f32 = 1.2;
const JUMP: f32 = 1.9;
const NONE: u32 = u32::MAX;

#[derive(Clone, Copy)]
struct Step {
    /// Önceki konumdaki söz kelimesi.
    from: u32,
    /// Bu adımda tüketilen duyulan kelime ve eşlenen söz kelimesi sayısı (0: duyulan boşa gitti).
    heard: u8,
    known: u8,
}

fn lines_of(text: &str) -> Vec<Vec<&str>> {
    text.lines()
        .map(str::trim)
        // [Nakarat], (x2) gibi başlıklar söylenmez.
        .filter(|line| !(line.starts_with('[') && line.ends_with(']')))
        .map(|line| {
            line.split_whitespace()
                .filter(|word| !plain(word).is_empty())
                .collect()
        })
        .filter(|line: &Vec<&str>| !line.is_empty())
        .collect()
}

/// Motor hiçbir kelimeyi seçemezse: sözler, vokalin duyulduğu süreye harf sayısına göre
/// sırayla dağıtılır. Elle düzeltmek boş sayfadan başlamaktan kolaydır.
pub fn lay(text: &str, vocal: &Audio) -> Vec<Vec<Word>> {
    let options = VocalOptions {
        min_silence: 0.35,
        min_region: 0.2,
        before: 0.0,
        after: 0.0,
    };
    let (lines, regions) = (lines_of(text), phrases(vocal, &options));
    let sung: f64 = regions.iter().map(|part| part.end - part.start).sum();
    let size = |word: &str| (plain(word).chars().count() + 1) as f64;
    let letters: f64 = lines.iter().flatten().map(|word| size(word)).sum();
    if sung <= 0.0 || letters <= 0.0 {
        return Vec::new();
    }
    // Söylenen sürenin `share` kadarı geçince saat kaç?
    let clock = |share: f64, ending: bool| {
        let mut left = share * sung;
        for part in &regions {
            let long = part.end - part.start;
            if left < long || (ending && left <= long + 1e-6) {
                return part.start + left.max(0.0);
            }
            left -= long;
        }
        regions[regions.len() - 1].end
    };
    let mut done = 0.0;
    lines
        .iter()
        .map(|line| {
            line.iter()
                .map(|word| {
                    let mut start = clock(done / letters, false);
                    done += size(word);
                    let mut end = clock(done / letters, true);
                    // İki nefesin arasına denk gelen kelime, çoğunun kaldığı tarafa geçer.
                    let leaves = regions.iter().find(|part| start < part.end);
                    let enters = regions.iter().rfind(|part| end > part.start);
                    if let (Some(leaves), Some(enters)) = (leaves, enters) {
                        if leaves.end < enters.start {
                            if leaves.end - start < end - enters.start {
                                start = enters.start;
                            } else {
                                end = leaves.end;
                            }
                        }
                    }
                    Word {
                        text: (*word).into(),
                        start,
                        end: end.min(start + size(word) * 0.16).max(start + 0.05),
                        sure: 0.2,
                        maybe: Vec::new(),
                    }
                })
                .collect()
        })
        .collect()
}

/// Elde olan sözü (`text`) motorun duyduğu kelimelerin zamanlarına oturtur. Yazım
/// birebir `text`'ten gelir. Bir kez yazılmış nakarat her söylenişinde yeniden kullanılır,
/// söylenmeyen satır atlanır. `sung(a, b)`: o arada vokalin duyulduğu oran, 0-1.
/// İkinci değer uyumun iyiliğidir, 0-1.
pub fn place(heard: &[Word], text: &str, sung: impl Fn(f64, f64) -> f32) -> (Vec<Vec<Word>>, f32) {
    let lines = lines_of(text);
    let known: Vec<&str> = lines.iter().flatten().copied().collect();
    let line_of: Vec<usize> = lines
        .iter()
        .enumerate()
        .flat_map(|(i, line)| std::iter::repeat_n(i, line.len()))
        .collect();
    if known.is_empty() || heard.is_empty() {
        return (Vec::new(), 0.0);
    }
    let a: Vec<String> = heard.iter().map(|word| plain(&word.text)).collect();
    let b: Vec<String> = known.iter().map(|word| plain(word)).collect();
    let (n, m) = (a.len(), b.len());
    let first_in_line = |i: usize| i == 0 || line_of[i - 1] != line_of[i];

    // cost[j][i]: j duyulan kelime işlendi, en son i-1'inci söz kelimesi kullanıldı (0: hiçbiri).
    let wide = m + 1;
    let mut cost = vec![f32::MAX; (n + 1) * wide];
    let mut back = vec![
        Step {
            from: NONE,
            heard: 0,
            known: 0
        };
        (n + 1) * wide
    ];
    cost[0] = 0.0;
    // j'den bir sonraki söz kelimesine en ucuz geliş: sırayla, atlayarak ya da sıçrayarak.
    let mut reach = vec![(f32::MAX, NONE); (n + 1) * wide];
    for j in 0..=n {
        if j > 0 {
            for i in 0..wide {
                let stay = cost[(j - 1) * wide + i] + EXTRA;
                if stay < cost[j * wide + i] {
                    cost[j * wide + i] = stay;
                    back[j * wide + i] = Step {
                        from: i as u32,
                        heard: 1,
                        known: 0,
                    };
                }
            }
        }
        let cheapest = (0..wide)
            .map(|i| (cost[j * wide + i], i as u32))
            .min_by(|x, y| x.0.total_cmp(&y.0))
            .expect("en az bir konum var");
        let mut behind = (f32::MAX, NONE);
        for i in 0..m {
            if cost[j * wide + i] < behind.0 {
                behind = (cost[j * wide + i], i as u32);
            }
            // reach[i]: i'inci söz kelimesinin hemen öncesinde olmanın bedeli.
            let mut best = (cost[j * wide + i], i as u32);
            if i > 0 {
                let skipped = reach[j * wide + i - 1];
                if skipped.0 + SKIP < best.0 {
                    best = (skipped.0 + SKIP, skipped.1);
                }
            }
            if first_in_line(i) {
                for (base, extra) in [(behind, PASS), (cheapest, JUMP)] {
                    if base.0 != f32::MAX && base.0 + extra < best.0 {
                        best = (base.0 + extra, base.1);
                    }
                }
            }
            reach[j * wide + i] = best;
        }
        if j == n {
            break;
        }
        for i in 0..m {
            let (base, from) = reach[j * wide + i];
            if base == f32::MAX {
                continue;
            }
            // Bire bir; iki duyulan tek söz ("ne yapacağım" / "napıcam"); tek duyulan iki söz.
            for (heard, taken) in [(1usize, 1usize), (2, 1), (1, 2)] {
                if j + heard > n || i + taken > m {
                    continue;
                }
                if taken == 2 && line_of[i] != line_of[i + 1] {
                    continue;
                }
                let gap = distance(&a[j..j + heard].concat(), &b[i..i + taken].concat());
                if gap > 0.7 {
                    continue;
                }
                let extra = if heard + taken > 2 { 0.12 } else { 0.0 };
                let total = base + gap * 1.3 + extra;
                let target = (j + heard) * wide + i + taken;
                if total < cost[target] {
                    cost[target] = total;
                    back[target] = Step {
                        from,
                        heard: heard as u8,
                        known: taken as u8,
                    };
                }
            }
        }
    }

    // Geriye doğru yol: hangi duyulan kelime hangi söz kelimesi.
    let mut at = (0..wide)
        .min_by(|&x, &y| cost[n * wide + x].total_cmp(&cost[n * wide + y]))
        .expect("en az bir konum var");
    let (mut j, mut path) = (n, Vec::new());
    while j > 0 {
        let step = back[j * wide + at];
        if step.from == NONE {
            break;
        }
        if step.known > 0 {
            path.push((
                at - step.known as usize,
                step.known as usize,
                j - step.heard as usize,
                step.heard as usize,
            ));
        }
        j -= step.heard as usize;
        at = step.from as usize;
    }
    path.reverse();
    if path.is_empty() {
        return (Vec::new(), 0.0);
    }

    // Eşlenen kelimeler zamanlarını duyulandan alır; aradakiler boşluğa paylaştırılır.
    let mut placed: Vec<(usize, Word)> = Vec::new();
    for &(i, taken, j, count) in &path {
        let (start, end) = (heard[j].start, heard[j + count - 1].end);
        let sure = heard[j..j + count]
            .iter()
            .map(|word| word.sure)
            .sum::<f32>()
            / count as f32;
        let gap = distance(&a[j..j + count].concat(), &b[i..i + taken].concat());
        if let Some(&(last, ref word)) = placed.last() {
            let since = word.end;
            // Yarım kalan satırın sonu ve yeni satırın başı hep doldurulur. Aradaki koca
            // satırlar ancak orada gerçekten vokal varsa: motor duymamış demektir.
            let whole = sung(since, start) > 0.5;
            let missing: Vec<usize> = if i > last {
                (last + 1..i)
                    .filter(|&k| whole || line_of[k] == line_of[last] || line_of[k] == line_of[i])
                    .collect()
            } else {
                (last + 1..m)
                    .take_while(|&k| line_of[k] == line_of[last])
                    .collect()
            };
            spread(&mut placed, &missing, &known, since, start);
        } else {
            let missing: Vec<usize> = (0..i).filter(|&k| line_of[k] == line_of[i]).collect();
            let need = missing.len() as f64 * 0.22;
            spread(
                &mut placed,
                &missing,
                &known,
                (start - need).max(0.0),
                start,
            );
        }
        let letters: usize = b[i..i + taken].iter().map(String::len).sum();
        let mut from = start;
        for k in i..i + taken {
            let to = from + (end - start) * b[k].len() as f64 / letters.max(1) as f64;
            placed.push((
                k,
                Word {
                    text: known[k].into(),
                    start: from,
                    end: to,
                    sure: sure * (1.0 - gap),
                    maybe: Vec::new(),
                },
            ));
            from = to;
        }
    }
    let &(last, ref word) = placed.last().expect("yol boş değil");
    let missing: Vec<usize> = (last + 1..m)
        .take_while(|&k| line_of[k] == line_of[last])
        .collect();
    let since = word.end;
    let room = missing.len() as f64 * 0.25;
    spread(&mut placed, &missing, &known, since, since + room);

    let mut rows: Vec<Vec<Word>> = Vec::new();
    let mut previous = None;
    for (index, word) in placed {
        let fresh = previous
            .is_none_or(|before: usize| line_of[before] != line_of[index] || index <= before);
        if fresh {
            rows.push(Vec::new());
        }
        rows.last_mut().expect("az önce açıldı").push(word);
        previous = Some(index);
    }
    let matched: f32 = path
        .iter()
        .map(|&(i, taken, j, count)| {
            (1.0 - distance(&a[j..j + count].concat(), &b[i..i + taken].concat())) * count as f32
        })
        .sum();
    (rows, (matched / n as f32).min(1.0))
}

/// Duyulmamış söz kelimelerini `from`-`to` arasına uzunluklarına göre dizer. Yer yoksa
/// o satırlar söylenmemiş demektir, atlanır.
fn spread(placed: &mut Vec<(usize, Word)>, missing: &[usize], known: &[&str], from: f64, to: f64) {
    if missing.is_empty() || (to - from) / (missing.len() as f64) < 0.07 {
        return;
    }
    let size = |k: usize| plain(known[k]).chars().count() as f64 + 1.0;
    let total: f64 = missing.iter().map(|&k| size(k)).sum();
    // Uzun boşlukta kelimeler yayılmaz, önceki sözün hemen ardından gelir.
    let length = (to - from).min(total * 0.09);
    let mut at = from;
    for &k in missing {
        let end = at + length * size(k) / total;
        placed.push((
            k,
            Word {
                text: known[k].into(),
                start: at,
                end,
                sure: 0.2,
                maybe: Vec::new(),
            },
        ));
        at = end;
    }
}
