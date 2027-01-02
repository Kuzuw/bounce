use bounce_core::{
    loudness::measure,
    sound::{apply, level, Sound},
    Audio,
};

const RATE: u32 = 44_100;

/// Testere dişi; ikinci yarıları kısık.
fn wave(n: usize, step: usize, loud: f64) -> f32 {
    let shape = ((n * step) % 200) as f64 / 100.0 - 1.0;
    (loud * shape * if n % 9000 < 4500 { 1.0 } else { 0.2 }) as f32
}

fn stereo(frames: usize, make: impl Fn(usize) -> [f32; 2]) -> Audio {
    Audio {
        rate: RATE,
        channels: 2,
        samples: (0..frames).flat_map(make).collect(),
    }
}

fn tone(hz: f64, loud: f64, seconds: f64) -> Audio {
    stereo((seconds * f64::from(RATE)) as usize, |n| {
        let x = (std::f64::consts::TAU * hz * n as f64 / f64::from(RATE)).sin() * loud;
        [x as f32; 2]
    })
}

fn rms(audio: &Audio) -> f64 {
    let middle = &audio.samples[audio.samples.len() / 4..audio.samples.len() * 3 / 4];
    let power: f64 = middle.iter().map(|&x| f64::from(x).powi(2)).sum();
    10.0 * (power / middle.len() as f64).log10()
}

/// Çalarken duyulan (ui/js/sound.js) ile dosyaya çıkan aynı olmalı.
/// Sayılar: node scripts/ses_ornek.mjs
#[test]
fn export_matches_what_is_heard() {
    let audio = stereo(30_000, |n| [wave(n, 3, 0.8), wave(n, 7, 0.5)]);
    let sound = Sound {
        bass: 5.0,
        mid: -3.0,
        treble: 4.0,
        reverb: 0.4,
        gain_db: 6.0,
        speed: 1.0,
    };
    let out = apply(&audio, &sound);
    for (n, left, right) in [
        (780, 0.141629, -0.072898),
        (4397, 0.520454, 0.272823),
        (8014, 0.056899, -0.038450),
        (11631, -0.099272, -0.194115),
        (15248, 0.109050, 0.211182),
        (18865, 0.355059, -0.112625),
        (22482, -0.223160, 0.246132),
        (26099, -0.014730, 0.188203),
        (29716, 0.267353, -0.274617),
    ] {
        let heard: [f64; 2] = [left, right];
        for (side, heard) in heard.iter().enumerate() {
            let written = f64::from(out.samples[n * 2 + side]);
            assert!(
                (written - heard).abs() < 2e-5,
                "{n} {side}: {written} {heard}"
            );
        }
    }
}

#[test]
fn untouched_sound_stays_the_same() {
    let audio = tone(440.0, 0.99, 0.5);
    assert_eq!(apply(&audio, &Sound::default()).samples, audio.samples);
}

#[test]
fn bands_move_only_their_part() {
    let changed = |hz, sound: Sound| {
        let audio = tone(hz, 0.05, 1.0);
        rms(&apply(&audio, &sound)) - rms(&audio)
    };
    let bass = Sound {
        bass: 6.0,
        ..Sound::default()
    };
    let treble = Sound {
        treble: -6.0,
        ..Sound::default()
    };
    let mid = Sound {
        mid: 6.0,
        ..Sound::default()
    };
    assert!((changed(40.0, bass) - 6.0).abs() < 0.5);
    assert!(changed(3000.0, bass).abs() < 0.2);
    assert!((changed(15_000.0, treble) + 6.0).abs() < 0.5);
    assert!(changed(300.0, treble).abs() < 0.2);
    assert!((changed(1000.0, mid) - 6.0).abs() < 0.1);
}

#[test]
fn ceiling_holds_and_target_is_reached() {
    // Ara sıra sert vuran, geri kalanı kısık bir ses.
    let audio = stereo(RATE as usize * 8, |n| {
        let hit = if n % 22_050 < 900 { 0.9 } else { 0.12 };
        let x = (n as f64 * 0.05).sin() * hit;
        [x as f32, (x * 0.8) as f32]
    });
    let found = level(&audio, &Sound::default(), Some(-12.0));
    assert!(
        (found.loudness.lufs.unwrap() + 12.0).abs() < 0.3,
        "{:?}",
        found.loudness
    );
    assert!(found.loudness.peak_db <= -0.99);
    let out = apply(
        &audio,
        &Sound {
            gain_db: found.gain_db,
            ..Sound::default()
        },
    );
    assert_eq!(out.samples.len(), audio.samples.len());
    assert!((measure(&out).lufs.unwrap() - found.loudness.lufs.unwrap()).abs() < 1e-3);
    // Sessiz dosya ve ulaşılamayan hedef takılmamalı.
    let silent = stereo(50_000, |_| [0.0; 2]);
    assert!(level(&silent, &Sound::default(), Some(-9.0))
        .loudness
        .lufs
        .is_none());
    assert!(level(&audio, &Sound::default(), Some(20.0)).gain_db <= 24.0);
}

#[test]
fn slowing_makes_it_longer_and_lower() {
    let audio = tone(1000.0, 0.5, 2.0);
    let slow = apply(
        &audio,
        &Sound {
            speed: 0.85,
            ..Sound::default()
        },
    );
    assert!((slow.seconds() - 2.0 / 0.85).abs() < 0.01);
    // 850 Hz'lik bir ses çıkmalı ve başka bir şey kalmamalı.
    let (mut sin, mut cos, mut rest) = (0.0, 0.0, 0.0);
    let all: Vec<f64> = slow
        .samples
        .iter()
        .step_by(2)
        .map(|&x| f64::from(x))
        .collect();
    let part = &all[5_000..5_000 + 44_100];
    let at = |n: usize| (std::f64::consts::TAU * 850.0 * n as f64 / f64::from(RATE)).sin_cos();
    for (n, x) in part.iter().enumerate() {
        sin += x * at(n).0 * 2.0 / 44_100.0;
        cos += x * at(n).1 * 2.0 / 44_100.0;
    }
    for (n, x) in part.iter().enumerate() {
        rest += (x - sin * at(n).0 - cos * at(n).1).powi(2) / 44_100.0;
    }
    assert!((sin.hypot(cos) - 0.5).abs() < 0.005);
    assert!(
        10.0 * (rest / 0.125).log10() < -70.0,
        "{}",
        10.0 * (rest / 0.125).log10()
    );
}

#[test]
fn odd_input_does_not_crash() {
    let wild = Sound {
        bass: f64::NAN,
        mid: 900.0,
        treble: f64::INFINITY,
        reverb: 7.0,
        gain_db: 500.0,
        speed: 0.0,
    };
    for frames in [0, 1, 300] {
        let out = apply(&stereo(frames, |_| [0.5; 2]), &wild);
        assert!(out.samples.iter().all(|x| x.abs() <= 0.8913));
        level(&out, &wild, Some(-9.0));
    }
    let mono = Audio {
        rate: 96_000,
        channels: 1,
        samples: vec![0.3; 5_000],
    };
    assert_eq!(
        apply(
            &mono,
            &Sound {
                gain_db: 3.0,
                ..Sound::default()
            }
        )
        .samples
        .len(),
        5_000
    );
}

#[test]
#[ignore = "hız ölçümü"]
fn speed_of_a_whole_song() {
    let audio = tone(220.0, 0.3, 200.0);
    let sound = Sound {
        bass: 3.0,
        mid: 1.0,
        treble: 2.0,
        reverb: 0.3,
        speed: 0.85,
        ..Sound::default()
    };
    let started = std::time::Instant::now();
    level(&audio, &sound, None);
    println!("ölçüm {:?}", started.elapsed());
    let started = std::time::Instant::now();
    level(&audio, &sound, Some(-9.0));
    println!("hedef {:?}", started.elapsed());
}
