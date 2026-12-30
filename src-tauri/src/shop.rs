//! Tek tıkla gelen uzantılar. Her biri kendi geliştiricisinin GitHub yayınından iner, GitHub'ın
//! bildirdiği özetle karşılaştırılır ve günde bir kez yenisi var mı diye bakılır.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    diary, extensions,
    lyrics::{hidden, system},
    net::{belongs, site},
    store::Store,
    update::{ask, asset, HOST, JSON},
};

struct Item {
    /// Klasörünün ve arayüzdeki satırının adı.
    id: &'static str,
    title: &'static str,
    about: &'static str,
    repo: &'static str,
    license: &'static str,
    /// Aynı repoda başka işler de yayınlanıyorsa yayın adının başı.
    tag: &'static str,
    /// Dosya adının başı ve sonu.
    file: (&'static str, &'static str),
}

const ITEMS: [Item; 8] = [
    Item {
        id: "ublock",
        title: "uBlock Origin",
        about: "Reklam engelleyici. Raymond Hill'in tam sürümü; bütün listeleri ve ayarlarıyla.",
        repo: "gorhill/uBlock",
        license: "GPL-3.0",
        tag: "",
        file: ("uBlock0_", ".chromium.zip"),
    },
    Item {
        id: "ublocklite",
        title: "uBlock Origin Lite",
        about: "uBlock'un yeni uzantı düzeniyle çalışan hafif sürümü.",
        repo: "uBlockOrigin/uBOL-home",
        license: "GPL-3.0",
        tag: "",
        file: ("uBOLite_", ".chromium.zip"),
    },
    Item {
        id: "bitwarden",
        title: "Bitwarden",
        about: "Şifre kasası. Kendi hesabınla girersin; şifrelerin Bounce'a uğramaz.",
        repo: "bitwarden/clients",
        license: "GPL-3.0",
        tag: "browser-v",
        file: ("oss-dist-chrome-", ".zip"),
    },
    Item {
        id: "darkreader",
        title: "Dark Reader",
        about: "Her siteyi koyu yapar; parlaklığı ve renkleri sen ayarlarsın.",
        repo: "darkreader/darkreader",
        license: "MIT",
        tag: "",
        file: ("darkreader-chrome-mv3", ".zip"),
    },
    Item {
        id: "sponsorblock",
        title: "SponsorBlock",
        about: "YouTube videolarındaki sponsor bölümlerini atlar.",
        repo: "ajayyy/SponsorBlock",
        license: "GPL-3.0",
        tag: "",
        file: ("ChromeExtension", "n.zip"),
    },
    Item {
        id: "dislike",
        title: "Return YouTube Dislike",
        about: "YouTube'da beğenmeme sayısını geri getirir.",
        repo: "Anarios/return-youtube-dislike",
        license: "GPL-3.0",
        tag: "",
        file: ("return-youtube-dislike-chrome-", ".zip"),
    },
    Item {
        id: "stylus",
        title: "Stylus",
        about: "Sitelere başkalarının yaptığı görünümleri giydirir.",
        repo: "openstyles/stylus",
        license: "GPL-3.0",
        tag: "",
        file: ("stylus-chrome-mv3-", ".zip"),
    },
    Item {
        id: "cerez",
        title: "I still don't care about cookies",
        about: "Çerez onayı pencerelerini kapatır.",
        repo: "OhMyGuus/I-Still-Dont-Care-About-Cookies",
        license: "GPL-3.0",
        tag: "",
        file: ("ISDCAC-chrome-source", ".zip"),
    },
];
/// Tarayıcı motoru tam uBlock'u artık kabul etmiyor. Microsoft eski uzantı düzenini kapatıyor;
/// o gün gelince reklamlar geri dönmesin diye Lite sürümüne geçilir.
static REFUSED: AtomicBool = AtomicBool::new(false);

pub fn refused(name: &str) {
    if name == ITEMS[0].title {
        REFUSED.store(true, Ordering::Relaxed);
    }
}

fn fall_back(app: &AppHandle) -> Result<(), String> {
    let store = app.state::<Store>();
    if !store.settings().other_blocker || !REFUSED.swap(false, Ordering::Relaxed) {
        return Ok(());
    }
    diary::note("motor uBlock Origin'i kabul etmedi, Lite sürümüne geçiliyor");
    bring(app, &ITEMS[1], false)?;
    let lite = extensions::name_of(app, ITEMS[1].id);
    store.update(|settings| {
        settings
            .extensions_off
            .retain(|one| Some(one) != lite.as_ref());
        settings.extensions_off.push(ITEMS[0].title.into());
    });
    extensions::renew(app);
    let _ = app.emit_to("ui", "blocker-lite", ());
    Ok(())
}

const LARGEST: u64 = 120 << 20;
const DAY: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Serialize)]
pub struct Shown {
    id: &'static str,
    title: &'static str,
    about: &'static str,
    repo: &'static str,
    license: &'static str,
    here: bool,
}

#[tauri::command(async)]
pub fn shop_list(app: AppHandle) -> Vec<Shown> {
    let home = extensions::home(&app).ok();
    let here = |id: &str| home.as_ref().is_some_and(|home| home.join(id).is_dir());
    ITEMS
        .iter()
        .map(|one| Shown {
            id: one.id,
            title: one.title,
            about: one.about,
            repo: one.repo,
            license: one.license,
            here: here(one.id),
        })
        .collect()
}

struct Found {
    version: String,
    url: String,
    digest: String,
}

fn newest(item: &Item) -> Result<Found, String> {
    let many = if item.tag.is_empty() { 10 } else { 60 };
    let url = format!(
        "{}/repos/{}/releases?per_page={many}",
        site(HOST),
        item.repo
    );
    let answer = ask(&url, JSON).send()?;
    if !answer.ok() {
        return Err(format!(
            "GitHub şu an cevap vermiyor ({}). Biraz sonra yeniden dene.",
            answer.code
        ));
    }
    let all = answer.json()?;
    let releases = all.as_array().into_iter().flatten();
    let mut files = releases
        .filter(|one| one["prerelease"] != true && one["draft"] != true)
        .filter(|one| {
            one["tag_name"]
                .as_str()
                .is_some_and(|tag| tag.starts_with(item.tag))
        })
        .flat_map(|one| {
            let files = one["assets"].as_array().into_iter().flatten();
            files.map(move |file| (one["tag_name"].as_str().unwrap_or_default(), file))
        });
    files
        .find_map(|(tag, file)| {
            let name = file["name"].as_str()?;
            let fits = name.starts_with(item.file.0) && name.ends_with(item.file.1);
            let small = file["size"].as_u64()? < LARGEST;
            let url = file["url"].as_str()?;
            (fits && small && belongs(url, &[HOST])).then_some(())?;
            Some(Found {
                version: tag.into(),
                url: url.into(),
                digest: file["digest"].as_str()?.strip_prefix("sha256:")?.into(),
            })
        })
        .ok_or_else(|| format!("{} için uygun dosya bulunamadı", item.title))
}

/// Klasörün yanında duran, kurulu sürümün adı.
fn mark(home: &Path, item: &Item) -> PathBuf {
    home.join(format!("{}.surum", item.id))
}

/// Arşivi yan klasöre açar, sağlamsa eskisinin yerine koyar.
fn settle(home: &Path, item: &Item, bytes: &[u8]) -> Result<(), String> {
    let said = |error: std::io::Error| format!("{} kurulamadı: {error}", item.title);
    // Adında harf sorunu çıkmasın diye arşiv, kendi klasöründen göreli adla açılır.
    let desk = home.join(".inen");
    let _ = fs::remove_dir_all(&desk);
    fs::create_dir_all(desk.join("ic")).map_err(said)?;
    fs::write(desk.join("paket.zip"), bytes).map_err(said)?;
    let done = hidden(system("tar.exe"))
        .current_dir(&desk)
        .args(["-xf", "paket.zip", "-C", "ic"])
        .status();
    let mut fresh = desk.join("ic");
    // Bazı arşivlerde her şey tek bir klasörün içindedir.
    if !fresh.join("manifest.json").is_file() {
        let inside = fs::read_dir(&fresh).map_err(said)?.flatten();
        let found = inside
            .map(|one| one.path())
            .find(|one| one.join("manifest.json").is_file());
        fresh = found.unwrap_or(fresh);
    }
    let fine = done.is_ok_and(|done| done.success()) && fresh.join("manifest.json").is_file();
    let moved = if fine {
        let target = home.join(item.id);
        let _ = fs::remove_dir_all(&target);
        // Virüs programı yeni açılan dosyaları bir süre tutabilir.
        let mut tries = 0;
        loop {
            match fs::rename(&fresh, &target) {
                Ok(()) => break Ok(()),
                Err(error) if tries > 40 => break Err(said(error)),
                Err(_) => tries += 1,
            }
            std::thread::sleep(Duration::from_millis(250));
        }
    } else {
        Err(format!(
            "{} açılamadı. Diskte yer olduğuna bak.",
            item.title
        ))
    };
    let _ = fs::remove_dir_all(&desk);
    moved
}

/// Aynı anda tek indirme; iki düğmeye basılınca ikincisi bekler.
static ONE: Mutex<()> = Mutex::new(());

fn bring(app: &AppHandle, item: &Item, only_newer: bool) -> Result<bool, String> {
    let _one = ONE.lock().unwrap_or_else(|broken| broken.into_inner());
    let home = extensions::home(app)?;
    let found = newest(item)?;
    let kept = fs::read_to_string(mark(&home, item)).unwrap_or_default();
    if only_newer && kept == found.version {
        return Ok(false);
    }
    let never = AtomicBool::new(false);
    let step = |percent: u32| {
        let _ = app.emit_to("ui", "shop-step", (item.id, percent));
    };
    let bytes = asset(&found.url, &found.digest, &never, step)?;
    settle(&home, item, &bytes)?;
    let _ = fs::write(mark(&home, item), found.version);
    Ok(true)
}

/// Uzantıyı indirir, kurar ve açar.
#[tauri::command(async)]
pub fn shop_get(app: AppHandle, store: State<'_, Store>, id: String) -> Result<(), String> {
    let item = ITEMS.iter().find(|one| one.id == id);
    let item = item.ok_or("Bu uzantı listede yok")?;
    bring(&app, item, false)?;
    let name = extensions::name_of(&app, item.id);
    store.update(|settings| {
        settings
            .extensions_off
            .retain(|one| Some(one) != name.as_ref())
    });
    extensions::renew(&app);
    Ok(())
}

/// Reklamı kim engellesin: "kalkan", "ublock" ya da "yok". uBlock seçilince önce indirilir.
#[tauri::command(async)]
pub fn blocker_set(app: AppHandle, store: State<'_, Store>, who: String) -> Result<(), String> {
    let home = extensions::home(&app)?;
    if who == "ublock" && !home.join("ublock").is_dir() {
        bring(&app, &ITEMS[0], false)?;
    }
    let (shield, other) = match who.as_str() {
        "kalkan" => (true, false),
        "ublock" => (true, true),
        "yok" => (false, false),
        _ => return Err("Bilinmeyen engelleyici".into()),
    };
    store.update(|settings| settings.other_blocker = other);
    // Lite yalnızca yedektir; seçim elle değişince kapanır.
    for (id, on) in [
        (extensions::SHIELD, shield),
        ("ublock", other),
        ("ublocklite", false),
    ] {
        if let Some(name) = extensions::name_of(&app, id) {
            store.update(|settings| {
                settings.extensions_off.retain(|one| *one != name);
                if !on {
                    settings.extensions_off.push(name);
                }
            });
        }
    }
    extensions::prepare(&app);
    extensions::renew(&app);
    Ok(())
}

/// Tek tıkla gelenlerin yenisi çıktıysa alır. Bounce açıkken günde bir kez, sessizce.
pub fn keep_fresh(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(30));
        loop {
            if let Err(error) = fall_back(&app) {
                diary::note(&format!("uBlock Lite alınamadı: {error}"));
                REFUSED.store(true, Ordering::Relaxed);
            }
            let Ok(home) = extensions::home(&app) else {
                return;
            };
            let clock = home.join(".bakildi");
            let looked = fs::metadata(&clock).and_then(|meta| meta.modified()).ok();
            let due = looked.is_none_or(|at| at.elapsed().is_ok_and(|past| past > DAY));
            let mine: Vec<&Item> = ITEMS
                .iter()
                .filter(|one| home.join(one.id).is_dir() && mark(&home, one).is_file())
                .collect();
            if due && !mine.is_empty() {
                let _ = fs::write(&clock, "");
                let mut any = false;
                for item in mine {
                    match bring(&app, item, true) {
                        Ok(new) => any |= new,
                        Err(error) => diary::note(&format!("{}: {error}", item.id)),
                    }
                }
                if any {
                    extensions::renew(&app);
                }
            }
            std::thread::sleep(Duration::from_secs(60 * 60));
        }
    });
}

/// Kaldırılan uzantının sürüm notu da gider.
pub fn forget(app: &AppHandle, id: &str) {
    if let (Ok(home), Some(item)) = (extensions::home(app), ITEMS.iter().find(|one| one.id == id)) {
        let _ = fs::remove_file(mark(&home, item));
        if id == "ublock" {
            app.state::<Store>()
                .update(|settings| settings.other_blocker = false);
            extensions::prepare(app);
            extensions::renew(app);
        }
    }
}
