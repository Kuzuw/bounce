//! Montaj masası: FilmCraft (github.com/storytold/filmcraft, MIT ya da Apache-2.0).
//! Kurgu, onun tarayıcı sürümüyle Bounce'un içinde yapılır; bitmiş videoyu aynı motorun
//! Windows programı ekran kartını kullanarak çıkarır. İkisi de sabit sürümden, ilk
//! kullanımda, söz modelleriyle aynı klasöre iner.

use std::{
    borrow::Cow,
    ffi::OsString,
    fs,
    path::{Component, Path, PathBuf},
    process::Stdio,
};

use serde::Serialize;
use tauri::{
    http::{Request, Response},
    AppHandle, Emitter, Manager, State, UriSchemeContext, UriSchemeResponder, Wry,
};

use crate::{
    disk,
    lyrics::{download, hidden, system, Job, Model, STOPPED},
};

const RELEASE: &str = "https://github.com/storytold/filmcraft/releases/download/v0.21.1/";
const WEB: Model = Model {
    file: "filmcraft-web-0.21.1.zip",
    source: RELEASE,
    sha256: "76ac2218397c3a1452dd3b9c7f434be1040820e9d4eff0d6c25f272276200854",
    megabytes: 24,
};
const TOOLS: Model = Model {
    file: "filmcraft-0.21.1-windows-x64-portable.zip",
    source: RELEASE,
    sha256: "f30e9b77f48a443ad7a226b2a61e7eae12cb72a7cfa242213a768f46f6a14890",
    megabytes: 123,
};
/// Açılmış hâlinin kapladığı yer.
const UNPACKED_MB: u64 = 190;
const EXPORTER: &str = "filmcraft-cli.exe";

fn home(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(disk::models(app)?.join("montaj-0.21.1"))
}

#[derive(Serialize)]
pub struct Montage {
    ready: bool,
    megabytes: u32,
}

pub fn status(app: &AppHandle) -> Result<Montage, String> {
    let home = home(app)?;
    Ok(Montage {
        ready: home.join(EXPORTER).is_file() && home.join("web/filmcraft_web.js").is_file(),
        megabytes: WEB.megabytes + TOOLS.megabytes,
    })
}

#[tauri::command(async)]
pub fn montage_status(app: AppHandle) -> Result<Montage, String> {
    status(&app)
}

#[tauri::command(async)]
pub fn montage_download(app: AppHandle, job: State<'_, Job>) -> Result<(), String> {
    if cfg!(not(windows)) {
        return Err("Montaj masası Mac'te henüz yok".into());
    }
    if status(&app)?.ready {
        return Ok(());
    }
    let _busy = job.begin()?;
    let (folder, home) = (disk::models(&app)?, home(&app)?);
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let total = u64::from(WEB.megabytes + TOOLS.megabytes);
    disk::need(&folder, total + UNPACKED_MB + 50)?;
    let mut done = 0;
    for model in [&WEB, &TOOLS] {
        if !folder.join(model.file).is_file() {
            download(&app, &job, &folder, model, done, total)?;
        }
        done += u64::from(model.megabytes);
    }
    // Önce yan klasöre açılır; yarıda kalırsa bozuk bir kurulum "hazır" sayılmaz.
    let fresh = folder.join("montaj-aciliyor");
    let _ = fs::remove_dir_all(&fresh);
    fs::create_dir_all(fresh.join("web")).map_err(|error| error.to_string())?;
    let failed = "Montaj masası açılamadı. Diskte yer olduğuna bakıp tekrar dene.";
    unpack(
        &job,
        &folder,
        WEB.file,
        "montaj-aciliyor/web",
        &[],
        &[],
        failed,
    )?;
    unpack(
        &job,
        &folder,
        TOOLS.file,
        "montaj-aciliyor",
        &[],
        &["*/filmcraft-cli.exe"],
        failed,
    )?;
    settle(&fresh, &home).map_err(|error| format!("Montaj masası kurulamadı: {error}"))?;
    for model in [&WEB, &TOOLS] {
        let _ = fs::remove_file(folder.join(model.file));
    }
    Ok(())
}

/// İnen arşivi en dıştaki klasörünü atarak açar; `to` ve arşiv `folder` içindedir.
/// Klasörün içinden, göreli adlarla çalışır: Windows'un arşiv açıcısı yolda "ş" ve "ı" görünce dosyayı bulamıyor.
pub(crate) fn unpack(
    job: &Job,
    folder: &Path,
    archive: &str,
    to: &str,
    options: &[&str],
    only: &[&str],
    failed: &str,
) -> Result<(), String> {
    let mut command = hidden(system("tar.exe"));
    command
        .current_dir(folder)
        .args(["-xf", archive, "-C", to, "--strip-components", "1"])
        .args(options)
        .args(only);
    job.run(&mut command, || Ok(()))
        .map_err(|error| match error.as_str() {
            STOPPED => error,
            _ => failed.into(),
        })
}

/// Açılmış klasörü yerine koyar. Virüs programı yeni açılan dosyaları bir süre tutabilir.
pub(crate) fn settle(fresh: &Path, home: &Path) -> std::io::Result<()> {
    let _ = fs::remove_dir_all(home);
    let mut tries = 0;
    while let Err(error) = fs::rename(fresh, home) {
        tries += 1;
        if tries > 40 {
            return Err(error);
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn montage_remove(app: AppHandle, job: State<'_, Job>) -> Result<(), String> {
    let _busy = job.begin()?;
    match fs::remove_dir_all(home(&app)?) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

const PAGE: [(&str, &[u8]); 3] = [
    ("index.html", include_bytes!("../montaj/index.html")),
    ("host.css", include_bytes!("../montaj/host.css")),
    ("host.js", include_bytes!("../montaj/host.js")),
];

/// `http://montaj.localhost`: yalnızca Bounce'un kendi arayüzünün içinden açılır.
pub fn serve(
    context: UriSchemeContext<'_, Wry>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let ours = context.webview_label() == "ui";
    let app = context.app_handle().clone();
    let path = request.uri().path().trim_start_matches('/').to_string();
    std::thread::spawn(move || {
        let body = ours.then(|| page(&app, &path)).flatten();
        let kind = match path.rsplit('.').next() {
            Some("html") => "text/html; charset=utf-8",
            Some("js") => "text/javascript; charset=utf-8",
            Some("css") => "text/css; charset=utf-8",
            Some("wasm") => "application/wasm",
            Some("png") => "image/png",
            _ => "application/octet-stream",
        };
        let response = Response::builder()
            .status(if body.is_some() { 200 } else { 404 })
            .header("Content-Type", kind)
            .header("Cache-Control", "no-cache")
            // Dışarıya hiçbir istek çıkamaz: yalnızca kendi dosyaları ve kullanıcının klipleri.
            .header(
                "Content-Security-Policy",
                "default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors http://tauri.localhost",
            )
            .body(body.unwrap_or_default());
        if let Ok(response) = response {
            responder.respond(response);
        }
    });
}

fn page(app: &AppHandle, path: &str) -> Option<Cow<'static, [u8]>> {
    if let Some((_, body)) = PAGE.iter().find(|(name, _)| *name == path) {
        return Some(Cow::Borrowed(body));
    }
    let inside = Path::new(path)
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    let file = home(app).ok()?.join("web").join(path);
    inside
        .then(|| fs::read(file).ok().map(Cow::Owned))
        .flatten()
}

/// Projelerin, içeri alınan parçaların ve biten videoların klasörü.
#[tauri::command(async)]
pub fn montage_folder(app: AppHandle, inner: Option<String>) -> Result<PathBuf, String> {
    let mut folder = app
        .path()
        .video_dir()
        .map_err(|error| error.to_string())?
        .join("Bounce Montajları");
    if inner.is_some() {
        folder.push("Medya");
    }
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder)
}

#[derive(Serialize)]
pub struct Piece {
    path: PathBuf,
    name: String,
    size: u64,
}

const KINDS: [&str; 24] = [
    "mp4", "mov", "m4v", "webm", "mkv", "avi", "mxf", "png", "jpg", "jpeg", "webp", "gif", "bmp",
    "tif", "tiff", "wav", "mp3", "flac", "m4a", "aac", "ogg", "aif", "aiff", "srt",
];

/// Masaya konacak dosyalar: seçtirir ya da (`paths` verilirse) var olanları döndürür.
#[tauri::command(async)]
pub fn montage_media(app: AppHandle, paths: Option<Vec<PathBuf>>) -> Vec<Piece> {
    use tauri_plugin_dialog::DialogExt;
    let paths = paths.unwrap_or_else(|| {
        let files = app
            .dialog()
            .file()
            .add_filter("Video, görsel, ses, altyazı", &KINDS)
            .blocking_pick_files();
        let files = files.unwrap_or_default().into_iter();
        files.filter_map(|file| file.into_path().ok()).collect()
    });
    paths
        .into_iter()
        .filter(|path| known(path))
        .filter_map(|path| {
            Some(Piece {
                size: path.metadata().ok()?.len(),
                name: path.file_name()?.to_string_lossy().into(),
                path,
            })
        })
        .collect()
}

fn known(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .and_then(|kind| kind.to_str())
            .is_some_and(|kind| KINDS.contains(&kind.to_lowercase().as_str()))
}

/// Dosyayı masaya parça parça taşır; koca bir film belleğe tek seferde alınmaz.
#[tauri::command(async)]
pub fn montage_read(path: PathBuf, at: u64, length: u64) -> Result<tauri::ipc::Response, String> {
    if !known(&path) {
        return Err("Bu dosya masaya konamaz".into());
    }
    slice(&path, at, length).map(tauri::ipc::Response::new)
}

/// Dosyanın `at` baytından sonraki parçası, en çok 32 MB.
pub(crate) fn slice(path: &Path, at: u64, length: u64) -> Result<Vec<u8>, String> {
    use std::io::{Read, Seek, SeekFrom};
    let said = |error: std::io::Error| format!("Dosya okunamadı: {error}");
    let mut file = fs::File::open(path).map_err(said)?;
    file.seek(SeekFrom::Start(at)).map_err(said)?;
    let mut bytes = Vec::new();
    file.take(length.min(32 << 20))
        .read_to_end(&mut bytes)
        .map_err(said)?;
    Ok(bytes)
}

/// Kurulu bir proje dosyasını okur; `None`: kullanıcı vazgeçti.
#[derive(Serialize)]
pub struct Project {
    path: PathBuf,
    name: String,
    text: String,
}

#[tauri::command(async)]
pub fn montage_open(app: AppHandle, path: Option<PathBuf>) -> Result<Option<Project>, String> {
    use tauri_plugin_dialog::DialogExt;
    let path = match path {
        Some(path) => Some(path),
        None => app
            .dialog()
            .file()
            .set_directory(montage_folder(app.clone(), None)?)
            .add_filter("Montaj projesi", &["fcproj"])
            .blocking_pick_file()
            .and_then(|file| file.into_path().ok()),
    };
    let Some(path) = path else {
        return Ok(None);
    };
    if path.extension().is_none_or(|kind| kind != "fcproj") {
        return Err("Bu bir montaj projesi değil".into());
    }
    let text = fs::read_to_string(&path).map_err(|error| format!("Proje okunamadı: {error}"))?;
    let name = path.file_stem().unwrap_or_default().to_string_lossy();
    Ok(Some(Project {
        name: name.into(),
        text,
        path,
    }))
}

/// Projeyi yazar; `path` boşsa montaj klasöründe bu adla yeni dosya açar.
#[tauri::command(async)]
pub fn montage_save(
    app: AppHandle,
    path: Option<PathBuf>,
    name: String,
    text: String,
) -> Result<PathBuf, String> {
    let target = match path {
        Some(path) if path.extension().is_some_and(|kind| kind == "fcproj") => path,
        Some(_) => return Err("Bu bir montaj projesi değil".into()),
        None => {
            let folder = montage_folder(app, None)?;
            let name = crate::library::clean_name(&name);
            (1..1000)
                .map(|n| match n {
                    1 => folder.join(format!("{name}.fcproj")),
                    _ => folder.join(format!("{name} {n}.fcproj")),
                })
                .find(|path| !path.exists())
                .ok_or("Bu adda çok fazla proje var")?
        }
    };
    // Önce yan dosyaya: yazarken bilgisayar kapanırsa eski proje sağlam kalır.
    let fresh = target.with_extension("yeni");
    fs::write(&fresh, text)
        .and_then(|()| fs::rename(&fresh, &target))
        .map_err(|error| format!("Proje kaydedilemedi: {error}"))?;
    Ok(target)
}

/// Projeden bitmiş videoyu çıkarır. `settings` motorun dışa aktarma ayarlarıdır.
#[tauri::command(async)]
pub fn montage_export(
    app: AppHandle,
    job: State<'_, Job>,
    text: String,
    target: PathBuf,
    settings: serde_json::Value,
) -> Result<PathBuf, String> {
    let _busy = job.begin()?;
    let home = home(&app)?;
    if !home.join(EXPORTER).is_file() {
        return Err("Önce montaj masasını indir".into());
    }
    let desk = home.join(format!("is-{}", std::process::id()));
    fs::create_dir_all(&desk).map_err(|error| error.to_string())?;
    let result = export(&app, &job, &home, &desk, text, &target, settings);
    let _ = fs::remove_dir_all(&desk);
    if result.is_err() {
        let _ = fs::remove_file(&target);
    }
    result.map(|()| target)
}

fn export(
    app: &AppHandle,
    job: &Job,
    home: &Path,
    desk: &Path,
    text: String,
    target: &Path,
    mut settings: serde_json::Value,
) -> Result<(), String> {
    let project = desk.join("proje.fcproj");
    fs::write(&project, text).map_err(|error| error.to_string())?;
    if let Some(folder) = target.parent() {
        disk::need(folder, 200)?;
    }
    let wanted = settings.as_object_mut().ok_or("Ayarlar okunamadı")?;
    wanted.insert("path".into(), target.to_string_lossy().into());
    wanted.insert("wait".into(), true.into());
    let log = desk.join("gunluk.txt");
    let file = fs::File::create(&log).map_err(|error| error.to_string())?;
    let arguments: [OsString; 8] = [
        "--project".into(),
        project.into(),
        "--data-dir".into(),
        desk.join("veri").into(),
        "--compact".into(),
        "exec".into(),
        "file.exportMedia".into(),
        settings.to_string().into(),
    ];
    let mut last = u64::MAX;
    let result = job.run(
        hidden(home.join(EXPORTER))
            .args(arguments)
            .stdout(Stdio::null())
            .stderr(file),
        || {
            let size = target.metadata().map(|meta| meta.len()).unwrap_or(0) / 100_000;
            if size != last {
                last = size;
                let _ = app.emit_to("ui", "montage-progress", size as f64 / 10.0);
            }
            Ok(())
        },
    );
    match result {
        Err(error) if error == STOPPED => Err(error),
        Ok(()) if target.is_file() => Ok(()),
        _ => {
            let log = fs::read(&log).unwrap_or_default();
            let log = String::from_utf8_lossy(&log);
            let line = log.lines().rev().find(|line| !line.trim().is_empty());
            Err(format!(
                "Video çıkarılamadı. {}",
                line.unwrap_or("Motor bir neden yazmadı.")
            ))
        }
    }
}
