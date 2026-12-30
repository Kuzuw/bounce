//! Ayrılmış vokalden altyapıyı çıkarma: şarkı eksi vokal.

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

/// Vokal ve altyapı, şarkının kendi hızında ve uzunluğunda. İkisi toplanınca şarkının aynısı çıkar.
pub fn separate(song: &Audio, vocal: &Audio) -> (Audio, Audio) {
    let frames = song.frames();
    let channels = song.channels;
    let mut sung = vec![0f32; frames * channels];
    for index in 0..channels {
        for (frame, sample) in channel(vocal, index, song.rate)
            .into_iter()
            .take(frames)
            .enumerate()
        {
            sung[frame * channels + index] = sample;
        }
    }
    let rest = song.samples.iter().zip(&sung).map(|(a, b)| a - b).collect();
    let make = |samples| Audio {
        rate: song.rate,
        channels,
        samples,
    };
    (make(sung), make(rest))
}
