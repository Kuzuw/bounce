//! Klasörlerdeki şarkılar: listeleme, export takibi, analiz, dışa aktarma.

use std::{
    borrow::Cow,
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Mutex,
    },
    time::{Duration, Instant, UNIX_EPOCH},
};

use bounce_core::{
    analysis::{analyze, Analysis},
    cut::{phrases, Region, VocalOptions},
    digest::base64,
    repeat::{echoes, IN_MIX},
    sync::find,
};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

use crate::{
    audio::{self, Cache},
    net::{belongs, encode, AGENT},
    store::{self, Store},
};

const DEPTH: usize = 4;
/// Analiz yöntemi değişince artar, eski kayıtlar yeniden hesaplanır.
const VERSION: u32 = 2;

#[derive(Clone, Serialize)]
pub struct Track {
    path: PathBuf,
    name: String,
    folder: String,
    size: u64,
    /// Değişme zamanı, 1970'ten beri milisaniye.
    modified: u64,
    analysis: Option<Analysis>,
    /// Şarkıya kapak seçilmiş mi?
    cover: bool,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    version: u32,
    size: u64,
    modified: u64,
    analysis: Analysis,
}

fn track(store: &Store, path: &Path) -> Option<Track> {
    let meta = path.metadata().ok().filter(fs::Metadata::is_file)?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?;
    let modified = modified.as_millis() as u64;
    let saved: Option<Saved> = store::read(&store.record("analysis", path));
    let analysis = saved
        .filter(|saved| {
            saved.version == VERSION && saved.size == meta.len() && saved.modified == modified
        })
        .map(|saved| saved.analysis);
    let text = |part: Option<&std::ffi::OsStr>| part.unwrap_or_default().to_string_lossy().into();
    Some(Track {
        path: path.to_path_buf(),
        name: text(path.file_name()),
        folder: text(path.parent().and_then(Path::file_name)),
        size: meta.len(),
        modified,
        analysis,
        cover: cover_file(store, path).is_file(),
    })
}

fn cover_file(store: &Store, track: &Path) -> PathBuf {
    store.record("covers", track).with_extension("jpg")
}

/// Şarkının kapağını saklar (JPEG, base64); boş gelirse kaldırır. Şarkı dosyasına dokunmaz.
#[tauri::command(async)]
pub fn cover_save(
    store: State<'_, Store>,
    path: PathBuf,
    image: Option<String>,
) -> Result<(), String> {
    let file = cover_file(&store, &path);
    let Some(image) = image else {
        let _ = fs::remove_file(file);
        return Ok(());
    };
    let bytes = base64(&image).filter(|bytes| bytes.starts_with(&[0xff, 0xd8]));
    let bytes = bytes.ok_or("Kapak okunamadı")?;
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    }
    fs::write(file, bytes).map_err(|error| format!("Kapak kaydedilemedi: {error}"))
}

/// Kapağın kendisi; yoksa boş.
#[tauri::command(async)]
pub fn cover_load(store: State<'_, Store>, path: PathBuf) -> Response {
    Response::new(fs::read(cover_file(&store, &path)).unwrap_or_default())
}

fn collect(folder: &Path, depth: usize, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        // Kısayol klasörlere girilmez; sonsuz döngü ihtimali var.
        match entry.file_type() {
            Ok(kind) if kind.is_dir() && depth > 0 => collect(&path, depth - 1, found),
            Ok(kind) if kind.is_file() && audio::is_audio(&path) => found.push(path),
            _ => {}
        }
    }
}

/// Her şarkının kaydı ayrı bir dosyada; büyük kütüphane birkaç koldan okunur.
fn tracks_of(store: &Store, paths: &[PathBuf]) -> Vec<Track> {
    const ARMS: usize = 4;
    let read = |part: &[PathBuf]| -> Vec<Track> {
        let known = part.iter().filter_map(|path| track(store, path));
        known.collect()
    };
    if paths.len() < 64 {
        return read(paths);
    }
    std::thread::scope(|scope| {
        let parts = paths.chunks(paths.len().div_ceil(ARMS));
        let arms: Vec<_> = parts.map(|part| scope.spawn(|| read(part))).collect();
        arms.into_iter()
            .flat_map(|arm| arm.join().expect("kütüphane okunuyor"))
            .collect()
    })
}

#[tauri::command(async)]
pub fn tracks_list(store: State<'_, Store>) -> Vec<Track> {
    let mut found = Vec::new();
    for folder in store.settings().folders {
        collect(&folder, DEPTH, &mut found);
    }
    found.sort_unstable();
    found.dedup();
    let mut tracks = tracks_of(&store, &found);
    tracks.sort_by_key(|track| std::cmp::Reverse(track.modified));
    tracks
}

fn analyzed(app: &AppHandle, path: &Path, keep: bool) -> Result<Track, String> {
    let store = app.state::<Store>();
    let mut found = track(&store, path).ok_or("Dosya bulunamadı")?;
    if found.analysis.is_none() {
        let analysis = if keep {
            analyze(&*app.state::<Cache>().get(path)?)
        } else {
            // Kütüphane taraması editördeki şarkıyı bellekten itmesin.
            analyze(&audio::decode(path)?)
        };
        let saved = Saved {
            version: VERSION,
            size: found.size,
            modified: found.modified,
            analysis,
        };
        let _ = store::write(&store.record("analysis", path), &saved);
        found.analysis = Some(saved.analysis);
    }
    Ok(found)
}

#[tauri::command(async)]
pub fn track_analyze(app: AppHandle, path: PathBuf) -> Result<Track, String> {
    analyzed(&app, &path, false)
}

/// Başlık: hız, kanal sayısı, kare sayısı (u32); ardından kanal kanal f32 örnekler.
#[tauri::command(async)]
pub fn track_audio(cache: State<'_, Cache>, path: PathBuf) -> Result<Response, String> {
    let audio = cache.get(&path)?;
    let mut bytes = Vec::with_capacity(12 + audio.samples.len() * 4);
    for value in [audio.rate, audio.channels as u32, audio.frames() as u32] {
        bytes.extend(value.to_le_bytes());
    }
    for channel in 0..audio.channels {
        for sample in audio.samples[channel..].iter().step_by(audio.channels) {
            bytes.extend(sample.to_le_bytes());
        }
    }
    Ok(Response::new(bytes))
}

#[tauri::command(async)]
pub fn track_phrases(cache: State<'_, Cache>, path: PathBuf) -> Result<Vec<Region>, String> {
    Ok(phrases(&*cache.get(&path)?, &VocalOptions::default()))
}

/// Kesimler, sözler ve notlar; biçimini arayüz belirler.
#[tauri::command(async)]
pub fn project_load(store: State<'_, Store>, path: PathBuf) -> Option<serde_json::Value> {
    store::read(&store.record("projects", &path))
}

#[tauri::command(async)]
pub fn project_save(
    store: State<'_, Store>,
    path: PathBuf,
    project: serde_json::Value,
) -> Result<(), String> {
    store::write(&store.record("projects", &path), &project).map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn track_reveal(path: PathBuf) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|error| error.to_string())
}

/// Pencereye bırakılan kapak görselleri için.
#[tauri::command(async)]
pub fn file_read(path: PathBuf) -> Result<Response, String> {
    let image = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            ["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"]
                .contains(&extension.to_lowercase().as_str())
        });
    let size = path.metadata().map(|meta| meta.len()).unwrap_or(u64::MAX);
    if !image || size > 100 << 20 {
        return Err("Yalnızca 100 MB'tan küçük görseller açılabilir".into());
    }
    fs::read(path)
        .map(Response::new)
        .map_err(|error| error.to_string())
}

/// Gövde dosyanın kendisidir; önerilen ad başlıkta URL biçiminde gelir.
#[tauri::command(async)]
pub fn file_save(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<Option<PathBuf>, String> {
    let bytes = content(request.body()).ok_or("Dosya içeriği yok")?;
    let name = header(&request, "x-name").unwrap_or_else(|| "bounce.txt".into());
    let extension = name.rsplit('.').next().unwrap_or("txt").to_string();
    let target = app
        .dialog()
        .file()
        .add_filter(extension.to_uppercase(), &[&extension])
        .set_file_name(&name)
        .blocking_save_file()
        .and_then(|file| file.into_path().ok());
    if let Some(target) = &target {
        fs::write(target, bytes).map_err(|error| format!("Kaydedilemedi: {error}"))?;
    }
    Ok(target)
}

#[derive(Serialize)]
pub struct Media {
    path: PathBuf,
    name: String,
}

const MEDIA: [&str; 12] = [
    "mp4", "mov", "m4v", "webm", "mkv", "png", "jpg", "jpeg", "webp", "gif", "bmp", "avif",
];

/// Yalnızca kullanıcının seçtiği dosyalar arayüzde açılabilir hâle gelir.
#[tauri::command(async)]
pub fn media_allow(app: AppHandle, paths: Vec<PathBuf>) -> Vec<Media> {
    paths
        .into_iter()
        .filter(|path| {
            path.is_file()
                && path
                    .extension()
                    .and_then(|extension| extension.to_str())
                    .is_some_and(|kind| MEDIA.contains(&kind.to_lowercase().as_str()))
        })
        .filter(|path| app.asset_protocol_scope().allow_file(path).is_ok())
        .map(|path| Media {
            name: path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into(),
            path,
        })
        .collect()
}

#[tauri::command(async)]
pub fn media_pick(app: AppHandle) -> Vec<Media> {
    let files = app
        .dialog()
        .file()
        .add_filter("Video ve görsel", &MEDIA)
        .blocking_pick_files();
    let paths = files.unwrap_or_default().into_iter();
    media_allow(
        app,
        paths.filter_map(|file| file.into_path().ok()).collect(),
    )
}

#[derive(Serialize)]
pub struct Pack {
    path: PathBuf,
    name: String,
    files: Vec<Media>,
}

/// Seçilen klasördeki (ve bir altındaki) klipler tek pakette toplanır.
#[tauri::command(async)]
pub fn media_folder(app: AppHandle) -> Option<Pack> {
    let folder = app
        .dialog()
        .file()
        .set_title("Klip klasörünü seç")
        .blocking_pick_folder()?
        .into_path()
        .ok()?;
    let mut files = Vec::new();
    let mut waiting = vec![(folder.clone(), 0)];
    while let Some((place, depth)) = waiting.pop() {
        for path in fs::read_dir(place)
            .into_iter()
            .flatten()
            .flatten()
            .map(|entry| entry.path())
        {
            if path.is_dir() && depth < 1 {
                waiting.push((path, depth + 1));
            } else {
                files.push(path);
            }
        }
    }
    files.sort();
    Some(Pack {
        name: folder
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        files: media_allow(app, files),
        path: folder,
    })
}

const ARCHIVE: &str = "https://upload.wikimedia.org/";
const PEXELS: &str = "https://videos.pexels.com/video-files/";
const PIXABAY: &str = "https://cdn.pixabay.com/video/";
/// Bir filmin 480p hâli buna sığar; daha büyüğü yanlış dosyadır.
const BIGGEST: u64 = 750_000_000;
static STOP_CLIPS: AtomicBool = AtomicBool::new(false);

/// Dosya adında sorun çıkarmayacak kısa ad.
fn tidy(name: &str, fallback: &str) -> String {
    let keep = |one: char| if one.is_alphanumeric() { one } else { ' ' };
    let clean: String = name.chars().map(keep).collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let clean: String = clean.chars().take(70).collect();
    match clean.trim() {
        "" => fallback.into(),
        clean => clean.into(),
    }
}

/// Wikimedia ya da Pexels'ten tek klip indirir. Başka hiçbir adresten indirmez.
/// Kimin çektiği ve lisansı, kliplerin yanındaki `Kaynaklar.txt` dosyasına yazılır.
#[tauri::command(async)]
pub fn clip_fetch(
    app: AppHandle,
    url: String,
    name: String,
    credit: String,
    pack: Option<String>,
) -> Result<Media, String> {
    let known = [ARCHIVE, PEXELS, PIXABAY]
        .iter()
        .any(|host| url.starts_with(host));
    if !known || url.contains(['"', ' ', '\\', '\n', '\r']) || url.contains("..") {
        return Err("Bu adresten indirilemez".into());
    }
    STOP_CLIPS.store(false, Ordering::Relaxed);
    let extension = if url.ends_with(".mp4") { "mp4" } else { "webm" };
    let mut folder = crate::disk::clips(&app)?;
    crate::disk::need(&folder, 120)?;
    if let Some(pack) = pack {
        folder.push(tidy(&pack, "Paket"));
    }
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    let clean = tidy(&name, "klip");
    let target = folder.join(format!("{clean}.{extension}"));
    if !target.is_file() {
        let part = target.with_extension("indiriliyor");
        let mut curl = crate::lyrics::hidden(crate::lyrics::system("curl.exe"))
            .args(["--fail", "--silent", "--proto", "=https"])
            // Toplam süre değil, durma sınırı: yavaş internette film de insin.
            .args([
                "--connect-timeout",
                "20",
                "--speed-limit",
                "2000",
                "--speed-time",
                "40",
            ])
            .args(["--max-filesize", &BIGGEST.to_string()])
            .args(["--user-agent", AGENT])
            .arg("-o")
            .arg(&part)
            .arg(&url)
            .spawn()
            .map_err(|error| format!("İndirme başlatılamadı: {error}"))?;
        let done = loop {
            match curl.try_wait() {
                Ok(Some(status)) => break status.success(),
                Ok(None) => {}
                Err(_) => break false,
            }
            let bytes = part.metadata().map(|meta| meta.len()).unwrap_or(0);
            let _ = app.emit_to("ui", "clip-progress", (&url, bytes));
            if STOP_CLIPS.load(Ordering::Relaxed) || bytes > BIGGEST {
                let _ = curl.kill();
                let _ = curl.wait();
                break false;
            }
            std::thread::sleep(Duration::from_millis(250));
        };
        if !done {
            let _ = fs::remove_file(&part);
            return Err(if STOP_CLIPS.load(Ordering::Relaxed) {
                "İndirme durduruldu".into()
            } else {
                "Klip indirilemedi. İnternetini kontrol edip tekrar dene.".into()
            });
        }
        fs::rename(&part, &target).map_err(|error| error.to_string())?;
        let sources = folder.join("Kaynaklar.txt");
        let before = fs::read_to_string(&sources).unwrap_or_default();
        let _ = fs::write(
            sources,
            format!("{before}{clean}.{extension}: {credit}\r\n"),
        );
    }
    media_allow(app, vec![target])
        .pop()
        .ok_or("Klip açılamadı".into())
}

#[tauri::command]
pub fn clip_cancel() {
    STOP_CLIPS.store(true, Ordering::Relaxed);
}

/// Ücretsiz stok video sitelerinde arar: "pixabay" ya da "pexels". Anahtar kullanıcınındır;
/// komut satırında görünmesin diye curl'e ayar olarak, borudan verilir.
#[tauri::command(async)]
pub fn stock_search(
    site: String,
    key: String,
    query: String,
    page: u32,
) -> Result<serde_json::Value, String> {
    let key = key.trim();
    let plain = |one: char| one.is_ascii_alphanumeric() || one == '-';
    if key.len() < 20 || key.len() > 120 || !key.chars().all(plain) {
        return Err("Anahtar eksik ya da yanlış kopyalanmış".into());
    }
    let (query, page) = (encode(&query), page.clamp(1, 20));
    let settings = match site.as_str() {
        "pixabay" => format!(
            "url = \"https://pixabay.com/api/videos/?key={key}&q={query}&video_type=film&safesearch=true&per_page=50&page={page}\"\n"
        ),
        "pexels" => format!(
            "url = \"https://api.pexels.com/v1/videos/search?query={query}&per_page=40&page={page}&orientation=landscape\"\nheader = \"Authorization: {key}\"\n"
        ),
        _ => return Err("Bilinmeyen kaynak".into()),
    };
    let mut curl = crate::lyrics::hidden(crate::lyrics::system("curl.exe"))
        .args(["--silent", "--proto", "=https", "--max-time", "30"])
        .args(["--user-agent", AGENT, "--write-out", "\n%{http_code}"])
        .args(["--config", "-"])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .map_err(|error| format!("Arama başlatılamadı: {error}"))?;
    if let Some(mut pipe) = curl.stdin.take() {
        let _ = std::io::Write::write_all(&mut pipe, settings.as_bytes());
    }
    let answer = curl.wait_with_output().map_err(|error| error.to_string())?;
    let text = String::from_utf8_lossy(&answer.stdout);
    let (body, code) = text.rsplit_once('\n').unwrap_or(("", "0"));
    match code.trim() {
        "200" => serde_json::from_str(body).map_err(|_| "Sitenin cevabı okunamadı".into()),
        // Pixabay yanlış anahtara 400, Pexels 401 der.
        "400" if body.contains("page") && !body.contains("key") => {
            Ok(serde_json::json!({ "hits": [] }))
        }
        "400" | "401" | "403" => {
            Err("Site bu anahtarı kabul etmedi. Yeniden kopyalayıp yapıştır.".into())
        }
        "429" => Err("Sitenin arama sınırı doldu. Birazdan tekrar dene.".into()),
        _ => Err("Siteye ulaşılamadı. İnternetini kontrol edip tekrar dene.".into()),
    }
}

/// Arayüzden yalnızca bu sayfalar tarayıcıda açılabilir.
#[tauri::command]
pub fn link_open(app: AppHandle, name: String) -> Result<(), String> {
    let url = match name.as_str() {
        "pixabay" => "https://pixabay.com",
        "pixabay-api" => "https://pixabay.com/api/docs/#api_search_videos",
        "pexels" => "https://www.pexels.com",
        "scam" => "https://github.com/Kuzuw/scam",
        "filmcraft" => "https://github.com/storytold/filmcraft",
        "photocraft" => "https://github.com/storytold/photocraft",
        "lightcraft" => "https://github.com/storytold/lightcraft",
        "effectcraft" => "https://github.com/storytold/effectcraft",
        "lynx" => "https://github.com/Ka1-S/LYNX-SHARE",
        "soundcloud-apps" => "https://soundcloud.com/you/apps",
        "bounce" => "https://github.com/Kuzuw/bounce",
        "bounce-isler" => "https://github.com/Kuzuw/bounce/blob/main/THIRD-PARTY.md",
        "google-api" => "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
        "google-consent" => "https://console.cloud.google.com/auth/audience",
        "google-keys" => "https://console.cloud.google.com/apis/credentials",
        "youtube-audit" => "https://support.google.com/youtube/contact/yt_api_form",
        _ => return Err("Bilinmeyen sayfa".into()),
    };
    crate::browsers::open(&app, url)
}

/// SoundCloud ya da YouTube'daki bir sayfayı tarayıcıda açar.
#[tauri::command]
pub fn page_open(app: AppHandle, url: String) -> Result<(), String> {
    if !belongs(&url, &[".soundcloud.com", ".youtube.com", "youtu.be"]) {
        return Err("Bu adres açılamaz".into());
    }
    crate::browsers::open(&app, &url)
}

/// Şarkının seçilen bölümünün aynısı başka nerede geçiyor? (saniye)
#[tauri::command(async)]
pub fn song_echoes(
    cache: State<'_, Cache>,
    path: PathBuf,
    start: f64,
    end: f64,
) -> Result<Vec<f64>, String> {
    let song = cache.get(&path)?;
    Ok(echoes(
        &song.mono(),
        song.rate,
        &Region { start, end },
        IN_MIX,
    ))
}

#[tauri::command(async)]
pub fn folder_pick(app: AppHandle) -> Option<PathBuf> {
    let folder = app
        .dialog()
        .file()
        .set_title("Nereye kaydedilsin?")
        .blocking_pick_folder()?;
    folder.into_path().ok()
}

#[tauri::command(async)]
pub fn sound_pick(app: AppHandle) -> Option<Media> {
    let path = app
        .dialog()
        .file()
        .add_filter("Ses", &["wav", "mp3", "flac", "ogg", "m4a", "aiff"])
        .blocking_pick_file()?
        .into_path()
        .ok()?;
    let name = path.file_name()?.to_string_lossy().into();
    Some(Media { path, name })
}

/// Yayın zamanı gelen beat'leri bildirir. Uygulama tepsideyken de çalışır.
pub fn start_reminders(app: AppHandle) {
    let now = || {
        UNIX_EPOCH
            .elapsed()
            .map_or(0, |passed| passed.as_millis() as u64)
    };
    std::thread::spawn(move || {
        let mut last = now();
        loop {
            std::thread::sleep(Duration::from_secs(20));
            let current = now();
            for reminder in store::reminders(&app.state::<Store>()) {
                if reminder.at > last && reminder.at <= current {
                    let _ = app
                        .notification()
                        .builder()
                        .title("Yayın zamanı")
                        .body(&reminder.title)
                        .show();
                }
            }
            last = current;
        }
    });
}

/// Son yazılan dosya; uzun videolar buna parça parça eklenir.
static WRITING: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Klasöre yeni dosya yazar. Aynı adda dosya varsa üstüne yazmaz, numara ekler.
/// `x-append` gelirse az önce kendi oluşturduğu dosyaya o bayttan sonrasını yazar, başkasına
/// dokunmaz. Aynı parça iki kez gelirse dosya bozulmaz.
#[tauri::command(async)]
pub fn file_write(request: tauri::ipc::Request<'_>) -> Result<PathBuf, String> {
    let bytes = content(request.body()).ok_or("Dosya içeriği yok")?;
    if let Some(at) = header(&request, "x-append") {
        let at = at.parse().map_err(|_| "Dosyanın parçası karıştı")?;
        let writing = WRITING.lock().unwrap();
        let target = writing.as_ref().ok_or("Eklenecek dosya yok")?;
        continue_at(target, at, &bytes).map_err(|error| format!("Kaydedilemedi: {error}"))?;
        return Ok(target.clone());
    }
    let folder = PathBuf::from(header(&request, "x-folder").ok_or("Klasör yok")?);
    let name = clean_name(&header(&request, "x-name").ok_or("Ad yok")?);
    if !folder.is_dir() {
        return Err("Klasör bulunamadı".into());
    }
    let target = crate::mp3::free_name(&folder, &name)?;
    fs::write(&target, bytes).map_err(|error| format!("Kaydedilemedi: {error}"))?;
    *WRITING.lock().unwrap() = Some(target.clone());
    Ok(target)
}

fn continue_at(target: &Path, at: u64, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::{Error, Seek, SeekFrom, Write};
    let mut file = fs::OpenOptions::new().write(true).open(target)?;
    if file.metadata()?.len() < at {
        return Err(Error::other("önceki parça eksik"));
    }
    file.set_len(at)?;
    file.seek(SeekFrom::Start(at))?;
    file.write_all(bytes)
}

/// İsteğin gövdesindeki dosya. Tauri yavaş yola geçtiyse baytlar sayı dizisi olarak gelir.
pub fn content(body: &tauri::ipc::InvokeBody) -> Option<Cow<'_, [u8]>> {
    use serde_json::Value;
    use tauri::ipc::InvokeBody;
    match body {
        InvokeBody::Raw(bytes) => Some(Cow::Borrowed(bytes)),
        InvokeBody::Json(Value::Array(list)) => list
            .iter()
            .map(|one| one.as_u64().and_then(|one| u8::try_from(one).ok()))
            .collect::<Option<Vec<u8>>>()
            .map(Cow::Owned),
        InvokeBody::Json(_) => None,
    }
}

pub fn header(request: &tauri::ipc::Request<'_>, name: &str) -> Option<String> {
    let value = request.headers().get(name)?.to_str().ok()?;
    Some(decode_percent(value))
}

/// Ad yalnızca addır; içindeki "..\\" gibi parçalar başka klasöre götüremez.
pub fn clean_name(name: &str) -> String {
    name.chars()
        .map(|letter| {
            if r#"\/:*?"<>|"#.contains(letter) || letter.is_control() {
                '_'
            } else {
                letter
            }
        })
        .collect()
}

/// Bunun altı tesadüf olabilir: başka şarkıyla en çok 8,4 çıktı, doğru eşleşmede en az 15,8.
const SURE: f64 = 11.0;

/// Çekimin sesi bu şarkıysa, çekimin ilk anının şarkıdaki saniyesi.
#[tauri::command(async)]
pub fn take_sync(
    cache: State<'_, Cache>,
    path: PathBuf,
    song: PathBuf,
) -> Result<Option<f64>, String> {
    // Sessiz ya da sesi okunamayan video hata değil, eşleşmeyen bir kliptir.
    let Ok(take) = audio::decode(&path) else {
        return Ok(None);
    };
    let song = cache.get(&song)?;
    let found = find(&song.mono(), song.rate, &take.mono(), take.rate);
    Ok(found
        .filter(|found| found.sure >= SURE)
        .map(|found| found.at))
}

/// Kamerayla yapılan çekimlerin klasörü.
#[tauri::command(async)]
pub fn takes_folder(app: AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .video_dir()
        .map_err(|error| error.to_string())?
        .join("Bounce Çekimleri");
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder)
}

fn decode_percent(text: &str) -> String {
    let bytes = text.as_bytes();
    let (mut out, mut i) = (Vec::with_capacity(bytes.len()), 0);
    while i < bytes.len() {
        let code = text
            .get(i + 1..i + 3)
            .filter(|_| bytes[i] == b'%')
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        out.push(code.unwrap_or(bytes[i]));
        i += if code.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[tauri::command(async)]
pub fn folder_add(app: AppHandle) -> Option<PathBuf> {
    let folder = app
        .dialog()
        .file()
        .set_title("Şarkılarının (export) klasörünü seç")
        .blocking_pick_folder()?
        .into_path()
        .ok()?;
    app.state::<Store>().update(|settings| {
        if !settings.folders.contains(&folder) {
            settings.folders.push(folder.clone());
        }
    });
    app.state::<Watch>().refresh(&app);
    Some(folder)
}

#[tauri::command(async)]
pub fn folder_remove(app: AppHandle, path: PathBuf) {
    app.state::<Store>()
        .update(|settings| settings.folders.retain(|folder| folder != &path));
    app.state::<Watch>().refresh(&app);
}

/// Klasörleri izler. DAW dosyayı parça parça yazdığı için boyutu bir süre
/// değişmeden durunca "bitti" sayılır.
#[derive(Default)]
pub struct Watch(Mutex<Option<RecommendedWatcher>>);

impl Watch {
    pub fn refresh(&self, app: &AppHandle) {
        let folders = app.state::<Store>().settings().folders;
        let mut slot = self.0.lock().unwrap();
        // Eski izleyici düşünce kanalı kapanır ve iş parçacığı kendiliğinden biter.
        *slot = None;
        if folders.is_empty() {
            return;
        }
        let (sender, receiver) = mpsc::channel::<PathBuf>();
        let watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
            if let Ok(event) = event {
                if event.kind.is_create() || event.kind.is_modify() || event.kind.is_remove() {
                    for path in event.paths.into_iter().filter(|path| audio::is_audio(path)) {
                        let _ = sender.send(path);
                    }
                }
            }
        });
        let Ok(mut watcher) = watcher else {
            return;
        };
        for folder in &folders {
            let _ = watcher.watch(folder, RecursiveMode::Recursive);
        }
        *slot = Some(watcher);
        let app = app.clone();
        std::thread::spawn(move || settle(&app, &receiver));
    }
}

fn settle(app: &AppHandle, receiver: &mpsc::Receiver<PathBuf>) {
    const QUIET: Duration = Duration::from_millis(1200);
    let mut waiting: HashMap<PathBuf, (u64, Instant)> = HashMap::new();
    loop {
        // Bekleyen dosya yokken iş parçacığı tamamen uyur, işlemci harcamaz.
        let next = if waiting.is_empty() {
            receiver.recv().map_err(|_| true)
        } else {
            receiver
                .recv_timeout(Duration::from_millis(300))
                .map_err(|error| error == mpsc::RecvTimeoutError::Disconnected)
        };
        match next {
            Ok(path) => {
                waiting.insert(path, (0, Instant::now()));
                continue;
            }
            Err(true) => return,
            Err(false) => {}
        }
        let mut done = Vec::new();
        waiting.retain(|path, (size, since)| match path.metadata() {
            Err(_) => {
                let _ = app.emit_to("ui", "track-removed", path);
                false
            }
            Ok(meta) if meta.len() != *size => {
                (*size, *since) = (meta.len(), Instant::now());
                true
            }
            Ok(_) if since.elapsed() < QUIET => true,
            Ok(_) => {
                done.push(path.clone());
                false
            }
        });
        for path in done {
            // Yazan program dosyayı hâlâ kilitli tutuyorsa bir sonraki olayda denenir.
            if let Ok(track) = analyzed(app, &path, false) {
                announce(app, &track);
            }
        }
    }
}

fn announce(app: &AppHandle, track: &Track) {
    let _ = app.emit_to("ui", "track-ready", track);
    let focused = app
        .get_window("main")
        .is_some_and(|window| window.is_focused().unwrap_or(false));
    if focused {
        return;
    }
    if let Some(analysis) = &track.analysis {
        let _ = app
            .notification()
            .builder()
            .title(format!("{} hazır", track.name))
            .body(summary(analysis))
            .show();
    }
}

fn summary(analysis: &Analysis) -> String {
    const NOTES: [&str; 12] = [
        "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
    ];
    let mut parts = Vec::new();
    if let Some(tempo) = analysis.tempo.filter(|tempo| tempo.confidence > 0.25) {
        parts.push(format!("{} BPM", tempo.bpm));
    }
    if let Some(key) = analysis.key {
        let note = NOTES[usize::from(key.tonic) % 12];
        parts.push(format!("{note}{}", if key.minor { "m" } else { "" }));
    }
    if let Some(lufs) = analysis.loudness.lufs {
        parts.push(format!("{lufs:.1} LUFS"));
    }
    parts.push(match analysis.loudness.clips {
        0 => "patlama yok".into(),
        count => format!("{count} yerde patlama var"),
    });
    parts.join(" · ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::InvokeBody;

    #[test]
    fn files_arrive_on_both_roads() {
        let slow = |text: &str| InvokeBody::Json(serde_json::from_str(text).unwrap());
        assert_eq!(
            content(&InvokeBody::Raw(vec![0, 172, 255])).unwrap()[..],
            [0, 172, 255]
        );
        assert_eq!(content(&slow("[0, 172, 255]")).unwrap()[..], [0, 172, 255]);
        for wrong in ["[256]", "[-1]", "[1.5]", "[\"a\"]", "{}", "null"] {
            assert!(content(&slow(wrong)).is_none());
        }
    }

    #[test]
    fn a_repeated_piece_does_not_break_the_file() {
        let file = std::env::temp_dir().join(format!("bounce-parca-{}", std::process::id()));
        fs::write(&file, "bir").unwrap();
        for _ in 0..2 {
            continue_at(&file, 3, b"iki").unwrap();
        }
        assert_eq!(fs::read(&file).unwrap(), b"biriki");
        assert!(continue_at(&file, 99, b"uc").is_err());
        fs::remove_file(file).unwrap();
    }
}
