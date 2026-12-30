//! Günlük: neyin ters gittiğini sonradan anlayabilmek için bu bilgisayarda tutulan kısa kayıt.
//! Hiçbir yere kendiliğinden gitmez; "Sorun bildir" onu ekranda gösterir, kullanıcı kopyalar.

use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Mutex, OnceLock},
    time::UNIX_EPOCH,
};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::lyrics::{hidden, system};

const LARGEST: u64 = 256 * 1024;
static PLACE: OnceLock<PathBuf> = OnceLock::new();
static BUSY: Mutex<()> = Mutex::new(());

/// Bilgisayarı tanıtan birkaç satır. Türkçe harfler bozulmasın diye UTF-8 istenir.
const COMPUTER: &str = r#"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$o = Get-CimInstance Win32_OperatingSystem
"Windows: $($o.Caption) $($o.Version)"
"RAM: {0:N1} GB, free {1:N1} GB" -f ($o.TotalVisibleMemorySize / 1MB), ($o.FreePhysicalMemory / 1MB)
Get-CimInstance Win32_Processor | ForEach-Object { "CPU: $($_.Name.Trim())" }
Get-CimInstance Win32_VideoController | ForEach-Object { "GPU: $($_.Name), driver $($_.DriverVersion)" }
Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { "{0} free {1:N1} GB" -f $_.DeviceID, ($_.FreeSpace / 1GB) }
"#;

#[derive(Serialize)]
pub struct Facts {
    version: &'static str,
    webview: String,
    computer: String,
    /// Son satırlar.
    diary: String,
    /// Söz motorunun son hatası.
    engine: String,
}

/// Günlüğün yerini belirler, çökmeleri de yazar.
pub fn open(app: &AppHandle) {
    let Ok(root) = app.path().app_local_data_dir() else {
        return;
    };
    let _ = fs::create_dir_all(&root);
    let _ = PLACE.set(root.join("gunluk.txt"));
    let usual = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let now = UNIX_EPOCH.elapsed().map_or(0, |passed| passed.as_secs());
        add(&[format!("ÇÖKME ({now}) {info}")]);
        usual(info);
    }));
}

/// Rust tarafının tek satırlık notu.
pub fn note(line: &str) {
    let now = UNIX_EPOCH.elapsed().map_or(0, |passed| passed.as_secs());
    add(&[format!("({now}) {line}")]);
}

fn add(lines: &[String]) {
    let Some(path) = PLACE.get() else { return };
    // Çökme sırasında kilit zehirlenmiş olabilir; yine de yazılır.
    let _held = BUSY.lock().unwrap_or_else(|broken| broken.into_inner());
    if fs::metadata(path).is_ok_and(|meta| meta.len() > LARGEST) {
        let half = tail(path, LARGEST as usize / 2);
        let _ = fs::write(path, half);
    }
    let file = fs::OpenOptions::new().create(true).append(true).open(path);
    if let Ok(mut file) = file {
        for line in lines {
            let short: String = line.chars().take(800).collect();
            let _ = writeln!(file, "{}", short.replace(['\r', '\n'], " "));
        }
    }
}

/// Dosyanın sonu, satır başından başlayarak.
fn tail(path: &Path, size: usize) -> String {
    let bytes = fs::read(path).unwrap_or_default();
    let cut = bytes.len().saturating_sub(size);
    let text = String::from_utf8_lossy(&bytes[cut..]).into_owned();
    match text.split_once('\n') {
        Some((_, rest)) if cut > 0 => rest.into(),
        _ => text,
    }
}

#[tauri::command(async)]
pub fn diary_note(lines: Vec<String>) {
    add(&lines[..lines.len().min(50)]);
}

#[tauri::command(async)]
pub fn diary_facts(app: AppHandle) -> Facts {
    let shell = hidden(system("WindowsPowerShell\\v1.0\\powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", COMPUTER])
        .stdout(Stdio::piped())
        .output();
    let computer = shell.map_or_else(
        |error| format!("okunamadı: {error}"),
        |done| String::from_utf8_lossy(&done.stdout).trim().into(),
    );
    let engine = crate::disk::models(&app).map_or_else(
        |_| String::new(),
        |folder| tail(&folder.join("soz-hatasi.txt"), 1500),
    );
    let home = app.path().home_dir().map(|home| home.display().to_string());
    // Windows kullanıcı adı rapora girmesin.
    let clean = |text: String| match &home {
        Ok(home) if home.len() > 3 => text
            .replace(home.as_str(), "~")
            .replace(&home.replace('\\', "\\\\"), "~")
            .replace(&home.replace('\\', "/"), "~"),
        _ => text,
    };
    Facts {
        version: env!("CARGO_PKG_VERSION"),
        webview: tauri::webview_version().unwrap_or_default(),
        computer,
        diary: clean(
            PLACE
                .get()
                .map(|path| tail(path, 14_000))
                .unwrap_or_default(),
        ),
        engine: clean(engine),
    }
}
