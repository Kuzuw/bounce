//! Hoparlörden çalıp telefonla kaydedilmiş gibi bozulmuş ses şarkıda yerini bulmalı.

use bounce_core::sync::find;

const RATE: u32 = 22_050;

struct Noise(u32);
impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

/// Rastgele notalar ve vuruşlar: her anı farklı bir şarkı.
fn song(seconds: usize, seed: u32) -> Vec<f32> {
    let mut noise = Noise(seed);
    let mut out = vec![0f32; seconds * RATE as usize];
    let mut at = 0;
    while at < out.len() {
        let hz = 180.0 * 2f32.powf((noise.next() + 1.0) * 2.0);
        let drum = noise.next() > 0.2;
        for i in 0..(RATE as usize / 3).min(out.len() - at) {
            let t = i as f32 / RATE as f32;
            out[at + i] += (hz * t * std::f32::consts::TAU).sin() * (-t * 6.0).exp() * 0.4;
            if drum {
                out[at + i] += noise.next() * (-t * 40.0).exp() * 0.4;
            }
        }
        at += (RATE as f32 * (0.12 + 0.1 * (noise.next() + 1.0))) as usize;
    }
    out
}

/// Yankı, tiz ve bas kaybı, gürültü, kendiliğinden kısılan ses.
fn phone(clean: &[f32], seed: u32) -> Vec<f32> {
    let mut noise = Noise(seed);
    let (mut low, mut high, mut gain) = (0f32, 0f32, 1f32);
    (0..clean.len())
        .map(|i| {
            let echo = |back: usize| i.checked_sub(back).map_or(0.0, |k| clean[k]);
            let room = clean[i] + 0.5 * echo(700) + 0.35 * echo(1900) + 0.2 * echo(4100);
            low += (room - low) * 0.5;
            high += (low - high) * 0.06;
            let heard = low - high;
            gain = (gain * (1.0 - heard.abs() * 0.0004) + 0.00002).clamp(0.2, 1.5);
            (heard * gain + noise.next() * 0.05).clamp(-0.35, 0.35)
        })
        .collect()
}

#[test]
fn finds_a_phone_take() {
    let song = song(90, 7);
    for (start, length) in [(12.34, 15.0), (61.7, 8.0), (0.0, 20.0)] {
        let from = (start * f64::from(RATE)) as usize;
        let take = phone(&song[from..from + (length * f64::from(RATE)) as usize], 3);
        let found = find(&song, RATE, &take, RATE).unwrap();
        assert!((found.at - start).abs() < 0.02, "{start}: {found:?}");
        assert!(found.sure > 8.0, "{start}: {found:?}");
    }
}

#[test]
fn a_take_may_start_before_the_song() {
    let song = song(60, 9);
    let mut clean = vec![0f32; 4 * RATE as usize];
    clean.extend_from_slice(&song[..12 * RATE as usize]);
    let found = find(&song, RATE, &phone(&clean, 5), RATE).unwrap();
    assert!((found.at + 4.0).abs() < 0.02, "{found:?}");
    assert!(found.sure > 8.0, "{found:?}");
}

#[test]
fn another_song_is_not_a_match() {
    let (song, other) = (song(90, 7), song(20, 1234));
    let found = find(&song, RATE, &phone(&other, 3), RATE).unwrap();
    assert!(found.sure < 6.5, "{found:?}");
    assert_eq!(find(&song, RATE, &other[..RATE as usize], RATE), None);
}
