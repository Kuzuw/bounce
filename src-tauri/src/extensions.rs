//! Sekmelerde çalışan tarayıcı uzantıları. Kalkan (reklam ve izleyici engelleme) ile scam
//! (SoundCloud hesap değiştirici) hazır gelir; kullanıcı klasörden başka uzantı da ekleyebilir.

use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

use bounce_core::digest::base64url;
use serde::Serialize;
use tauri::{AppHandle, Manager, State, Webview};
use tauri_plugin_dialog::DialogExt;

use crate::{privacy, shop, store::Store, tabs};

/// Kuzuw/scam 1.4.0; özgün uzantı sad/scam, MIT.
const SCAM: [(&str, &[u8]); 9] = [
    (
        "manifest.json",
        include_bytes!("../uzantilar/scam/manifest.json"),
    ),
    ("LICENSE.md", include_bytes!("../uzantilar/scam/LICENSE.md")),
    (
        "src/background.js",
        include_bytes!("../uzantilar/scam/src/background.js"),
    ),
    (
        "src/login.js",
        include_bytes!("../uzantilar/scam/src/login.js"),
    ),
    (
        "src/switcher.js",
        include_bytes!("../uzantilar/scam/src/switcher.js"),
    ),
    (
        "icons/icon16.png",
        include_bytes!("../uzantilar/scam/icons/icon16.png"),
    ),
    (
        "icons/icon48.png",
        include_bytes!("../uzantilar/scam/icons/icon48.png"),
    ),
    (
        "icons/icon128.png",
        include_bytes!("../uzantilar/scam/icons/icon128.png"),
    ),
    (
        "icons/icon240.png",
        include_bytes!("../uzantilar/scam/icons/icon240.png"),
    ),
];

/// Bounce'un kendi uzantısı; kapatılabilir ama kaldırılmaz. Kuralları scripts/kalkan üretir.
pub const SHIELD: &str = "kalkan";
static SHIELD_FILES: [(&str, &[u8]); 5] = [
    (
        "manifest.json",
        include_bytes!("../uzantilar/kalkan/manifest.json"),
    ),
    ("kurallar.json", privacy::RULES.as_bytes()),
    ("gizlilik.json", privacy::PRIVACY.as_bytes()),
    ("istek.js", privacy::WISH.as_bytes()),
    ("LISANS.md", include_bytes!("../uzantilar/kalkan/LISANS.md")),
];

/// Reklamı başka bir uzantı engelliyorsa büyük liste kapalı gelir; ikisi aynı işi iki kez yapmasın.
fn shield_manifest(list: bool) -> String {
    let text = String::from_utf8_lossy(SHIELD_FILES[0].1);
    let on = r#""id": "kurallar", "enabled": true"#;
    debug_assert!(text.contains(on));
    text.replace(on, &on.replace("true", &list.to_string()))
}

/// Engellemenin kapatıldığı siteler: o sitede açılan sayfaların hiçbir isteğine karışılmaz.
fn free_rules(hosts: &[String]) -> Vec<u8> {
    let rule = serde_json::json!([{
        "id": 1,
        "priority": 50,
        "action": { "type": "allowAllRequests" },
        "condition": { "requestDomains": hosts, "resourceTypes": ["main_frame"] },
    }]);
    if hosts.is_empty() {
        return b"[]".into();
    }
    serde_json::to_vec(&rule).unwrap_or_else(|_| b"[]".into())
}

pub fn home(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_local_data_dir();
    Ok(root.map_err(|error| error.to_string())?.join("uzantilar"))
}

/// Uzantının dosyalarını yazar; aynıysa dokunmaz.
fn unpack(folder: &Path, files: &[(&str, &[u8])]) {
    for (name, body) in files {
        let target = folder.join(name);
        if fs::read(&target).is_ok_and(|now| now == *body) {
            continue;
        }
        let _ = target.parent().map(fs::create_dir_all);
        let _ = fs::write(target, body);
    }
}

/// Hazır uzantıları kurar ve güncel tutar. scam kaldırıldıysa geri gelmez.
pub fn prepare(app: &AppHandle) {
    let store = app.state::<Store>();
    let Ok(home) = home(app) else {
        return;
    };
    unpack(&home.join(SHIELD), &SHIELD_FILES[1..]);
    let manifest = shield_manifest(!store.settings().other_blocker);
    unpack(
        &home.join(SHIELD),
        &[(SHIELD_FILES[0].0, manifest.as_bytes())],
    );
    let free = free_rules(&store.settings().shield_free);
    unpack(&home.join(SHIELD), &[("izinli.json", &free)]);
    privacy::refresh(&store.settings());
    let (folder, first) = (home.join("scam"), !store.settings().starter_extensions);
    if !first && !folder.is_dir() {
        return;
    }
    unpack(&folder, &SCAM);
    if first {
        store.update(|settings| settings.starter_extensions = true);
    }
}

#[derive(Clone, Serialize)]
pub struct Extension {
    /// Klasör adı; işlemler bununla yapılır.
    id: String,
    name: String,
    version: String,
    about: String,
    on: bool,
    /// Düğmesine basınca açılan sayfası ve ayar sayfası; uzantının kendi içindeki yol.
    popup: Option<String>,
    options: Option<String>,
    /// Çubuktaki resmi (`data:` adresi).
    icon: Option<String>,
    #[serde(skip)]
    path: PathBuf,
}

/// "__MSG_ad__" gibi çevrilen adları uzantının kendi dilinden okur.
fn say(folder: &Path, manifest: &serde_json::Value, key: &str) -> String {
    let text = manifest[key].as_str().unwrap_or_default();
    let Some(name) = text
        .strip_prefix("__MSG_")
        .and_then(|rest| rest.strip_suffix("__"))
    else {
        return text.into();
    };
    let language = manifest["default_locale"].as_str().unwrap_or("en");
    let file = folder.join("_locales").join(language).join("messages.json");
    let words: serde_json::Value = fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let found = words.as_object().and_then(|words| {
        let entry = words.iter().find(|(id, _)| id.eq_ignore_ascii_case(name));
        entry?.1["message"].as_str()
    });
    found.unwrap_or(text).into()
}

/// Çubuktaki düğmesinin tarifi; eski düzendeki uzantılarda adı başkadır.
fn action(manifest: &serde_json::Value) -> &serde_json::Value {
    let old = &manifest["browser_action"];
    if old.is_object() {
        old
    } else {
        &manifest["action"]
    }
}

/// Uzantının kendi içindeki bir sayfa; başka bir adres olamaz.
fn inner(value: &serde_json::Value) -> Option<String> {
    let page = value.as_str()?.trim_start_matches(['/', '.']);
    (!page.is_empty() && !page.contains("..") && !page.contains(':')).then(|| page.into())
}

/// Çubuk için 32 noktaya en yakın simge.
fn picture(folder: &Path, manifest: &serde_json::Value) -> Option<String> {
    let sizes = [&action(manifest)["default_icon"], &manifest["icons"]]
        .into_iter()
        .find_map(|one| one.as_object().filter(|one| !one.is_empty()))?;
    let (_, file) = sizes
        .iter()
        .filter_map(|(size, file)| Some((size.parse::<u32>().ok()?, inner(file)?)))
        .min_by_key(|(size, _)| if *size < 32 { 1000 - size } else { *size })?;
    let kind = match file.rsplit('.').next()? {
        "png" => "png",
        "svg" => "svg+xml",
        _ => return None,
    };
    let bytes = fs::read(folder.join(file))
        .ok()
        .filter(|all| all.len() < 60_000)?;
    let text = base64url(&bytes).replace('-', "+").replace('_', "/");
    Some(format!("data:image/{kind};base64,{text}"))
}

fn read(folder: &Path, off: &[String]) -> Option<Extension> {
    let bytes = fs::read(folder.join("manifest.json")).ok()?;
    let manifest: serde_json::Value =
        serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes)).ok()?;
    let name = say(folder, &manifest, "name");
    Some(Extension {
        id: folder.file_name()?.to_string_lossy().into(),
        on: !off.contains(&name),
        version: manifest["version"].as_str().unwrap_or_default().into(),
        about: say(folder, &manifest, "description"),
        popup: inner(&action(&manifest)["default_popup"]),
        options: inner(&manifest["options_ui"]["page"])
            .or_else(|| inner(&manifest["options_page"])),
        icon: picture(folder, &manifest),
        path: folder.into(),
        name,
    })
}

fn all(app: &AppHandle) -> Vec<Extension> {
    let off = app.state::<Store>().settings().extensions_off;
    let mut list: Vec<Extension> = home(app)
        .ok()
        .and_then(|home| fs::read_dir(home).ok())
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| read(&entry.path(), &off))
        .collect();
    list.sort_by_key(|one| one.name.to_lowercase());
    list
}

/// Uzantının içeriği değişti mi? Boyutlar ve sürüm yeter; yalnızca izinli siteler okunur.
fn print(one: &Extension) -> String {
    let mut all = Vec::new();
    let mut folders = vec![one.path.clone()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            match entry.metadata() {
                // Tarayıcının kendi çıkardığı dizin; sayılırsa her uzantı ikinci açılışta yeniden kurulur.
                Ok(_) if entry.file_name() == "_metadata" => {}
                Ok(meta) if meta.is_dir() => folders.push(entry.path()),
                Ok(meta) => all.push(meta.len()),
                Err(_) => {}
            }
        }
    }
    all.sort_unstable();
    let free = fs::read_to_string(one.path.join("izinli.json")).unwrap_or_default();
    format!("{} {} {all:?} {free}", one.path.display(), one.version)
}

/// Açık olanları tarayıcı profiline kurar, kapatılanları ve kaldırılanları çıkarır. Profil ortaktır:
/// bir sayfadan yapılması bütün sekmelere yeter. Kurulu ve değişmemiş olana dokunulmaz.
/// Tarayıcı motorunun uzantılara verdiği adlar: uzantının adı -> kimliği.
static CODES: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

/// Uzantının kendi sayfasının adresi. Motor onu daha yerleştirmediyse boş.
pub fn address(app: &AppHandle, id: &str, options: bool) -> Option<String> {
    let one = all(app).into_iter().find(|one| one.id == id && one.on)?;
    let page = if options { one.options } else { one.popup }?;
    let codes = CODES.lock().unwrap_or_else(|broken| broken.into_inner());
    Some(format!(
        "chrome-extension://{}/{page}",
        codes.get(&one.name)?
    ))
}

/// Bu adres, yerleşmiş uzantılardan birinin sayfası mı?
pub fn owns(url: &tauri::Url) -> bool {
    let codes = CODES.lock().unwrap_or_else(|broken| broken.into_inner());
    url.scheme() == "chrome-extension"
        && url
            .host_str()
            .is_some_and(|host| codes.values().any(|one| one == host))
}

/// Klasör adından uzantının adı; ayarlar ada göre tutulur.
pub fn name_of(app: &AppHandle, id: &str) -> Option<String> {
    all(app)
        .into_iter()
        .find(|one| one.id == id)
        .map(|one| one.name)
}

/// Bütün kurulu uzantılar yeniden okunur; yeni gelen, açılan ya da kapanan yerleşir.
pub fn renew(app: &AppHandle) {
    if let Some(ui) = tabs::ui(app) {
        apply(app, &ui);
    }
}

pub fn apply(app: &AppHandle, webview: &Webview) {
    let store = app.state::<Store>();
    let settings = store.settings();
    let on: Vec<(String, String, bool)> = all(app)
        .into_iter()
        .filter(|one| one.on)
        .map(|one| {
            let known = settings.extensions_seen.contains(&print(&one));
            (one.name, one.path.to_string_lossy().into(), known)
        })
        .collect();
    let seen: Vec<String> = all(app).iter().filter(|one| one.on).map(print).collect();
    if seen != settings.extensions_seen {
        store.update(|settings| settings.extensions_seen = seen);
    }
    imp::apply(webview, on, settings.extensions_off);
}

/// Motor uzantıyı tanıyınca kimliğini bildirir.
#[cfg(windows)]
fn learn(name: &str, code: String) {
    let mut codes = CODES.lock().unwrap_or_else(|broken| broken.into_inner());
    codes.insert(name.into(), code);
}

#[cfg(windows)]
mod imp {
    use tauri::Webview;
    use webview2_com::{
        take_pwstr, BrowserExtensionRemoveCompletedHandler,
        Microsoft::Web::WebView2::Win32::{ICoreWebView2Profile7, ICoreWebView2_13},
        ProfileAddBrowserExtensionCompletedHandler, ProfileGetBrowserExtensionsCompletedHandler,
    };
    use windows_core::{Interface, BOOL, HSTRING, PWSTR};

    pub fn apply(webview: &Webview, on: Vec<(String, String, bool)>, off: Vec<String>) {
        let _ = webview.with_webview(move |webview| unsafe {
            let profile = webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_13>())
                .and_then(|core| core.Profile())
                .and_then(|profile| profile.cast::<ICoreWebView2Profile7>());
            // Çok eski WebView2 sürümlerinde uzantı yoktur; sekme yine de açılır.
            let Ok(profile) = profile else {
                return;
            };
            let adder = profile.clone();
            let done =
                ProfileGetBrowserExtensionsCompletedHandler::create(Box::new(move |_, list| {
                    let mut installed = Vec::new();
                    if let Some(list) = list {
                        let mut count = 0;
                        list.Count(&mut count)?;
                        for i in 0..count {
                            let one = list.GetValueAtIndex(i)?;
                            let mut name = PWSTR::null();
                            one.Name(&mut name)?;
                            let name = take_pwstr(name);
                            let mut code = PWSTR::null();
                            one.Id(&mut code)?;
                            super::learn(&name, take_pwstr(code));
                            // Motor eski düzendeki uzantıyı kurulu bırakıp kapatmış olabilir.
                            let mut on = BOOL::default();
                            let known = one.IsEnabled(&mut on).is_ok();
                            if known && !on.as_bool() && !off.contains(&name) {
                                crate::shop::refused(&name);
                            }
                            if !off.contains(&name) {
                                installed.push(name);
                            } else {
                                let gone = BrowserExtensionRemoveCompletedHandler::create(
                                    Box::new(|_| Ok(())),
                                );
                                let _ = one.Remove(&gone);
                            }
                        }
                    }
                    for (name, path, known) in on {
                        if known && installed.contains(&name) {
                            continue;
                        }
                        let added = ProfileAddBrowserExtensionCompletedHandler::create(Box::new(
                            move |result, one| {
                                if let (Ok(()), Some(one)) = (&result, one) {
                                    let mut code = PWSTR::null();
                                    one.Id(&mut code)?;
                                    super::learn(&name, take_pwstr(code));
                                } else {
                                    crate::diary::note(&format!(
                                        "uzantı yerleşmedi: {name} {result:?}"
                                    ));
                                    crate::shop::refused(&name);
                                }
                                Ok(())
                            },
                        ));
                        let _ = adder.AddBrowserExtension(&HSTRING::from(path.as_str()), &added);
                    }
                    Ok(())
                }));
            let _ = profile.GetBrowserExtensions(&done);
        });
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn apply(_: &tauri::Webview, _: Vec<(String, String, bool)>, _: Vec<String>) {}
}

#[tauri::command(async)]
pub fn extensions_list(app: AppHandle) -> Vec<Extension> {
    all(&app)
}

/// Uzantıyı açar, kapatır ya da (`on` boşsa) kaldırır. Açık sayfalar yenilenince geçerli olur.
#[tauri::command(async)]
pub fn extension_set(
    app: AppHandle,
    store: State<'_, Store>,
    id: String,
    on: Option<bool>,
) -> Result<(), String> {
    let one = all(&app).into_iter().find(|one| one.id == id);
    let one = one.ok_or("Uzantı bulunamadı")?;
    store.update(|settings| {
        settings.extensions_off.retain(|name| *name != one.name);
        if on != Some(true) {
            settings.extensions_off.push(one.name.clone());
        }
    });
    privacy::refresh(&store.settings());
    if let Some(ui) = tabs::ui(&app) {
        apply(&app, &ui);
    }
    if on.is_none() && id != SHIELD {
        fs::remove_dir_all(one.path).map_err(|error| format!("Kaldırılamadı: {error}"))?;
        shop::forget(&app, &id);
    }
    Ok(())
}

/// Paketlenmemiş bir uzantı klasörü seçtirir ve kendi klasörüne kopyalar.
#[tauri::command(async)]
pub fn extension_add(app: AppHandle, store: State<'_, Store>) -> Result<Option<Extension>, String> {
    let Some(from) = app
        .dialog()
        .file()
        .set_title("Uzantının klasörünü seç (içinde manifest.json olan)")
        .blocking_pick_folder()
        .and_then(|folder| folder.into_path().ok())
    else {
        return Ok(None);
    };
    let found = read(&from, &[]).ok_or("Bu klasörde manifest.json yok ya da okunamıyor")?;
    let to = home(&app)?.join(crate::library::clean_name(&found.id));
    if from != to {
        let mut left = 60 << 20;
        copy(&from, &to, &mut left, 0).inspect_err(|_| {
            let _ = fs::remove_dir_all(&to);
        })?;
    }
    store.update(|settings| settings.extensions_off.retain(|name| *name != found.name));
    if let Some(ui) = tabs::ui(&app) {
        apply(&app, &ui);
    }
    Ok(read(&to, &[]))
}

fn copy(from: &Path, to: &Path, left: &mut u64, depth: u32) -> Result<(), String> {
    let said = |error: std::io::Error| format!("Uzantı kopyalanamadı: {error}");
    if depth > 12 {
        return Err("Bu klasör bir uzantı için fazla derin".into());
    }
    fs::create_dir_all(to).map_err(said)?;
    for entry in fs::read_dir(from).map_err(said)?.flatten() {
        let name = entry.file_name();
        if name == ".git" || name == "node_modules" {
            continue;
        }
        let meta = entry.metadata().map_err(said)?;
        if meta.is_dir() {
            copy(&entry.path(), &to.join(&name), left, depth + 1)?;
        } else if meta.is_file() {
            *left = left
                .checked_sub(meta.len())
                .ok_or("Bu klasör bir uzantı için fazla büyük")?;
            fs::copy(entry.path(), to.join(&name)).map_err(said)?;
        }
    }
    Ok(())
}
