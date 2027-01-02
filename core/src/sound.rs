//! Şarkının genel sesi: hız, bas, orta, tiz, reverb, düzey ve tavan. Çalarken aynı hesabı
//! `ui/js/sound.js` yapar; burada bir sayı değişirse orada da değişmeli.

use std::{collections::VecDeque, f64::consts::PI};

use crate::{
    loudness::{measure, Loudness},
    resample::resample_fine,
    Audio,
};

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(default))]
pub struct Sound {
    pub bass: f64,
    pub mid: f64,
    pub treble: f64,
    /// 0 ile 1 arası.
    pub reverb: f64,
    pub gain_db: f64,
    /// 0,85: daha yavaş ve daha kalın.
    pub speed: f64,
}

impl Default for Sound {
    fn default() -> Self {
        Self {
            bass: 0.0,
            mid: 0.0,
            treble: 0.0,
            reverb: 0.0,
            gain_db: 0.0,
            speed: 1.0,
        }
    }
}

const LOOK: f64 = 0.005;
const RELEASE: f64 = 0.12;
const COMBS: [usize; 8] = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const PASSES: [usize; 4] = [556, 441, 341, 225];
const SPREAD: usize = 23;
const ROOM: f64 = 0.86;
const DAMP: f64 = 0.35;
/// Yankının şarkı bittikten sonra sürdüğü süre.
const TAIL: f64 = 3.0;
/// "Hedefe getir" düzeyi en çok bu kadar oynatır.
const MOST_GAIN: f64 = 24.0;

fn ceiling() -> f64 {
    10f64.powf(-1.0 / 20.0)
}

impl Sound {
    /// Elle bozulmuş bir kayıt sesi patlatmasın.
    fn safe(self) -> Self {
        let within = |value: f64, low: f64, high: f64, plain: f64| {
            if value.is_finite() {
                value.clamp(low, high)
            } else {
                plain
            }
        };
        Self {
            bass: within(self.bass, -24.0, 24.0, 0.0),
            mid: within(self.mid, -24.0, 24.0, 0.0),
            treble: within(self.treble, -24.0, 24.0, 0.0),
            reverb: within(self.reverb, 0.0, 1.0, 0.0),
            gain_db: within(self.gain_db, -60.0, MOST_GAIN, 0.0),
            speed: within(self.speed, 0.25, 4.0, 1.0),
        }
    }
}

/// Sesi ayarlarıyla birlikte üretir. Hiçbir ayar oynamamışsa ses olduğu gibi döner.
pub fn apply(audio: &Audio, sound: &Sound) -> Audio {
    let sound = sound.safe();
    if sound == Sound::default() {
        return audio.clone();
    }
    limit(&shape(audio, &sound), sound.gain_db)
}

pub struct Matched {
    pub gain_db: f64,
    pub loudness: Loudness,
}

/// Ayarlardan sonraki ses yüksekliği. `target` verilirse önce düzeyi o LUFS'a göre bulur;
/// tavan izin vermediğinde ulaşabildiği yerde kalır.
pub fn level(audio: &Audio, sound: &Sound, target: Option<f64>) -> Matched {
    let sound = sound.safe();
    if target.is_none() && sound == Sound::default() {
        return Matched {
            gain_db: 0.0,
            loudness: measure(audio),
        };
    }
    let shaped = shape(audio, &sound);
    let Some(target) = target.filter(|target| target.is_finite()) else {
        return Matched {
            gain_db: sound.gain_db,
            loudness: measure(&limit(&shaped, sound.gain_db)),
        };
    };
    let mut gain = measure(&shaped)
        .lufs
        .map_or(0.0, |now| target - f64::from(now));
    for _ in 0..5 {
        gain = ((gain * 10.0).round() / 10.0).clamp(-MOST_GAIN, MOST_GAIN);
        let loudness = measure(&limit(&shaped, gain));
        let off = loudness.lufs.map_or(0.0, |now| target - f64::from(now));
        if off.abs() <= 0.1 || (off > 0.0 && gain >= MOST_GAIN) {
            return Matched {
                gain_db: gain,
                loudness,
            };
        }
        gain += off;
    }
    gain = ((gain * 10.0).round() / 10.0).clamp(-MOST_GAIN, MOST_GAIN);
    Matched {
        gain_db: gain,
        loudness: measure(&limit(&shaped, gain)),
    }
}

#[derive(Clone, Copy)]
enum Band {
    Low,
    Peak,
    High,
}

/// RBJ süzgeçleri: [b0, b1, b2, a1, a2].
fn filter(kind: Band, hz: f64, db: f64, rate: f64) -> [f64; 5] {
    let a = 10f64.powf(db / 40.0);
    let (sin, cos) = (2.0 * PI * hz / rate).sin_cos();
    let side = match kind {
        Band::Peak => {
            let alpha = sin / 1.4;
            let a0 = 1.0 + alpha / a;
            return [
                (1.0 + alpha * a) / a0,
                -2.0 * cos / a0,
                (1.0 - alpha * a) / a0,
                -2.0 * cos / a0,
                (1.0 - alpha / a) / a0,
            ];
        }
        Band::Low => 1.0,
        Band::High => -1.0,
    };
    let root = 2.0 * a.sqrt() * sin / (2.0 * std::f64::consts::FRAC_1_SQRT_2);
    let lean = (a - 1.0) * side * cos;
    let a0 = a + 1.0 + lean + root;
    [
        a * (a + 1.0 - lean + root) / a0,
        2.0 * a * side * (a - 1.0 - side * (a + 1.0) * cos) / a0,
        a * (a + 1.0 - lean - root) / a0,
        -2.0 * side * (a - 1.0 + side * (a + 1.0) * cos) / a0,
        (a + 1.0 + lean - root) / a0,
    ]
}

struct Ring {
    data: Vec<f64>,
    at: usize,
    low: f64,
}

impl Ring {
    fn new(samples: usize, rate: f64) -> Self {
        let length = (samples as f64 * rate / 44_100.0).round().max(1.0) as usize;
        Self {
            data: vec![0.0; length],
            at: 0,
            low: 0.0,
        }
    }

    fn step(&mut self) {
        self.at += 1;
        if self.at == self.data.len() {
            self.at = 0;
        }
    }
}

struct Side {
    combs: Vec<Ring>,
    passes: Vec<Ring>,
}

/// Hız, süzgeçler ve reverb. Reverb varsa sonuna kuyruğu eklenir.
fn shape(audio: &Audio, sound: &Sound) -> Audio {
    let channels = audio.channels.max(1);
    let rate = f64::from(audio.rate);
    let mut samples = if (sound.speed - 1.0).abs() < 1e-6 {
        audio.samples.clone()
    } else {
        let from = (rate * sound.speed).round() as u32;
        let sides: Vec<Vec<f32>> = (0..channels)
            .map(|channel| {
                let side = audio.samples.iter().skip(channel).step_by(channels);
                let side: Vec<f32> = side.copied().collect();
                resample_fine(&side, from, audio.rate, 32, 4096)
            })
            .collect();
        (0..sides[0].len())
            .flat_map(|frame| sides.iter().map(move |side| side[frame]))
            .collect()
    };

    let bands = [
        (Band::Low, 120.0, sound.bass),
        (Band::Peak, 1000.0, sound.mid),
        (Band::High, 6000.0, sound.treble),
    ];
    for (kind, hz, db) in bands {
        if db == 0.0 {
            continue;
        }
        let k = filter(kind, hz, db, rate);
        for channel in 0..channels {
            let (mut z0, mut z1) = (0.0, 0.0);
            for sample in samples.iter_mut().skip(channel).step_by(channels) {
                let x = f64::from(*sample);
                let y = k[0] * x + z0;
                z0 = k[1] * x - k[3] * y + z1;
                z1 = k[2] * x - k[4] * y;
                *sample = y as f32;
            }
        }
    }
    if sound.reverb > 0.0 && !samples.is_empty() {
        let tail = (rate * TAIL) as usize;
        samples.resize(samples.len() + tail * channels, 0.0);
        echo(&mut samples, channels, rate, sound.reverb);
        // Kuyruk tam sıfıra insin.
        let start = samples.len() - tail * channels;
        for (n, frame) in samples[start..].chunks_mut(channels).enumerate() {
            let level = 1.0 - n as f32 / tail as f32;
            frame.iter_mut().for_each(|sample| *sample *= level);
        }
    }
    Audio {
        rate: audio.rate,
        channels,
        samples,
    }
}

fn echo(samples: &mut [f32], channels: usize, rate: f64, wet: f64) {
    let mut sides: Vec<Side> = (0..channels)
        .map(|side| Side {
            combs: COMBS.map(|n| Ring::new(n + side * SPREAD, rate)).into(),
            passes: PASSES.map(|n| Ring::new(n + side * SPREAD, rate)).into(),
        })
        .collect();
    // Baslar yankıya girmez, yoksa altı çamurlaşır.
    let cut = 1.0 - (-2.0 * PI * 180.0 / rate).exp();
    let mut rumble = 0.0;
    for frame in samples.chunks_exact_mut(channels) {
        let mut sent = frame.iter().map(|&x| f64::from(x)).sum::<f64>() / channels as f64 * 0.03;
        rumble += (sent - rumble) * cut + 1e-20;
        sent -= rumble;
        for (sample, side) in frame.iter_mut().zip(&mut sides) {
            let mut out = 0.0;
            for comb in &mut side.combs {
                let held = comb.data[comb.at];
                comb.low = held * (1.0 - DAMP) + comb.low * DAMP;
                comb.data[comb.at] = sent + comb.low * ROOM;
                comb.step();
                out += held;
            }
            for pass in &mut side.passes {
                let held = pass.data[pass.at];
                pass.data[pass.at] = out + held * 0.5;
                pass.step();
                out = held - out;
            }
            *sample = (f64::from(*sample) * (1.0 - wet * 0.3) + out * wet * 2.0) as f32;
        }
    }
}

/// Düzeyi verir, tavanı aşan yerleri önceden ve yumuşakça indirir. Boyu değişmez.
fn limit(audio: &Audio, gain_db: f64) -> Audio {
    let channels = audio.channels;
    let size = ((f64::from(audio.rate) * LOOK).round() as usize).max(1);
    let release = 1.0 - (-1.0 / (f64::from(audio.rate) * RELEASE)).exp();
    let (gain, top) = (10f64.powf(gain_db / 20.0), ceiling());
    let frames = audio.frames();
    let mut samples = Vec::with_capacity(audio.samples.len());
    // Son `size` örneğin en küçüğü hep baştadır.
    let mut least: VecDeque<(usize, f64)> = VecDeque::with_capacity(size + 1);
    let mut past = vec![1.0; size];
    let (mut sum, mut level) = (size as f64, 1.0f64);
    for n in 0..frames + size - 1 {
        let frame = audio.samples.get(n * channels..(n + 1) * channels);
        let peak = frame.map_or(0.0, |frame| {
            frame.iter().fold(0f32, |most, x| most.max(x.abs()))
        });
        let peak = f64::from(peak) * gain;
        let need = if peak > top { top / peak } else { 1.0 };
        while least.front().is_some_and(|first| first.0 + size <= n) {
            least.pop_front();
        }
        while least.back().is_some_and(|last| last.1 >= need) {
            least.pop_back();
        }
        least.push_back((n, need));
        let lowest = least[0].1;
        level = lowest.min(level + (lowest - level) * release);
        sum += level - past[n % size];
        past[n % size] = level;
        if n + 1 >= size {
            let turn = (sum / size as f64).min(1.0) * gain;
            let from = (n + 1 - size) * channels;
            let frame = &audio.samples[from..from + channels];
            samples.extend(frame.iter().map(|&x| (f64::from(x) * turn) as f32));
        }
    }
    Audio {
        rate: audio.rate,
        channels,
        samples,
    }
}
