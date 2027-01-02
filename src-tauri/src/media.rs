//! İndirici ve dönüştürücü. Bağlantıdaki videoyu ya da sesi yt-dlp indirir, dosyaları FFmpeg
//! çevirir; ikisi de bu bilgisayarda çalışır, arada bizim ya da başkasının sunucusu yoktur.
//! Programlar ilk kullanımda kendi geliştiricilerinin GitHub yayınından iner ve yayının
//! kendi özet dosyasıyla karşılaştırılır. Korumalı (DRM) videolar indirilmez.

use std::{
    fs,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex, PoisonError,
    },
    time::Duration,
};

use bounce_core::{digest::sha256, gate};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::{
    disk,
    lyrics::{hidden, program_file, system, STOPPED},
};

struct Tool {
    /// Klasörde durunca kurulu sayılan dosya.
    program: &'static str,
    file: &'static str,
    source: &'static str,
    sums: &'static str,
    /// Arşivden çıkarılacaklar; boşsa dosyanın kendisi programdır.
    inside: &'static [&'static str],
    strip: &'static str,
    megabytes: u32,
}

#[cfg(windows)]
const TOOLS: [Tool; 3] = [
    Tool {
        program: "yt-dlp.exe",
        file: "yt-dlp.exe",
        source: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/",
        sums: "SHA2-256SUMS",
        inside: &[],
        strip: "0",
        megabytes: 18,
    },
    // YouTube'un sayfa betiğini yt-dlp bununla, dosyalara ve ağa kapalı olarak çalıştırır.
    Tool {
        program: "deno.exe",
        file: "deno-x86_64-pc-windows-msvc.zip",
        source: "https://github.com/denoland/deno/releases/latest/download/",
        sums: "deno-x86_64-pc-windows-msvc.zip.sha256sum",
        inside: &["deno.exe"],
        strip: "0",
        megabytes: 48,
    },
    Tool {
        program: "ffmpeg.exe",
        file: "ffmpeg-master-latest-win64-gpl-shared.zip",
        source: "https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/",
        sums: "checksums.sha256",
        inside: &["*/bin/*"],
        strip: "2",
        megabytes: 93,
    },
];
#[cfg(all(not(windows), target_arch = "aarch64"))]
const TOOLS: [Tool; 3] = [
    Tool {
        program: "yt-dlp",
        file: "yt-dlp_macos",
        source: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/",
        sums: "SHA2-256SUMS",
        inside: &[],
        strip: "0",
        megabytes: 38,
    },
    Tool {
        program: "deno",
        file: "deno-aarch64-apple-darwin.zip",
        source: "https://github.com/denoland/deno/releases/latest/download/",
        sums: "deno-aarch64-apple-darwin.zip.sha256sum",
        inside: &["deno"],
        strip: "0",
        megabytes: 45,
    },
    // Özet dosyası yayınlamıyor: sürümü ve özeti sabit.
    Tool {
        program: "ffmpeg",
        file: "ffmpeg-osx-arm64.zip",
        source: "https://github.com/Tyrrrz/FFmpegBin/releases/download/9.1/",
        sums: "=e22de2bf6a30b68fbb919f8764a6d3f6648d46be942417f07da9b70d9a7ecadc",
        inside: &["ffmpeg", "ffprobe"],
        strip: "0",
        megabytes: 80,
    },
];
#[cfg(all(not(windows), target_arch = "x86_64"))]
const TOOLS: [Tool; 3] = [
    Tool {
        program: "yt-dlp",
        file: "yt-dlp_macos",
        source: "https://github.com/yt-dlp/yt-dlp/releases/latest/download/",
        sums: "SHA2-256SUMS",
        inside: &[],
        strip: "0",
        megabytes: 38,
    },
    Tool {
        program: "deno",
        file: "deno-x86_64-apple-darwin.zip",
        source: "https://github.com/denoland/deno/releases/latest/download/",
        sums: "deno-x86_64-apple-darwin.zip.sha256sum",
        inside: &["deno"],
        strip: "0",
        megabytes: 45,
    },
    // Özet dosyası yayınlamıyor: sürümü ve özeti sabit.
    Tool {
        program: "ffmpeg",
        file: "ffmpeg-osx-x64.zip",
        source: "https://github.com/Tyrrrz/FFmpegBin/releases/download/9.1/",
        sums: "=6dc585a673aec570fc190d8dd024aa20f206ac0e043527078ce8ee1c7723948e",
        inside: &["ffmpeg", "ffprobe"],
        strip: "0",
        megabytes: 80,
    },
];
const UNPACKED_MB: u64 = 400;
/// Siteler değiştikçe eski yt-dlp çalışmaz olur; kullanılacağı zaman bu kadar eskiyse yenisine bakılır.
const STALE: Duration = Duration::from_secs(3 * 24 * 60 * 60);

const SOUNDS: [&str; 5] = ["mp3", "wav", "flac", "m4a", "ogg"];
const PICTURES: [&str; 3] = ["png", "jpg", "webp"];
/// Dönüştürücünün açtığı dosyalar.
const OPENS: [&str; 27] = [
    "mp3", "wav", "flac", "m4a", "aac", "ogg", "opus", "aif", "aiff", "wma", "mp4", "mov", "mkv",
    "webm", "avi", "m4v", "wmv", "flv", "ts", "3gp", "gif", "png", "jpg", "jpeg", "webp", "bmp",
    "tiff",
];

/// Aynı anda tek iş; arayüz ötekileri sıraya koyar.
#[derive(Default)]
pub struct Media {
    busy: Mutex<()>,
    stop: AtomicBool,
    /// Süren önizlemeyi durduran; yenisi başlayınca eskisi biter.
    look: Mutex<Arc<AtomicBool>>,
}

impl Media {
    /// Bounce kapanırken: süren iş alt programlarıyla birlikte biter.
    pub fn quit(&self) {
        self.turn();
        self.stop.store(true, Ordering::Relaxed);
        std::thread::sleep(Duration::from_millis(if self.busy.try_lock().is_ok() {
            0
        } else {
            600
        }));
    }

    /// Önceki önizlemeyi bitirir, yenisinin durdurucusunu verir.
    fn turn(&self) -> Arc<AtomicBool> {
        let fresh = Arc::new(AtomicBool::new(false));
        let mut look = self.look.lock().unwrap_or_else(PoisonError::into_inner);
        std::mem::replace(&mut *look, fresh.clone()).store(true, Ordering::Relaxed);
        fresh
    }
}

fn home(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(disk::models(app)?.join("indirici"))
}

/// Biten dosyaların klasörü.
fn shelf(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .download_dir()
        .map_err(|error| error.to_string())?;
    let folder = folder.join("Bounce");
    fs::create_dir_all(&folder).map_err(|error| format!("Klasör açılamadı: {error}"))?;
    Ok(folder)
}

#[derive(Serialize)]
pub struct Status {
    ready: bool,
    megabytes: u32,
}

#[tauri::command(async)]
pub fn media_status(app: AppHandle) -> Result<Status, String> {
    let home = home(&app)?;
    let missing = TOOLS.iter().filter(|one| !home.join(one.program).is_file());
    let megabytes = missing.map(|one| one.megabytes).sum();
    Ok(Status {
        ready: megabytes == 0,
        megabytes,
    })
}

#[derive(Clone, Serialize)]
struct Step<'a> {
    id: &'a str,
    /// Yoksa süresi bilinmeyen bir iş sürüyor.
    percent: Option<f32>,
    text: &'a str,
    /// Öğrenilince inenin adı.
    name: Option<&'a str>,
}

fn say(app: &AppHandle, id: &str, percent: Option<f32>, text: &str) {
    let name = None;
    let step = Step {
        id,
        percent,
        text,
        name,
    };
    let _ = app.emit_to("ui", "media-step", step);
}

/// Programı alt programlarıyla birlikte kapatır: yt-dlp asıl işi bir alt süreçte yapar.
fn end(child: &mut Child) {
    #[cfg(windows)]
    let _ = hidden(system("taskkill.exe"))
        .args(["/T", "/F", "/PID", &child.id().to_string()])
        .status();
    #[cfg(not(windows))]
    let _ = hidden("/bin/kill")
        .args(["-9", &format!("-{}", child.id())])
        .status();
    let _ = child.kill();
    let _ = child.wait();
}

/// Çalıştırır; çıktısını satır satır `line`a, geçen zamanı `tick`e verir. Hata çıktısının
/// sonunu hata olarak döndürür.
fn run(
    stop: &AtomicBool,
    command: &mut Command,
    mut line: impl FnMut(&str),
    mut tick: impl FnMut(),
) -> Result<(), String> {
    // Durdurunca alt programları da kapansın diye kendi grubunda çalışır.
    #[cfg(not(windows))]
    std::os::unix::process::CommandExt::process_group(command, 0);
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Program başlatılamadı: {error}"))?;
    let (send, heard) = mpsc::channel();
    let out = child.stdout.take();
    std::thread::spawn(move || {
        let lines = out
            .into_iter()
            .flat_map(|out| BufReader::new(out).split(b'\n'));
        for one in lines.map_while(Result::ok) {
            if send
                .send(String::from_utf8_lossy(&one).trim_end().to_string())
                .is_err()
            {
                break;
            }
        }
    });
    let bad = child.stderr.take();
    let complaints = std::thread::spawn(move || {
        let mut all = Vec::new();
        if let Some(mut bad) = bad {
            let _ = bad.read_to_end(&mut all);
        }
        String::from_utf8_lossy(&all).into_owned()
    });
    let status = loop {
        while let Ok(one) = heard.try_recv() {
            line(&one);
        }
        if stop.load(Ordering::Relaxed) {
            end(&mut child);
            return Err(STOPPED.into());
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(error) => return Err(error.to_string()),
        }
        tick();
        std::thread::sleep(Duration::from_millis(100));
    };
    while let Ok(one) = heard.recv_timeout(Duration::from_secs(2)) {
        line(&one);
    }
    let complaints = complaints.join().unwrap_or_default();
    if status.success() {
        Ok(())
    } else {
        Err(complaints)
    }
}

fn curl() -> Command {
    let mut command = hidden(system("curl.exe"));
    command.args([
        "-L",
        "--fail",
        "--silent",
        "--show-error",
        "--proto",
        "=https",
    ]);
    command.args([
        "--retry",
        "3",
        "--connect-timeout",
        "20",
        "--ssl-revoke-best-effort",
    ]);
    command.args(["--speed-limit", "1000", "--speed-time", "40"]);
    command
}

/// Özet dosyasındaki, bu dosyaya ait 64 haneli sayı.
fn digest_in(text: &str, file: &str) -> Option<String> {
    let words = |line: &str| {
        line.split_whitespace()
            .find(|word| word.len() == 64 && word.bytes().all(|one| one.is_ascii_hexdigit()))
            .map(str::to_lowercase)
    };
    let named = |line: &&str| line.split_whitespace().next_back() == Some(file);
    // Tek dosyalık özetlerde ad başka satırdadır.
    let alone = || {
        let mut all = text.lines().filter_map(words);
        all.next().filter(|_| all.next().is_none())
    };
    text.lines().find(named).and_then(words).or_else(alone)
}

fn newest(stop: &AtomicBool, tool: &Tool) -> Result<String, String> {
    if let Some(fixed) = tool.sums.strip_prefix('=') {
        return Ok(fixed.into());
    }
    let mut text = String::new();
    run(
        stop,
        curl().arg(format!("{}{}", tool.source, tool.sums)),
        |line| {
            text.push_str(line);
            text.push('\n');
        },
        || {},
    )
    .map_err(offline)?;
    digest_in(&text, tool.file).ok_or("İndirici programın özeti okunamadı".into())
}

fn offline(error: String) -> String {
    if error == STOPPED {
        return error;
    }
    "İndirici programlar alınamadı. İnternetini kontrol edip yeniden dene.".into()
}

fn mark(home: &Path, tool: &Tool) -> PathBuf {
    home.join(format!("{}.ozet", tool.program))
}

fn bring(
    stop: &AtomicBool,
    home: &Path,
    tool: &Tool,
    digest: &str,
    mut progress: impl FnMut(f32),
) -> Result<(), String> {
    let said = |error: std::io::Error| format!("İndirici kurulamadı: {error}");
    let desk = home.join("inen");
    let _ = fs::remove_dir_all(&desk);
    fs::create_dir_all(desk.join("ic")).map_err(said)?;
    let part = desk.join(tool.file);
    run(
        stop,
        curl()
            .arg("-o")
            .arg(&part)
            .arg(format!("{}{}", tool.source, tool.file)),
        |_| {},
        || {
            progress(
                part.metadata()
                    .map(|meta| meta.len() as f32 / 1e6)
                    .unwrap_or(0.0),
            )
        },
    )
    .map_err(offline)?;
    let bytes = fs::read(&part).map_err(said)?;
    let found: String = sha256(&bytes)
        .iter()
        .map(|one| format!("{one:02x}"))
        .collect();
    drop(bytes);
    if found != digest {
        let _ = fs::remove_dir_all(&desk);
        return Err("İnen program beklenenle aynı değil, silindi. Yeniden dene.".into());
    }
    let fresh = if tool.inside.is_empty() {
        desk.clone()
    } else {
        // Yolda "ş" ve "ı" görünce şaşıran arşiv açıcı klasörün içinden, göreli adlarla çalışır.
        run(
            stop,
            hidden(system("tar.exe"))
                .current_dir(&desk)
                .args([
                    "-xf",
                    tool.file,
                    "-C",
                    "ic",
                    "--strip-components",
                    tool.strip,
                ])
                .args(tool.inside),
            |_| {},
            || {},
        )
        .map_err(|error| match error.as_str() {
            STOPPED => error,
            _ => "İndirici açılamadı. Diskte yer olduğuna bak.".into(),
        })?;
        fs::remove_file(&part).map_err(said)?;
        desk.join("ic")
    };
    for one in fs::read_dir(&fresh).map_err(said)?.flatten() {
        if !one.path().is_file() {
            continue;
        }
        // Tek dosyalık program yayındaki değil, bizim bildiğimiz adla durur.
        let target = match tool.inside.is_empty() {
            true => home.join(tool.program),
            false => home.join(one.file_name()),
        };
        #[cfg(not(windows))]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(one.path(), fs::Permissions::from_mode(0o755));
        }
        // Virüs programı yeni açılan dosyayı bir süre tutabilir.
        let mut tries = 0;
        while let Err(error) = fs::rename(one.path(), &target) {
            tries += 1;
            if tries > 40 {
                return Err(said(error));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    }
    let _ = fs::remove_dir_all(&desk);
    fs::write(mark(home, tool), digest).map_err(said)
}

/// Eksik programları indirir.
#[tauri::command(async)]
pub fn media_setup(app: AppHandle, media: State<'_, Media>, id: String) -> Result<(), String> {
    let _busy = media
        .busy
        .lock()
        .unwrap_or_else(|broken| broken.into_inner());
    media.stop.store(false, Ordering::Relaxed);
    let home = home(&app)?;
    fs::create_dir_all(&home).map_err(|error| error.to_string())?;
    let missing = || TOOLS.iter().filter(|one| !home.join(one.program).is_file());
    let total: u32 = missing().map(|one| one.megabytes).sum();
    if total == 0 {
        return Ok(());
    }
    disk::need(&home, u64::from(total) + UNPACKED_MB)?;
    let mut done = 0.0;
    for tool in missing().collect::<Vec<_>>() {
        let digest = newest(&media.stop, tool)?;
        bring(&media.stop, &home, tool, &digest, |size| {
            let percent = ((done + size) * 100.0 / total as f32).min(99.0);
            say(&app, &id, Some(percent), "İndirici kuruluyor");
        })?;
        done += tool.megabytes as f32;
    }
    Ok(())
}

/// yt-dlp eskidiyse yenisi alınır. Olmazsa eldekiyle devam edilir.
fn refresh(stop: &AtomicBool, home: &Path) {
    let tool = &TOOLS[0];
    let mark = mark(home, tool);
    let age = mark.metadata().and_then(|meta| meta.modified()).ok();
    if age
        .and_then(|at| at.elapsed().ok())
        .is_some_and(|age| age < STALE)
    {
        return;
    }
    let Ok(digest) = newest(stop, tool) else {
        return;
    };
    if fs::read_to_string(&mark).is_ok_and(|old| old == digest) {
        let _ = fs::write(&mark, digest);
    } else {
        let _ = bring(stop, home, tool, &digest, |_| {});
    }
}

#[tauri::command(async)]
pub fn media_stop(media: State<'_, Media>) {
    media.stop.store(true, Ordering::Relaxed);
}

/// Dönüştürülecek dosyaları seçtirir.
#[tauri::command(async)]
pub fn media_choose(app: AppHandle) -> Vec<PathBuf> {
    let files = app
        .dialog()
        .file()
        .add_filter("Ses, video ve görsel", &OPENS)
        .blocking_pick_files();
    let files = files.unwrap_or_default().into_iter();
    files.filter_map(|file| file.into_path().ok()).collect()
}

#[derive(Serialize)]
pub struct Made {
    place: PathBuf,
    size: u64,
    /// Birden çok videolu gönderide ötekiler.
    rest: Vec<Made>,
}

fn made(mut places: Vec<PathBuf>) -> Result<Made, String> {
    if places.is_empty() {
        return Err("Dosya oluşmadı".into());
    }
    let place = places.remove(0);
    let size = place.metadata().map_err(|_| "Dosya oluşmadı")?.len();
    let rest = places.into_iter().filter_map(|one| made(vec![one]).ok());
    let rest = rest.collect();
    Ok(Made { place, size, rest })
}

/// Başı ve sonu, saniye. Sonu yoksa parça bitene kadar.
type Cut = (f64, Option<f64>);

fn cut_of(cut: Option<Cut>) -> Result<Option<Cut>, String> {
    let fine = |(from, to): &Cut| {
        from.is_finite() && *from >= 0.0 && to.is_none_or(|to| to.is_finite() && to > *from)
    };
    if cut.as_ref().is_some_and(|cut| !fine(cut)) {
        return Err("Aralığın sonu başından büyük olmalı".into());
    }
    Ok(cut)
}

/// "Gece 0.30-0.45": Windows dosya adında iki nokta kabul etmez.
fn cut_name(name: &str, (from, to): Cut) -> String {
    let clock = |at: f64| {
        let tenths = (at * 10.0).round() as u64;
        let (seconds, rest) = (tenths / 10, tenths % 10);
        let rest = match rest {
            0 => String::new(),
            _ => format!(",{rest}"),
        };
        format!("{}.{:02}{rest}", seconds / 60, seconds % 60)
    };
    let end = to.map_or("son".into(), clock);
    format!("{name} {}-{end}", clock(from))
}

/// `from`: bağlantı ya da bu bilgisayardaki bir dosya. `kind`: çıkacak tür. `height`: en çok kaç satır.
/// `item`: sayfadaki kaçıncı video; yoksa hepsi. `cut`: yalnızca bu aralık.
#[allow(clippy::too_many_arguments)]
#[tauri::command(async)]
pub fn media_make(
    app: AppHandle,
    media: State<'_, Media>,
    id: String,
    from: String,
    kind: String,
    height: Option<u32>,
    item: Option<u32>,
    cut: Option<Cut>,
) -> Result<Made, String> {
    let _busy = media
        .busy
        .lock()
        .unwrap_or_else(|broken| broken.into_inner());
    media.stop.store(false, Ordering::Relaxed);
    let (home, shelf) = (home(&app)?, shelf(&app)?);
    if TOOLS.iter().any(|one| !home.join(one.program).is_file()) {
        return Err("Önce indiriciyi kur".into());
    }
    disk::need(&shelf, 300)?;
    let job = Job {
        stop: &media.stop,
        home: &home,
        shelf: &shelf,
        kind: &kind,
        height: height.unwrap_or(1080).clamp(144, 4320),
        cut: cut_of(cut)?,
        say: &|percent, text, name| {
            let id = &id;
            let step = Step {
                id,
                percent,
                text,
                name,
            };
            let _ = app.emit_to("ui", "media-step", step);
        },
    };
    made(if gate::is_link(&from) {
        (job.say)(None, "Bakılıyor", None);
        refresh(&media.stop, &home);
        fetch(&job, &from, item)?
    } else {
        vec![convert(&job, Path::new(&from))?]
    })
}

/// Yüzde, ne yapıldığı ve öğrenildiyse ad.
type Say<'a> = dyn Fn(Option<f32>, &str, Option<&str>) + 'a;

/// Bir işin bütün adımlarında aynı kalanlar.
struct Job<'a> {
    stop: &'a AtomicBool,
    home: &'a Path,
    shelf: &'a Path,
    kind: &'a str,
    height: u32,
    cut: Option<Cut>,
    say: &'a Say<'a>,
}

/// Her yerde aynı ayarlarla yt-dlp.
fn finder(home: &Path) -> Command {
    let mut command = hidden(home.join(program_file("yt-dlp")));
    let mut engine = std::ffi::OsString::from("deno:");
    engine.push(home.join(program_file("deno")));
    command
        .env("PYTHONUTF8", "1")
        .args(["--ignore-config", "--no-playlist", "--encoding", "utf-8"])
        .args(["--socket-timeout", "20", "--cache-dir"])
        .arg(home.join("onbellek"))
        .arg("--js-runtimes")
        .arg(engine);
    command
}

#[derive(Serialize)]
pub struct Item {
    title: String,
    seconds: Option<f64>,
    /// Kendi sayfası; yoksa asıl adresten sırasıyla istenir.
    url: Option<String>,
    item: usize,
}

#[derive(Serialize)]
pub struct Look {
    title: String,
    by: String,
    seconds: Option<f64>,
    /// Liste ya da albümse içindekiler.
    items: Vec<Item>,
}

/// Önizlemede gösterilen en çok parça.
const MOST: &str = "1:200";

fn seen(page: &Value) -> Option<Look> {
    let text = |one: &Value, name: &str| one[name].as_str().unwrap_or_default().to_string();
    let single = |one: &Value| Look {
        title: text(one, "title"),
        by: text(one, "uploader"),
        seconds: one["duration"].as_f64(),
        items: Vec::new(),
    };
    if page["_type"] != "playlist" {
        return Some(single(page));
    }
    let entries = page["entries"].as_array()?;
    if let [only] = &entries[..] {
        return (!only.is_null()).then(|| single(only));
    }
    let items = entries.iter().enumerate().filter(|(_, one)| !one.is_null());
    let items: Vec<_> = items
        .map(|(index, one)| Item {
            title: text(one, "title"),
            seconds: one["duration"].as_f64(),
            // Ötekilerde "url" dosyanın kendi adresidir ve kısa sürede geçersiz olur.
            url: one["url"]
                .as_str()
                .filter(|url| {
                    let page = one["_type"]
                        .as_str()
                        .is_some_and(|it| it.starts_with("url"));
                    page && gate::is_link(url)
                })
                .map(String::from),
            item: index + 1,
        })
        .collect();
    (!items.is_empty()).then(|| Look {
        items,
        ..single(page)
    })
}

/// İndirmeden önce bağlantıda ne olduğuna bakar. Yeni bir bakış öncekini bitirir.
#[tauri::command(async)]
pub fn media_look(app: AppHandle, media: State<'_, Media>, url: String) -> Result<Look, String> {
    let stop = media.turn();
    let home = home(&app)?;
    if !gate::is_link(&url) {
        return Err("Bu dosya açılamıyor".into());
    }
    if TOOLS.iter().any(|one| !home.join(one.program).is_file()) {
        return Err("Önce indiriciyi kur".into());
    }
    // Süren bir iş varken program yenilenmez.
    if let Ok(_busy) = media.busy.try_lock() {
        refresh(&stop, &home);
    }
    look(&stop, &home, &url)
}

fn look(stop: &AtomicBool, home: &Path, url: &str) -> Result<Look, String> {
    let mut text = String::new();
    run(
        stop,
        finder(home)
            .args(["-J", "--flat-playlist", "--playlist-items", MOST, "--"])
            .arg(url),
        |line| text.push_str(line),
        || {},
    )
    .map_err(|error| why(&error))?;
    let page = serde_json::from_str(&text).ok();
    page.as_ref()
        .and_then(seen)
        .ok_or("Bu sayfada indirilecek bir şey bulamadım".into())
}

/// Dosyayı yerine taşır. Virüs programı yeni inen dosyayı bir süre tutabilir.
fn settle(from: &Path, to: &Path) -> Result<(), String> {
    let mut tries = 0;
    while let Err(error) = fs::rename(from, to) {
        tries += 1;
        if tries > 40 {
            return Err(format!("Dosya yerine taşınamadı: {error}"));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Ok(())
}

/// Önce kendi klasörüne indirir, bitince yerine taşır: yarım kalan dosya ortada durmaz, aynı adlı
/// eski bir dosya yenisinin yerine geçmez.
fn fetch(job: &Job, url: &str, item: Option<u32>) -> Result<Vec<PathBuf>, String> {
    if !SOUNDS.contains(&job.kind) && job.kind != "mp4" {
        return Err("Bağlantıdan yalnızca ses ya da MP4 inebilir".into());
    }
    let desk = job.shelf.join(".inen");
    let clean = || {
        let _ = fs::remove_dir_all(&desk);
    };
    let covered = job.cut.is_none() && ["mp3", "m4a", "flac"].contains(&job.kind);
    clean();
    let mut done = pull(job, &desk, url, item, covered);
    // Kapak yüzünden şarkı inmemezlik etmesin.
    if covered && done.as_ref().is_err_and(|error| of_cover(error)) {
        clean();
        done = pull(job, &desk, url, item, false);
    }
    let done = done.map_err(|error| why(&error)).and_then(|all| {
        let each = all.iter().map(|one| {
            let name = one.file_stem().unwrap_or_default().to_string_lossy();
            if let Some(cut) = job.cut {
                let target = free(job.shelf, &cut_name(&name, cut), job.kind);
                return cook(job, one, target);
            }
            let kind = one.extension().unwrap_or_default().to_string_lossy();
            let target = free(job.shelf, &name, &kind);
            settle(one, &target).map(|()| target)
        });
        each.collect::<Result<Vec<_>, _>>()
    });
    clean();
    done.and_then(|all| match all.is_empty() {
        true => Err("Bu sayfada indirilecek bir şey bulamadım".into()),
        false => Ok(all),
    })
}

fn of_cover(error: &str) -> bool {
    let error = error.to_lowercase();
    ["thumbnail", "mutagen", "postprocessing"]
        .iter()
        .any(|word| error.contains(word))
}

/// Hatası yt-dlp'nin kendi sözüdür.
fn pull(
    job: &Job,
    desk: &Path,
    url: &str,
    item: Option<u32>,
    cover: bool,
) -> Result<Vec<PathBuf>, String> {
    let mut command = finder(job.home);
    command
        .args(["--no-simulate", "--newline", "--progress", "--no-mtime"])
        .args(["--windows-filenames", "--trim-filenames", "120"])
        .arg("--embed-metadata")
        .args([
            "--progress-template",
            "download:BOUNCE %(progress._percent_str)s",
        ])
        .args(["--print", "before_dl:ADI %(title)s"])
        .args(["--print", "after_move:BITTI %(filepath)s"])
        // Aynı gönderideki videoların adı aynı olabilir; her biri kendi klasörüne iner.
        .args(["-o", "%(playlist_index|0)s/%(title)s.%(ext)s", "-P"])
        .arg(desk)
        .arg("--ffmpeg-location")
        .arg(job.home);
    if let Some(item) = item {
        command.args(["--playlist-items", &item.to_string()]);
    }
    if cover {
        command.args(["--embed-thumbnail", "--convert-thumbnails", "jpg"]);
    }
    if job.kind == "mp4" {
        // Her programın açtığı H.264 ve AAC varsa o seçilir, yoksa en iyi görüntü alınır.
        let order = format!("res:{},vcodec:h264,acodec:aac", job.height);
        command.args(["-S", &order, "--merge-output-format", "mp4"]);
        command.args(["--remux-video", "mp4"]);
    } else {
        command.args(["-f", "ba/b"]);
        // Kesilecek ses olduğu gibi iner, türüne keserken bir kez çevrilir.
        if job.cut.is_none() {
            let kind = if job.kind == "ogg" {
                "vorbis"
            } else {
                job.kind
            };
            command.args(["-x", "--audio-format", kind, "--audio-quality", "320K"]);
        }
    }
    let mut places = Vec::new();
    let ended = run(
        job.stop,
        command.arg("--").arg(url),
        |line| {
            if let Some(percent) = line.strip_prefix("BOUNCE ") {
                let percent = percent.trim().trim_end_matches('%').parse().ok();
                match percent {
                    Some(percent) if percent >= 100.0 => (job.say)(None, "Hazırlanıyor", None),
                    _ => (job.say)(percent, "İniyor", None),
                }
            } else if let Some(name) = line.strip_prefix("ADI ") {
                (job.say)(None, "İniyor", Some(name));
            } else if let Some(path) = line.strip_prefix("BITTI ") {
                places.push(PathBuf::from(path));
            }
        },
        || {},
    );
    places.retain(|place| place.starts_with(desk));
    match ended {
        // Gönderideki bir video inmediyse inenler yine de verilir.
        Err(error) if error == STOPPED || places.is_empty() => Err(error),
        _ => Ok(places),
    }
}

/// yt-dlp'nin İngilizce hatası yerine ne yapılacağı.
fn why(error: &str) -> String {
    if error == STOPPED {
        return error.into();
    }
    let text = error.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|word| text.contains(word));
    if has(&["drm"]) {
        "Bu video korumalı, indirilemez."
    } else if has(&["not a bot", "rate-limit", "rate limit", "429"]) {
        "Site şu an izin vermiyor, çok istek gelmiş görünüyor. Biraz sonra yeniden dene."
    } else if has(&["log in", "login", "sign in", "cookies", "private"]) {
        "Bu gönderi gizli ya da sitesi giriş istiyor. Bounce yalnızca herkese açık olanları indirir."
    } else if has(&["unsupported url", "no video", "no media", "there is no"]) {
        "Bu sayfada indirilecek bir şey bulamadım. Gönderinin kendi bağlantısını dene."
    } else if has(&["unavailable", "not available", "404", "removed"]) {
        "Bu video yok ya da bulunduğun ülkede açık değil."
    } else if has(&["getaddrinfo", "timed out", "connection", "resolve"]) {
        "Siteye ulaşılamadı. İnternetini kontrol edip yeniden dene."
    } else {
        let last = error.lines().rev().find(|line| line.contains("ERROR"));
        let last = last.unwrap_or("bilinmeyen hata").trim_start_matches("ERROR: ");
        return format!("İndirilemedi: {}", last.chars().take(200).collect::<String>());
    }
    .into()
}

/// Aynı adda dosya varsa numara ekler.
fn free(shelf: &Path, name: &str, kind: &str) -> PathBuf {
    (1..)
        .map(|turn| match turn {
            1 => shelf.join(format!("{name}.{kind}")),
            _ => shelf.join(format!("{name} ({turn}).{kind}")),
        })
        .find(|path| !path.exists())
        .unwrap_or_default()
}

/// Çıkacak türe göre FFmpeg'in ayarları.
fn recipe(kind: &str, height: u32) -> Option<Vec<String>> {
    let sound = |rest: &[&str]| {
        let mut all = vec!["-map", "0:a:0", "-vn"];
        all.extend(rest);
        all.iter().map(|one| one.to_string()).collect::<Vec<_>>()
    };
    let video = |filter: String, rest: &[&str]| {
        let mut all = vec!["-vf".to_string(), filter];
        all.extend(rest.iter().map(|one| one.to_string()));
        all
    };
    Some(match kind {
        "mp3" => sound(&["-c:a", "libmp3lame", "-b:a", "320k"]),
        "wav" => sound(&["-c:a", "pcm_s24le"]),
        "flac" => sound(&["-c:a", "flac"]),
        "m4a" => sound(&["-c:a", "aac", "-b:a", "256k"]),
        "ogg" => sound(&["-c:a", "libvorbis", "-q:a", "7"]),
        // Kodlayıcı tek sayılı boyut kabul etmez.
        "mp4" => video(
            format!("scale=-2:'min({height},trunc(ih/2)*2)'"),
            &[
                "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast",
                "-crf", "19", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-movflags",
                "+faststart",
            ],
        ),
        "gif" => video(
            "fps=15,scale='min(480,iw)':-2:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse"
                .into(),
            &["-t", "30", "-an"],
        ),
        one if PICTURES.contains(&one) => {
            ["-frames:v", "1", "-update", "1"].map(String::from).to_vec()
        }
        _ => return None,
    })
}

/// "00:01:02.50" yazısının saniyesi.
fn seconds(clock: &str) -> Option<f32> {
    clock.split(':').try_fold(0.0, |all, part| {
        Some(all * 60.0 + part.trim().parse::<f32>().ok()?)
    })
}

fn convert(job: &Job, from: &Path) -> Result<PathBuf, String> {
    let known = from
        .extension()
        .and_then(|one| one.to_str())
        .is_some_and(|one| OPENS.contains(&one.to_lowercase().as_str()));
    if !known || !gate::on_disk(&from.to_string_lossy()) || !from.is_file() {
        return Err("Bu dosya açılamıyor".into());
    }
    let name = from.file_stem().unwrap_or_default().to_string_lossy();
    let name = match job.cut {
        Some(cut) => cut_name(&name, cut),
        None => name.into_owned(),
    };
    cook(job, from, free(job.shelf, &name, job.kind))
}

/// FFmpeg ile `target`a çevirir; aralık verildiyse yalnızca orasını.
fn cook(job: &Job, from: &Path, target: PathBuf) -> Result<PathBuf, String> {
    let recipe = recipe(job.kind, job.height).ok_or("Bu türe çevrilemez")?;
    let mut length = 0.0;
    let _ = run(
        job.stop,
        hidden(job.home.join(program_file("ffprobe")))
            .args([
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "csv=p=0",
            ])
            .arg(from),
        |line| length = line.trim().parse().unwrap_or(length),
        || {},
    );
    let mut range = Vec::new();
    if let Some((start, end)) = job.cut {
        if length > 0.0 && start >= length {
            return Err("Seçtiğin aralık parçanın dışında kalıyor".into());
        }
        range.extend(["-ss".to_string(), start.to_string()]);
        if let Some(end) = end {
            range.extend(["-t".to_string(), (end - start).to_string()]);
        }
        length = (end.unwrap_or(length).min(length) - start).max(0.0);
    }
    (job.say)(None, "Çevriliyor", None);
    let done = run(
        job.stop,
        hidden(job.home.join(program_file("ffmpeg")))
            // Dosyanın içindeki bir adres internete çıkamaz.
            .args([
                "-v",
                "error",
                "-nostdin",
                "-protocol_whitelist",
                "file,pipe,crypto,data",
            ])
            .args(range)
            .arg("-i")
            .arg(from)
            .args(recipe)
            .args([
                "-map_metadata",
                "0",
                "-progress",
                "pipe:1",
                "-nostats",
                "-n",
            ])
            .arg(&target),
        |line| {
            let now = line.strip_prefix("out_time=").and_then(seconds);
            if let Some(now) = now.filter(|_| length > 0.0) {
                let percent = (f64::from(now) * 100.0 / length).clamp(0.0, 99.0);
                (job.say)(Some(percent as f32), "Çevriliyor", None);
            }
        },
        || {},
    );
    if let Err(error) = done {
        let _ = fs::remove_file(&target);
        let silent = SOUNDS.contains(&job.kind) && error.contains("matches no streams");
        return Err(match error.as_str() {
            STOPPED => error,
            _ if silent => "Bu dosyada ses yok".into(),
            _ => "Bu dosya çevrilemedi. Bozuk ya da seçtiğin türe uymuyor olabilir.".into(),
        });
    }
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn digests_are_found_in_every_shape() {
        let (a, b) = ("a".repeat(64), "B".repeat(64));
        let list = format!("{a}  yt-dlp\n{b}  yt-dlp.exe\n");
        assert_eq!(digest_in(&list, "yt-dlp.exe"), Some("b".repeat(64)));
        assert_eq!(digest_in(&list, "baska.exe"), None);
        let alone = format!("Algorithm : SHA256\nHash : {b}\nPath : C:\\a\\deno.zip\n");
        assert_eq!(digest_in(&alone, "deno.zip"), Some("b".repeat(64)));
        assert_eq!(digest_in("", "x"), None);
    }

    #[test]
    fn clocks_and_reasons_are_read() {
        assert_eq!(seconds("00:01:02.50"), Some(62.5));
        assert_eq!(seconds("N/A"), None);
        assert!(why("ERROR: [Instagram] login required").contains("herkese açık"));
        assert!(why("ERROR: This video is DRM protected").contains("korumalı"));
        assert_eq!(why("ERROR: garip"), "İndirilemedi: garip");
    }

    #[test]
    fn pages_are_told_apart() {
        let one = json!({ "title": "Gece", "uploader": "Kuzu", "duration": 61.5 });
        let look = seen(&one).unwrap();
        assert_eq!((look.title.as_str(), look.by.as_str()), ("Gece", "Kuzu"));
        assert_eq!((look.seconds, look.items.len()), (Some(61.5), 0));

        // Listedeki parçanın kendi adresi vardır; aynı gönderideki videoların yoktur, sırasıyla istenir.
        let list = json!({ "_type": "playlist", "title": "Albüm", "entries": [
            { "_type": "url", "url": "https://a.com/1", "title": "Bir" },
            { "url": "https://cdn.a.com/x.mp4", "title": null },
            null,
        ] });
        let look = seen(&list).unwrap();
        assert_eq!(look.items.len(), 2);
        assert_eq!(look.items[0].url.as_deref(), Some("https://a.com/1"));
        assert_eq!(
            (look.items[1].url.as_deref(), look.items[1].item),
            (None, 2)
        );

        // Tek videolu gönderi liste gibi gösterilmez.
        let alone = json!({ "_type": "playlist", "entries": [{ "title": "Tek", "duration": 5 }] });
        let look = seen(&alone).unwrap();
        assert_eq!((look.title.as_str(), look.items.len()), ("Tek", 0));
        assert!(seen(&json!({ "_type": "playlist", "entries": [] })).is_none());
    }

    #[test]
    fn cuts_are_checked_and_named() {
        assert_eq!(cut_of(None), Ok(None));
        assert_eq!(
            cut_of(Some((30.0, Some(45.5)))),
            Ok(Some((30.0, Some(45.5))))
        );
        assert!(cut_of(Some((45.0, Some(30.0)))).is_err());
        assert!(cut_of(Some((-1.0, None))).is_err());
        assert!(cut_of(Some((f64::NAN, None))).is_err());
        assert_eq!(cut_name("Gece", (30.0, Some(125.5))), "Gece 0.30-2.05,5");
        assert_eq!(cut_name("Gece", (65.0, None)), "Gece 1.05-son");
    }
}
