//! Favorileri, geçmişi, arama motorlarını ve görünümü yeni tarayıcının alabileceği bir klasöre koyar.
//! Dosyaların biçimi `bounce_core::handover` içinde. Yeni tarayıcının profiline dokunulmaz ve şifreler
//! hiçbir dosyaya yazılmaz.

use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use bounce_core::handover::{
    bookmarks_html, bookmarks_json, history as history_file, Favourite, Visit, LOCAL_STATE,
};
use serde::Serialize;
use tauri::{AppHandle, Manager};

/// `engine/chromium/prepare.py` da bu klasöre bakar; adı değişirse orası da değişir.
const FOLDER: &str = "tasinma";
/// İçinde geçmiş var; unutulursa kendiliğinden silinir.
const KEPT: Duration = Duration::from_secs(7 * 24 * 60 * 60);

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let local = app.path().app_local_data_dir();
    Ok(local.map_err(|error| error.to_string())?.join(FOLDER))
}

fn remove(folder: &Path) -> io::Result<()> {
    match fs::remove_dir_all(folder) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

#[derive(Serialize)]
pub struct Handed {
    /// Her tarayıcının aldığı favori dosyası.
    page: PathBuf,
    /// Renkler, yazılar ve yeni sekmenin biçimi.
    skin: PathBuf,
}

/// `skin`: `.bounce-tema` dosyasının içi. `more`: arama motorları ve kısa yollar.
#[tauri::command(async)]
pub fn handover_make(
    app: AppHandle,
    favourites: Vec<Favourite>,
    history: Vec<Visit>,
    skin: String,
    more: serde_json::Value,
) -> Result<Handed, String> {
    let folder = folder(&app)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    let now = now.unwrap_or_default().as_millis() as u64;
    let handed = Handed {
        page: folder.join("favoriler.html"),
        skin: folder.join("Bounce.bounce-tema"),
    };
    let work = || -> io::Result<()> {
        remove(&folder)?;
        let profile = folder.join("Default");
        fs::create_dir_all(&profile)?;
        fs::write(folder.join("Local State"), LOCAL_STATE)?;
        fs::write(profile.join("Bookmarks"), bookmarks_json(&favourites, now))?;
        fs::write(profile.join("History"), history_file(&history))?;
        fs::write(&handed.page, bookmarks_html(&favourites, now))?;
        fs::write(&handed.skin, skin)?;
        fs::write(folder.join("bounce.json"), more.to_string())
    };
    work().map_err(|error| format!("Taşınma klasörü hazırlanamadı: {error}"))?;
    Ok(handed)
}

#[tauri::command(async)]
pub fn handover_clear(app: AppHandle) -> Result<(), String> {
    remove(&folder(&app)?).map_err(|error| format!("Taşınma klasörü silinemedi: {error}"))
}

/// Bir haftadır duran klasörü siler.
pub fn forget_old(app: &AppHandle) {
    let Ok(folder) = folder(app) else { return };
    let made = fs::metadata(folder.join("Local State")).and_then(|meta| meta.modified());
    if made.is_ok_and(|made| made.elapsed().is_ok_and(|age| age > KEPT)) {
        let _ = remove(&folder);
    }
}
