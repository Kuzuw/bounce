//! Şarkıyı bölümlere ayırma ve en güçlü kısa kesiti bulma.

use crate::cut::Region;
use crate::spectrum::Spectrum;
use crate::tempo::Tempo;

#[derive(Clone, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Section {
    pub start: f64,
    pub end: f64,
    pub label: String,
    /// Şarkının en güçlü bölümüne göre 0-1.
    pub energy: f32,
}

const FEATURES: usize = 20;

struct Bars {
    starts: Vec<f64>,
    length: f64,
    features: Vec<[f32; FEATURES]>,
    energy: Vec<f32>,
}

fn bars(spectrum: &Spectrum, grid: Option<Tempo>, range: Region) -> Bars {
    // Tempo belirsizse iki saniyelik dilimler ölçü yerine geçer.
    let (length, anchor) = match grid {
        Some(tempo) => (tempo.bar(), tempo.first_bar),
        None => (2.0, range.start),
    };
    // Şarkı ölçünün hemen öncesinde başlamış görünse de ilk tam ölçü alınır.
    let first = ((range.start - anchor) / length - 0.2).ceil();
    let mut start = anchor + first * length;
    let (mut starts, mut features, mut energy) = (Vec::new(), Vec::new(), Vec::new());
    while start + length * 0.5 < range.end {
        let slice = |fps: f64, len: usize| {
            let from = ((start.max(0.0) * fps) as usize).min(len);
            from..(((start + length) * fps) as usize).clamp(from, len)
        };
        let mut row = [0f32; FEATURES];
        let mut power = 0f32;
        let bands = &spectrum.bands[slice(spectrum.fps, spectrum.bands.len())];
        for frame in bands {
            for (sum, value) in row[12..].iter_mut().zip(frame) {
                *sum += value;
                power += value;
            }
        }
        let count = bands.len().max(1) as f32;
        for value in &mut row[12..] {
            *value /= count;
        }
        for frame in &spectrum.chroma[slice(spectrum.chroma_fps, spectrum.chroma.len())] {
            for (sum, value) in row[..12].iter_mut().zip(frame) {
                *sum += value;
            }
        }
        let norm = row[..12].iter().map(|x| x * x).sum::<f32>().sqrt() + 1e-6;
        for value in &mut row[..12] {
            *value /= norm;
        }
        starts.push(start);
        features.push(row);
        energy.push(10.0 * (power / count + 1e-9).log10());
        start += length;
    }

    // Bantlar desibele benzer ölçeğe geçer; en güçlü ölçünün 30 dB altı "yok" sayılır.
    // Yoksa davulsuz bir giriş, şarkının geri kalanındaki bütün farkları gölgeler.
    let rows = features.len().max(1) as f32;
    for column in 12..FEATURES {
        let loudest = features.iter().map(|row| row[column]).fold(1e-9, f32::max);
        for row in &mut features {
            row[column] = (row[column] / loudest + 1e-3).ln();
        }
        let mean = features.iter().map(|row| row[column]).sum::<f32>() / rows;
        for row in &mut features {
            row[column] = (row[column] - mean) * 0.22;
        }
    }
    Bars {
        starts,
        length,
        features,
        energy,
    }
}

fn distance(a: &[f32; FEATURES], b: &[f32; FEATURES]) -> f32 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y) * (x - y))
        .sum::<f32>()
        .sqrt()
}

fn mean(rows: &[[f32; FEATURES]]) -> [f32; FEATURES] {
    let mut sum = [0f32; FEATURES];
    for row in rows {
        for (total, value) in sum.iter_mut().zip(row) {
            *total += value;
        }
    }
    sum.map(|value| value / rows.len().max(1) as f32)
}

pub fn split(spectrum: &Spectrum, grid: Option<Tempo>, range: Region) -> Vec<Section> {
    let bars = bars(spectrum, grid, range);
    let count = bars.starts.len();
    if count < 2 {
        return vec![Section {
            start: range.start,
            end: range.end,
            label: "Tamamı".into(),
            energy: 1.0,
        }];
    }

    // Her ölçü sınırında öncesiyle sonrası ne kadar farklı? 4 ölçülük kalıplar
    // müzikte sık olduğundan 4'ün katındaki sınırlar hafifçe kayırılır.
    let change: Vec<f32> = (0..count)
        .map(|i| {
            if i < 2 || i + 2 > count {
                return 0.0;
            }
            let before = mean(&bars.features[i.saturating_sub(4)..i]);
            let after = mean(&bars.features[i..(i + 4).min(count)]);
            distance(&before, &after)
        })
        .collect();
    let typical = {
        let mut sorted = change.clone();
        sorted.sort_by(f32::total_cmp);
        sorted[count / 2]
    };
    let strongest = change.iter().copied().fold(0f32, f32::max);
    let threshold = (typical * 1.5).max(strongest * 0.2).max(0.18);
    let phase = (0..4)
        .max_by(|&a, &b| {
            let sum = |phase: usize| change.iter().skip(phase).step_by(4).sum::<f32>();
            sum(a).total_cmp(&sum(b))
        })
        .unwrap_or(0);

    let mut order: Vec<(usize, f32)> = change
        .iter()
        .enumerate()
        .map(|(i, &value)| (i, if i % 4 == phase { value * 1.25 } else { value }))
        .filter(|&(_, value)| value > threshold)
        .collect();
    order.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut cuts = vec![0, count];
    for (i, _) in order {
        if cuts.iter().all(|&cut| cut.abs_diff(i) >= 4) {
            cuts.push(i);
        }
    }
    cuts.sort_unstable();

    let parts: Vec<(usize, usize)> = cuts.windows(2).map(|pair| (pair[0], pair[1])).collect();
    let energies: Vec<f32> = parts
        .iter()
        .map(|&(a, b)| bars.energy[a..b].iter().sum::<f32>() / (b - a) as f32)
        .collect();
    let centers: Vec<[f32; FEATURES]> = parts
        .iter()
        .map(|&(a, b)| mean(&bars.features[a..b]))
        .collect();
    let labels = name(&centers, &energies);

    let top = energies.iter().copied().fold(f32::MIN, f32::max);
    parts
        .iter()
        .enumerate()
        .map(|(i, &(a, b))| Section {
            start: if i == 0 {
                range.start
            } else {
                bars.starts[a].max(range.start)
            },
            end: if b == count {
                range.end
            } else {
                bars.starts[b]
            },
            label: labels[i].clone(),
            energy: 10f32.powf((energies[i] - top) / 20.0),
        })
        .collect()
}

/// Benzeyen bölümler aynı adı alır; ad, bölümün gücüne ve yerine göre seçilir.
fn name(centers: &[[f32; FEATURES]], energies: &[f32]) -> Vec<String> {
    let mut groups: Vec<usize> = Vec::new();
    for i in 0..centers.len() {
        let same = (0..i).find(|&j| {
            distance(&centers[i], &centers[j]) < 0.3 && (energies[i] - energies[j]).abs() < 2.5
        });
        let next = groups.iter().max().map_or(0, |last| last + 1);
        groups.push(same.map_or(next, |j| groups[j]));
    }
    let top = energies.iter().copied().fold(f32::MIN, f32::max);
    let last = centers.len() - 1;
    let mut verses: Vec<usize> = Vec::new();
    (0..centers.len())
        .map(|i| {
            let below = top - energies[i];
            if below < 1.5 {
                "Drop / Nakarat".into()
            } else if i == 0 {
                "Intro".into()
            } else if i == last {
                "Outro".into()
            } else if below > 9.0 {
                "Break".into()
            } else {
                let slot = verses.iter().position(|&g| g == groups[i]);
                let slot = slot.unwrap_or_else(|| {
                    verses.push(groups[i]);
                    verses.len() - 1
                });
                format!("Verse {}", slot + 1)
            }
        })
        .collect()
}

/// Her ölçüden başlayan `size` ölçülük kesit şarkının başka yerinde ne kadar aynen dönüyor, 0-1.
/// Nakaratın sesi kopyadır, kıtalarınki değildir; altyapı aynı olsa da ayrılırlar.
fn echoes(spectrum: &Spectrum, bars: &Bars, size: usize) -> Vec<f32> {
    let last = bars.starts.len() - size;
    let frames = (bars.length * spectrum.fps) as usize * size;
    let step = 4;
    // Her bant ayrı ortalanır; yoksa yüksek sesli bas bütün benzerliği yutar.
    let windows: Vec<Vec<f32>> = (0..=last)
        .map(|i| {
            let from = (bars.starts[i].max(0.0) * spectrum.fps) as usize;
            let mut all = Vec::with_capacity(frames / step * 8);
            for band in 1..8 {
                let curve: Vec<f32> = (0..frames / step)
                    .map(|k| {
                        let at = from + k * step;
                        let end = (at + step).min(spectrum.bands.len());
                        let part = &spectrum.bands[at.min(end)..end];
                        let sum: f32 = part.iter().map(|one| one[band]).sum();
                        (1e-4 + sum / part.len().max(1) as f32).ln()
                    })
                    .collect();
                let mean = curve.iter().sum::<f32>() / curve.len().max(1) as f32;
                let norm = curve
                    .iter()
                    .map(|x| (x - mean).powi(2))
                    .sum::<f32>()
                    .sqrt()
                    .max(1e-3);
                all.extend(curve.iter().map(|x| (x - mean) / norm));
            }
            all
        })
        .collect();
    let likeness: Vec<f32> = (0..=last)
        .map(|i| {
            (0..=last)
                .filter(|&j| i.abs_diff(j) >= size)
                .map(|j| {
                    let both: f32 = windows[i].iter().zip(&windows[j]).map(|(a, b)| a * b).sum();
                    both / 7.0
                })
                .fold(0.0, f32::max)
        })
        .collect();
    let mut sorted = likeness.clone();
    sorted.sort_by(f32::total_cmp);
    let (middle, top) = (sorted[sorted.len() / 2], sorted[sorted.len() - 1]);
    likeness
        .iter()
        .map(|value| ((value - middle) / (top - middle).max(0.08)).clamp(0.0, 1.0))
        .collect()
}

/// En fazla `longest` saniyelik, tam ölçülerden oluşan en güçlü kesit.
pub fn highlight(
    spectrum: &Spectrum,
    grid: Option<Tempo>,
    range: Region,
    sections: &[Section],
    longest: f64,
) -> Region {
    let whole = range.end - range.start;
    if whole <= longest {
        return range;
    }
    let bars = bars(spectrum, grid, range);
    // Döngüye uygun olsun diye çift, mümkünse dördün katı kadar ölçü.
    let fits = (longest / bars.length).floor() as usize;
    let size = match fits {
        0 => 0,
        1..=3 => fits,
        _ => fits - fits % if fits >= 8 { 4 } else { 2 },
    };
    if size == 0 || size > bars.starts.len() {
        return Region {
            start: range.start,
            end: range.start + longest,
        };
    }
    let echo = echoes(spectrum, &bars, size);
    let score = |i: usize| {
        let energy = bars.energy[i..i + size].iter().sum::<f32>() / size as f32;
        let start = bars.starts[i];
        let opens = sections.iter().any(|section| {
            (section.start - start).abs() < bars.length * 0.3 && section.energy > 0.8
        });
        energy + if opens { 1.0 } else { 0.0 } + 1.8 * echo[i]
    };
    let last = bars.starts.len() - size;
    let pick = (0..=last)
        .filter(|&i| bars.starts[i] + bars.length * size as f64 <= range.end + 0.05)
        .max_by(|&a, &b| score(a).total_cmp(&score(b)).then(b.cmp(&a)))
        .unwrap_or(0);
    let start = bars.starts[pick].max(range.start);
    Region {
        start,
        end: (bars.starts[pick] + bars.length * size as f64).min(range.end),
    }
}
