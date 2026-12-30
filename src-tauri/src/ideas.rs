//! Fikir defteri: sesli notlar `Müzik\Bounce Fikirleri` klasöründe düz WAV olarak durur,
//! istenirse MIDI'ye çevrilir. Yazıları ve etiketleri arayüz `ideas` kaydında tutar.

use std::{
    fs,
    path::{Path, PathBuf},
};

use bounce_core::pitch::{midi, notes, Note};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::audio;

fn home(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .audio_dir()
        .map_err(|error| error.to_string())?
        .join("Bounce Fikirleri");
    fs::create_dir_all(&folder).map_err(|error| format!("Klasör açılamadı: {error}"))?;
    Ok(folder)
}

#[tauri::command(async)]
pub fn ideas_folder(app: AppHandle) -> Result<PathBuf, String> {
    home(&app)
}

#[derive(Serialize)]
pub struct Melody {
    notes: Vec<Note>,
    file: PathBuf,
}

/// Mırıldanılan ezgiyi kaydın yanına MIDI olarak yazar. `grid`: en küçük adım (vuruş).
#[tauri::command(async)]
pub fn idea_midi(path: PathBuf, bpm: f64, grid: f64) -> Result<Melody, String> {
    let sound = audio::decode(&path)?;
    let notes = notes(&sound.mono(), sound.rate);
    if notes.is_empty() {
        return Err(
            "Bu kayıtta net bir ezgi duyulmadı. Tek sesle, beatsiz mırıldan ya da ıslık çal."
                .into(),
        );
    }
    let file = path.with_extension("mid");
    let bytes = midi(&notes, bpm.clamp(30.0, 300.0), grid.clamp(0.0, 4.0));
    fs::write(&file, bytes).map_err(|error| format!("Kaydedilemedi: {error}"))?;
    Ok(Melody { notes, file })
}

/// Kaydı ve MIDI'sini Geri Dönüşüm Kutusu'na atar. Başka klasördeki dosyaya dokunmaz.
#[tauri::command(async)]
pub fn idea_remove(app: AppHandle, path: PathBuf) -> Result<(), String> {
    if path.parent() != Some(home(&app)?.as_path()) {
        return Err("Bu dosya fikir defterinin değil".into());
    }
    for file in [path.with_extension("mid"), path] {
        if file.is_file() {
            recycle(&file)?;
        }
    }
    Ok(())
}

#[cfg(windows)]
fn recycle(file: &Path) -> Result<(), String> {
    use std::{ffi::c_void, os::windows::ffi::OsStrExt, ptr};
    #[repr(C)]
    struct Operation {
        window: *mut c_void,
        action: u32,
        from: *const u16,
        to: *const u16,
        flags: u16,
        aborted: i32,
        names: *mut c_void,
        title: *const u16,
    }
    #[link(name = "shell32")]
    extern "system" {
        fn SHFileOperationW(operation: *mut Operation) -> i32;
    }
    const DELETE: u32 = 3;
    // Geri alınabilir, sorusuz, sessiz.
    const FLAGS: u16 = 0x40 | 0x10 | 0x4 | 0x400;
    // Liste iki sıfırla biter.
    let from: Vec<u16> = file.as_os_str().encode_wide().chain([0, 0]).collect();
    let mut operation = Operation {
        window: ptr::null_mut(),
        action: DELETE,
        from: from.as_ptr(),
        to: ptr::null(),
        flags: FLAGS,
        aborted: 0,
        names: ptr::null_mut(),
        title: ptr::null(),
    };
    // Güvenli: `from` çağrı bitene kadar yaşar, yapı Windows'un beklediği düzende.
    match unsafe { SHFileOperationW(&mut operation) } {
        0 => Ok(()),
        code => Err(format!("Silinemedi ({code})")),
    }
}

#[cfg(not(windows))]
fn recycle(file: &Path) -> Result<(), String> {
    fs::remove_file(file).map_err(|error| error.to_string())
}
