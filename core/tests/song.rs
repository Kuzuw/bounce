//! Bilinen bir şarkı üretip analizin onu geri bulup bulmadığına bakar.

use bounce_core::analysis::{analyze, Key};
use bounce_core::cut::{phrases, trim, VocalOptions};
use bounce_core::loudness::measure;
use bounce_core::render::{render, wav, Clip};
use bounce_core::resample::resample;
use bounce_core::Audio;
use std::f32::consts::TAU;

const RATE: u32 = 44_100;

struct Noise(u32);
impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

/// Bölümler: (ölçü sayısı, davul gücü, akor gücü).
fn song(bpm: f64, root: i32, minor: bool, lead: f64, parts: &[(usize, f32, f32)]) -> Audio {
    let beat = 60.0 / bpm;
    let bars: usize = parts.iter().map(|part| part.0).sum();
    let frames = ((lead + bars as f64 * 4.0 * beat + 0.8) * f64::from(RATE)) as usize;
    let mut mono = vec![0f32; frames];
    let mut noise = Noise(7);
    let mut add = |at: f64, seconds: f64, voice: &mut dyn FnMut(f32, usize) -> f32| {
        let start = (at * f64::from(RATE)) as usize;
        for i in 0..(seconds * f64::from(RATE)) as usize {
            if let Some(slot) = mono.get_mut(start + i) {
                *slot += voice(i as f32 / RATE as f32, i);
            }
        }
    };
    let hz = |midi: i32| 440.0 * 2f32.powf((midi - 69) as f32 / 12.0);
    // i - VI - III - VII ya da I - V - vi - IV
    let chords: [(i32, bool); 4] = if minor {
        [(0, true), (8, false), (3, false), (10, false)]
    } else {
        [(0, false), (7, false), (9, true), (5, false)]
    };
    let mut bar = 0;
    for &(count, drums, pads) in parts {
        for _ in 0..count {
            let start = lead + bar as f64 * 4.0 * beat;
            let (step, sad) = chords[bar % 4];
            for note in [0, if sad { 3 } else { 4 }, 7] {
                let f = hz(48 + root + step + note);
                add(start, 4.0 * beat * 0.98, &mut |t, _| {
                    let shape = (t * 20.0).min(1.0);
                    pads * shape * (0.6 * (TAU * f * t).sin() + 0.25 * (TAU * 2.0 * f * t).sin())
                });
            }
            // Gerçek şarkılardaki gibi kökü bas çalar (E1-D#2 arası).
            let bass = hz(28 + (root + step - 4).rem_euclid(12));
            add(start, 4.0 * beat * 0.95, &mut |t, _| {
                let shape = (t * 40.0).min(1.0);
                pads * shape * (0.8 * (TAU * bass * t).sin() + 0.3 * (TAU * 2.0 * bass * t).sin())
            });
            for step in 0..8 {
                let at = start + f64::from(step) * beat / 2.0;
                if step == 0 || step == 3 || step == 4 {
                    add(at, 0.25, &mut |t, _| {
                        let pitch = 48.0 * t + 6.0 * (1.0 - (-t * 30.0).exp());
                        drums * 0.9 * (TAU * pitch).sin() * (-t * 14.0).exp()
                    });
                }
                if step == 2 || step == 6 {
                    add(at, 0.18, &mut |t, _| {
                        drums * 0.5 * noise.next() * (-t * 25.0).exp()
                    });
                }
                add(at, 0.05, &mut |t, _| {
                    drums * 0.15 * noise.next() * (-t * 90.0).exp()
                });
            }
            bar += 1;
        }
    }
    let peak = mono.iter().fold(0f32, |peak, x| peak.max(x.abs()));
    Audio {
        rate: RATE,
        channels: 2,
        samples: mono.iter().flat_map(|x| [x / peak * 0.8; 2]).collect(),
    }
}

const FORM: &[(usize, f32, f32)] = &[
    (8, 0.0, 0.10),
    (16, 0.5, 0.16),
    (16, 1.0, 0.3),
    (8, 0.0, 0.08),
];

#[test]
fn finds_tempo_and_grid() {
    for (bpm, lead) in [
        (140.0, 0.7),
        (92.0, 0.0),
        (128.0, 0.31),
        (174.0, 0.2),
        (75.5, 0.5),
        (110.0, 1.3),
    ] {
        let tempo = analyze(&song(bpm, 5, true, lead, FORM)).tempo.unwrap();
        println!("{bpm} -> {tempo:?}");
        let ratio = tempo.bpm / bpm;
        assert!(
            [0.5, 1.0, 2.0]
                .iter()
                .any(|r| (ratio / r - 1.0).abs() < 0.001),
            "{bpm} yerine {}",
            tempo.bpm
        );
        // Izgara vuruşa 15 ms'den yakın oturmalı.
        let beat = 60.0 / bpm.max(tempo.bpm);
        let off = ((tempo.first_bar - lead) / beat).rem_euclid(1.0);
        assert!(
            off.min(1.0 - off) * beat < 0.015,
            "{bpm}: {off} vuruş kaymış"
        );
    }
}

#[test]
fn finds_key() {
    for (root, minor) in [
        (5, true),
        (0, false),
        (9, true),
        (2, false),
        (10, true),
        (7, false),
    ] {
        let key = analyze(&song(140.0, root, minor, 0.2, FORM)).key.unwrap();
        assert_eq!(
            key,
            Key {
                tonic: root as u8,
                minor
            },
            "kök {root} minör {minor}"
        );
    }
}

#[test]
fn splits_song_into_its_sections() {
    let lead = 0.5;
    let result = analyze(&song(140.0, 5, true, lead, FORM));
    let bar = 4.0 * 60.0 / 140.0;
    for section in &result.sections {
        println!(
            "{:.2}-{:.2} {} {:.2}",
            section.start, section.end, section.label, section.energy
        );
    }
    let cuts: Vec<f64> = result.sections[1..]
        .iter()
        .map(|s| (s.start - lead) / bar)
        .collect();
    assert_eq!(cuts.len(), 3, "{cuts:?}");
    for (cut, expected) in cuts.iter().zip([8.0, 24.0, 40.0]) {
        assert!((cut - expected).abs() < 0.1, "{cuts:?}");
    }
    let labels: Vec<&str> = result.sections.iter().map(|s| s.label.as_str()).collect();
    assert_eq!(labels, ["Intro", "Verse 1", "Drop / Nakarat", "Outro"]);

    // Kısa kesit drop'un içinden gelmeli ve tam ölçülerden oluşmalı.
    for (region, longest) in [
        (result.highlight_15.unwrap(), 15.0),
        (result.highlight_30.unwrap(), 30.0),
    ] {
        let (from, to) = ((region.start - lead) / bar, (region.end - lead) / bar);
        println!("kesit {from:.2}-{to:.2}");
        assert!(region.end - region.start <= longest + 1e-6);
        assert!(from > 23.9 && to < 40.1);
        assert!(((to - from) - (to - from).round()).abs() < 0.02);
    }
}

#[test]
fn trims_only_the_silence() {
    let region = trim(&song(120.0, 0, false, 1.5, &[(4, 1.0, 0.3)])).unwrap();
    assert!((region.start - 1.5).abs() < 0.03, "{region:?}");
    let silent = Audio {
        rate: RATE,
        channels: 2,
        samples: vec![0.0; RATE as usize * 2],
    };
    assert!(trim(&silent).is_none());
    let result = analyze(&silent);
    assert!(result.tempo.is_none() && result.key.is_none() && result.sections.is_empty());
    assert!(result.loudness.lufs.is_none());
}

#[test]
fn splits_vocal_phrases_over_room_noise() {
    let mut noise = Noise(3);
    let sung = [(1.0, 3.0), (4.0, 5.5), (5.7, 7.0), (9.0, 9.8)];
    let samples = (0..RATE as usize * 11)
        .map(|i| {
            let t = i as f64 / f64::from(RATE);
            let on = sung.iter().any(|&(a, b)| t >= a && t < b);
            let voice = if on {
                0.3 * (TAU * 220.0 * t as f32).sin()
            } else {
                0.0
            };
            voice + 0.002 * noise.next()
        })
        .collect();
    let found = phrases(
        &Audio {
            rate: RATE,
            channels: 1,
            samples,
        },
        &VocalOptions::default(),
    );
    println!("{found:?}");
    // 0,2 saniyelik nefes arası kesilmez.
    assert_eq!(found.len(), 3);
    for (region, (a, b)) in found.iter().zip([(1.0, 3.0), (4.0, 7.0), (9.0, 9.8)]) {
        assert!((region.start - (a - 0.06)).abs() < 0.03 && (region.end - (b + 0.16)).abs() < 0.03);
    }
}

#[test]
fn loudness_matches_the_ebu_reference() {
    for (rate, level) in [(48_000u32, -23.0f32), (44_100, -23.0), (96_000, -33.0)] {
        let amplitude = 10f32.powf(level / 20.0);
        let samples = (0..rate as usize * 20)
            .flat_map(|i| {
                [amplitude * (TAU as f64 * 1000.0 * i as f64 / f64::from(rate)).sin() as f32; 2]
            })
            .collect();
        let result = measure(&Audio {
            rate,
            channels: 2,
            samples,
        });
        assert!(
            (result.lufs.unwrap() - level).abs() < 0.1,
            "{rate}: {result:?}"
        );
        assert!((result.peak_db - level).abs() < 0.05);
        assert_eq!(result.clips, 0);
    }
    let square = Audio {
        rate: 44_100,
        channels: 1,
        samples: vec![1.0; 100],
    };
    assert_eq!(measure(&square).clips, 1);
}

#[test]
fn resampling_keeps_tone_and_removes_aliases() {
    let tone = |f: f64| -> Vec<f32> {
        (0..44_100)
            .map(|i| (TAU as f64 * f * f64::from(i) / 44_100.0).sin() as f32)
            .collect()
    };
    let level = |x: &[f32]| (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt();
    let kept = resample(&tone(1000.0), 44_100, 16_000, 16);
    assert_eq!(kept.len(), 16_000);
    assert!((level(&kept[500..15_500]) - 0.7071).abs() < 0.01);
    assert!(level(&resample(&tone(12_000.0), 44_100, 16_000, 16)[500..15_500]) < 0.003);
}

#[test]
fn render_cuts_without_clicks_and_keeps_joined_audio_intact() {
    let audio = song(120.0, 0, false, 0.0, &[(4, 1.0, 0.3)]);
    let clip = |start, end| Clip {
        start,
        end,
        gain_db: 0.0,
        fade_in: 0.0,
        fade_out: 0.0,
    };
    // Bölüp olduğu gibi bırakmak sesi değiştirmemeli (uçlardaki 3 ms dışında).
    let same = render(&audio, &[clip(0.0, 2.0), clip(2.0, 5.0)]);
    let edge = 2 * 150;
    assert_eq!(
        same.samples[edge..2 * RATE as usize * 5 - edge],
        audio.samples[edge..2 * RATE as usize * 5 - edge]
    );
    // Araya boşluk girince birleşme yeri sıfırdan geçmeli.
    let cut = render(&audio, &[clip(0.0, 1.0), clip(3.0, 4.0)]);
    assert_eq!(cut.frames(), 2 * RATE as usize);
    assert!(
        cut.samples[2 * RATE as usize - 2].abs() < 1e-3
            && cut.samples[2 * RATE as usize].abs() < 1e-3
    );
    // Sınır dışı ve ters parçalar çökertmemeli.
    assert_eq!(
        render(
            &audio,
            &[clip(5.0, 1.0), clip(999.0, 1000.0), clip(-3.0, 0.0)]
        )
        .frames(),
        0
    );

    let bytes = wav(&cut, 24);
    assert_eq!(bytes.len(), 44 + cut.samples.len() * 3);
    assert_eq!(&bytes[..4], b"RIFF");
    assert_eq!(wav(&cut, 16).len(), 44 + cut.samples.len() * 2);
}

#[test]
fn very_short_files_do_not_crash() {
    for frames in [0usize, 1, 100, 5_000, 60_000] {
        let audio = Audio {
            rate: RATE,
            channels: 2,
            samples: vec![0.2; frames * 2],
        };
        analyze(&audio);
        phrases(&audio, &VocalOptions::default());
    }
}

#[test]
#[ignore = "hız ölçümü"]
fn speed() {
    let form: &[(usize, f32, f32)] = &[
        (8, 0.0, 0.1),
        (32, 0.5, 0.16),
        (32, 1.0, 0.3),
        (24, 0.5, 0.2),
        (8, 0.0, 0.1),
    ];
    let audio = song(140.0, 5, true, 0.5, form);
    let started = std::time::Instant::now();
    analyze(&audio);
    println!(
        "{:.0} saniyelik şarkı: {:?}",
        audio.seconds(),
        started.elapsed()
    );
}

/// Yarım tempo hissedilen trap: kick ölçünün birinde, el çırpma üçünde. Akor yok, yalnızca davullar konuşur.
#[test]
fn the_clap_tells_where_the_bar_begins() {
    let (rate, bpm, lead) = (44_100u32, 150.0, 0.7);
    let beat = 60.0 / bpm;
    let mut samples = vec![0f32; rate as usize * 40];
    let mut noise = 7u32;
    let mut random = || {
        noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (noise >> 16) as f32 / 32_768.0 - 1.0
    };
    let mut hit = |at: f64, seconds: f64, sound: &mut dyn FnMut(f64) -> f32| {
        let start = (at * f64::from(rate)) as usize;
        for i in 0..(seconds * f64::from(rate)) as usize {
            if let Some(slot) = samples.get_mut(start + i) {
                *slot += sound(i as f64 / f64::from(rate));
            }
        }
    };
    for i in 0..((39.0 - lead) / beat) as usize {
        let at = lead + i as f64 * beat;
        hit(at, 0.04, &mut |t| {
            random() * 0.15 * (-t * 110.0).exp() as f32
        });
        // Akor ve en sert kick ölçü başından bir vuruş önce: yalnızca onlara bakan yanılır.
        let root = if (i + 1) / 4 % 2 == 0 { 220.0 } else { 293.7 };
        hit(at, beat, &mut |t| {
            let tone = |hz: f64| (hz * std::f64::consts::TAU * (at + t)).sin();
            (0.08 * (tone(root) + tone(root * 1.26) + tone(root * 1.5))) as f32
        });
        match i % 4 {
            0 => hit(at, 0.2, &mut |t| {
                (0.6 * (-t * 18.0).exp() * (330.0 * t).sin()) as f32
            }),
            3 => hit(at, 0.2, &mut |t| {
                (0.9 * (-t * 18.0).exp() * (330.0 * t).sin()) as f32
            }),
            2 => hit(at, 0.12, &mut |t| random() * 0.9 * (-t * 40.0).exp() as f32),
            _ => {}
        }
    }
    let tempo = analyze(&Audio {
        rate,
        channels: 1,
        samples,
    })
    .tempo
    .unwrap();
    assert!((tempo.bpm - bpm).abs() < 0.1, "{tempo:?}");
    let off = (tempo.first_bar - lead).rem_euclid(beat * 4.0);
    assert!(off < 0.02 || off > beat * 4.0 - 0.02, "{tempo:?} {off}");
}
