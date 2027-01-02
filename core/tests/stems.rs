use bounce_core::{
    stems::{four, separate},
    Audio,
};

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

/// Dört parça da yerini bulur; melodi kalan her şeydir ve toplam şarkının kendisidir.
#[test]
fn four_parts_add_up_to_the_song() {
    let tones = [(700.0, 0.2), (150.0, 0.2), (55.0, 0.2), (330.0, 0.2)];
    let make = |rate, (hz, level)| tone(rate, 2, 3, hz, level);
    let mut song = make(48_000, tones[0]);
    for part in &tones[1..] {
        for (all, one) in song.samples.iter_mut().zip(make(48_000, *part).samples) {
            *all += one;
        }
    }
    let [vocal, drums, bass] = [0, 1, 2].map(|i| make(44_100, tones[i]));
    let parts = four(&song, &vocal, &drums, &bass);
    for (part, wanted) in parts.iter().zip(tones) {
        let wanted = make(48_000, wanted);
        assert_eq!(part.samples.len(), song.samples.len());
        let worst = (48_000..240_000)
            .map(|i| (part.samples[i] - wanted.samples[i]).abs())
            .fold(0f32, f32::max);
        assert!(worst < 0.003, "{worst}");
    }
    for (i, sample) in song.samples.iter().enumerate() {
        let sum: f32 = parts.iter().map(|part| part.samples[i]).sum();
        assert!((sample - sum).abs() < 1e-5);
    }
}
