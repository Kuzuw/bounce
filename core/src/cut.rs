//! Sessizliğe göre kesme: baş/son boşluğu ve uzun vokal kayıtlarını parçalama.

use crate::Audio;

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Region {
    pub start: f64,
    pub end: f64,
}

pub(crate) const STEP: f64 = 0.01;

pub(crate) fn levels(audio: &Audio) -> Vec<f32> {
    let chunk = ((f64::from(audio.rate) * STEP) as usize).max(1) * audio.channels.max(1);
    audio
        .samples
        .chunks(chunk)
        .map(|part| {
            let power = part.iter().map(|x| x * x).sum::<f32>() / part.len() as f32;
            10.0 * power.max(1e-12).log10()
        })
        .collect()
}

/// Şarkının duyulan kısmı. Tamamen sessizse `None`.
pub fn trim(audio: &Audio) -> Option<Region> {
    let levels = levels(audio);
    let loudest = levels.iter().copied().fold(f32::MIN, f32::max);
    if loudest < -80.0 {
        return None;
    }
    // Reverb kuyruğu yenmesin diye eşik tepenin epey altında.
    let threshold = (loudest - 55.0).max(-72.0);
    let first = levels.iter().position(|&level| level > threshold)?;
    let last = levels.iter().rposition(|&level| level > threshold)?;
    Some(Region {
        start: (first as f64 * STEP - 0.005).max(0.0),
        end: ((last + 1) as f64 * STEP + 0.05).min(audio.seconds()),
    })
}

pub struct VocalOptions {
    /// Bundan kısa sessizlikler (nefes, hece arası) kesilmez.
    pub min_silence: f64,
    pub min_region: f64,
    pub before: f64,
    pub after: f64,
}

impl Default for VocalOptions {
    fn default() -> Self {
        Self {
            min_silence: 0.4,
            min_region: 0.12,
            before: 0.06,
            after: 0.16,
        }
    }
}

/// Vokalin söylendiği parçalar. Eşik, kaydın kendi gürültü tabanından çıkar.
pub fn phrases(audio: &Audio, options: &VocalOptions) -> Vec<Region> {
    let levels = levels(audio);
    let mut sorted = levels.clone();
    sorted.sort_by(f32::total_cmp);
    let Some(last) = sorted.len().checked_sub(1) else {
        return Vec::new();
    };
    let at = |part: f64| sorted[(last as f64 * part) as usize];
    let (floor, loud) = (at(0.1).max(-90.0), at(0.95));
    if loud < -70.0 {
        return Vec::new();
    }
    let open = (floor + (loud - floor) * 0.45).clamp(loud - 38.0, loud - 14.0);
    let close = open - 6.0;

    let mut regions: Vec<Region> = Vec::new();
    let mut started = None;
    for (i, &level) in levels.iter().enumerate() {
        let now = i as f64 * STEP;
        match started {
            None if level > open => started = Some(now),
            Some(start) if level < close => {
                regions.push(Region { start, end: now });
                started = None;
            }
            _ => {}
        }
    }
    let length = audio.seconds();
    if let Some(start) = started {
        regions.push(Region { start, end: length });
    }

    let mut joined: Vec<Region> = Vec::new();
    for region in regions {
        match joined.last_mut() {
            Some(previous) if region.start - previous.end < options.min_silence => {
                previous.end = region.end;
            }
            _ => joined.push(region),
        }
    }
    joined.retain(|region| region.end - region.start >= options.min_region);
    for region in &mut joined {
        region.start = (region.start - options.before).max(0.0);
        region.end = (region.end + options.after).min(length);
    }
    joined
}
