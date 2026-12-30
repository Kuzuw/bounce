//! Mırıldanılan ya da ıslıkla çalınan ezgiyi notalara çevirir (YIN) ve MIDI yazar.

use crate::resample::resample;

const RATE: u32 = 11_025;
const HOP: usize = 110;
const WINDOW: usize = 512;
/// Aranan aralık yaklaşık 65–1050 Hz: kalın erkek sesinden ıslığa.
const LAGS: std::ops::Range<usize> = 10..170;
const HOP_SECONDS: f64 = HOP as f64 / RATE as f64;

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Note {
    /// Saniye.
    pub start: f64,
    pub end: f64,
    /// MIDI nota numarası (60: orta do).
    pub pitch: u8,
    pub velocity: u8,
}

/// Tek sesli kayıttaki notalar, sırayla.
pub fn notes(mono: &[f32], rate: u32) -> Vec<Note> {
    let sound = resample(mono, rate, RATE, 8);
    let need = WINDOW + LAGS.end;
    let levels: Vec<f32> = frames(&sound, need).map(level).collect();
    let loudest = levels.iter().copied().fold(0.0, f32::max);
    if loudest < 1e-4 {
        return Vec::new();
    }
    let raw: Vec<Option<f64>> = frames(&sound, need)
        .zip(&levels)
        .map(|(frame, &level)| (level > loudest * 0.03).then(|| pitch(frame)).flatten())
        .collect();
    let track = smooth(&raw);

    // Kimse tam 440'a göre mırıldanmaz: ortak kayma bulunup çıkarılır.
    let (mut x, mut y) = (0.0, 0.0);
    for (value, level) in track.iter().zip(&levels) {
        if let Some(value) = value {
            let angle = value.fract() * std::f64::consts::TAU;
            x += angle.cos() * f64::from(*level);
            y += angle.sin() * f64::from(*level);
        }
    }
    let shift = y.atan2(x) / std::f64::consts::TAU;

    let mut found: Vec<Note> = Vec::new();
    let mut start = 0;
    while start < track.len() {
        let Some(first) = track[start] else {
            start += 1;
            continue;
        };
        // Nota, ses kesilince, başka yere oturunca ya da aynı perdede yeniden vurulunca biter.
        let mut held = vec![first];
        let mut away = 0;
        let mut end = start + 1;
        while end < track.len() {
            let Some(value) = track[end] else { break };
            away = if (value - median(&held)).abs() > 0.65 {
                away + 1
            } else {
                0
            };
            if away >= 4 || struck(&levels, start, end) {
                break;
            }
            if away == 0 {
                held.push(value);
            }
            end += 1;
        }
        let stop = end + 1 - away.max(1);
        if held.len() >= 7 {
            let loud = levels[start..stop].iter().copied().fold(0.0, f32::max) / loudest;
            let next = Note {
                start: start as f64 * HOP_SECONDS,
                end: stop as f64 * HOP_SECONDS,
                pitch: (median(&held) - shift).round().clamp(0.0, 127.0) as u8,
                velocity: (50.0 + 70.0 * loud.sqrt()).clamp(1.0, 127.0) as u8,
            };
            match found.last_mut() {
                // Titreme yüzünden ikiye bölünen nota tek sayılır.
                Some(last)
                    if last.pitch == next.pitch
                        && next.start - last.end < 0.015
                        && !struck(&levels, start.saturating_sub(6), start + 3) =>
                {
                    last.end = next.end
                }
                _ => found.push(next),
            }
        }
        start = stop.max(start + 1);
    }
    found
}

fn frames(sound: &[f32], need: usize) -> impl Iterator<Item = &[f32]> {
    (0..sound.len().saturating_sub(need) / HOP + usize::from(sound.len() >= need))
        .map(move |i| &sound[i * HOP..i * HOP + need])
}

fn level(frame: &[f32]) -> f32 {
    (frame[..HOP * 2].iter().map(|v| v * v).sum::<f32>() / (HOP * 2) as f32).sqrt()
}

/// Ses kısılıp yeniden yükseldiyse aynı perdede yeni nota başlamıştır.
fn struck(levels: &[f32], start: usize, at: usize) -> bool {
    if at < start + 6 {
        return false;
    }
    let dip = levels[at - 3..at].iter().copied().fold(f32::MAX, f32::min);
    let before = levels[start..at - 3].iter().copied().fold(0.0, f32::max);
    dip < before * 0.35 && levels[at] > dip * 1.8
}

/// Perde, kesirli MIDI numarası olarak; periyodik değilse `None`.
fn pitch(frame: &[f32]) -> Option<f64> {
    let mut sum = 0.0;
    let mut curve = [1f32; LAGS.end + 1];
    for lag in 1..=LAGS.end {
        let difference: f32 = frame[..WINDOW]
            .iter()
            .zip(&frame[lag..])
            .map(|(a, b)| (a - b) * (a - b))
            .sum();
        sum += difference;
        curve[lag] = if sum > 0.0 {
            difference * lag as f32 / sum
        } else {
            1.0
        };
    }
    let mut lag = LAGS.clone().find(|&lag| curve[lag] < 0.15).or_else(|| {
        LAGS.min_by(|&a, &b| curve[a].total_cmp(&curve[b]))
            .filter(|&lag| curve[lag] < 0.3)
    })?;
    while lag + 1 < LAGS.end && curve[lag + 1] < curve[lag] {
        lag += 1;
    }
    let (a, b, c) = (
        f64::from(curve[lag - 1]),
        f64::from(curve[lag]),
        f64::from(curve[lag + 1]),
    );
    let bend = a - 2.0 * b + c;
    let exact = lag as f64
        + if bend.abs() > 1e-9 {
            ((a - c) / (2.0 * bend)).clamp(-0.5, 0.5)
        } else {
            0.0
        };
    Some(69.0 + 12.0 * (f64::from(RATE) / exact / 440.0).log2())
}

fn median(values: &[f64]) -> f64 {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted[sorted.len() / 2]
}

/// Tek karelik sıçramaları ve boşlukları kapatır.
fn smooth(raw: &[Option<f64>]) -> Vec<Option<f64>> {
    (0..raw.len())
        .map(|i| {
            let near: Vec<f64> = raw[i.saturating_sub(2)..(i + 3).min(raw.len())]
                .iter()
                .flatten()
                .copied()
                .collect();
            (near.len() >= 3).then(|| median(&near))
        })
        .collect()
}

const TICKS: f64 = 480.0;

/// Notaları tek kanallı MIDI dosyası yapar; ilk nota başa alınır. `grid`: en küçük adım (vuruş), 0 ise olduğu gibi.
pub fn midi(notes: &[Note], bpm: f64, grid: f64) -> Vec<u8> {
    let zero = notes.first().map_or(0.0, |note| note.start);
    let tick = |seconds: f64| {
        let beats = (seconds - zero).max(0.0) * bpm / 60.0;
        let beats = if grid > 0.0 {
            (beats / grid).round() * grid
        } else {
            beats
        };
        (beats * TICKS).round() as u32
    };
    // Aynı anda bitiş başlangıçtan önce gelir, yoksa üst üste binen nota susar.
    let mut events: Vec<(u32, u8, [u8; 3])> = Vec::new();
    for note in notes {
        let start = tick(note.start);
        let end = tick(note.end).max(start + (grid.max(0.0625) * TICKS) as u32);
        events.push((start, 1, [0x90, note.pitch, note.velocity]));
        events.push((end, 0, [0x80, note.pitch, 0]));
    }
    events.sort();
    let tempo = (60_000_000.0 / bpm).round() as u32;
    let mut track = vec![0, 0xff, 0x51, 3];
    track.extend(&tempo.to_be_bytes()[1..]);
    let mut now = 0;
    for (at, _, event) in events {
        length(&mut track, at - now);
        track.extend(event);
        now = at;
    }
    track.extend([0, 0xff, 0x2f, 0]);
    let mut out = b"MThd\0\0\0\x06\0\0\0\x01".to_vec();
    out.extend((TICKS as u16).to_be_bytes());
    out.extend(b"MTrk");
    out.extend((track.len() as u32).to_be_bytes());
    out.extend(track);
    out
}

/// MIDI'nin değişken uzunluklu sayısı.
fn length(out: &mut Vec<u8>, value: u32) {
    for shift in [21, 14, 7] {
        if value >> shift > 0 {
            out.push((value >> shift & 0x7f) as u8 | 0x80);
        }
    }
    out.push((value & 0x7f) as u8);
}
