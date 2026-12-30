//! Tempo ve vuruş ızgarası. DAW'dan çıkan şarkılarda tempo sabittir, bu yüzden
//! bütün şarkı tek bir ızgaraya oturtulur; böylece sonuç yüzde birlik BPM'e iner.

use crate::spectrum::Spectrum;
use std::f64::consts::PI;

#[derive(Clone, Copy, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Tempo {
    pub bpm: f64,
    /// İlk ölçünün başladığı an (saniye).
    pub first_bar: f64,
    /// 0-1; düşükse ızgaraya güvenilmez.
    pub confidence: f32,
}

impl Tempo {
    pub fn beat(&self) -> f64 {
        60.0 / self.bpm
    }
    pub fn bar(&self) -> f64 {
        self.beat() * 4.0
    }
}

/// Bundan hızlı şarkılar yarı tempoda hissedilir; arayüz de vuruşları ikişer sayar.
const SLOW_ABOVE: f64 = 150.0;

pub fn detect(spectrum: &Spectrum) -> Option<Tempo> {
    let (onset, low, fps) = (&spectrum.onset, &spectrum.low_onset, spectrum.fps);
    if (onset.len() as f64) < fps * 4.0 {
        return None;
    }
    let curve = flatten(onset, fps);
    let energy: f64 = curve.iter().map(|&x| f64::from(x * x)).sum();
    if energy <= 1e-9 {
        return None;
    }

    // Kaba arama: özilinti, insanların tempo algısına yakın bir ağırlıkla.
    let max_lag = (fps * 60.0 / 55.0 * 4.0) as usize + 2;
    let correlation: Vec<f64> = (0..max_lag.min(curve.len()))
        .map(|lag| {
            let sum: f32 = curve[lag..].iter().zip(&curve).map(|(a, b)| a * b).sum();
            f64::from(sum) / energy
        })
        .collect();
    let at = |lag: f64| {
        let base = lag.floor() as usize;
        let part = lag - lag.floor();
        match (correlation.get(base), correlation.get(base + 1)) {
            (Some(a), Some(b)) => a * (1.0 - part) + b * part,
            _ => 0.0,
        }
    };
    let score = |bpm: f64| {
        let lag = fps * 60.0 / bpm;
        let comb = at(lag) + 0.6 * at(lag * 2.0) + 0.5 * at(lag * 4.0) + 0.4 * at(lag / 2.0);
        let octave = (bpm / 128.0).log2() / 0.85;
        comb * (-0.5 * octave * octave).exp()
    };
    let coarse = best((0..=560).map(|i| 60.0 + f64::from(i) * 0.25), score)?;

    // İnce arama: bütün şarkı boyunca vuruş frekansının evreli toplamı.
    let strength = |bpm: f64| {
        let base = bpm / 60.0 / fps;
        [(1.0, 1.0), (2.0, 0.7), (4.0, 0.4)]
            .iter()
            .map(|&(multiple, weight)| weight * phasor(&curve, base * multiple).0)
            .sum::<f64>()
    };
    let near = best(
        (-60..=60).map(|i| coarse * (1.0 + f64::from(i) * 0.0005)),
        strength,
    )?;
    let fine = best((-25..=25).map(|i| near + f64::from(i) * 0.004), strength)?;
    let rounded = fine.round();
    let bpm = if (fine - rounded).abs() < 0.12 && strength(rounded) > 0.9 * strength(fine) {
        rounded
    } else {
        (fine * 100.0).round() / 100.0
    };

    // Vuruşun şarkı içindeki yeri, sonra dört vuruştan hangisinin "bir" olduğu.
    let period = fps * 60.0 / bpm;
    let pulse = |signal: &[f32], offset: f64, step: f64| {
        let (mut sum, mut count, mut position) = (0f64, 0u32, offset);
        while position < signal.len() as f64 - 1.0 {
            let base = position as usize;
            let part = (position - base as f64) as f32;
            sum += f64::from(signal[base] * (1.0 - part) + signal[base + 1] * part);
            count += 1;
            position += step;
        }
        sum / f64::from(count.max(1))
    };
    let steps = 64;
    let offset = best(
        (0..steps).map(|i| period * f64::from(i) / f64::from(steps)),
        |offset| pulse(&curve, offset, period),
    )?;
    // Akorlar çoğunlukla ölçü başında değişir, kick de oraya düşer.
    let phases: [f64; 4] = std::array::from_fn(|i| offset + period * i as f64);
    let kick = shares(phases.map(|start| pulse(low, start, period * 4.0)));
    let chord = shares(phases.map(|start| chord_change(spectrum, start / fps, 60.0 / bpm)));
    let first = (0..4)
        .max_by(|&a, &b| (kick[a] + 2.0 * chord[a]).total_cmp(&(kick[b] + 2.0 * chord[b])))?;
    // Trampet ölçünün iki ve dördünde, yavaş hissedilen şarkıda üçündedir. Buna açıkça
    // uymayan "bir" yanlıştır: hızlı şarkıda bütün vuruşlar yarım vuruş yana kayar.
    let groove = groove(low, &spectrum.clap_onset, offset, period);
    let drums = (0..4).max_by(|&a, &b| groove[a].total_cmp(&groove[b]))?;
    let first = if groove[drums] - groove[first] > 0.18 {
        drums
    } else {
        first
    };
    let mut downbeat = phases[first];
    if downbeat >= period * 4.0 {
        downbeat -= period * 4.0;
    }
    // Yarısı kadar hızlı hissedilen şarkıda ölçü sekiz vuruştur; iki yarıdan kick'in sert olduğu başlangıçtır.
    if bpm > SLOW_ABOVE {
        let half = |start: f64| {
            pulse(low, start, period * 8.0) + pulse(&spectrum.clap_onset, start, period * 8.0) * 0.3
        };
        if half(downbeat + period * 4.0) > half(downbeat) * 1.15 {
            downbeat += period * 4.0;
        }
    }

    let on_grid = pulse(&curve, offset, period);
    let off_grid = pulse(&curve, offset + period * 0.25 + period * 0.125, period);
    let deviation = (energy / curve.len() as f64).sqrt();
    Some(Tempo {
        bpm,
        first_bar: downbeat / fps,
        confidence: (((on_grid - off_grid) / (deviation * 2.0)) as f32).clamp(0.0, 1.0),
    })
}

/// Dört vuruştan her biri "bir" olsaydı davullar ne kadar yerinde dururdu?
fn groove(low: &[f32], clap: &[f32], offset: f64, period: f64) -> [f64; 4] {
    // Her vuruşun çevresindeki en sert an; tek tük patlamalar sonucu çekmesin diye tavanlıdır.
    let hits = |curve: &[f32]| {
        let mut peaks: Vec<f32> = Vec::new();
        let mut at = offset;
        while at < curve.len() as f64 - 1.0 {
            let from = (at - 2.6).max(0.0) as usize;
            let to = ((at + 3.6) as usize + 1).min(curve.len());
            peaks.push(curve[from..to].iter().fold(0.0, |a, &b| a.max(b)));
            at += period;
        }
        let mut sorted = peaks.clone();
        sorted.sort_by(f32::total_cmp);
        let top = f64::from(sorted.get(sorted.len() * 9 / 10).copied().unwrap_or(0.0)).max(1e-9);
        let (mut sums, mut counts) = ([0f64; 4], [0f64; 4]);
        for (i, &peak) in peaks.iter().enumerate() {
            sums[i % 4] += (f64::from(peak) / top).min(1.0);
            counts[i % 4] += 1.0;
        }
        std::array::from_fn::<f64, 4, _>(|i| sums[i] / counts[i].max(1.0))
    };
    let (kick, clap) = (hits(low), hits(clap));
    let mean = kick.iter().sum::<f64>() / 4.0;
    std::array::from_fn(|first| {
        let snare = |beat: usize| clap[(first + beat) % 4];
        let normal = (snare(1) + snare(3)) / 2.0 - (snare(0) + snare(2)) / 2.0;
        let half = snare(2) - (snare(0) + snare(1) + snare(3)) / 3.0;
        normal.max(half) + 0.6 * (kick[first] - mean)
    })
}

fn shares(values: [f64; 4]) -> [f64; 4] {
    let total = values.iter().sum::<f64>().max(1e-12);
    values.map(|value| value / total)
}

/// Her ölçüde aynı vuruşun öncesiyle sonrasındaki notalar ortalama ne kadar farklı?
fn chord_change(spectrum: &Spectrum, start: f64, beat: f64) -> f64 {
    let fps = spectrum.chroma_fps;
    let notes = |from: f64, to: f64| {
        let len = spectrum.chroma.len();
        let from = ((from.max(0.0) * fps).round() as usize).min(len);
        let to = ((to.max(0.0) * fps).round() as usize).clamp(from, len);
        let mut sum = [0f32; 12];
        for frame in &spectrum.chroma[from..to] {
            for (total, value) in sum.iter_mut().zip(frame) {
                *total += value;
            }
        }
        let norm = sum.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
        sum.map(|x| x / norm)
    };
    let (mut total, mut count, mut at) = (0f64, 0u32, start);
    while at + beat * 2.0 < spectrum.chroma.len() as f64 / fps {
        let (before, after) = (
            notes(at - beat * 1.5, at - 0.1),
            notes(at + 0.1, at + beat * 1.5),
        );
        let gap: f32 = before
            .iter()
            .zip(&after)
            .map(|(a, b)| (a - b) * (a - b))
            .sum();
        total += f64::from(gap.sqrt());
        count += 1;
        at += beat * 4.0;
    }
    total / f64::from(count.max(1))
}

fn best(values: impl Iterator<Item = f64>, score: impl Fn(f64) -> f64) -> Option<f64> {
    values
        .map(|value| (value, score(value)))
        .filter(|(_, score)| score.is_finite())
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(value, _)| value)
}

/// Yarım saniyelik yerel ortalamayı çıkarır, yalnızca sivri yerler kalır.
fn flatten(curve: &[f32], fps: f64) -> Vec<f32> {
    let reach = (fps * 0.25) as usize;
    let mut sums = Vec::with_capacity(curve.len() + 1);
    let mut total = 0f64;
    sums.push(0.0);
    for &value in curve {
        total += f64::from(value);
        sums.push(total);
    }
    (0..curve.len())
        .map(|i| {
            let (from, to) = (i.saturating_sub(reach), (i + reach + 1).min(curve.len()));
            let mean = (sums[to] - sums[from]) / (to - from) as f64;
            (f64::from(curve[i]) - mean).max(0.0) as f32
        })
        .collect()
}

/// Verilen frekanstaki (devir/örnek) Fourier bileşeninin gücü ve evresi.
fn phasor(signal: &[f32], frequency: f64) -> (f64, f64) {
    let (sin, cos) = (2.0 * PI * frequency).sin_cos();
    let (mut c, mut s, mut re, mut im) = (1.0f64, 0.0f64, 0.0f64, 0.0f64);
    for &value in signal {
        let value = f64::from(value);
        re += value * c;
        im += value * s;
        (c, s) = (c * cos - s * sin, c * sin + s * cos);
    }
    (
        (re * re + im * im).sqrt() / signal.len() as f64,
        im.atan2(re),
    )
}
