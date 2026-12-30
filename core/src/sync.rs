//! Telefon çekimindeki sesi şarkının içinde bulur: çekimin başı şarkının kaçıncı saniyesi?
//! Hoparlörden kaydedilmiş, gürültülü ve kısık ses yeterlidir.

use crate::{
    fft::{hann, RealFft},
    resample::resample,
};

const RATE: u32 = 11_025;
const SIZE: usize = 512;
const HOP: usize = 128;
const BANDS: usize = 16;
/// Uzun çekimde ilk iki dakika yeter.
const LONGEST: usize = 120 * RATE as usize;
/// En az bu kadar üst üste gelmeyen eşleşme sayılmaz.
const SHORTEST: f64 = 2.5;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Match {
    /// Çekimin ilk anına karşılık gelen şarkı saniyesi; çekim erken başladıysa eksi.
    pub at: f64,
    /// Tesadüften kaç kat uzak; 8'in altı güvenilmez.
    pub sure: f64,
}

pub fn fps() -> f64 {
    f64::from(RATE) / HOP as f64
}

type Frame = [f32; BANDS];

/// Her bantta sesin ne kadar yükseldiği. Oda, mikrofon ve ses ayarı farkı bantların
/// seviyesini değiştirir ama yükselişlerin zamanını değiştirmez.
fn rises(mono: &[f32], rate: u32) -> Vec<Frame> {
    let signal = resample(mono, rate, RATE, 6);
    let window = hann(SIZE);
    let mut fft = RealFft::new(SIZE);
    let (mut frame, mut power) = (vec![0f32; SIZE], vec![0f32; SIZE / 2 + 1]);
    // 120 Hz - 5 kHz: telefon hoparlörünün de mikrofonunun da duyduğu aralık.
    let bin = |hz: f32| (hz * SIZE as f32 / RATE as f32).round() as usize;
    let mut edges: Vec<usize> = (0..=BANDS)
        .map(|i| bin(120.0 * (5000.0f32 / 120.0).powf(i as f32 / BANDS as f32)))
        .collect();
    for i in 1..edges.len() {
        edges[i] = edges[i].max(edges[i - 1] + 1);
    }
    let floor = 1e-6 * SIZE as f32;
    let mut last: Option<Frame> = None;
    let mut out: Vec<Frame> = signal
        .windows(SIZE)
        .step_by(HOP)
        .map(|part| {
            for ((slot, sample), weight) in frame.iter_mut().zip(part).zip(&window) {
                *slot = sample * weight;
            }
            fft.power(&frame, &mut power);
            let mut level = [0f32; BANDS];
            for (band, slot) in level.iter_mut().enumerate() {
                *slot = (power[edges[band]..edges[band + 1]].iter().sum::<f32>() + floor).ln();
            }
            let mut rise = [0f32; BANDS];
            if let Some(last) = last {
                for (slot, (now, before)) in rise.iter_mut().zip(level.iter().zip(&last)) {
                    *slot = (now - before).clamp(0.0, 3.0);
                }
            }
            last = Some(level);
            rise
        })
        .collect();
    // Bant bant ortalama 0, yayılım 1.
    let count = out.len().max(1) as f32;
    for band in 0..BANDS {
        let mean = out.iter().map(|frame| frame[band]).sum::<f32>() / count;
        let spread = (out
            .iter()
            .map(|frame| (frame[band] - mean).powi(2))
            .sum::<f32>()
            / count)
            .sqrt()
            .max(1e-3);
        for frame in &mut out {
            frame[band] = (frame[band] - mean) / spread;
        }
    }
    out
}

fn likeness(song: &[Frame], take: &[Frame]) -> f32 {
    song.iter()
        .zip(take)
        .map(|(a, b)| a.iter().zip(b).map(|(x, y)| x * y).sum::<f32>())
        .sum()
}

pub fn find(song: &[f32], song_rate: u32, take: &[f32], take_rate: u32) -> Option<Match> {
    let most = LONGEST / RATE as usize * take_rate as usize;
    let song = rises(song, song_rate);
    let take = rises(&take[..take.len().min(most)], take_rate);
    let least = (SHORTEST * fps()) as usize;
    if song.len() < least || take.len() < least {
        return None;
    }
    // Kayma: çekimin ilk karesi şarkının hangi karesine denk geliyor?
    let first = -((take.len() - least) as isize);
    let shifts = (song.len() - least) as isize - first + 1;
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get().min(8));
    let chunk = (shifts as usize).div_ceil(threads);
    let mut scores = vec![0f32; shifts as usize];
    std::thread::scope(|scope| {
        for (part, slots) in scores.chunks_mut(chunk).enumerate() {
            let (song, take) = (&song, &take);
            scope.spawn(move || {
                for (i, slot) in slots.iter_mut().enumerate() {
                    let shift = first + (part * chunk + i) as isize;
                    let (from, skip) = (shift.max(0) as usize, (-shift).max(0) as usize);
                    let length = (song.len() - from).min(take.len() - skip);
                    // Az örtüşen uçlar tesadüfen yüksek çıkmasın diye karekökle bölünür.
                    *slot = likeness(&song[from..from + length], &take[skip..skip + length])
                        / ((length * BANDS) as f32).sqrt();
                }
            });
        }
    });
    let (best, &peak) = scores
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))?;
    let mean = scores.iter().sum::<f32>() / scores.len() as f32;
    let spread = (scores
        .iter()
        .map(|score| (score - mean).powi(2))
        .sum::<f32>()
        / scores.len() as f32)
        .sqrt()
        .max(1e-6);
    // Tepenin iki yanından parabolle kareler arası konum.
    let side = |step: isize| {
        scores
            .get((best as isize + step) as usize)
            .copied()
            .unwrap_or(0.0)
    };
    let bend = side(-1) - 2.0 * peak + side(1);
    let nudge = if bend < 0.0 {
        (0.5 * (side(-1) - side(1)) / bend).clamp(-0.5, 0.5)
    } else {
        0.0
    };
    Some(Match {
        at: (first as f64 + best as f64 + f64::from(nudge)) / fps(),
        sure: f64::from((peak - mean) / spread),
    })
}
