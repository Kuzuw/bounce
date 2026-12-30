//! Bounce'un kendi verisi (kayıtlar, site oturumları, önbellek) başka diske taşınabilir.
//! Dosyalar yeni yere geçer, eski yerde oraya giden bir geçit (junction) kalır: uygulamanın
//! geri kalanı ve WebView2 hiçbir şeyin yerinin değiştiğini bilmez. Site verisi açıkken
//! taşınamadığından iş, uygulama yeniden başlarken pencereler açılmadan yapılır.

use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::{disk, lyrics::Job};

const LABEL: &str = "Bounce Verisi";
/// Sırada bekleyen taşıma: yeni yer, boşsa eski yerine dönüş.
const NOTE: &str = "tasinacak.txt";
/// Son taşıma olmadıysa nedeni; bir kez gösterilir.
const FAILED: &str = "tasinamadi.txt";
/// Taşınırken kenara alınan eski ve hazırlanan yeni klasörün ekleri.
const HELD: &str = ".eski";
const FRESH: &str = ".yeni";
/// WebView2'nin yeniden üretebildiği klasörler taşınmaz.
const CACHES: [&str; 11] = [
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
    "GrShaderCache",
    "GraphiteDawnCache",
    "ShaderCache",
    "Crashpad",
    "component_crx_cache",
];

/// (şimdiki klasör, yeni yerdeki adı)
fn roots(app: &AppHandle) -> Result<[(PathBuf, &'static str); 2], String> {
    let path = app.path();
    let local = path.app_local_data_dir().map_err(|e| e.to_string())?;
    let records = path.app_data_dir().map_err(|e| e.to_string())?;
    Ok([(local, "Siteler"), (records, "Kayıtlar")])
}

fn linked(root: &Path) -> bool {
    fs::symlink_metadata(root).is_ok_and(|meta| meta.file_type().is_symlink())
}

#[derive(Serialize)]
pub struct Home {
    #[serde(flatten)]
    place: disk::Place,
    /// Az önce denenen taşıma olmadıysa nedeni.
    failed: Option<String>,
}

#[tauri::command(async)]
pub fn home_state(app: AppHandle) -> Result<Home, String> {
    let [(local, _), (records, _)] = roots(&app)?;
    let failed = fs::read_to_string(local.join(FAILED)).ok();
    let _ = fs::remove_file(local.join(FAILED));
    let chosen = linked(&local) || linked(&records);
    let mut place = disk::place(real(&local), chosen);
    // Modeller kendi satırında sayılıyor.
    let models = disk::weight(&local.join("models")) / 1_000_000;
    place.used_mb =
        place.used_mb.saturating_sub(models) + disk::weight(&real(&records)) / 1_000_000;
    if linked(&local) {
        if let Some(parent) = place.path.parent() {
            place.path = parent.to_path_buf();
        }
    }
    Ok(Home { place, failed })
}

/// Yeni yeri dener, not alır ve Bounce'u yeniden başlatır; `None` eski yerine döndürür.
#[tauri::command(async)]
pub fn home_move(app: AppHandle, job: State<'_, Job>, path: Option<PathBuf>) -> Result<(), String> {
    let busy = job.begin()?;
    let [(local, _), (records, _)] = roots(&app)?;
    let target = match path {
        Some(path) => {
            let target = (1..100)
                .map(|n| match n {
                    1 => path.join(LABEL),
                    _ => path.join(format!("{LABEL} {n}")),
                })
                .find(|one| fs::read_dir(one).map_or(true, |mut inside| inside.next().is_none()))
                .ok_or("Bu klasörde çok fazla Bounce verisi var")?;
            if target.starts_with(&local) || target.starts_with(&records) {
                return Err("Bounce kendi klasörünün içine taşınamaz".into());
            }
            disk::probe(&target)?;
            Some(target)
        }
        None if !linked(&local) && !linked(&records) => return Ok(()),
        None => None,
    };
    let size = disk::weight(&local) + disk::weight(&records);
    let where_to = target.clone().unwrap_or_else(|| local.clone());
    // Eski yere dönerken ölçülen disk, geçidin gittiği değil bulunduğu disktir.
    let measured = if target.is_some() {
        where_to
    } else {
        local.parent().map_or(where_to, Path::to_path_buf)
    };
    disk::need(&measured, size / 1_000_000 + 200)?;
    let line = target.map_or(String::new(), |path| path.to_string_lossy().into_owned());
    fs::write(local.join(NOTE), line).map_err(|error| error.to_string())?;
    drop(busy);
    crate::leave(&app);
    app.restart()
}

/// Bekleyen taşıma varsa yapar. Pencereler ve kayıtlar açılmadan önce çağrılır.
pub fn settle(app: &AppHandle) {
    let Ok(roots) = roots(app) else { return };
    for (root, _) in &roots {
        recover(root);
    }
    let note = roots[0].0.join(NOTE);
    let Ok(target) = fs::read_to_string(&note) else {
        return;
    };
    let _ = fs::remove_file(&note);
    let target = Some(target.trim()).filter(|path| !path.is_empty());
    let mut problem = None;
    for (root, name) in &roots {
        let place = target.map(|path| Path::new(path).join(name));
        if let Err(error) = relocate(root, place.as_deref()) {
            problem.get_or_insert(format!(
                "Taşınamayan kısım eski yerinde duruyor, bir şey kaybolmadı: {error}"
            ));
        }
    }
    if let Some(problem) = problem {
        let _ = fs::write(roots[0].0.join(FAILED), problem);
    }
}

/// Dosyaların gerçekten durduğu klasör.
fn real(root: &Path) -> PathBuf {
    fs::read_link(root).unwrap_or_else(|_| root.to_path_buf())
}

fn beside(path: &Path, word: &str) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(word);
    path.with_file_name(name)
}

/// Taşıma ortasında bilgisayar kapandıysa kenara alınmış veri yerine döner; iş bitmiş ama
/// eski kopya silinememişse silinir.
fn recover(root: &Path) {
    let (place, held) = (real(root), beside(&real(root), HELD));
    if held.is_dir() && !place.exists() {
        let _ = patient(|| fs::rename(&held, &place));
    }
    for leftover in [held, beside(root, HELD), beside(root, FRESH)] {
        if leftover.is_dir() && place.exists() {
            let _ = fs::remove_dir_all(leftover);
        }
    }
}

/// `root`un içindekiler `target`a geçer, `root` oraya giden bir geçit olur. `None`: geçit
/// kalkar, dosyalar geri gelir. Olmazsa eski hâl geri konur.
fn relocate(root: &Path, target: Option<&Path>) -> io::Result<()> {
    if !root.exists() {
        return Ok(());
    }
    let was_linked = linked(root);
    let from = real(root);
    let fresh = beside(root, FRESH);
    let to = target.unwrap_or(&fresh);
    if to == from || (target.is_none() && !was_linked) {
        return Ok(());
    }
    // Klasörün adı ancak içindeki hiçbir dosya açık değilken değişir: önceki Bounce'un
    // tarayıcısı tamamen kapanmadan kopyalama başlamaz.
    let held = beside(&from, HELD);
    patient(|| fs::rename(&from, &held))?;
    let mut unlinked = false;
    let done = copy_all(&held, to, false).and_then(|()| {
        if was_linked {
            unlink(root)?;
            unlinked = true;
        }
        match target {
            Some(target) => link(root, target),
            None => patient(|| fs::rename(&fresh, root)),
        }
    });
    if let Err(error) = done {
        patient(|| fs::rename(&held, &from))?;
        if unlinked {
            link(root, &from)?;
        }
        let _ = fs::remove_dir_all(to);
        return Err(error);
    }
    let _ = fs::remove_dir_all(held);
    Ok(())
}

/// Kapanmakta olan süreçler ve virüs tarayıcısı dosyaları birkaç saniye tutabilir.
fn patient<T>(mut work: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let began = Instant::now();
    loop {
        match work() {
            Err(error)
                if error.kind() != io::ErrorKind::NotFound
                    && error.kind() != io::ErrorKind::StorageFull
                    && began.elapsed() < Duration::from_secs(20) =>
            {
                std::thread::sleep(Duration::from_millis(250));
            }
            done => return done,
        }
    }
}

fn copy_all(from: &Path, to: &Path, web: bool) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let (name, target) = (entry.file_name(), to.join(entry.file_name()));
        let kind = entry.file_type()?;
        if kind.is_dir() {
            if web && CACHES.iter().any(|cache| name == *cache) {
                continue;
            }
            copy_all(&entry.path(), &target, web || name == "EBWebView")?;
        } else if kind.is_file() {
            patient(|| fs::copy(entry.path(), &target))?;
        }
    }
    Ok(())
}

#[cfg(windows)]
fn link(root: &Path, target: &Path) -> io::Result<()> {
    use std::os::windows::process::CommandExt;
    // Sembolik bağ yönetici ister, geçit istemez. Tırnak içinde & ve boşluk sorun olmaz.
    let line = format!(
        "/D /C mklink /J \"{}\" \"{}\"",
        root.display(),
        target.display()
    );
    let done = crate::lyrics::hidden(crate::lyrics::system("cmd.exe"))
        .raw_arg(line)
        .status()?;
    if done.success() && linked(root) {
        Ok(())
    } else {
        Err(io::Error::other("bu disk geçit kurmaya izin vermiyor"))
    }
}

#[cfg(windows)]
fn unlink(root: &Path) -> io::Result<()> {
    // Geçidi siler, gittiği yerdeki dosyalara dokunmaz.
    patient(|| fs::remove_dir(root))
}

#[cfg(unix)]
fn link(root: &Path, target: &Path) -> io::Result<()> {
    std::os::unix::fs::symlink(target, root)
}

#[cfg(unix)]
fn unlink(root: &Path) -> io::Result<()> {
    fs::remove_file(root)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn desk(name: &str) -> PathBuf {
        let desk = std::env::temp_dir().join(format!("bounce-ev-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&desk);
        let root = desk.join("C/bounce");
        for (file, text) in [
            ("settings.json", "{}"),
            ("EBWebView/Default/Cookies", "oturum"),
            ("EBWebView/Default/Cache/f_1", "önbellek"),
            ("projects/Cache/a.json", "söz"),
        ] {
            let path = root.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        fs::create_dir_all(desk.join("D")).unwrap();
        desk
    }

    #[test]
    fn moves_there_and_back() {
        let desk = desk("gidis");
        let (root, target) = (desk.join("C/bounce"), desk.join("D/Bounce Verisi/Kayıtlar"));
        relocate(&root, Some(&target)).unwrap();
        let read = |path: &str| fs::read_to_string(root.join(path));
        assert!(linked(&root) && target.join("settings.json").is_file());
        assert_eq!(read("EBWebView/Default/Cookies").unwrap(), "oturum");
        // Yalnızca tarayıcının önbelleği geride kalır.
        assert!(read("EBWebView/Default/Cache/f_1").is_err());
        assert_eq!(read("projects/Cache/a.json").unwrap(), "söz");
        fs::write(root.join("yeni.txt"), "1").unwrap();
        assert!(target.join("yeni.txt").is_file());

        let second = desk.join("D/Baska");
        relocate(&root, Some(&second)).unwrap();
        assert!(second.join("yeni.txt").is_file() && !target.exists());

        relocate(&root, None).unwrap();
        assert!(!linked(&root) && root.join("yeni.txt").is_file() && !second.exists());
        assert_eq!(fs::read_dir(desk.join("C")).unwrap().count(), 1);
        fs::remove_dir_all(desk).unwrap();
    }

    #[test]
    fn a_failed_move_leaves_everything_in_place() {
        let desk = desk("kalan");
        let root = desk.join("C/bounce");
        // Hedefin üstünde klasör yerine dosya var.
        fs::write(desk.join("D/dolu"), "x").unwrap();
        assert!(relocate(&root, Some(&desk.join("D/dolu/Kayıtlar"))).is_err());
        assert!(!linked(&root) && root.join("settings.json").is_file());
        assert!(root.join("EBWebView/Default/Cache/f_1").is_file());
        // Hazırlanan kopya da kenara alınan da ortada kalmaz.
        assert_eq!(fs::read_dir(desk.join("C")).unwrap().count(), 1);
        fs::remove_dir_all(desk).unwrap();
    }

    #[test]
    fn a_move_cut_by_a_power_loss_is_recovered() {
        let desk = desk("kesilen");
        let root = desk.join("C/bounce");
        fs::rename(&root, desk.join("C/bounce.eski")).unwrap();
        fs::create_dir_all(desk.join("C/bounce.yeni")).unwrap();
        recover(&root);
        assert!(root.join("settings.json").is_file());
        assert_eq!(fs::read_dir(desk.join("C")).unwrap().count(), 1);
        // Taşınmış verinin yeniden taşınması da yarıda kalabilir.
        let place = desk.join("D/Bounce Verisi/Siteler");
        relocate(&root, Some(&place)).unwrap();
        fs::rename(&place, desk.join("D/Bounce Verisi/Siteler.eski")).unwrap();
        recover(&root);
        assert!(root.join("settings.json").is_file() && linked(&root));
        fs::remove_dir_all(desk).unwrap();
    }
}
