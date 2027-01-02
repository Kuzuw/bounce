//! İnen büyük dosyalar nereye konsun? Söz modelleri ve klipler başka diske
//! alınabilir; boş yer önceden söylenir, dolu diske indirme hiç başlamaz.

use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    craft, lynx,
    lyrics::{self, Job},
    montage,
    store::Store,
};

const MODELS: &str = "Bounce Modelleri";
const CLIPS: &str = "Bounce Klipleri";

/// (boş, toplam) megabayt. Klasör henüz yoksa var olan en yakın üstüne bakılır.
pub fn space(path: &Path) -> Option<(u64, u64)> {
    let real = path.ancestors().find(|one| one.is_dir())?;
    free(real)
}

#[cfg(windows)]
fn free(path: &Path) -> Option<(u64, u64)> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(
            path: *const u16,
            available: *mut u64,
            total: *mut u64,
            free: *mut u64,
        ) -> i32;
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let (mut available, mut total, mut all) = (0u64, 0u64, 0u64);
    // Güvenli: yol sıfırla bitiyor, üç işaretçi de bu fonksiyonun değişkenleri.
    let done = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, &mut total, &mut all) };
    (done != 0).then_some((available / 1_000_000, total / 1_000_000))
}

#[cfg(not(windows))]
fn free(_: &Path) -> Option<(u64, u64)> {
    None
}

pub fn models(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(folder) = app.state::<Store>().settings().models_dir {
        return Ok(folder);
    }
    let root = app.path().app_local_data_dir();
    Ok(root.map_err(|error| error.to_string())?.join("models"))
}

pub fn clips(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(folder) = app.state::<Store>().settings().clips_dir {
        return Ok(folder);
    }
    let root = app.path().video_dir();
    Ok(root.map_err(|error| error.to_string())?.join(CLIPS))
}

/// Bu kadar yer yoksa kullanıcının anlayacağı bir hata döner.
pub fn need(folder: &Path, megabytes: u64) -> Result<(), String> {
    match space(folder) {
        Some((free, _)) if free < megabytes => {
            let disk = folder
                .components()
                .next()
                .map(|one| one.as_os_str().to_string_lossy().into_owned())
                .unwrap_or_default();
            Err(format!(
                "{disk} diskinde {} boş yer var, {} lazım. Ayarlar > Depolama’dan başka disk seç.",
                size(free),
                size(megabytes)
            ))
        }
        _ => Ok(()),
    }
}

fn size(megabytes: u64) -> String {
    if megabytes >= 1000 {
        format!("{:.1} GB", megabytes as f64 / 1000.0).replace('.', ",")
    } else {
        format!("{megabytes} MB")
    }
}

#[derive(Serialize)]
pub struct Place {
    pub path: PathBuf,
    free_mb: Option<u64>,
    total_mb: Option<u64>,
    pub used_mb: u64,
    /// Kullanıcı seçtiyse; değilse Bounce'un kendi yeri.
    chosen: bool,
}

#[derive(Serialize)]
pub struct Drive {
    name: String,
    free_mb: u64,
    total_mb: u64,
}

#[derive(Serialize)]
pub struct Storage {
    models: Place,
    clips: Place,
    drives: Vec<Drive>,
    files: Vec<lyrics::ModelStatus>,
    montage: montage::Montage,
    crafts: Vec<craft::Craft>,
    lynx: lynx::Lynx,
}

pub fn weight(folder: &Path) -> u64 {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    entries
        .map(|entry| match entry.metadata() {
            Ok(meta) if meta.is_dir() => weight(&entry.path()),
            Ok(meta) => meta.len(),
            Err(_) => 0,
        })
        .sum()
}

pub fn place(path: PathBuf, chosen: bool) -> Place {
    let space = space(&path);
    Place {
        free_mb: space.map(|one| one.0),
        total_mb: space.map(|one| one.1),
        used_mb: weight(&path) / 1_000_000,
        chosen,
        path,
    }
}

#[tauri::command(async)]
pub fn storage_get(app: AppHandle, store: State<'_, Store>) -> Result<Storage, String> {
    let settings = store.settings();
    let drives = ('A'..='Z')
        .filter_map(|letter| {
            let root = PathBuf::from(format!("{letter}:\\"));
            let (free_mb, total_mb) = root.is_dir().then(|| free(&root)).flatten()?;
            Some(Drive {
                name: format!("{letter}:"),
                free_mb,
                total_mb,
            })
        })
        .collect();
    Ok(Storage {
        files: lyrics::model_files(&models(&app)?),
        models: place(models(&app)?, settings.models_dir.is_some()),
        clips: place(clips(&app)?, settings.clips_dir.is_some()),
        montage: montage::status(&app)?,
        crafts: craft::all(&app)?,
        lynx: lynx::status(&app)?,
        drives,
    })
}

/// Klasörü açar ve gerçekten yazılabildiğini dener.
pub fn probe(folder: &Path) -> Result<(), String> {
    let say = |error: std::io::Error| format!("Bu klasöre yazılamıyor: {error}");
    fs::create_dir_all(folder).map_err(say)?;
    let file = folder.join(".bounce-deneme");
    fs::write(&file, b"1").map_err(say)?;
    let _ = fs::remove_file(file);
    Ok(())
}

/// `kind`: "models" ya da "clips". `path` boşsa eski yerine döner. Modeller yeni yere
/// taşınır; klipler taşınmaz, çünkü paketler dosyaların yerini bilir.
#[tauri::command(async)]
pub fn storage_set(
    app: AppHandle,
    store: State<'_, Store>,
    job: State<'_, Job>,
    kind: String,
    path: Option<PathBuf>,
) -> Result<(), String> {
    let label = match kind.as_str() {
        "models" => MODELS,
        "clips" => CLIPS,
        _ => return Err("Bilinmeyen klasör".into()),
    };
    // Seçilen klasörün içine kendi klasörümüzü açarız; başka dosyalarla karışmasın.
    let target = path.map(|path| {
        if path.file_name().is_some_and(|name| name == label) {
            path
        } else {
            path.join(label)
        }
    });
    if let Some(target) = &target {
        probe(target)?;
    }
    if kind == "clips" {
        store.update(|settings| settings.clips_dir = target);
        return Ok(());
    }
    let _busy = job.begin()?;
    lynx::closed(&app)?;
    craft::closed(&app)?;
    let from = models(&app)?;
    let to = match &target {
        Some(target) => target.clone(),
        None => app
            .path()
            .app_local_data_dir()
            .map_err(|error| error.to_string())?
            .join("models"),
    };
    if from != to {
        carry(&app, &from, &to)?;
    }
    store.update(|settings| settings.models_dir = target);
    Ok(())
}

/// Dosyaları taşır. Başka diske önce kopyalar, eksiksizse eskisini siler; yarıda
/// kalırsa eski yer olduğu gibi durur.
fn carry(app: &AppHandle, from: &Path, to: &Path) -> Result<(), String> {
    let (mut files, mut folders, mut next) = (Vec::new(), vec![from.to_path_buf()], 0);
    while let Some(folder) = folders.get(next).cloned() {
        next += 1;
        for path in fs::read_dir(folder).into_iter().flatten().flatten() {
            let path = path.path();
            if path.is_dir() {
                folders.push(path);
            } else {
                files.push(path);
            }
        }
    }
    let total: u64 = files
        .iter()
        .filter_map(|path| path.metadata().ok())
        .map(|meta| meta.len())
        .sum();
    fs::create_dir_all(to).map_err(|error| error.to_string())?;
    let mut done = 0u64;
    let mut moved = Vec::new();
    for file in files {
        let target = to.join(file.strip_prefix(from).unwrap_or(&file));
        let _ = target.parent().map(fs::create_dir_all);
        if fs::rename(&file, &target).is_ok() {
            continue;
        }
        need(to, (total - done) / 1_000_000 + 50)?;
        copy(app, &file, &target, &mut done, total).map_err(|error| {
            let _ = fs::remove_file(&target);
            format!("Taşınamadı: {error}")
        })?;
        moved.push(file);
    }
    for file in moved {
        let _ = fs::remove_file(file);
    }
    // Yalnızca boşalan klasörler silinir.
    for folder in folders.iter().rev() {
        let _ = fs::remove_dir(folder);
    }
    Ok(())
}

fn copy(
    app: &AppHandle,
    from: &Path,
    to: &Path,
    done: &mut u64,
    total: u64,
) -> std::io::Result<()> {
    let (mut source, mut target) = (fs::File::open(from)?, fs::File::create(to)?);
    let mut piece = vec![0u8; 8 << 20];
    loop {
        let read = source.read(&mut piece)?;
        if read == 0 {
            return target.sync_all();
        }
        target.write_all(&piece[..read])?;
        *done += read as u64;
        let _ = app.emit_to("ui", "storage-progress", *done * 100 / total.max(1));
    }
}

#[tauri::command(async)]
pub fn model_remove(app: AppHandle, job: State<'_, Job>, file: String) -> Result<(), String> {
    let _busy = job.begin()?;
    let folder = models(&app)?;
    if !lyrics::model_files(&folder)
        .iter()
        .any(|one| one.file == file)
    {
        return Err("Bilinmeyen model".into());
    }
    let _ = fs::remove_file(folder.join(format!("{file}.part")));
    match fs::remove_file(folder.join(&file)) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}
