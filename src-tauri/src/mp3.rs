//! Dışa aktarma: WAV ya da kapağı, etiketleri ve sözleri içinde MP3 (LAME).

use std::{
    fs,
    path::{Path, PathBuf},
};

use bounce_core::{
    digest::base64,
    id3::{tag, Tags},
    render::{render, wav, Clip},
    resample::resample,
    sound::{apply, level, Sound},
    Audio,
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::{audio::Cache, library::clean_name, lyrics::hidden, net::Desk};

/// MP3'ün bildiği hızlara getirir: 96 ve 192 kHz 48'e, 88,2 kHz 44,1'e iner.
fn plain(audio: &Audio) -> Option<Audio> {
    if [32_000, 44_100, 48_000].contains(&audio.rate) && audio.channels <= 2 {
        return None;
    }
    let rate = match audio.rate {
        32_000 => 32_000,
        rate if rate % 11_025 == 0 => 44_100,
        _ => 48_000,
    };
    let channels = audio.channels.min(2);
    let sides: Vec<Vec<f32>> = (0..channels)
        .map(|channel| {
            let samples = audio.samples.iter().skip(channel);
            let side: Vec<f32> = samples.step_by(audio.channels).copied().collect();
            resample(&side, audio.rate, rate, 32)
        })
        .collect();
    let samples = (0..sides[0].len())
        .flat_map(|frame| sides.iter().map(move |side| side[frame]))
        .collect();
    Some(Audio {
        rate,
        channels,
        samples,
    })
}

/// `quality`: "320", "256", "192", "128" ya da "v0" (değişken, en küçük kayıpsıza yakın).
pub fn encode(
    app: &AppHandle,
    audio: &Audio,
    quality: &str,
    tags: &Tags,
    cover: Option<&[u8]>,
) -> Result<Vec<u8>, String> {
    let ready = plain(audio);
    let audio = ready.as_ref().unwrap_or(audio);
    let desk = Desk::open(app)?;
    fs::write(desk.path().join("ses.wav"), wav(audio, 24))
        .map_err(|error| format!("Geçici dosya yazılamadı: {error}"))?;
    let engine = app
        .path()
        .resource_dir()
        .map_err(|error| error.to_string())?
        .join("motor")
        .join(crate::lyrics::program_file("lame"));
    let rate = match quality {
        "v0" => ["-V", "0"],
        "128" | "192" | "256" | "320" => ["-b", quality],
        _ => return Err("Bilinmeyen kalite".into()),
    };
    let done = hidden(engine)
        .current_dir(desk.path())
        .args(["--quiet", "--noreplaygain", "-h"])
        .args(rate)
        .args(["ses.wav", "ses.mp3"])
        .status()
        .map_err(|error| format!("MP3 motoru açılamadı: {error}"))?;
    let sound = fs::read(desk.path().join("ses.mp3")).unwrap_or_default();
    if !done.success() || sound.is_empty() {
        return Err("MP3 yapılamadı, diskte yer kaldığından emin ol".into());
    }
    let mut out = tag(tags, cover.map(|cover| ("image/jpeg", cover)));
    out.extend(sound);
    Ok(out)
}

/// Aynı adda dosya varsa numara ekler.
pub fn free_name(folder: &Path, name: &str) -> Result<PathBuf, String> {
    let name = clean_name(name);
    let (stem, extension) = name.rsplit_once('.').unwrap_or((&name, "bin"));
    (1..1000)
        .map(|n| match n {
            1 => folder.join(format!("{stem}.{extension}")),
            _ => folder.join(format!("{stem} ({n}).{extension}")),
        })
        .find(|path| !path.exists())
        .ok_or("Bu adda çok fazla dosya var".into())
}

#[derive(serde::Serialize)]
pub struct Level {
    gain_db: f64,
    lufs: Option<f32>,
    peak_db: f32,
}

/// Dışa aktarılacak sesin yüksekliği. `target` verilirse ona ulaştıran düzeyi de bulur.
#[tauri::command(async)]
pub fn sound_level(
    cache: State<'_, Cache>,
    path: PathBuf,
    clips: Vec<Clip>,
    sound: Option<Sound>,
    target: Option<f64>,
) -> Result<Level, String> {
    let cut = render(&*cache.get(&path)?, &clips);
    let found = level(&cut, &sound.unwrap_or_default(), target);
    Ok(Level {
        gain_db: found.gain_db,
        lufs: found.loudness.lufs,
        peak_db: found.loudness.peak_db,
    })
}

/// Kaydedilen yolu döndürür; kullanıcı vazgeçerse `None`. `format`: "wav16", "wav24" ya
/// da MP3 kalitesi. `folder` verilirse yer sorulmaz (toplu çıkarma).
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn track_export(
    app: AppHandle,
    cache: State<'_, Cache>,
    path: PathBuf,
    clips: Option<Vec<Clip>>,
    sound: Option<Sound>,
    format: String,
    name: String,
    tags: Option<Tags>,
    cover: Option<String>,
    folder: Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    let kind = if format.starts_with("wav") {
        "wav"
    } else {
        "mp3"
    };
    let name = clean_name(&format!("{name}.{kind}"));
    let target = match folder {
        Some(folder) => free_name(&folder, &name)?,
        None => {
            let mut dialog = app
                .dialog()
                .file()
                .add_filter(kind.to_uppercase(), &[kind])
                .set_file_name(name);
            if let Some(folder) = path.parent() {
                dialog = dialog.set_directory(folder);
            }
            let picked = dialog.blocking_save_file();
            match picked.and_then(|file| file.into_path().ok()) {
                Some(target) => target,
                None => return Ok(None),
            }
        }
    };
    if target == path {
        return Err("Orijinal dosyanın üstüne yazılmaz, başka bir ad seç".into());
    }
    let audio = cache.get(&path)?;
    let cut = clips.map(|clips| render(&audio, &clips));
    let audio = cut.as_ref().unwrap_or(&audio);
    let shaped = sound.map(|sound| apply(audio, &sound));
    let audio = shaped.as_ref().unwrap_or(audio);
    if audio.samples.is_empty() {
        return Err("Dışa aktarılacak ses kalmamış".into());
    }
    let bytes = match format.as_str() {
        "wav16" => wav(audio, 16),
        "wav24" => wav(audio, 24),
        quality => {
            let cover = cover.as_deref().and_then(base64);
            encode(
                &app,
                audio,
                quality,
                &tags.unwrap_or_default(),
                cover.as_deref(),
            )?
        }
    };
    fs::write(&target, bytes).map_err(|error| format!("Kaydedilemedi: {error}"))?;
    Ok(Some(target))
}
