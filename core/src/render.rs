//! Editördeki kesim listesinden ses üretme ve WAV yazma. Orijinal ses değişmez.

use crate::Audio;

#[derive(Clone, Copy, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Clip {
    pub start: f64,
    pub end: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub gain_db: f32,
    #[cfg_attr(feature = "serde", serde(default))]
    pub fade_in: f64,
    #[cfg_attr(feature = "serde", serde(default))]
    pub fade_out: f64,
}

/// Kesim yerlerinde tık sesi olmasın diye her parçanın ucundaki en kısa geçiş.
pub const DECLICK: f64 = 0.003;

pub fn render(audio: &Audio, clips: &[Clip]) -> Audio {
    let (rate, channels) = (f64::from(audio.rate), audio.channels);
    let frame = |seconds: f64| ((seconds * rate).round().max(0.0) as usize).min(audio.frames());
    let total: usize = clips
        .iter()
        .map(|clip| frame(clip.end).saturating_sub(frame(clip.start)))
        .sum();
    let mut samples = Vec::with_capacity(total * channels);
    for (i, clip) in clips.iter().enumerate() {
        let (from, to) = (frame(clip.start), frame(clip.end));
        if to <= from {
            continue;
        }
        // Kaynakta da bitişik olan iki parça arasında geçişe gerek yoktur.
        let joins = |a: &Clip, b: &Clip| {
            frame(a.end) == frame(b.start) && (a.gain_db - b.gain_db).abs() < 0.01
        };
        let after = i > 0 && joins(&clips[i - 1], clip);
        let before = clips.get(i + 1).is_some_and(|next| joins(clip, next));
        let length = to - from;
        let edge = |fade: f64, joined: bool| {
            let fade = if joined { fade } else { fade.max(DECLICK) };
            ((fade * rate) as usize).min(length)
        };
        let (rise, fall) = (edge(clip.fade_in, after), edge(clip.fade_out, before));
        let gain = 10f32.powf(clip.gain_db / 20.0);
        let source = &audio.samples[from * channels..to * channels];
        for (n, values) in source.chunks_exact(channels).enumerate() {
            let left = length - 1 - n;
            let mut level = gain;
            if n < rise {
                level *= n as f32 / rise as f32;
            }
            if left < fall {
                level *= left as f32 / fall as f32;
            }
            samples.extend(values.iter().map(|value| value * level));
        }
    }
    Audio {
        rate: audio.rate,
        channels,
        samples,
    }
}

/// `bits` 16 veya 24. 16 bitte yuvarlama hatası gürültüye çevrilir (TPDF dither).
pub fn wav(audio: &Audio, bits: u16) -> Vec<u8> {
    let bytes = usize::from(bits / 8);
    let data = audio.samples.len() * bytes;
    let align = audio.channels * bytes;
    let mut out = Vec::with_capacity(44 + data);
    out.extend(b"RIFF");
    out.extend((36 + data as u32).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend((audio.channels as u16).to_le_bytes());
    out.extend(audio.rate.to_le_bytes());
    out.extend((audio.rate * align as u32).to_le_bytes());
    out.extend((align as u16).to_le_bytes());
    out.extend(bits.to_le_bytes());
    out.extend(b"data");
    out.extend((data as u32).to_le_bytes());

    let mut seed = 0x2545_F491u32;
    let mut noise = || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        seed as f32 / u32::MAX as f32
    };
    for &sample in &audio.samples {
        let sample = sample.clamp(-1.0, 1.0);
        if bits == 16 {
            let dither = noise() - noise();
            let value = (sample * 32_767.0 + dither).round();
            out.extend((value.clamp(-32_768.0, 32_767.0) as i16).to_le_bytes());
        } else {
            let value = (f64::from(sample) * 8_388_607.0).round() as i32;
            out.extend(&value.to_le_bytes()[..3]);
        }
    }
    out
}
