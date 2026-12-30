//! Gerçel sinyal için hızlı Fourier dönüşümü (2'nin kuvveti boylar).

use std::f32::consts::PI;

pub struct RealFft {
    half: usize,
    order: Vec<u32>,
    twiddle: Vec<(f32, f32)>,
    split: Vec<(f32, f32)>,
    re: Vec<f32>,
    im: Vec<f32>,
}

impl RealFft {
    pub fn new(size: usize) -> Self {
        assert!(size.is_power_of_two() && size >= 4);
        let half = size / 2;
        let bits = half.trailing_zeros();
        let unit = |k: usize, n: usize| {
            let angle = -2.0 * PI * k as f32 / n as f32;
            (angle.cos(), angle.sin())
        };
        Self {
            half,
            order: (0..half as u32)
                .map(|i| i.reverse_bits() >> (32 - bits))
                .collect(),
            twiddle: (0..half / 2).map(|k| unit(k, half)).collect(),
            split: (0..=half).map(|k| unit(k, size)).collect(),
            re: vec![0.0; half],
            im: vec![0.0; half],
        }
    }

    /// `power` içine 0..=N/2 kutularının gücünü (genliğin karesi) yazar.
    pub fn power(&mut self, input: &[f32], power: &mut [f32]) {
        let half = self.half;
        assert!(input.len() == half * 2 && power.len() == half + 1);
        for (i, &from) in self.order.iter().enumerate() {
            self.re[i] = input[from as usize * 2];
            self.im[i] = input[from as usize * 2 + 1];
        }

        let mut len = 2;
        while len <= half {
            let step = half / len;
            let mid = len / 2;
            for (re, im) in self
                .re
                .chunks_exact_mut(len)
                .zip(self.im.chunks_exact_mut(len))
            {
                let (re_a, re_b) = re.split_at_mut(mid);
                let (im_a, im_b) = im.split_at_mut(mid);
                for k in 0..mid {
                    let (c, s) = self.twiddle[k * step];
                    let (x, y) = (re_b[k] * c - im_b[k] * s, re_b[k] * s + im_b[k] * c);
                    re_b[k] = re_a[k] - x;
                    im_b[k] = im_a[k] - y;
                    re_a[k] += x;
                    im_a[k] += y;
                }
            }
            len *= 2;
        }

        // Yarı boy karmaşık sonuçtan gerçel sinyalin tayfını ayır.
        for (k, out) in power.iter_mut().enumerate() {
            let (a, b) = (k % half, (half - k) % half);
            let (er, ei) = (
                0.5 * (self.re[a] + self.re[b]),
                0.5 * (self.im[a] - self.im[b]),
            );
            let (or, oi) = (
                0.5 * (self.im[a] + self.im[b]),
                0.5 * (self.re[b] - self.re[a]),
            );
            let (c, s) = self.split[k];
            let (x, y) = (er + or * c - oi * s, ei + or * s + oi * c);
            *out = x * x + y * y;
        }
    }
}

pub fn hann(size: usize) -> Vec<f32> {
    (0..size)
        .map(|i| 0.5 - 0.5 * (2.0 * PI * i as f32 / size as f32).cos())
        .collect()
}
