//! ITU-R BS.1770 / EBU R128 tümleşik ses yüksekliği, tepe ve patlama sayımı.

use crate::Audio;
use std::f64::consts::PI;

#[derive(Clone, Copy, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Loudness {
    /// Sessiz dosyada `None`.
    pub lufs: Option<f32>,
    pub peak_db: f32,
    /// Tavana art arda en az üç örnek yapışan yer sayısı.
    pub clips: u32,
}

#[derive(Clone, Copy)]
struct Biquad {
    b: [f64; 3],
    a: [f64; 2],
}

fn shelf(rate: f64) -> Biquad {
    let (f0, gain, q) = (
        1_681.974_450_955_533,
        3.999_843_853_973_347,
        0.707_175_236_955_419_6,
    );
    let k = (PI * f0 / rate).tan();
    let vh = 10f64.powf(gain / 20.0);
    let vb = vh.powf(0.499_666_774_154_541_6);
    let a0 = 1.0 + k / q + k * k;
    Biquad {
        b: [
            (vh + vb * k / q + k * k) / a0,
            2.0 * (k * k - vh) / a0,
            (vh - vb * k / q + k * k) / a0,
        ],
        a: [2.0 * (k * k - 1.0) / a0, (1.0 - k / q + k * k) / a0],
    }
}

fn highpass(rate: f64) -> Biquad {
    let (f0, q) = (38.135_470_876_024_44, 0.500_327_037_323_877_3);
    let k = (PI * f0 / rate).tan();
    let a0 = 1.0 + k / q + k * k;
    Biquad {
        b: [1.0, -2.0, 1.0],
        a: [2.0 * (k * k - 1.0) / a0, (1.0 - k / q + k * k) / a0],
    }
}

pub fn measure(audio: &Audio) -> Loudness {
    let rate = f64::from(audio.rate);
    let channels = audio.channels.max(1);
    let hop = (rate * 0.1) as usize;
    let (first, second) = (shelf(rate), highpass(rate));

    let mut energy = vec![0f64; audio.frames() / hop.max(1)];
    let (mut peak, mut clips) = (0f32, 0u32);
    for channel in 0..channels {
        let (mut s1, mut s2, mut h1, mut h2) = (0f64, 0f64, 0f64, 0f64);
        let mut stuck = 0u32;
        let mut samples = audio
            .samples
            .get(channel..)
            .unwrap_or(&[])
            .iter()
            .step_by(channels);
        for slot in 0..=energy.len() {
            let mut sum = 0f64;
            for &sample in samples.by_ref().take(hop) {
                let level = sample.abs();
                peak = peak.max(level);
                stuck = if level >= 0.999 { stuck + 1 } else { 0 };
                clips += u32::from(stuck == 3);

                let x = f64::from(sample);
                let y = first.b[0] * x + s1;
                s1 = first.b[1] * x - first.a[0] * y + s2;
                s2 = first.b[2] * x - first.a[1] * y;
                let z = second.b[0] * y + h1;
                h1 = second.b[1] * y - second.a[0] * z + h2;
                h2 = second.b[2] * y - second.a[1] * z;
                sum += z * z;
            }
            if let Some(total) = energy.get_mut(slot) {
                *total += sum;
            }
        }
    }

    Loudness {
        lufs: gated(&energy, hop),
        peak_db: 20.0 * peak.max(1e-6).log10(),
        clips,
    }
}

/// 400 ms'lik, %75 örtüşen bloklar; önce -70 LUFS, sonra göreli -10 LU eşiği.
fn gated(energy: &[f64], hop: usize) -> Option<f32> {
    let to_lufs = |power: f64| -0.691 + 10.0 * power.log10();
    let blocks: Vec<f64> = energy
        .windows(4)
        .map(|four| four.iter().sum::<f64>() / (4 * hop) as f64)
        .filter(|&power| power > 0.0 && to_lufs(power) > -70.0)
        .collect();
    let mean = |values: &[f64]| values.iter().sum::<f64>() / values.len() as f64;
    if blocks.is_empty() {
        return None;
    }
    let gate = to_lufs(mean(&blocks)) - 10.0;
    let loud: Vec<f64> = blocks.into_iter().filter(|&p| to_lufs(p) > gate).collect();
    (!loud.is_empty()).then(|| to_lufs(mean(&loud)) as f32)
}
