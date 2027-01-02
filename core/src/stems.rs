//! Ayrılmış seslerden kalanı çıkarma: şarkı eksi vokal, şarkı eksi vokal, davul ve bas.

use crate::{resample::resample, Audio};

fn channel(audio: &Audio, index: usize, rate: u32) -> Vec<f32> {
    let index = index.min(audio.channels - 1);
    let samples: Vec<f32> = audio
        .samples
        .iter()
        .skip(index)
        .step_by(audio.channels)
        .copied()
        .collect();
    resample(&samples, audio.rate, rate, 32)
}

/// Ayrılmış ses, şarkının kendi hızında, kanal sayısında ve uzunluğunda.
fn fit(song: &Audio, part: &Audio) -> Audio {
    let frames = song.frames();
    let channels = song.channels;
    let mut samples = vec![0f32; frames * channels];
    for index in 0..channels {
        for (frame, sample) in channel(part, index, song.rate)
            .into_iter()
            .take(frames)
            .enumerate()
        {
            samples[frame * channels + index] = sample;
        }
    }
    Audio {
        rate: song.rate,
        channels,
        samples,
    }
}

/// Vokal ve altyapı, şarkının kendi hızında ve uzunluğunda. İkisi toplanınca şarkının aynısı çıkar.
pub fn separate(song: &Audio, vocal: &Audio) -> (Audio, Audio) {
    let vocal = fit(song, vocal);
    let rest = without(song, &vocal);
    (vocal, rest)
}

fn without(song: &Audio, part: &Audio) -> Audio {
    let pairs = song.samples.iter().zip(&part.samples);
    Audio {
        rate: song.rate,
        channels: song.channels,
        samples: pairs.map(|(a, b)| a - b).collect(),
    }
}

/// Vokal, davul, bas ve melodi. Melodi geriye kalan her şeydir; dördü toplanınca şarkının aynısı çıkar.
pub fn four(song: &Audio, vocal: &Audio, drums: &Audio, bass: &Audio) -> [Audio; 4] {
    let [vocal, drums, bass] = [vocal, drums, bass].map(|part| fit(song, part));
    let melody = without(&without(&without(song, &vocal), &drums), &bass);
    [vocal, drums, bass, melody]
}
