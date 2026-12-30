//! Tempo, ton ve bölüm analizinin ortak girdisi: vuruş eğrisi, bas eğrisi, nota gücü.

use crate::fft::{hann, RealFft};
use crate::resample::resample;

pub const RATE: u32 = 22_050;
pub const HOP: usize = 256;
const SIZE: usize = 1024;
const BANDS: usize = 32;

pub const CHROMA_RATE: u32 = 5_512;
pub const CHROMA_HOP: usize = 1024;
const CHROMA_SIZE: usize = 4096;

pub struct Spectrum {
    /// Saniyede `fps` kez: seslerin ne kadar ani başladığı.
    pub onset: Vec<f32>,
    /// Aynısının yalnızca 150 Hz altı (kick, 808).
    pub low_onset: Vec<f32>,
    /// Aynısının yalnızca 1,5-6 kHz arası (trampet, el çırpma).
    pub clap_onset: Vec<f32>,
    /// Sekiz kaba bandın güçleri, bölüm benzerliği için.
    pub bands: Vec<[f32; 8]>,
    pub fps: f64,
    /// 12 notanın gücü, saniyede `chroma_fps` kez.
    pub chroma: Vec<[f32; 12]>,
    /// Aynısının yalnızca bas bölgesi (65-300 Hz).
    pub bass: Vec<[f32; 12]>,
    pub chroma_fps: f64,
}

pub fn analyze(mono: &[f32], rate: u32) -> Spectrum {
    let signal = resample(mono, rate, RATE, 6);
    let low = resample(&signal, RATE, CHROMA_RATE, 8);
    // İki dönüşüm birbirinden bağımsız, ayrı çekirdeklerde yürür.
    let ((onset, low_onset, clap_onset, bands), (chroma, bass)) = std::thread::scope(|scope| {
        let chroma = scope.spawn(|| chroma(&low));
        (onsets(&signal), chroma.join().expect("nota analizi"))
    });
    Spectrum {
        onset,
        low_onset,
        clap_onset,
        bands,
        fps: f64::from(RATE) / HOP as f64,
        chroma,
        bass,
        chroma_fps: f64::from(CHROMA_RATE) / CHROMA_HOP as f64,
    }
}

fn mel_edges() -> Vec<usize> {
    let mel = |hz: f32| 2595.0 * (1.0 + hz / 700.0).log10();
    let hz = |mel: f32| 700.0 * (10f32.powf(mel / 2595.0) - 1.0);
    let (low, high) = (mel(30.0), mel(10_000.0));
    let mut edges: Vec<usize> = (0..=BANDS)
        .map(|i| {
            let f = hz(low + (high - low) * i as f32 / BANDS as f32);
            (f * SIZE as f32 / RATE as f32).round() as usize
        })
        .collect();
    for i in 1..edges.len() {
        edges[i] = edges[i].max(edges[i - 1] + 1);
    }
    edges
}

type Onsets = (Vec<f32>, Vec<f32>, Vec<f32>, Vec<[f32; 8]>);

fn onsets(signal: &[f32]) -> Onsets {
    let (window, edges) = (hann(SIZE), mel_edges());
    let low_bands = edges
        .iter()
        .take_while(|&&bin| bin as f32 * RATE as f32 / (SIZE as f32) < 150.0)
        .count();
    let bin = |hz: f32| (hz * SIZE as f32 / RATE as f32) as usize;
    let clap_bins = bin(1_500.0)..bin(6_000.0);
    let mut fft = RealFft::new(SIZE);
    let mut frame = vec![0f32; SIZE];
    let mut power = vec![0f32; SIZE / 2 + 1];
    let mut previous = [0f32; BANDS];
    let (mut previous_low, mut previous_clap) = (0f32, 0f32);
    let count = signal.len() / HOP;
    let (mut onset, mut low, mut clap, mut bands) = (
        Vec::with_capacity(count),
        Vec::with_capacity(count),
        Vec::with_capacity(count),
        Vec::with_capacity(count),
    );
    for index in 0..count {
        // Çerçeve anın ortasına oturur, yoksa vuruşlar erken görünür.
        let start = (index * HOP) as isize - (SIZE / 2) as isize;
        for (i, slot) in frame.iter_mut().enumerate() {
            let at = start + i as isize;
            let sample = if at >= 0 {
                signal.get(at as usize)
            } else {
                None
            };
            *slot = sample.copied().unwrap_or(0.0) * window[i];
        }
        fft.power(&frame, &mut power);

        let (mut flux, mut low_energy, mut coarse) = (0f32, 0f32, [0f32; 8]);
        for band in 0..BANDS {
            let bins = &power[edges[band]..edges[band + 1].min(power.len())];
            let energy = bins.iter().sum::<f32>();
            coarse[band * 8 / BANDS] += energy;
            let level = (1.0 + 100.0 * energy).ln();
            let rise = (level - previous[band]).max(0.0);
            previous[band] = level;
            flux += rise;
            if band < low_bands {
                low_energy += energy;
            }
        }
        onset.push(flux);
        // Bas için genlik kullanılır; trampetin altındaki hafif gürültü kick sayılmasın.
        let level = low_energy.sqrt();
        low.push((level - previous_low).max(0.0));
        previous_low = level;
        let level = power[clap_bins.clone()].iter().sum::<f32>().sqrt();
        clap.push((level - previous_clap).max(0.0));
        previous_clap = level;
        bands.push(coarse);
    }
    (onset, low, clap, bands)
}

type Notes = (Vec<[f32; 12]>, Vec<[f32; 12]>);

fn chroma(signal: &[f32]) -> Notes {
    let window = hann(CHROMA_SIZE);
    let resolution = CHROMA_RATE as f32 / CHROMA_SIZE as f32;
    // Her kutunun notası; 65 Hz (C2) altı ve 2 kHz üstü tonu belirsizleştirir.
    let notes: Vec<Option<usize>> = (0..=CHROMA_SIZE / 2)
        .map(|bin| {
            let hz = bin as f32 * resolution;
            (65.0..2000.0).contains(&hz).then(|| {
                let midi = 69.0 + 12.0 * (hz / 440.0).log2();
                (midi.round() as usize) % 12
            })
        })
        .collect();
    let mut fft = RealFft::new(CHROMA_SIZE);
    let mut frame = vec![0f32; CHROMA_SIZE];
    let mut power = vec![0f32; CHROMA_SIZE / 2 + 1];
    (0..signal.len() / CHROMA_HOP)
        .map(|index| {
            let start = (index * CHROMA_HOP) as isize - (CHROMA_SIZE / 2) as isize;
            for (i, slot) in frame.iter_mut().enumerate() {
                let at = start + i as isize;
                let sample = if at >= 0 {
                    signal.get(at as usize)
                } else {
                    None
                };
                *slot = sample.copied().unwrap_or(0.0) * window[i];
            }
            fft.power(&frame, &mut power);
            let (mut sums, mut bass) = ([0f32; 12], [0f32; 12]);
            for bin in 1..power.len() - 1 {
                // Yalnızca tepeler nota sayılır; davulun yayvan gürültüsü elenir.
                if let Some(note) = notes[bin] {
                    if power[bin] > power[bin - 1] && power[bin] >= power[bin + 1] {
                        sums[note] += power[bin].sqrt();
                        if bin as f32 * resolution < 300.0 {
                            bass[note] += power[bin].sqrt();
                        }
                    }
                }
            }
            (sums, bass)
        })
        .unzip()
}
