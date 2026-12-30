//! Bir şarkı hakkında kütüphanede ve editörde gösterilen her şey, tek geçişte.

use crate::cut::{self, Region};
use crate::loudness::{self, Loudness};
use crate::sections::{self, Section};
use crate::spectrum::{self, Spectrum};
use crate::tempo::{self, Tempo};
use crate::Audio;

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Key {
    /// 0 = C, 11 = B.
    pub tonic: u8,
    pub minor: bool,
}

#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Analysis {
    pub seconds: f64,
    pub rate: u32,
    pub channels: u32,
    pub loudness: Loudness,
    pub tempo: Option<Tempo>,
    pub key: Option<Key>,
    /// Baş ve son boşluğu dışında kalan kısım.
    pub audible: Option<Region>,
    pub sections: Vec<Section>,
    pub highlight_15: Option<Region>,
    pub highlight_30: Option<Region>,
    /// Kütüphanedeki küçük dalga formu, 0-255.
    pub overview: Vec<u8>,
}

pub fn analyze(audio: &Audio) -> Analysis {
    let audible = cut::trim(audio);
    let (loudness, spectrum) = std::thread::scope(|scope| {
        let loudness = scope.spawn(|| loudness::measure(audio));
        let spectrum = spectrum::analyze(&audio.mono(), audio.rate);
        (loudness.join().expect("ses yüksekliği"), spectrum)
    });
    let tempo = tempo::detect(&spectrum);
    let grid = tempo.filter(|tempo| tempo.confidence > 0.15);
    let sections = audible.map_or_else(Vec::new, |range| sections::split(&spectrum, grid, range));
    let highlight = |longest| {
        audible.map(|range| sections::highlight(&spectrum, grid, range, &sections, longest))
    };
    Analysis {
        seconds: audio.seconds(),
        rate: audio.rate,
        channels: audio.channels as u32,
        loudness,
        tempo,
        key: key(&spectrum, grid, audible),
        audible,
        highlight_15: highlight(15.0),
        highlight_30: highlight(30.0),
        sections,
        overview: overview(audio, 300),
    }
}

/// Krumhansl ve Temperley profillerinin ortalamasıyla ton tahmini.
///
/// Fm ile Ab gibi akraba tonlar aynı notaları kullanır; aralarında kalınca dört
/// ölçülük döngüyü hangisinin ana akorunun başlattığı karar verir.
fn key(spectrum: &Spectrum, grid: Option<Tempo>, audible: Option<Region>) -> Option<Key> {
    const MAJOR: [f32; 12] = [
        5.68, 2.12, 3.49, 2.17, 4.45, 4.05, 2.26, 4.85, 2.20, 3.58, 1.90, 3.94,
    ];
    const MINOR: [f32; 12] = [
        5.67, 2.34, 3.51, 4.94, 2.30, 3.77, 2.27, 4.62, 3.74, 2.35, 2.85, 2.59,
    ];
    let mut total = [0f32; 12];
    for frame in &spectrum.chroma {
        let norm = frame.iter().sum::<f32>();
        if norm > 1e-4 {
            for (sum, value) in total.iter_mut().zip(frame) {
                *sum += value / norm;
            }
        }
    }
    if total.iter().sum::<f32>() <= 0.0 {
        return None;
    }
    let home = loop_start(spectrum, grid, audible?);
    let fit = |profile: &[f32; 12], tonic: usize| {
        let mean = |values: &[f32; 12]| values.iter().sum::<f32>() / 12.0;
        let (mp, mt) = (mean(profile), mean(&total));
        let (mut top, mut a, mut b) = (0f32, 0f32, 0f32);
        for (i, weight) in profile.iter().enumerate() {
            let (x, y) = (weight - mp, total[(i + tonic) % 12] - mt);
            top += x * y;
            a += x * x;
            b += y * y;
        }
        top / (a * b).sqrt().max(1e-9)
    };
    let score = |key: Key| fit(if key.minor { &MINOR } else { &MAJOR }, key.tonic.into());
    let best = (0..24)
        .map(|i| Key {
            tonic: i % 12,
            minor: i >= 12,
        })
        .max_by(|&a, &b| score(a).total_cmp(&score(b)))?;
    let related = Key {
        tonic: (best.tonic + if best.minor { 3 } else { 9 }) % 12,
        minor: !best.minor,
    };
    // Akraba iki tondan hangisinin ana akoru döngüyü başlatıyor?
    let opens = |key: Key| {
        let tonic = usize::from(key.tonic);
        let third = if key.minor { 3 } else { 4 };
        home[tonic] + home[(tonic + third) % 12] + home[(tonic + 7) % 12]
    };
    let closer = score(related) > score(best) - 0.35 && opens(related) > opens(best);
    Some(if closer { related } else { best })
}

/// Dört ölçülük döngülerin ilk ölçüsünde duyulan notalar; bas iki kat sayılır.
fn loop_start(spectrum: &Spectrum, grid: Option<Tempo>, audible: Region) -> [f32; 12] {
    let mut notes = [0f32; 12];
    let Some(tempo) = grid else {
        return notes;
    };
    let bar = tempo.bar();
    let first = ((audible.start - tempo.first_bar) / bar - 0.2).ceil();
    let mut at = tempo.first_bar + first * bar;
    let index =
        |seconds: f64| ((seconds.max(0.0) * spectrum.chroma_fps) as usize).min(spectrum.bass.len());
    while at < audible.end {
        // Uçlara komşu ölçülerin notaları karışır, ortası alınır.
        let range = index(at + bar * 0.2)..index(at + bar * 0.8);
        for (all, bass) in spectrum.chroma[range.clone()]
            .iter()
            .zip(&spectrum.bass[range])
        {
            for i in 0..12 {
                notes[i] += all[i] + bass[i];
            }
        }
        at += bar * 4.0;
    }
    notes
}

fn overview(audio: &Audio, points: usize) -> Vec<u8> {
    let frames = audio.frames();
    if frames == 0 {
        return Vec::new();
    }
    let points = points.min(frames);
    let channels = audio.channels;
    (0..points)
        .map(|i| {
            let from = i * frames / points * channels;
            let to = ((i + 1) * frames / points * channels).max(from + channels);
            let peak = audio.samples[from..to]
                .iter()
                .fold(0f32, |peak, x| peak.max(x.abs()));
            (peak.min(1.0).sqrt() * 255.0) as u8
        })
        .collect()
}
