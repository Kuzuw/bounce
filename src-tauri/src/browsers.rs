//! Kendi derlediğimiz tarayıcılar kuruluysa siteleri onlar açar. Kurulu değilse bu dosya hiçbir
//! şeyi değiştirmez: siteler eskisi gibi Bounce'un içindeki sekmelerde açılır.
//! Kararlar `bounce_core::engines` içindedir; burada yalnızca kayıt defterine ve diske bakılır.

use std::{path::Path, process::Command};

use bounce_core::{
    engines::{self, Engine},
    gate,
};
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::store::Store;

/// Bu bilgisayardaki tarayıcılarımız.
#[cfg(windows)]
fn installed(app: &AppHandle) -> Vec<(Engine, String)> {
    let mut commands =
        crate::registry::read_each(r"Software\Clients\StartMenuInternet", r"shell\open\command");
    commands.extend(crate::registry::read(
        r"Software\Microsoft\Windows\CurrentVersion\App Paths\bouncegecko.exe",
        "",
    ));
    let local = app.path().local_data_dir().unwrap_or_default();
    let programs = std::env::var("ProgramFiles").unwrap_or_default();
    let places = engines::places(&local.to_string_lossy(), &programs);
    engines::installed(&commands, &places, |path| Path::new(path).is_file())
}

#[cfg(not(windows))]
fn installed(_app: &AppHandle) -> Vec<(Engine, String)> {
    Vec::new()
}

/// Adresi tarayıcımızda açar. `false`: kurulu değil, seçilmemiş ya da açılmadı.
/// Boş adres yeni pencere açar.
pub fn send(app: &AppHandle, url: &str, secret: bool) -> bool {
    let picked = app.state::<Store>().settings().browser;
    let all = installed(app);
    let Some((engine, path)) = engines::choose(&picked, &all) else {
        return false;
    };
    let Some(args) = engines::arguments(*engine, url, secret) else {
        return false;
    };
    let folder = Path::new(path).parent().unwrap_or(Path::new("."));
    let mut command = Command::new(path);
    command.args(args).current_dir(folder).spawn().is_ok()
}

/// Bounce'un kendi düğmelerinin açtığı sayfalar: tarayıcımızda, yoksa bilgisayarın tarayıcısında.
pub fn open(app: &AppHandle, url: &str) -> Result<(), String> {
    if send(app, url, false) {
        return Ok(());
    }
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|error| error.to_string())
}

#[derive(Serialize)]
pub struct Browsers {
    /// Kurulu olanlar: "bounce", "gecko".
    list: Vec<&'static str>,
    /// Siteleri şimdi açan: biri ya da "eski".
    now: &'static str,
}

#[tauri::command(async)]
pub fn browsers_get(app: AppHandle, store: State<'_, Store>) -> Browsers {
    let all = installed(&app);
    let now = engines::choose(&store.settings().browser, &all);
    Browsers {
        list: all.iter().map(|(engine, _)| engine.id()).collect(),
        now: now.map_or(engines::BUILT_IN, |(engine, _)| engine.id()),
    }
}

#[tauri::command(async)]
pub fn browsers_pick(store: State<'_, Store>, who: String) -> Result<(), String> {
    let ours = [Engine::Chromium.id(), Engine::Gecko.id(), engines::BUILT_IN];
    if !ours.contains(&who.as_str()) {
        return Err("Bilinmeyen tarayıcı".into());
    }
    store.update(|settings| settings.browser = who);
    Ok(())
}

/// Siteyi tarayıcımızda açar; `url` boşsa yeni pencere.
#[tauri::command(async)]
pub fn browsers_open(app: AppHandle, url: String, secret: bool) -> Result<(), String> {
    let url = match url.as_str() {
        "" => url,
        // Adres tek bir biçime girsin, içindeki boşluk ve tırnak kaçışlı olsun.
        _ => tauri::Url::parse(&url)
            .map_err(|_| "Adres geçersiz".to_string())?
            .into(),
    };
    if send(&app, &url, secret) {
        Ok(())
    } else {
        Err("Tarayıcı açılamadı".into())
    }
}

/// Tarayıcımız kuruluysa `bounce-studio:` adresini Windows'a tanıtır: tarayıcıdaki stüdyo düğmesi
/// onunla çalışır. Program taşınmış olabilir, bu yüzden her açılışta tazelenir.
pub fn keep_door(app: &AppHandle) {
    #[cfg(windows)]
    {
        let app = app.clone();
        std::thread::spawn(move || {
            if installed(&app).is_empty() {
                return;
            }
            if let Err(error) = door() {
                crate::diary::note(&format!("stüdyo adresi yazılamadı: {error}"));
            }
        });
    }
    #[cfg(not(windows))]
    let _ = (app, gate::SCHEME);
}

#[cfg(windows)]
fn door() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let exe = exe.to_string_lossy();
    let key = format!(r"Software\Classes\{}", gate::SCHEME);
    crate::registry::write(&[
        (&key, "", "Bounce stüdyosu"),
        (&key, "URL Protocol", ""),
        (&format!(r"{key}\DefaultIcon"), "", &format!("{exe},0")),
        (
            &format!(r"{key}\shell\open\command"),
            "",
            // Adresin kendisi okunmaz; ilk sözcük bunu söyler.
            &format!("\"{exe}\" {} \"%1\"", gate::KNOCK),
        ),
    ])
}
