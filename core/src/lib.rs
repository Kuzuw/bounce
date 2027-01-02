//! Ses hesapları ve tek başına sınanabilen kurallar. Dosya, pencere ve ağ bilmez; yalnızca
//! kendisine verilenle çalışır.

pub mod analysis;
pub mod cut;
pub mod digest;
pub mod engines;
pub mod fft;
pub mod gate;
pub mod handover;
pub mod id3;
pub mod letters;
pub mod loudness;
pub mod pitch;
pub mod render;
pub mod repeat;
pub mod resample;
pub mod sections;
pub mod sound;
pub mod spectrum;
pub mod sqlite;
pub mod stems;
pub mod sync;
pub mod tempo;
pub mod words;

/// Çözülmüş ses. Örnekler kanal kanal değil, iç içe dizilir (L R L R).
#[derive(Clone, Debug)]
pub struct Audio {
    pub rate: u32,
    pub channels: usize,
    pub samples: Vec<f32>,
}

impl Audio {
    pub fn frames(&self) -> usize {
        self.samples.len() / self.channels.max(1)
    }

    pub fn seconds(&self) -> f64 {
        self.frames() as f64 / f64::from(self.rate)
    }

    pub fn mono(&self) -> Vec<f32> {
        if self.channels == 1 {
            return self.samples.clone();
        }
        let scale = 1.0 / self.channels as f32;
        self.samples
            .chunks_exact(self.channels)
            .map(|frame| frame.iter().sum::<f32>() * scale)
            .collect()
    }
}
