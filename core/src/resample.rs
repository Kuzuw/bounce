//! Pencereli sinc ile örnekleme hızı değiştirme (tek kanal).

use std::f64::consts::PI;

pub fn resample(input: &[f32], from: u32, to: u32, crossings: usize) -> Vec<f32> {
    resample_fine(input, from, to, crossings, 256)
}

/// `phases`: iki örneğin arası kaç yere bölünür. Oran sade değilse (şarkı yavaşlatma) 256 yer
/// duyulur bir hışırtı bırakır.
pub fn resample_fine(
    input: &[f32],
    from: u32,
    to: u32,
    crossings: usize,
    phases: usize,
) -> Vec<f32> {
    if from == to || input.is_empty() {
        return input.to_vec();
    }
    let ratio = f64::from(from) / f64::from(to);
    // Hız düşerken yeni Nyquist'in üstü süzülür, yoksa katlanma olur.
    let cutoff = (1.0 / ratio).min(1.0) * 0.95;
    let reach = (crossings as f64 / cutoff).ceil() as usize;
    let taps = reach * 2;

    let mut table = vec![0f32; phases * taps];
    for phase in 0..phases {
        let offset = phase as f64 / phases as f64;
        let row = &mut table[phase * taps..(phase + 1) * taps];
        let mut sum = 0.0;
        for (i, tap) in row.iter_mut().enumerate() {
            let t = i as f64 - (reach as f64 - 1.0) - offset;
            let x = PI * t * cutoff;
            let sinc = if x.abs() < 1e-9 { 1.0 } else { x.sin() / x };
            let window = 0.5 + 0.5 * (PI * (t / reach as f64).clamp(-1.0, 1.0)).cos();
            *tap = (sinc * window) as f32;
            sum += f64::from(*tap);
        }
        for tap in row {
            *tap /= sum as f32;
        }
    }

    let length = (input.len() as f64 / ratio).floor() as usize;
    (0..length)
        .map(|n| {
            let position = n as f64 * ratio;
            let base = position.floor();
            let phase = (((position - base) * phases as f64) as usize).min(phases - 1);
            let row = &table[phase * taps..(phase + 1) * taps];
            let start = base as isize - (reach as isize - 1);
            if start >= 0 && start as usize + taps <= input.len() {
                let part = &input[start as usize..start as usize + taps];
                dot(part, row)
            } else {
                row.iter()
                    .enumerate()
                    .map(|(i, tap)| {
                        let at = start + i as isize;
                        if at >= 0 {
                            input.get(at as usize).copied().unwrap_or(0.0) * tap
                        } else {
                            0.0
                        }
                    })
                    .sum()
            }
        })
        .collect()
}

/// Sekiz şeritli toplam: derleyici bunu SIMD'e çevirebilir.
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut lanes = [0f32; 8];
    let (a8, b8) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f32 = a8
        .remainder()
        .iter()
        .zip(b8.remainder())
        .map(|(x, y)| x * y)
        .sum();
    for (x, y) in a8.zip(b8) {
        for i in 0..8 {
            lanes[i] += x[i] * y[i];
        }
    }
    lanes.iter().sum::<f32>() + rest
}
