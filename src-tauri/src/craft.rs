//! PhotoCraft, LightCraft ve EffectCraft (github.com/storytold, MIT ya da Apache-2.0).
//! Montaj masası gibi: tarayıcı sürümleri sabit sürümden, ilk kullanımda iner ve Bounce'un
//! içinde çalışır. Kuruluma girmezler; indirmeyen için Bounce'un boyu değişmez.

use std::{
    borrow::Cow,
    fs,
    path::{Component, Path, PathBuf},
};

use serde::Serialize;
use tauri::{
    http::{Request, Response},
    AppHandle, Manager, State, UriSchemeContext, UriSchemeResponder, Wry,
};

use crate::{
    disk,
    lyrics::{download, Job, Model},
    montage::{settle, unpack},
};

struct Desk {
    id: &'static str,
    /// Açıldığı klasör; sürümü de söyler.
    home: &'static str,
    package: Model,
    /// Açılmış hâlinin kapladığı yer.
    unpacked_mb: u64,
    kinds: &'static [&'static str],
}

const DESKS: [Desk; 3] = [
    Desk {
        id: "photocraft",
        home: "photocraft-0.25.0",
        package: Model {
            file: "photocraft-web-0.25.0.zip",
            source: "https://github.com/storytold/photocraft/releases/download/v0.25.0/",
            sha256: "8a6709a9627548561374e3d9b07675b28686254c18fe6851835d8c08aaa20c92",
            megabytes: 45,
        },
        unpacked_mb: 46,
        kinds: &[
            "psd", "psb", "pcraft", "png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff",
            "dng", "cr2", "cr3", "nef", "arw", "raf", "orf", "rw2",
        ],
    },
    Desk {
        id: "lightcraft",
        home: "lightcraft-0.24.0",
        package: Model {
            file: "lightcraft-web-0.24.0.zip",
            source: "https://github.com/storytold/lightcraft/releases/download/v0.24.0/",
            sha256: "5aba29711eba34e103ff8d3f86ed3a41538b525bfc135b3bc208e57f0319a57c",
            megabytes: 102,
        },
        unpacked_mb: 82,
        kinds: &[
            "jpg", "jpeg", "png", "webp", "tif", "tiff", "psd", "gif", "bmp", "dng", "cr2", "cr3",
            "nef", "nrw", "arw", "raf", "orf", "rw2", "pef", "srw", "heic", "heif",
        ],
    },
    Desk {
        id: "effectcraft",
        home: "effectcraft-0.27.0",
        package: Model {
            file: "effectcraft-web-0.27.0.zip",
            source: "https://github.com/storytold/effectcraft/releases/download/v0.27.0/",
            sha256: "1ab5e26e1aee316f7bb7e8a2cdadcdec8cbf7f2d6f1f1f273c57b89e9d1b2cce",
            megabytes: 33,
        },
        unpacked_mb: 107,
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

fn home(app: &AppHandle, desk: &Desk) -> Result<PathBuf, String> {
    Ok(disk::models(app)?.join(desk.home))
}

#[derive(Serialize)]
pub struct Craft {
    id: &'static str,
    ready: bool,
    megabytes: u32,
    unpacked_mb: u64,
}

fn status(app: &AppHandle, desk: &Desk) -> Result<Craft, String> {
    Ok(Craft {
        id: desk.id,
        ready: home(app, desk)?.join("index.html").is_file(),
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

#[tauri::command(async)]
pub fn craft_download(app: AppHandle, job: State<'_, Job>, id: String) -> Result<(), String> {
    if cfg!(not(windows)) {
        return Err("Bu program Mac'te henüz yok".into());
    }
    let desk = desk(&id)?;
    if status(&app, desk)?.ready {
        return Ok(());
    }
    let _busy = job.begin()?;
    let (folder, home) = (disk::models(&app)?, home(&app, desk)?);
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
    unpack(
        &job,
        &folder,
        desk.package.file,
        &opening,
        // Sunucular için sıkıştırılmış kopyalar; burada yalnızca yer kaplarlar.
        &["--exclude", "*.br", "--exclude", "*.gz"],
        &[],
        "Program açılamadı. Diskte yer olduğuna bakıp tekrar dene.",
    )?;
    clear(&folder, desk)?;
    settle(&fresh, &home).map_err(|error| format!("Program kurulamadı: {error}"))?;
    let _ = fs::remove_file(archive);
    Ok(())
}

/// Programı siler, eski sürümlerden kalanlarla birlikte. Kullanıcının işleri burada durmaz.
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
    clear(&disk::models(&app)?, desk(&id)?)
}

/// `http://photocraft.localhost` ve kardeşleri: yalnızca Bounce'un kendi arayüzünün içinden açılır.
/// Her program kendi adresinde durur; biri ötekinin kayıtlarını göremez.
pub fn photocraft(
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    serve(&DESKS[0], context, request, responder);
}
pub fn lightcraft(
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    serve(&DESKS[1], context, request, responder);
}
pub fn effectcraft(
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    serve(&DESKS[2], context, request, responder);
}

fn serve(
    desk: &'static Desk,
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let ours = context.webview_label() == "ui";
    let app = context.app_handle().clone();
    let path = request.uri().path().trim_start_matches('/').to_string();
    std::thread::spawn(move || {
        let body = ours.then(|| page(&app, desk, &path)).flatten();
        let kind = match path.rsplit('.').next() {
            Some("html") => "text/html; charset=utf-8",
            Some("js") => "text/javascript; charset=utf-8",
            Some("json") => "application/json",
            Some("wasm") => "application/wasm",
            Some("svg") => "image/svg+xml",
            Some("png") => "image/png",
            _ => "application/octet-stream",
        };
        let response = Response::builder()
            .status(if body.is_some() { 200 } else { 404 })
            .header("Content-Type", kind)
            .header("Cache-Control", "no-cache")
            // Dışarıya hiçbir istek çıkamaz. Satır içi betik, programların kendi açılış sayfasında var.
            .header(
                "Content-Security-Policy",
                "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors http://tauri.localhost",
            )
            .body(body.unwrap_or_default());
        if let Ok(response) = response {
            responder.respond(response);
        }
    });
}

const BRIDGE: &str = "bounce-bridge.js";
const LOGO: &str = "bounce-logo.png";

fn page(app: &AppHandle, desk: &Desk, path: &str) -> Option<Cow<'static, [u8]>> {
    match path {
        BRIDGE => return Some(Cow::Borrowed(include_bytes!("../craft/bridge.js"))),
        LOGO => return Some(Cow::Borrowed(include_bytes!("../icons/128x128.png"))),
        // İlk açılışta örnek proje yerine boş sayfa; sonra kalınan iş gelir.
        "effectcraft-config.json" => return Some(Cow::Borrowed(br#"{"startup":"empty"}"#)),
        _ => {}
    }
    let inside = Path::new(path)
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    let file = home(app, desk).ok()?.join(path);
    let body = inside.then(|| fs::read(file).ok()).flatten()?;
    if path != "index.html" {
        return Some(Cow::Owned(body));
    }
    let html = String::from_utf8(body).ok()?;
    let with = format!("<head><script src=\"{BRIDGE}\"></script>");
    Some(Cow::Owned(html.replacen("<head>", &with, 1).into_bytes()))
}

#[derive(Serialize)]
pub struct Piece {
    path: PathBuf,
    name: String,
    size: u64,
}

fn known(desk: &Desk, path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|kind| kind.to_str())
            .is_some_and(|kind| desk.kinds.contains(&kind.to_lowercase().as_str()))
}

/// Programa konacak dosyalar: seçtirir ya da (`paths` verilirse) içlerinden açılabilenleri döndürür.
#[tauri::command(async)]
pub fn craft_media(
    app: AppHandle,
    id: String,
    paths: Option<Vec<PathBuf>>,
) -> Result<Vec<Piece>, String> {
    use tauri_plugin_dialog::DialogExt;
    let desk = desk(&id)?;
    let paths = paths.unwrap_or_else(|| {
        let files = app
            .dialog()
            .file()
            .add_filter("Açılabilen dosyalar", desk.kinds)
            .blocking_pick_files();
        let files = files.unwrap_or_default().into_iter();
        files.filter_map(|file| file.into_path().ok()).collect()
    });
    Ok(paths
        .into_iter()
        .filter(|path| known(desk, path))
        .filter_map(|path| {
            Some(Piece {
                size: path.metadata().ok()?.len(),
                name: path.file_name()?.to_string_lossy().into(),
                path,
            })
        })
        .collect())
}

/// Dosyayı parça parça taşır; koca bir film belleğe tek seferde alınmaz.
#[tauri::command(async)]
pub fn craft_read(
    id: String,
    path: PathBuf,
    at: u64,
    length: u64,
) -> Result<tauri::ipc::Response, String> {
    if !known(desk(&id)?, &path) {
        return Err("Bu dosya burada açılamaz".into());
    }
    crate::montage::slice(&path, at, length).map(tauri::ipc::Response::new)
}

/// Kaydetme penceresine sığmayacak kadar büyük çıktıların klasörü.
#[tauri::command(async)]
pub fn craft_folder(app: AppHandle) -> Result<PathBuf, String> {
    let videos = app.path().video_dir().map_err(|error| error.to_string())?;
    let folder = videos.join("Bounce Stüdyo");
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder)
}
