//! Diskteki ayarlar ve şarkı başına kayıtlar. Hepsi okunabilir JSON.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use serde::{de::DeserializeOwned, Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Site {
    pub id: String,
    pub title: String,
    pub url: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Placement {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

/// Bounce arkadayken de çalışan kısayollar.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Keys {
    pub toggle: String,
    pub mini: String,
    pub idea: String,
}

impl Default for Keys {
    fn default() -> Self {
        Self {
            toggle: "Ctrl+Alt+B".into(),
            mini: "Ctrl+Alt+M".into(),
            idea: "Ctrl+Alt+F".into(),
        }
    }
}

impl Settings {
    /// Şifreyi Bounce mu saklasın? Seçilmediyse evet.
    pub fn passwords_here(&self) -> bool {
        self.passwords.is_empty() || self.passwords == "bounce"
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub sites: Vec<Site>,
    pub folders: Vec<PathBuf>,
    pub window: Option<Placement>,
    /// Hazır sekmeler bir kez eklenir; kullanıcı silerse geri gelmez.
    pub starter: bool,
    /// Twitter sekmesi de bir kez eklenir.
    pub twitter: bool,
    pub keys: Keys,
    /// Söz modelleri ve klipler için seçilen klasörler; boşsa Bounce'un kendi yeri.
    pub models_dir: Option<PathBuf>,
    pub clips_dir: Option<PathBuf>,
    /// Kapatılan ya da kaldırılan uzantıların adları.
    pub extensions_off: Vec<String>,
    /// Hazır uzantılar bir kez kurulur; kullanıcı kaldırırsa geri gelmez.
    pub starter_extensions: bool,
    /// Profile kurulmuş uzantıların içerik izleri; değişmeyen her açılışta yeniden kurulmaz.
    pub extensions_seen: Vec<String>,
    /// Windows'a tarayıcı olarak tanıtıldı; program başka yere taşınırsa kayıt yenilenir.
    pub browser_known: bool,
    /// Siteler arası izlemeye sıkı koruma.
    pub strict: bool,
    /// Reklam ve izleyici engellemenin kapatıldığı siteler.
    pub shield_free: Vec<String>,
    /// Reklamı başka bir uzantı (uBlock Origin Lite) engelliyor: Kalkan'ın listesi kapalı durur,
    /// takip eki silme ve gizli sekmenin koruması sürer.
    pub other_blocker: bool,
    /// Şifreleri kim saklasın: boş ya da "bounce", "bitwarden", "yok".
    pub passwords: String,
    /// Siteleri kim açsın: "bounce", "gecko" ya da "eski". Boşsa kurulu olan tarayıcımız.
    pub browser: String,
    /// Arayüzün dili, "tr" ya da "en". Boşsa arayüz seçip bildirir.
    pub language: String,
}

/// Bir sitenin giydiği görünüm.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Skin {
    pub at: u64,
    pub css: String,
    /// CSS'in adını andığı yazı tipleri.
    pub fonts: Vec<String>,
    /// Sayfanın büyütmesi, yüzde. 0: değişmedi.
    pub zoom: f64,
}

pub struct Store {
    root: PathBuf,
    settings: Mutex<Settings>,
    /// `skins` kaydının okunmuş hâli. İçinde arka plan resimleri olabilir; her sayfada diskten okunmaz.
    skins: Mutex<Option<Skins>>,
}

/// Site adı ve giydiği.
type Skins = Arc<Vec<(String, Skin)>>;

impl Store {
    pub fn open(root: PathBuf) -> Self {
        let mut settings: Settings = read(&root.join("settings.json")).unwrap_or_default();
        if !settings.starter {
            settings.starter = true;
            if !settings
                .sites
                .iter()
                .any(|site| site.url.contains("pinterest."))
            {
                settings.sites.insert(
                    0,
                    Site {
                        id: "pinterest".into(),
                        title: "Pinterest".into(),
                        url: "https://www.pinterest.com/".into(),
                    },
                );
            }
        }
        if !settings.twitter {
            settings.twitter = true;
            let known = ["//x.com", "twitter.com"];
            if !settings
                .sites
                .iter()
                .any(|site| known.iter().any(|host| site.url.contains(host)))
            {
                settings.sites.push(Site {
                    id: "twitter".into(),
                    title: "Twitter".into(),
                    url: "https://x.com/home".into(),
                });
            }
        }
        Self {
            root,
            settings: Mutex::new(settings),
            skins: Mutex::default(),
        }
    }

    pub fn settings(&self) -> Settings {
        self.settings.lock().unwrap().clone()
    }

    pub fn update<T>(&self, change: impl FnOnce(&mut Settings) -> T) -> T {
        let mut settings = self.settings.lock().unwrap();
        let result = change(&mut settings);
        let _ = write(&self.root.join("settings.json"), &*settings);
        result
    }

    /// `kind`: "analysis" (yeniden hesaplanabilir) ya da "projects" (kullanıcının emeği).
    pub fn record(&self, kind: &str, track: &Path) -> PathBuf {
        let name = track.to_string_lossy().to_lowercase();
        let hash = name.bytes().fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
        });
        self.root.join(kind).join(format!("{hash:016x}.json"))
    }
}

/// Beat kayıtları, satışlar, takvim, görünüm, video çalışmaları, çizilen harfler, fikirler,
/// MP3 etiketleri, SoundCloud sayfasının düzeni, sekmeler, geçmiş ve indirilenler. Yalnızca bu adlar yazılabilir.
const DATA: [&str; 17] = [
    "beats",
    "profile",
    "sales",
    "plan",
    "look",
    "shape",
    "shorts",
    "fonts",
    "skins",
    "montage",
    "ideas",
    "tags",
    "stream",
    "visual",
    "browser",
    "history",
    "downloads",
];

fn data_file(store: &Store, name: &str) -> Result<PathBuf, String> {
    if !DATA.contains(&name) {
        return Err("Bilinmeyen kayıt".into());
    }
    Ok(store.root.join("data").join(format!("{name}.json")))
}

/// "https://www.ornek.com/a" -> "ornek.com"
pub fn site_of(url: &str) -> Option<String> {
    let rest = url.split_once("://")?.1;
    let host = rest.split(['/', '?', '#', ':']).next()?.to_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    (!host.is_empty()).then(|| host.to_string())
}

impl Store {
    /// Sitelerin görünümleri: site adı ve giydiği. 1.4 ve öncesi sekmenin kendi adıyla saklardı.
    pub fn skins(&self) -> Skins {
        let mut kept = self.skins.lock().unwrap();
        kept.get_or_insert_with(|| Arc::new(self.read_skins()))
            .clone()
    }

    fn read_skins(&self) -> Vec<(String, Skin)> {
        let all: serde_json::Value =
            read(&self.root.join("data").join("skins.json")).unwrap_or_default();
        let worn = |one: &serde_json::Value| serde_json::from_value::<Skin>(one.clone()).ok();
        if let Some(hosts) = all["hosts"].as_object() {
            let list = hosts.iter();
            return list
                .filter_map(|(host, one)| Some((host.clone(), worn(one)?)))
                .collect();
        }
        let sites = self.settings().sites;
        sites
            .iter()
            .filter_map(|site| Some((site_of(&site.url)?, worn(all["sites"].get(&site.id)?)?)))
            .collect()
    }
}

impl Store {
    fn save_data(&self, name: &str, value: &serde_json::Value) -> Result<(), String> {
        let file = data_file(self, name)?;
        // Yazılırken okunan eski hâl bellekte kalmasın diye kilit yazma bitene dek tutulur.
        let mut skins = (name == "skins").then(|| self.skins.lock().unwrap());
        if let Some(kept) = &mut skins {
            **kept = None;
        }
        write(&file, value).map_err(|error| error.to_string())
    }
}

#[tauri::command(async)]
pub fn data_load(
    store: tauri::State<'_, Store>,
    name: String,
) -> Result<Option<serde_json::Value>, String> {
    Ok(read(&data_file(&store, &name)?))
}

#[tauri::command(async)]
pub fn data_save(
    store: tauri::State<'_, Store>,
    name: String,
    value: serde_json::Value,
) -> Result<(), String> {
    store.save_data(&name, &value)
}

#[derive(Deserialize)]
pub struct Reminder {
    /// 1970'ten beri milisaniye.
    pub at: u64,
    pub title: String,
}

/// Arayüzün `plan` kaydı: yayın zamanı gelen beat'ler.
pub fn reminders(store: &Store) -> Vec<Reminder> {
    data_file(store, "plan")
        .ok()
        .and_then(|path| read(&path))
        .unwrap_or_default()
}

pub fn read<T: DeserializeOwned>(path: &Path) -> Option<T> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

/// Önce yanına yazar, sonra yerine geçirir; elektrik kesilse de dosya yarım kalmaz.
pub fn write<T: Serialize>(path: &Path, value: &T) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let draft = path.with_extension("tmp");
    fs::write(&draft, serde_json::to_vec(value)?)?;
    fs::rename(draft, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn degisen_gorunum_hemen_gecerli_olur() {
        let root = std::env::temp_dir().join(format!("bounce-skins-{}", std::process::id()));
        let store = Store::open(root.clone());
        assert!(store.skins().is_empty());
        for css in ["a{}", "b{}"] {
            let worn = json!({ "hosts": { "ornek.com": { "at": 1, "css": css } } });
            store.save_data("skins", &worn).unwrap();
            assert_eq!(store.skins()[0].1.css, css);
            assert!(Arc::ptr_eq(&store.skins(), &store.skins()));
        }
        assert!(store.save_data("baska", &json!({})).is_err());
        let _ = fs::remove_dir_all(root);
    }
}
