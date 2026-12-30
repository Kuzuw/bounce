//! Kullanıcının yazı tipleri: dosyadan eklediği ya da uygulamada kendi çizdiği.

use std::{fs, path::PathBuf};

use bounce_core::digest::base64url;
use tauri::{ipc, AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::library::{clean_name, header};

const KINDS: [&str; 4] = ["ttf", "otf", "woff", "woff2"];

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("yazi-tipleri");
    fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
    Ok(folder)
}

/// Sitelerde de kullanılabilsin diye yazı tipinin içeriği: kullanıcının eklediği ya da
/// Bounce'la gelen. Windows'un kendi yazı tiplerinde boştur, onları site zaten görür.
pub fn embedded(app: &AppHandle, family: &str) -> Option<String> {
    if family.is_empty() || clean_name(family) != family {
        return None;
    }
    let own = folder(app).ok().and_then(|folder| {
        KINDS
            .iter()
            .find_map(|kind| fs::read(folder.join(format!("{family}.{kind}"))).ok())
    });
    let bytes = own.or_else(|| {
        let file = format!("fonts/{}.ttf", family.replace(' ', ""));
        app.asset_resolver()
            .get(file)
            .map(|asset| asset.bytes().to_vec())
    })?;
    // Bulunamayan dosyanın yerine arayüzün kendi sayfası döner; yalnızca yazı tipi geçer.
    let kinds: [&[u8]; 5] = [&[0, 1, 0, 0], b"OTTO", b"true", b"wOFF", b"wOF2"];
    let known = kinds.iter().any(|kind| bytes.starts_with(kind));
    (known && bytes.len() < 12 << 20).then(|| base64url(&bytes))
}

/// Dosya adları; uzantısız hâli yazı tipinin adıdır.
#[tauri::command(async)]
pub fn fonts_list(app: AppHandle) -> Result<Vec<String>, String> {
    let mut names: Vec<String> = fs::read_dir(folder(&app)?)
        .map_err(|error| error.to_string())?
        .flatten()
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_font(name))
        .collect();
    names.sort();
    Ok(names)
}

fn is_font(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(_, kind)| KINDS.contains(&kind.to_lowercase().as_str()))
}

#[tauri::command(async)]
pub fn font_read(app: AppHandle, name: String) -> Result<ipc::Response, String> {
    if clean_name(&name) != name || !is_font(&name) {
        return Err("Bilinmeyen yazı tipi".into());
    }
    fs::read(folder(&app)?.join(name))
        .map(ipc::Response::new)
        .map_err(|_| "Yazı tipi bulunamadı".into())
}

#[tauri::command(async)]
pub fn font_remove(app: AppHandle, name: String) -> Result<(), String> {
    if clean_name(&name) != name || !is_font(&name) {
        return Err("Bilinmeyen yazı tipi".into());
    }
    fs::remove_file(folder(&app)?.join(name)).map_err(|error| error.to_string())
}

/// Seçilen dosyalar Bounce'un klasörüne kopyalanır; eklenenlerin adlarını döndürür.
#[tauri::command(async)]
pub fn font_add(app: AppHandle) -> Result<Vec<String>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Yazı tipi", &KINDS)
        .blocking_pick_files()
        .unwrap_or_default();
    let folder = folder(&app)?;
    let mut added = Vec::new();
    for path in picked.into_iter().filter_map(|file| file.into_path().ok()) {
        let name = clean_name(&path.file_name().unwrap_or_default().to_string_lossy());
        if !is_font(&name) {
            continue;
        }
        fs::copy(&path, folder.join(&name)).map_err(|error| format!("Eklenemedi: {error}"))?;
        added.push(name);
    }
    Ok(added)
}

/// Uygulamada çizilen yazı tipi. Dosyanın yolunu döndürür ki Windows'a da kurulabilsin.
#[tauri::command(async)]
pub fn font_save(app: AppHandle, request: ipc::Request<'_>) -> Result<PathBuf, String> {
    let ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Dosya içeriği yok".into());
    };
    let name = clean_name(&header(&request, "x-name").ok_or("Ad yok")?);
    if !is_font(&name) {
        return Err("Bilinmeyen yazı tipi".into());
    }
    let target = folder(&app)?.join(name);
    fs::write(&target, bytes).map_err(|error| format!("Kaydedilemedi: {error}"))?;
    Ok(target)
}
