use bounce_core::{stems::separate, Audio};

fn tone(rate: u32, channels: usize, seconds: usize, hz: f32, level: f32) -> Audio {
    let samples = (0..rate as usize * seconds)
        .flat_map(|i| {
            let value = (hz * i as f32 / rate as f32 * std::f32::consts::TAU).sin() * level;
            std::iter::repeat_n(value, channels)
        })
        .collect();
    Audio {
        rate,
        channels,
        samples,
    }
}

/// Şarkı 48 kHz, ayırıcı 44,1 kHz çalışsa da vokal altyapıdan temizlenir.
#[test]
fn removes_the_vocal_across_rates() {
    let (beat, voice) = (
        tone(48_000, 2, 3, 110.0, 0.4),
        tone(48_000, 2, 3, 700.0, 0.3),
    );
    let song = Audio {
        samples: beat
            .samples
            .iter()
            .zip(&voice.samples)
            .map(|(a, b)| a + b)
            .collect(),
        ..beat.clone()
    };
    let (vocal, rest) = separate(&song, &tone(44_100, 2, 3, 700.0, 0.3));
    assert_eq!((rest.rate, rest.channels), (48_000, 2));
    assert_eq!(rest.samples.len(), song.samples.len());
    let middle = 48_000..240_000;
    let worst = rest.samples[middle.clone()]
        .iter()
        .zip(&beat.samples[middle])
        .map(|(a, b)| (a - b).abs())
        .fold(0f32, f32::max);
    assert!(worst < 0.003, "{worst}");
    // İki dosya toplanınca şarkının kendisi.
    assert!(song
        .samples
        .iter()
        .zip(vocal.samples.iter().zip(&rest.samples))
        .all(|(s, (v, r))| (s - v - r).abs() < 1e-5));
}

/// Vokal birkaç örnek kısa ya da tek kanal gelirse de çalışır.
#[test]
fn a_shorter_mono_vocal_is_fine() {
    let song = tone(44_100, 2, 2, 200.0, 0.5);
    let mut voice = tone(44_100, 1, 2, 200.0, 0.5);
    voice.samples.truncate(80_000);
    let (_, rest) = separate(&song, &voice);
    assert_eq!(rest.samples.len(), song.samples.len());
    assert!(rest.samples[20_000..150_000].iter().all(|s| s.abs() < 1e-4));
}
