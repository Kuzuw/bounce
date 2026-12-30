//! Kendini güncelleme. Yeni sürüm, Bounce'un herkese açık reposundaki son yayından gelir;
//! hesap ya da anahtar istemez. İnen kurulum GitHub'ın bildirdiği özetle birebir aynı değilse
//! çalıştırılmaz.

use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{atomic::AtomicBool, Mutex},
};

use bounce_core::digest::sha256;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    accounts::Accounts,
    net::{belongs, site, Answer, Call},
};

const REPO: &str = "Kuzuw/bounce";
pub const HOST: &str = "api.github.com";
/// GitHub yayın dosyalarını buradan verir.
const STORAGE: &[&str] = &[".githubusercontent.com"];
/// Repo gizliyken istenen anahtar. Artık gerekmiyor, kayıtlı kaldıysa açılışta silinir.
const OLD_KEY: &str = "github";
pub const JSON: &str = "application/vnd.github+json";
const VERSION: &str = env!("CARGO_PKG_VERSION");
const LARGEST: u64 = 300 << 20;

#[derive(Clone)]
struct Found {
    version: String,
    url: String,
    digest: String,
    size: u64,
}

#[derive(Default)]
pub struct Updates(Mutex<Option<Found>>);

#[derive(Serialize)]
pub struct Now {
    version: &'static str,
}

#[derive(Serialize)]
pub struct News {
    version: String,
    notes: String,
}

/// "v1.12.0" -> (1, 12, 0)
fn number(version: &str) -> Option<(u32, u32, u32)> {
    let mut parts = version
        .trim_start_matches('v')
        .split('.')
        .map(|part| part.parse::<u32>().ok());
    let found = (parts.next()??, parts.next()??, parts.next()??);
    parts.next().is_none().then_some(found)
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn ask(url: &str, accept: &str) -> Call {
    Call::new("GET", url)
        .header("Accept", accept)
        .header("X-GitHub-Api-Version", "2022-11-28")
}

fn explain(answer: &Answer) -> String {
    match answer.code {
        403 | 429 => "GitHub’a kısa sürede çok soruldu. Bir saat sonra yeniden denenecek.".into(),
        code => format!("GitHub şu an cevap vermiyor ({code}). Birazdan yeniden denenecek."),
    }
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_local_data_dir();
    let folder = root.map_err(|error| error.to_string())?.join("guncelleme");
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder)
}

fn intact(path: &Path, found: &Found) -> bool {
    fs::read(path).is_ok_and(|bytes| hex(&sha256(&bytes)) == found.digest)
}

#[tauri::command(async)]
pub fn update_state(app: AppHandle, accounts: State<'_, Accounts>) -> Now {
    if accounts.get(&app, OLD_KEY).is_some() {
        let _ = accounts.remove(&app, OLD_KEY);
    }
    Now { version: VERSION }
}

/// Bundan yeni bir sürüm varsa onu bildirir.
#[tauri::command(async)]
pub fn update_check(updates: State<'_, Updates>) -> Result<Option<News>, String> {
    let url = format!("{}/repos/{REPO}/releases/latest", site(HOST));
    let answer = ask(&url, JSON).send()?;
    // Henüz hiç yayın yok.
    if answer.code == 404 {
        return Ok(None);
    }
    if !answer.ok() {
        return Err(explain(&answer));
    }
    let release = answer.json()?;
    let tag = release["tag_name"].as_str().unwrap_or_default();
    if number(tag) <= number(VERSION) {
        return Ok(None);
    }
    let files = release["assets"].as_array().cloned().unwrap_or_default();
    let found = files.iter().find_map(|file| {
        file["name"]
            .as_str()?
            .ends_with("-setup.exe")
            .then_some(())?;
        Some(Found {
            version: tag.trim_start_matches('v').into(),
            url: file["url"].as_str()?.into(),
            digest: file["digest"]
                .as_str()?
                .strip_prefix("sha256:")?
                .to_lowercase(),
            size: file["size"].as_u64()?,
        })
    });
    // Kurulum dosyası henüz yüklenmemiş olabilir; bir sonraki bakışta gelir.
    let Some(found) = found.filter(|found| found.size < LARGEST && belongs(&found.url, &[HOST]))
    else {
        return Ok(None);
    };
    let news = News {
        version: found.version.clone(),
        notes: release["body"].as_str().unwrap_or_default().into(),
    };
    *updates.0.lock().unwrap() = Some(found);
    Ok(Some(news))
}

/// GitHub yayınındaki bir dosyayı indirir. Bildirilen özetle birebir aynı değilse kabul etmez.
pub fn asset(
    url: &str,
    digest: &str,
    stop: &AtomicBool,
    mut step: impl FnMut(u32),
) -> Result<Vec<u8>, String> {
    let mut answer = ask(url, "application/octet-stream")
        .patient()
        .watch(stop, &mut step)?;
    // Dosyanın kendisi imzalı başka bir adreste durur.
    if (300..400).contains(&answer.code) {
        if !belongs(&answer.location, STORAGE) {
            return Err("Dosya beklenmeyen bir adresten geldi, indirilmedi".into());
        }
        answer = Call::new("GET", &answer.location)
            .patient()
            .watch(stop, &mut step)?;
    }
    if !answer.ok() {
        return Err(explain(&answer));
    }
    if hex(&sha256(&answer.body)) != digest {
        return Err("Dosya yolda bozuldu, biraz sonra yeniden dene".into());
    }
    Ok(answer.body)
}

/// Bulunan sürümü indirir; ilerlemesini `update-step` ile bildirir.
#[tauri::command(async)]
pub fn update_fetch(app: AppHandle, updates: State<'_, Updates>) -> Result<(), String> {
    let found = updates.0.lock().unwrap().clone();
    let found = found.ok_or("Önce yeni sürüme bakılmalı")?;
    let folder = folder(&app)?;
    let path = folder.join(format!("Bounce-{}.exe", found.version));
    if intact(&path, &found) {
        return Ok(());
    }
    // Eski kurulumlar yer tutmasın.
    for old in fs::read_dir(&folder).into_iter().flatten().flatten() {
        let _ = fs::remove_file(old.path());
    }
    crate::disk::need(&folder, found.size / 1_000_000 * 4 + 100)?;
    let never = AtomicBool::new(false);
    let step = |percent: u32| {
        let _ = app.emit_to("ui", "update-step", percent);
    };
    let body = asset(&found.url, &found.digest, &never, step)?;
    let draft = path.with_extension("tmp");
    fs::write(&draft, body)
        .and_then(|()| fs::rename(&draft, &path))
        .map_err(|error| format!("Yeni sürüm kaydedilemedi: {error}"))
}

/// Kurulumu başlatıp kapanır; kurulum bitince Bounce'u kendisi açar.
#[tauri::command]
pub fn update_install(app: AppHandle, updates: State<'_, Updates>) -> Result<(), String> {
    let found = updates.0.lock().unwrap().clone();
    let found = found.ok_or("Önce yeni sürüme bakılmalı")?;
    let folder = folder(&app)?;
    let path = folder.join(format!("Bounce-{}.exe", found.version));
    if !intact(&path, &found) {
        let _ = fs::remove_file(&path);
        return Err("Yeni sürüm eksik indi. Birazdan yeniden indirilecek.".into());
    }
    // Yalnızca ilerleme çubuğu görünür (/P), sonunda uygulama yeniden açılır (/R).
    Command::new(&path)
        .args(["/P", "/R", "/UPDATE"])
        .current_dir(&folder)
        .spawn()
        .map_err(|error| format!("Kurulum başlatılamadı: {error}"))?;
    crate::quit(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_by_number() {
        assert_eq!(number("v1.12.0"), Some((1, 12, 0)));
        assert!(number("v1.10.0") > number("1.9.9"));
        assert!(number("son") < number("0.0.1"));
        assert_eq!(number("1.2"), None);
        assert_eq!(number("1.2.3.4"), None);
        assert!(number(VERSION).is_some());
        assert_eq!(hex(&[0, 255, 16]), "00ff10");
    }
}
