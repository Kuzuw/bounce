//! Şarkının kendini tekrar eden yerleri. Nakarat çoğu projede kopyala yapıştırdır;
//! aynı ses iki yerde geçiyorsa sözü de aynıdır.

use crate::{
    cut::Region,
    resample::resample,
    words::{distance, plain, Word},
};

/// Karşılaştırma bu hızda ve insan sesinin bandında yapılır; bas ve ziller her yerde
/// aynı olduğundan karıştırır.
const RATE: u32 = 7_350;
/// Beatin içinde tekrar sayılması için gereken benzerlik. Aynı beat üstünde başka söz
/// 0,25-0,45 verir; üstüne ayrı efekt binen gerçek kopya 0,5'in üstündedir.
pub const IN_MIX: f32 = 0.47;
/// Beatten ayrılmış vokalde başka söz 0,1'i geçmez.
pub const IN_VOCAL: f32 = 0.3;

struct Track {
    samples: Vec<f32>,
    /// Örneklerin enerjisinin birikimli toplamı.
    power: Vec<f64>,
    /// Bütün şarkının dönüşümü; her arama bunu yeniden kullanır.
    turned: Vec<Complex>,
}

impl Track {
    fn new(mono: &[f32], rate: u32) -> Self {
        let mut samples = resample(mono, rate, RATE, 8);
        band(&mut samples);
        let mut power = vec![0f64; samples.len() + 1];
        for (i, sample) in samples.iter().enumerate() {
            power[i + 1] = power[i] + f64::from(sample * sample);
        }
        let mut turned = vec![(0f32, 0f32); (samples.len() * 2).next_power_of_two()];
        for (slot, sample) in turned.iter_mut().zip(&samples) {
            slot.0 = *sample;
        }
        turn(&mut turned, false);
        Self {
            samples,
            power,
            turned,
        }
    }

    /// `[from, to)` parçasının başka yerlerdeki benzerleri: (yer, benzerlik).
    fn alike(&self, from: usize, to: usize, least: f32) -> Vec<(usize, f32)> {
        let length = to - from;
        let own = self.power[to] - self.power[from];
        // Neredeyse sessiz parça her yere benzer.
        let loud = self.power.last().unwrap_or(&0.0) / self.samples.len().max(1) as f64;
        if own < loud * length as f64 * 0.05 {
            return Vec::new();
        }
        let mut part = vec![(0f32, 0f32); self.turned.len()];
        for (slot, sample) in part.iter_mut().zip(&self.samples[from..to]) {
            slot.0 = *sample;
        }
        turn(&mut part, false);
        for (slot, song) in part.iter_mut().zip(&self.turned) {
            let (a, b) = (*slot, *song);
            *slot = (a.0 * b.0 + a.1 * b.1, a.0 * b.1 - a.1 * b.0);
        }
        turn(&mut part, true);
        let mut found: Vec<(usize, f32)> = (0..=self.samples.len() - length)
            .filter(|at| at.abs_diff(from) > length / 2)
            .filter_map(|at| {
                let other = self.power[at + length] - self.power[at];
                let score = (f64::from(part[at].0) / (own * other.max(own * 0.02)).sqrt()) as f32;
                (score >= least).then_some((at, score))
            })
            .collect();
        found.sort_by(|a, b| b.1.total_cmp(&a.1));
        let top = found.first().map_or(0.0, |one| one.1);
        let mut kept: Vec<(usize, f32)> = Vec::new();
        for (at, score) in found {
            if score >= top * 0.6 && kept.iter().all(|other| other.0.abs_diff(at) > length / 2) {
                kept.push((at, score));
            }
        }
        kept
    }

    /// Eşleşmenin iki ucundaki tutmayan kısmı atar; orada başka söz başlamış olabilir.
    fn trim(&self, twin: &mut Twin) {
        let window = RATE as usize * 3 / 4;
        let frame = |at: f64| (at * f64::from(RATE)).round() as usize;
        let lag = frame(twin.lag);
        let holds = |at: usize| {
            let end = (at + window).min(self.samples.len() - lag);
            if at >= end {
                return false;
            }
            let (a, b) = (&self.samples[at..end], &self.samples[at + lag..end + lag]);
            let sum: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
            let own =
                (self.power[end] - self.power[at]) * (self.power[end + lag] - self.power[at + lag]);
            f64::from(sum) >= own.sqrt() * f64::from(IN_VOCAL) && own > 0.0
        };
        let (mut from, mut to) = (frame(twin.start), frame(twin.end));
        while from + window < to && !holds(from) {
            from += window / 5;
        }
        while to > from + window && !holds(to - window) {
            to -= window / 5;
        }
        twin.start = from as f64 / f64::from(RATE);
        twin.end = to as f64 / f64::from(RATE);
    }
}

type Complex = (f32, f32);

/// 300 Hz altını ve 3 kHz üstünü kısan iki basit süzgeç, ikişer kez.
fn band(samples: &mut [f32]) {
    let low = 1.0 - (-std::f32::consts::TAU * 3000.0 / RATE as f32).exp();
    let high = 1.0 - (-std::f32::consts::TAU * 300.0 / RATE as f32).exp();
    for _ in 0..2 {
        let (mut smooth, mut slow) = (0f32, 0f32);
        for sample in samples.iter_mut() {
            smooth += low * (*sample - smooth);
            slow += high * (smooth - slow);
            *sample = smooth - slow;
        }
    }
}

/// Yerinde hızlı Fourier dönüşümü; uzunluk ikinin kuvveti olmalı.
fn turn(data: &mut [Complex], back: bool) {
    let count = data.len();
    let bits = count.trailing_zeros();
    for i in 0..count {
        let j = i.reverse_bits() >> (usize::BITS - bits);
        if i < j {
            data.swap(i, j);
        }
    }
    let mut size = 2;
    while size <= count {
        let half = size / 2;
        let angle = std::f64::consts::TAU / size as f64 * if back { 1.0 } else { -1.0 };
        let steps: Vec<Complex> = (0..half)
            .map(|k| {
                let (sin, cos) = (angle * k as f64).sin_cos();
                (cos as f32, sin as f32)
            })
            .collect();
        for block in data.chunks_exact_mut(size) {
            let (left, right) = block.split_at_mut(half);
            for ((a, b), step) in left.iter_mut().zip(right).zip(&steps) {
                let spun = (b.0 * step.0 - b.1 * step.1, b.0 * step.1 + b.1 * step.0);
                *b = (a.0 - spun.0, a.1 - spun.1);
                *a = (a.0 + spun.0, a.1 + spun.1);
            }
        }
        size *= 2;
    }
    if back {
        let scale = 1.0 / count as f32;
        for slot in data {
            slot.0 *= scale;
            slot.1 *= scale;
        }
    }
}

/// Bölümün aynısının başladığı öbür yerler (saniye), sırayla.
pub fn echoes(mono: &[f32], rate: u32, part: &Region, least: f32) -> Vec<f64> {
    let track = Track::new(mono, rate);
    let frame = |at: f64| ((at * f64::from(RATE)) as usize).min(track.samples.len());
    let (from, to) = (frame(part.start), frame(part.end));
    if to < from + RATE as usize * 3 / 2 {
        return Vec::new();
    }
    let mut found: Vec<f64> = track
        .alike(from, to, least)
        .into_iter()
        .map(|(at, _)| part.start + (at as f64 - from as f64) / f64::from(RATE))
        .collect();
    found.sort_by(f64::total_cmp);
    found
}

/// Aynı sesin iki geçtiği yer: `[start, end)` ile `[start + lag, end + lag)`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Twin {
    pub start: f64,
    pub end: f64,
    pub lag: f64,
}

/// Vokalin kendini tekrar ettiği yerler. Altışar saniyelik parçalarla aranır.
pub fn twins(vocal: &[f32], rate: u32) -> Vec<Twin> {
    const PART: usize = RATE as usize * 6;
    const STEP: usize = RATE as usize * 3;
    let track = Track::new(vocal, rate);
    if track.samples.len() < PART * 2 {
        return Vec::new();
    }
    let starts: Vec<usize> = (0..=track.samples.len() - PART).step_by(STEP).collect();
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get().min(6));
    let mut found: Vec<Twin> = std::thread::scope(|scope| {
        let jobs: Vec<_> = starts
            .chunks(starts.len().div_ceil(threads))
            .map(|starts| {
                let track = &track;
                scope.spawn(move || {
                    let second = |at: usize| at as f64 / f64::from(RATE);
                    let twins = |&from: &usize| {
                        let later = track.alike(from, from + PART, IN_VOCAL).into_iter();
                        later.filter(move |one| one.0 > from).map(move |one| Twin {
                            start: second(from),
                            end: second(from + PART),
                            lag: second(one.0) - second(from),
                        })
                    };
                    starts.iter().flat_map(twins).collect::<Vec<_>>()
                })
            })
            .collect();
        jobs.into_iter()
            .flat_map(|job| job.join().unwrap_or_default())
            .collect()
    });
    // Yan yana parçalar aynı kaymayı bulduysa tek uzun eşleşmedir.
    found.sort_by(|a, b| a.lag.total_cmp(&b.lag).then(a.start.total_cmp(&b.start)));
    let mut joined: Vec<Twin> = Vec::new();
    for twin in found {
        match joined.last_mut() {
            Some(last) if (last.lag - twin.lag).abs() < 0.03 && twin.start <= last.end => {
                last.end = last.end.max(twin.end);
            }
            _ => joined.push(twin),
        }
    }
    for twin in &mut joined {
        track.trim(twin);
    }
    joined.retain(|twin| twin.end - twin.start > 2.0);
    joined.sort_by(|a, b| (b.end - b.start).total_cmp(&(a.end - a.start)));
    joined
}

/// Aynı ses iki kez dinlendiyse daha emin duyulan yazım ikisine de geçer.
/// Eşleşmenin ucu kaba bulunur (±`EDGE`); uçtaki kelime ancak öbür yerde de duyulduysa taşınır.
pub fn unite(words: &mut Vec<Word>, twins: &[Twin]) {
    const EDGE: f64 = 0.4;
    for twin in twins {
        let part = |shift: f64| {
            let inside = |word: &&Word| {
                let middle = (word.start + word.end) / 2.0 - shift;
                middle >= twin.start && middle < twin.end
            };
            words.iter().filter(inside).cloned().collect::<Vec<_>>()
        };
        let (first, second) = (part(0.0), part(twin.lag));
        let weight = |list: &[Word]| {
            let sure: f32 = list.iter().map(|word| word.sure).sum();
            // Uzun ve emin olan kazanır; tek tük uydurma kelime kazanamaz.
            sure * sure / list.len().max(1) as f32
        };
        let (better, from, to) = if weight(&first) >= weight(&second) {
            (first, 0.0, twin.lag)
        } else {
            (second, twin.lag, 0.0)
        };
        if better.is_empty() {
            continue;
        }
        let carried: Vec<Word> = better
            .into_iter()
            .map(|word| Word {
                start: word.start - from + to,
                end: word.end - from + to,
                ..word
            })
            .filter(|word| {
                let deep = word.start - to > twin.start + EDGE && word.end - to < twin.end - EDGE;
                deep || words.iter().any(|other| {
                    (other.start - word.start).abs() < EDGE
                        && distance(&plain(&other.text), &plain(&word.text)) < 0.5
                })
            })
            .collect();
        let (Some(first), Some(last)) = (carried.first(), carried.last()) else {
            continue;
        };
        // Taşınanların kapladığı yer ve eşleşmenin içi boşaltılır; ucundaki eski söz kalır.
        let (start, end) = (first.start - 0.05, last.end + 0.05);
        words.retain(|word| {
            let middle = (word.start + word.end) / 2.0;
            let inside = middle - to > twin.start + EDGE && middle - to < twin.end - EDGE;
            !(inside || (middle > start && middle < end))
        });
        words.extend(carried);
        words.sort_by(|a, b| a.start.total_cmp(&b.start));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SONG: u32 = 22_050;

    /// Her 0,2 saniyede başka frekansta bir vuruş; `seed` ezgiyi belirler.
    fn tune(seconds: f64, seed: u32) -> Vec<f32> {
        let mut state = seed;
        let step = SONG as usize / 5;
        (0..(seconds * f64::from(SONG)) as usize)
            .scan(0f32, |hz, i| {
                if i % step == 0 {
                    state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    *hz = 150.0 + (state >> 20) as f32;
                }
                let t = (i % step) as f32 / SONG as f32;
                Some((t * *hz * std::f32::consts::TAU).sin() * (-t * 9.0).exp() * 0.5)
            })
            .collect()
    }

    fn song() -> Vec<f32> {
        // giriş 5 sn, nakarat 8 sn, ara 6 sn, nakarat 8 sn, son 5 sn
        [
            tune(5.0, 1),
            tune(8.0, 2),
            tune(6.0, 3),
            tune(8.0, 2),
            tune(5.0, 4),
        ]
        .concat()
    }

    #[test]
    fn finds_the_copied_hook() {
        let part = Region {
            start: 5.0,
            end: 13.0,
        };
        let found = echoes(&song(), SONG, &part, IN_MIX);
        assert_eq!(found.len(), 1, "{found:?}");
        assert!((found[0] - 19.0).abs() < 0.03, "{found:?}");
    }

    #[test]
    fn different_parts_have_no_echo() {
        let part = Region {
            start: 13.2,
            end: 18.8,
        };
        assert!(echoes(&song(), SONG, &part, IN_MIX).is_empty());
    }

    #[test]
    fn finds_twins_without_being_told() {
        let found = twins(&song(), SONG);
        assert!(!found.is_empty());
        assert!((found[0].lag - 14.0).abs() < 0.03, "{found:?}");
        assert!(found[0].start < 8.0 && found[0].end > 10.0, "{found:?}");
    }

    #[test]
    fn surer_hearing_wins_everywhere() {
        let word = |text: &str, start: f64, sure: f32| Word {
            text: text.into(),
            start,
            end: start + 0.4,
            sure,
            maybe: Vec::new(),
        };
        let mut words = vec![
            word("yandı", 5.0, 0.4),
            word("lamba", 6.0, 0.3),
            word("ara", 14.0, 0.9),
            word("yandı", 19.0, 0.9),
            word("kandil", 20.0, 0.8),
        ];
        let twin = Twin {
            start: 4.5,
            end: 13.0,
            lag: 14.0,
        };
        unite(&mut words, &[twin]);
        let text: Vec<&str> = words.iter().map(|word| word.text.as_str()).collect();
        assert_eq!(text, ["yandı", "kandil", "ara", "yandı", "kandil"]);
        assert!((words[1].start - 6.0).abs() < 1e-6);
    }

    #[test]
    fn words_cut_by_the_edge_of_a_twin_keep_their_order() {
        let word = |text: &str, start: f64, sure: f32| Word {
            text: text.into(),
            start,
            end: start + 0.3,
            sure,
            maybe: Vec::new(),
        };
        // Eşleşme ikinci nakaratın "yolu"sinden sonra başlıyor, "sokağı" ise ucundan taşıyor.
        let mut words = vec![
            word("yolu", 9.8, 0.9),
            word("gözlemekten", 10.2, 0.9),
            word("yandı", 11.0, 0.9),
            word("lamba", 14.0, 0.9),
            word("sokağı", 19.7, 0.9),
            word("yanımda", 29.3, 0.9),
            word("yolu", 29.8, 0.9),
            word("gözlemekten", 30.2, 0.5),
            word("yand", 31.0, 0.4),
            word("lamba", 34.0, 0.5),
        ];
        let twin = Twin {
            start: 10.1,
            end: 20.1,
            lag: 20.0,
        };
        unite(&mut words, &[twin]);
        let text: Vec<&str> = words.iter().map(|word| word.text.as_str()).collect();
        let hook = ["yolu", "gözlemekten", "yandı", "lamba"];
        assert_eq!(text[..4], hook);
        assert_eq!(
            text[4..],
            ["sokağı", "yanımda", "yolu", "gözlemekten", "yandı", "lamba"]
        );
    }
}
