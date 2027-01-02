//! PhotoCraft, LightCraft ve EffectCraft (github.com/storytold, MIT ya da Apache-2.0).
//! Windows programlarının kendisi: sabit sürümden, ilk kullanımda iner, kendi sürecinde çalışır ve
//! penceresi Bounce'un sayfasına oturur (embed.rs). Kuruluma girmezler; indirmeyen için Bounce'un
//! boyu değişmez. Ayarları ve kurtarma dosyaları kendi klasörlerinde durur, silinince kalır.

use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::{
    brand, disk, embed,
    lyrics::{download, Job, Model},
    montage::{settle, unpack},
};

struct Desk {
    id: &'static str,
    program: &'static str,
    /// Açıldığı klasör; sürümü de söyler.
    home: &'static str,
    package: Model,
    /// Arşivin dosyaları en dışta bir klasörün içinde mi.
    wrapped: bool,
    /// Açılmış hâlinin kapladığı yer.
    unpacked_mb: u64,
    /// Ekranda görünen adı: eski yazı, yenisi (`{}` sayfanın adı) ve onu tanıtan, hemen ardındaki yazı.
    texts: &'static [(&'static str, &'static str, &'static str)],
    options: &'static [&'static str],
    /// İlk ayarları: %APPDATA% altındaki dosya ve içi. Kullanıcının ayarı varsa dokunulmaz.
    settings: Option<(&'static str, &'static str)>,
    /// İkinci açılış dosyaları çalışan pencereye verip kapanıyor mu.
    joins: bool,
    kinds: &'static [&'static str],
}

const DESKS: [Desk; 3] = [
    Desk {
        id: "photocraft",
        program: "photocraft.exe",
        home: "photocraft-0.25.0-windows",
        package: Model {
            file: "photocraft-0.25.0-windows-x64-portable.zip",
            source: "https://github.com/storytold/photocraft/releases/download/v0.25.0/",
            sha256: "02b8f66fe19fbb1f60e7d2754c1edd085d89cc8b0b275e1d56b384235621b9e5",
            megabytes: 271,
        },
        wrapped: false,
        unpacked_mb: 455,
        texts: &[("PhotoCraft", "{}", "infoOKWarning")],
        options: &[],
        settings: None,
        joins: true,
        kinds: &[
            "psd", "psb", "pcraft", "png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff",
            "dng", "cr2", "cr3", "nef", "arw", "raf", "orf", "rw2",
        ],
    },
    Desk {
        id: "lightcraft",
        program: "lightcraft.exe",
        home: "lightcraft-0.24.0-windows",
        package: Model {
            file: "lightcraft-0.24.0-windows-x64-portable.zip",
            source: "https://github.com/storytold/lightcraft/releases/download/v0.24.0/",
            sha256: "c5e574d2b5740d30c55ae7b29ebeb6f2adaf0d97d76cd411c7b24b4f3256158b",
            megabytes: 175,
        },
        wrapped: true,
        unpacked_mb: 203,
        texts: &[("Welcome to LightCraft", "Welcome to {}", "A fast")],
        options: &["--no-demo"],
        settings: None,
        joins: false,
        kinds: &[
            "jpg", "jpeg", "png", "webp", "tif", "tiff", "psd", "gif", "bmp", "dng", "cr2", "cr3",
            "nef", "nrw", "arw", "raf", "orf", "rw2", "pef", "srw", "heic", "heif",
        ],
    },
    Desk {
        id: "effectcraft",
        program: "effectcraft.exe",
        home: "effectcraft-0.27.0-windows",
        package: Model {
            file: "effectcraft-0.27.0-windows-x64-portable.zip",
            source: "https://github.com/storytold/effectcraft/releases/download/v0.27.0/",
            sha256: "304bb6a717a4776baaa6aebe8356d669fae64ba3e029f831bec70584c08bcb23",
            megabytes: 122,
        },
        wrapped: true,
        unpacked_mb: 157,
        // Ardındaki yazılar, aynı metnin Gürcücesi.
        texts: &[
            ("Welcome to EffectCraft", "Welcome to {}", "მოგ"),
            ("Join the ArtCraft Discord", "Join the Discord", "შემოგ"),
            ("EffectCraft home page", "Home page", "EffectCraft-"),
            ("EffectCraft on GitHub", "GitHub", "EffectCraft GitHub-"),
            ("More ArtCraft apps", "More apps", "ArtCraft-"),
        ],
        options: &[],
        // Karşılama ekranıyla değil, doğrudan çalışma alanıyla açılsın.
        settings: Some((
            "EffectCraft/prefs.json",
            r#"{"version":6,"startup":{"showHomeOnLaunch":false}}"#,
        )),
        joins: false,
        kinds: &[
            "ecproj", "mp4", "mov", "m4v", "webm", "mkv", "png", "jpg", "jpeg", "webp", "gif",
            "tif", "tiff", "psd", "svg", "wav", "mp3", "flac", "m4a", "aac", "ogg",
        ],
    },
];

fn desk(id: &str) -> Result<&'static Desk, String> {
    DESKS
        .iter()
        .find(|desk| desk.id == id)
        .ok_or_else(|| "Bilinmeyen program".into())
}

fn program(app: &AppHandle, desk: &Desk) -> Result<PathBuf, String> {
    Ok(disk::models(app)?.join(desk.home).join(desk.program))
}

#[derive(Serialize)]
pub struct Craft {
    id: &'static str,
    ready: bool,
    /// Çalışırken de dosya alabiliyor mu.
    joins: bool,
    megabytes: u32,
    unpacked_mb: u64,
}

fn status(app: &AppHandle, desk: &Desk) -> Result<Craft, String> {
    Ok(Craft {
        id: desk.id,
        ready: program(app, desk)?.is_file(),
        joins: desk.joins,
        megabytes: desk.package.megabytes,
        unpacked_mb: desk.unpacked_mb,
    })
}

pub fn all(app: &AppHandle) -> Result<Vec<Craft>, String> {
    DESKS.iter().map(|desk| status(app, desk)).collect()
}

#[tauri::command(async)]
pub fn craft_status(app: AppHandle, id: String) -> Result<Craft, String> {
    status(&app, desk(&id)?)
}

/// Çalışan programın dosyası yazmaya açılamaz.
fn free(app: &AppHandle, desk: &Desk) -> Result<(), String> {
    let program = program(app, desk)?;
    if program.is_file() && fs::OpenOptions::new().write(true).open(program).is_err() {
        return Err("Program açık. Önce onu kapat.".into());
    }
    Ok(())
}

/// Üçünden biri açıkken klasörleri taşınmaz.
pub fn closed(app: &AppHandle) -> Result<(), String> {
    DESKS.iter().try_for_each(|desk| free(app, desk))
}

/// `name`: sayfanın Bounce'taki adı; programın içinde de o görünür.
#[tauri::command(async)]
pub fn craft_download(
    app: AppHandle,
    job: State<'_, Job>,
    id: String,
    name: String,
) -> Result<(), String> {
    if cfg!(not(windows)) {
        return Err("Bu program Mac'te henüz yok".into());
    }
    let desk = desk(&id)?;
    if status(&app, desk)?.ready {
        return Ok(());
    }
    let _busy = job.begin()?;
    let folder = disk::models(&app)?;
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let total = u64::from(desk.package.megabytes);
    disk::need(&folder, total + desk.unpacked_mb + 50)?;
    let archive = folder.join(desk.package.file);
    if !archive.is_file() {
        download(&app, &job, &folder, &desk.package, 0, total)?;
    }
    // Önce yan klasöre açılır; yarıda kalırsa bozuk bir kurulum "hazır" sayılmaz.
    let opening = format!("{}-aciliyor", desk.id);
    let fresh = folder.join(&opening);
    let _ = fs::remove_dir_all(&fresh);
    fs::create_dir_all(&fresh).map_err(|error| error.to_string())?;
    // Komut satırı sürümü kullanılmıyor. `portable.txt` ayarları programın yanına yazdırır, güncellenince giderdi.
    let mut options = vec!["--exclude", "*-cli.exe", "--exclude", "*portable.txt"];
    if !desk.wrapped {
        options.extend(["--strip-components", "0"]);
    }
    unpack(
        &job,
        &folder,
        desk.package.file,
        &opening,
        &options,
        &[],
        "Program açılamadı. Diskte yer olduğuna bakıp tekrar dene.",
    )?;
    let failed = |error: std::io::Error| format!("Program kurulamadı: {error}");
    brand::apply(&fresh.join(desk.program), &name, desk.texts).map_err(failed)?;
    clear(&folder, desk)?;
    settle(&fresh, &folder.join(desk.home)).map_err(failed)?;
    let _ = fs::remove_file(archive);
    if let (Some((file, text)), Some(home)) = (desk.settings, std::env::var_os("APPDATA")) {
        let file = Path::new(&home).join(file);
        if !file.exists() {
            // Yazılamazsa yalnızca karşılama ekranı görünür.
            let _ = file.parent().map(fs::create_dir_all);
            let _ = fs::write(file, text);
        }
    }
    Ok(())
}

/// Programı siler, eski sürümlerden (tarayıcı sürümü dahil) kalanlarla birlikte. Kullanıcının işleri burada durmaz.
fn clear(folder: &Path, desk: &Desk) -> Result<(), String> {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let version = name
            .strip_prefix(desk.id)
            .and_then(|rest| rest.strip_prefix('-'));
        let ours = version.is_some_and(|rest| rest.starts_with(|one: char| one.is_ascii_digit()));
        if ours && entry.path().is_dir() {
            fs::remove_dir_all(entry.path()).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command(async)]
pub fn craft_remove(app: AppHandle, job: State<'_, Job>, id: String) -> Result<(), String> {
    let _busy = job.begin()?;
    let desk = desk(&id)?;
    free(&app, desk)?;
    clear(&disk::models(&app)?, desk)
}

fn known(desk: &Desk, path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|kind| kind.to_str())
            .is_some_and(|kind| desk.kinds.contains(&kind.to_lowercase().as_str()))
}

/// Dosya seçtirir; vazgeçilirse boş döner.
#[tauri::command(async)]
pub fn craft_pick(app: AppHandle, id: String) -> Result<Vec<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;
    let files = app
        .dialog()
        .file()
        .add_filter("Açılabilen dosyalar", desk(&id)?.kinds)
        .blocking_pick_files();
    let files = files.unwrap_or_default().into_iter();
    Ok(files.filter_map(|file| file.into_path().ok()).collect())
}

/// Programı, varsa bu dosyalarla açar. Zaten açıksa dosyalar açık pencereye gider.
#[tauri::command(async)]
pub fn craft_open(app: AppHandle, id: String, paths: Vec<PathBuf>) -> Result<(), String> {
    let desk = desk(&id)?;
    if paths.iter().any(|path| !known(desk, path)) {
        return Err("Program bu dosyayı açamıyor".into());
    }
    let program = program(&app, desk)?;
    if !program.is_file() {
        return Err("Program inmemiş".into());
    }
    let mut command = Command::new(&program);
    command.args(desk.options).args(&paths);
    if let Some(folder) = program.parent() {
        command.current_dir(folder);
    }
    if !embed::alive(&app, desk.id) {
        return embed::open(&app, desk.id, &mut command);
    }
    if paths.is_empty() {
        return Ok(());
    }
    if !desk.joins {
        return Err("Program açık. Dosyayı penceresinin üstüne bırak.".into());
    }
    let sent = command.spawn();
    sent.map(drop)
        .map_err(|error| format!("Program başlatılamadı: {error}"))
}

/// Öbür sayfalardan gelen resimlerin klasörü.
#[tauri::command(async)]
pub fn craft_folder(app: AppHandle) -> Result<PathBuf, String> {
    let videos = app.path().video_dir().map_err(|error| error.to_string())?;
    let folder = videos.join("Bounce Stüdyo");
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder)
}
