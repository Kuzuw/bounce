//! LYNX SHARE (github.com/Ka1-S/LYNX-SHARE, AGPL-3.0): FL Studio projelerini açan DAW. Bounce'un parçası
//! değil, ayrı bir program: istenince kendi yayınından iner, kendi süreciyle çalışır, penceresi
//! sayfanın içinde durur. Bilgisayarda zaten kuruluysa o kullanılır.

use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use serde::Serialize;
use tauri::{AppHandle, State};

use crate::{
    disk, embed,
    lyrics::{download, Job, Model},
    montage::{settle, unpack},
};

pub const ID: &str = "lynx";
const PROGRAM: &str = "LYNX.exe";
const HOME: &str = "lynx-0.1.35.1";
const PACKAGE: Model = Model {
    file: "LYNX-0.1.35.1-beta-windows-x64.zip",
    source: "https://github.com/Ka1-S/LYNX-SHARE/releases/download/v0.1.35.1-beta/",
    sha256: "32dbaf03e396a42dfd5945a21aaebf6f5e12026699db197646d35885a9724764",
    megabytes: 58,
};
const UNPACKED_MB: u64 = 122;
/// Kullanıcının LYNX'e eklediği arka plan resimleri programın yanında durur; güncellenince ya da silinince kaybolmasın.
const PICTURES: &str = "Backgrounds";
const KINDS: [&str; 16] = [
    "flp",
    "lynx",
    "als",
    "flm",
    "dawproject",
    "zip",
    "mid",
    "midi",
    "blx",
    "band",
    "mmp",
    "mmpz",
    "mod",
    "xm",
    "s3m",
    "it",
];

/// Kullanıcının kendi kurduğu LYNX SHARE.
#[cfg(windows)]
fn installed() -> Option<PathBuf> {
    let folders = crate::registry::read(r"Software\LYNX", "InstallDir");
    let mut programs = folders.iter().map(|one| Path::new(one).join(PROGRAM));
    programs.find(|one| one.is_file())
}
#[cfg(not(windows))]
fn installed() -> Option<PathBuf> {
    None
}

fn ours(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(disk::models(app)?.join(HOME).join(PROGRAM))
}

#[derive(Serialize)]
pub struct Lynx {
    ready: bool,
    /// Kullanıcının kendi kurduğu kullanılıyor; Bounce onu indirmez, silmez.
    own: bool,
    megabytes: u32,
    unpacked_mb: u64,
}

pub fn status(app: &AppHandle) -> Result<Lynx, String> {
    let own = installed().is_some();
    Ok(Lynx {
        ready: own || ours(app)?.is_file(),
        own,
        megabytes: PACKAGE.megabytes,
        unpacked_mb: UNPACKED_MB,
    })
}

#[tauri::command(async)]
pub fn lynx_status(app: AppHandle) -> Result<Lynx, String> {
    status(&app)
}

/// Bizim indirdiklerimiz, eski sürümler dahil.
fn homes(folder: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let version = |name: &str| {
        let rest = name.strip_prefix("lynx-")?;
        rest.starts_with(|one: char| one.is_ascii_digit())
            .then_some(())
    };
    entries
        .filter(|entry| version(&entry.file_name().to_string_lossy()).is_some())
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect()
}

/// Çalışan programın dosyası yazmaya açılamaz. `append` yetmez: Windows onu çalışan programda da açar.
fn running(home: &Path) -> bool {
    let program = home.join(PROGRAM);
    program.is_file() && fs::OpenOptions::new().write(true).open(program).is_err()
}

/// Bizim indirdiğimiz LYNX açıkken dosyalarına dokunulmaz.
pub fn closed(app: &AppHandle) -> Result<(), String> {
    if homes(&disk::models(app)?).iter().any(|home| running(home)) {
        return Err("LYNX SHARE açık. Önce onu kapat.".into());
    }
    Ok(())
}

/// Programı siler, kullanıcının resimleri varsa onları bırakır.
fn clear(home: &Path) -> std::io::Result<()> {
    // Önce program: o silinemiyorsa (açıksa) hiçbir şeye dokunulmaz.
    let program = home.join(PROGRAM);
    if program.is_file() {
        fs::remove_file(program)?;
    }
    for entry in fs::read_dir(home)?.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            fs::remove_file(path)?;
        } else if entry.file_name() != PICTURES {
            fs::remove_dir_all(path)?;
        }
    }
    // Yalnızca boşsa silinir.
    let _ = fs::remove_dir(home.join(PICTURES));
    let _ = fs::remove_dir(home);
    Ok(())
}

#[tauri::command(async)]
pub fn lynx_download(app: AppHandle, job: State<'_, Job>) -> Result<(), String> {
    if cfg!(not(windows)) {
        return Err("Bu program Mac'te henüz yok".into());
    }
    if status(&app)?.ready {
        return Ok(());
    }
    let _busy = job.begin()?;
    closed(&app)?;
    let folder = disk::models(&app)?;
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let total = u64::from(PACKAGE.megabytes);
    disk::need(&folder, total + UNPACKED_MB + 50)?;
    let archive = folder.join(PACKAGE.file);
    if !archive.is_file() {
        download(&app, &job, &folder, &PACKAGE, 0, total)?;
    }
    // Önce yan klasöre açılır; yarıda kalırsa bozuk bir kurulum "hazır" sayılmaz.
    let fresh = folder.join("lynx-aciliyor");
    let _ = fs::remove_dir_all(&fresh);
    fs::create_dir_all(&fresh).map_err(|error| error.to_string())?;
    unpack(
        &job,
        &folder,
        PACKAGE.file,
        "lynx-aciliyor",
        &[],
        &[],
        "Program açılamadı. Diskte yer olduğuna bakıp tekrar dene.",
    )?;
    let failed = |error: std::io::Error| format!("Program kurulamadı: {error}");
    for old in homes(&folder) {
        let (from, to) = (old.join(PICTURES), fresh.join(PICTURES));
        if from.is_dir() && !to.exists() {
            fs::rename(from, to).map_err(failed)?;
        }
        clear(&old).map_err(failed)?;
    }
    settle(&fresh, &folder.join(HOME)).map_err(failed)?;
    let _ = fs::remove_file(archive);
    Ok(())
}

#[tauri::command(async)]
pub fn lynx_remove(app: AppHandle, job: State<'_, Job>) -> Result<(), String> {
    let _busy = job.begin()?;
    closed(&app)?;
    for home in homes(&disk::models(&app)?) {
        clear(&home).map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn known(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|kind| kind.to_str())
            .is_some_and(|kind| KINDS.contains(&kind.to_lowercase().as_str()))
}

/// Proje seçtirir; vazgeçilirse boş.
#[tauri::command(async)]
pub fn lynx_pick(app: AppHandle) -> Option<PathBuf> {
    use tauri_plugin_dialog::DialogExt;
    app.dialog()
        .file()
        .add_filter("Açılabilen dosyalar", &KINDS)
        .blocking_pick_file()?
        .into_path()
        .ok()
}

/// LYNX SHARE'i, varsa bu projeyle açar. Zaten açıksa proje onun içinde açılır.
#[tauri::command(async)]
pub fn lynx_open(app: AppHandle, path: Option<PathBuf>) -> Result<(), String> {
    if path.as_deref().is_some_and(|path| !known(path)) {
        return Err("LYNX SHARE bu dosyayı açamıyor".into());
    }
    let program = installed().map_or_else(|| ours(&app), Ok)?;
    if !program.is_file() {
        return Err("LYNX SHARE inmemiş".into());
    }
    let mut command = Command::new(&program);
    command.args(&path);
    if let Some(folder) = program.parent() {
        command.current_dir(folder);
    }
    if embed::alive(&app, ID) {
        // İkinci açılış projeyi çalışan pencereye verir ve kendisi kapanır.
        if path.is_some() {
            let again = command.spawn();
            again.map_err(|error| format!("Program başlatılamadı: {error}"))?;
        }
        return Ok(());
    }
    // Kullanıcının ayrıca açtığı bir LYNX varsa ona karışmaz, yeni pencere açar.
    command.arg("--new-window");
    embed::open(&app, ID, &mut command)
}
