//! Ses dosyalarını çözme. Son iki şarkı bellekte tutulur ki editörde
//! dalga formu, otomatik kesme ve dışa aktarma dosyayı yeniden çözmesin.

use std::{
    collections::VecDeque,
    fs::File,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime},
};

use bounce_core::Audio;
use symphonia::core::{
    codecs::audio::AudioDecoderOptions,
    errors::Error,
    formats::{probe::Hint, FormatOptions, TrackType},
    io::MediaSourceStream,
    meta::MetadataOptions,
};
use tauri::Manager;

pub const EXTENSIONS: [&str; 7] = ["wav", "aif", "aiff", "flac", "mp3", "m4a", "ogg"];
const LONGEST: usize = 20 * 60;
const KEEP: usize = 2;

struct Entry {
    path: PathBuf,
    modified: SystemTime,
    audio: Arc<Audio>,
    used: Instant,
}

#[derive(Default)]
pub struct Cache(Mutex<VecDeque<Entry>>);

impl Cache {
    pub fn get(&self, path: &Path) -> Result<Arc<Audio>, String> {
        let modified = path
            .metadata()
            .and_then(|meta| meta.modified())
            .map_err(|_| "Dosya bulunamadı".to_string())?;
        let fresh = |entry: &&mut Entry| entry.path == path && entry.modified == modified;
        if let Some(entry) = self.0.lock().unwrap().iter_mut().find(fresh) {
            entry.used = Instant::now();
            return Ok(entry.audio.clone());
        }
        let audio = Arc::new(decode(path)?);
        let mut entries = self.0.lock().unwrap();
        entries.retain(|entry| entry.path != path);
        entries.push_front(Entry {
            path: path.to_path_buf(),
            modified,
            audio: audio.clone(),
            used: Instant::now(),
        });
        entries.truncate(KEEP);
        Ok(audio)
    }

    /// Bu kadar zamandır kullanılmayan şarkıları bırakır; gerekirse dosyadan yeniden çözülür.
    pub fn rest(&self, idle: Duration) {
        let mut entries = self.0.lock().unwrap();
        entries.retain(|entry| entry.used.elapsed() < idle);
    }

    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

/// Çözülmüş bir şarkı 100 MB'ı bulur. Üç dakikadır dokunulmayan bellekte durmaz.
pub fn start_rest_timer(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(60));
        app.state::<Cache>().rest(Duration::from_secs(3 * 60));
    });
}

pub fn is_audio(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| EXTENSIONS.contains(&extension.to_lowercase().as_str()))
}

pub fn decode(path: &Path) -> Result<Audio, String> {
    let fail = |error: Error| format!("Bu ses dosyası okunamadı ({error})");
    let file = File::open(path).map_err(|_| "Dosya açılamadı".to_string())?;
    let mut hint = Hint::new();
    if let Some(extension) = path.extension().and_then(|extension| extension.to_str()) {
        hint.with_extension(extension);
    }
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            MediaSourceStream::new(Box::new(file), Default::default()),
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(fail)?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or("Dosyada ses yok")?;
    let id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|params| params.audio())
        .ok_or("Ses biçimi tanınmadı")?;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(fail)?;

    let (mut rate, mut channels) = (0u32, 0usize);
    let (mut samples, mut chunk) = (Vec::<f32>::new(), Vec::<f32>::new());
    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            // Sonu kesik dosyada okunabilen kısım kullanılır.
            Err(_) if !samples.is_empty() => break,
            Err(error) => return Err(fail(error)),
        };
        if packet.track_id != id {
            continue;
        }
        match decoder.decode(&packet) {
            Ok(buffer) => {
                let spec = buffer.spec();
                if rate == 0 {
                    (rate, channels) = (spec.rate(), spec.channels().count());
                }
                if spec.rate() != rate || spec.channels().count() != channels {
                    return Err("Dosyanın ortasında ses biçimi değişiyor".into());
                }
                buffer.copy_to_vec_interleaved(&mut chunk);
                samples.extend_from_slice(&chunk);
            }
            Err(Error::DecodeError(_) | Error::IoError(_)) => continue,
            Err(error) => return Err(fail(error)),
        }
        if samples.len() > LONGEST * rate as usize * channels {
            return Err("20 dakikadan uzun dosyalar açılamıyor".into());
        }
    }
    if samples.is_empty() || channels == 0 {
        return Err("Dosyada ses yok".into());
    }
    // İkiden çok kanalda ilk ikisi (ön sol ve sağ) alınır.
    if channels > 2 {
        samples = samples
            .chunks_exact(channels)
            .flat_map(|frame| [frame[0], frame[1]])
            .collect();
        channels = 2;
    }
    Ok(Audio {
        rate,
        channels,
        samples,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Bir saniyelik sessiz WAV.
    fn song(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("bounce-{}-{name}.wav", std::process::id()));
        let silent = Audio {
            rate: 8_000,
            channels: 1,
            samples: vec![0.0; 8_000],
        };
        std::fs::write(&path, bounce_core::render::wav(&silent, 16)).unwrap();
        path
    }

    #[test]
    fn kullanilmayan_sarki_birakilir_gerekince_yeniden_acilir() {
        let (path, cache) = (song("dinlenme"), Cache::default());
        let first = cache.get(&path).unwrap();
        cache.rest(Duration::from_secs(60));
        assert!(Arc::ptr_eq(&first, &cache.get(&path).unwrap()));
        cache.rest(Duration::ZERO);
        let again = cache.get(&path).unwrap();
        assert!(!Arc::ptr_eq(&first, &again));
        assert_eq!(first.samples, again.samples);
        let _ = std::fs::remove_file(path);
    }
}
