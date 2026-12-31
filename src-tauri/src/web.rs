//! Tarayıcının sekme dışındaki işleri: arama önerileri, başka tarayıcıdan favori alma,
//! varsayılan tarayıcı olma ve dışarıdan gelen bağlantılar.

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};

use bounce_core::{
    digest::base64url,
    gate::{self, Ask, Kind},
};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    browsers,
    net::{encode, site, Call},
    store::Store,
};

/// Arama motorunun, yazılanın devamı için önerileri.
#[tauri::command(async)]
pub fn suggest(engine: String, text: String) -> Result<Vec<String>, String> {
    let (host, path) = match engine.as_str() {
        "duckduckgo" => ("duckduckgo.com", "/ac/?type=list&q="),
        "bing" => ("api.bing.com", "/osjson.aspx?query="),
        "brave" => ("search.brave.com", "/api/suggest?q="),
        "yandex" => ("suggest.yandex.com.tr", "/suggest-ff.cgi?part="),
        _ => (
            "www.google.com",
            "/complete/search?client=firefox&ie=utf-8&oe=utf-8&hl=tr&q=",
        ),
    };
    let text: String = text.chars().take(120).collect();
    let url = format!("{}{path}{}", site(host), encode(&text));
    let answer = Call::new("GET", &url).quick(4).send()?.json()?;
    // Hepsi aynı biçimde cevap verir: ["yazılan", ["öneri", "öneri"]]
    let lines = answer[1].as_array().into_iter().flatten();
    Ok(lines
        .filter_map(Value::as_str)
        .filter(|line| *line != text)
        .map(|line| line.chars().take(120).collect())
        .take(6)
        .collect())
}

/// Resim dosyasının başındaki imza. Sitenin hata sayfası simge sanılmasın.
fn drawn(bytes: &[u8]) -> bool {
    let heads: [&[u8]; 5] = [b"\x89PNG", b"\0\0\x01\0", b"GIF8", b"\xff\xd8\xff", b"RIFF"];
    heads.iter().any(|head| bytes.starts_with(head))
}

/// Daha hiç açılmamış favorinin simgesi, sitenin kendisinden.
#[tauri::command(async)]
pub fn site_icon(host: String) -> Option<String> {
    let plain = |letter: char| letter.is_ascii_alphanumeric() || ".-".contains(letter);
    if host.len() > 253 || !host.contains('.') || !host.chars().all(plain) {
        return None;
    }
    let url = format!("{}/favicon.ico", site(&host));
    let answer = Call::new("GET", &url).follow().quick(8).send().ok()?;
    let fine = answer.ok() && answer.body.len() < 400_000 && drawn(&answer.body);
    fine.then(|| base64url(&answer.body))
}

#[derive(Serialize)]
pub struct Bookmark {
    title: String,
    url: String,
}

/// Chrome türü tarayıcıların favori dosyası: iç içe klasörler.
fn gather(node: &Value, seen: &mut HashSet<String>, out: &mut Vec<Bookmark>) {
    if let Some(url) = node["url"].as_str() {
        let fine = url.starts_with("https://") || url.starts_with("http://");
        if fine && out.len() < 2000 && seen.insert(url.to_string()) {
            let title = node["name"].as_str().unwrap_or_default();
            out.push(Bookmark {
                title: title.chars().take(80).collect(),
                url: url.into(),
            });
        }
    }
    for child in node["children"].as_array().into_iter().flatten() {
        gather(child, seen, out);
    }
}

fn profiles(folder: &Path) -> Vec<PathBuf> {
    let inner = fs::read_dir(folder).into_iter().flatten().flatten();
    let mut all: Vec<PathBuf> = inner
        .map(|entry| entry.path().join("Bookmarks"))
        .chain([folder.join("Bookmarks")])
        .filter(|file| file.is_file())
        .collect();
    all.sort();
    all
}

/// Bu bilgisayardaki öteki tarayıcıların favorileri. Dosyalar yalnızca okunur.
#[tauri::command(async)]
pub fn favourites_import(app: AppHandle) -> Vec<Bookmark> {
    const LOCAL: [&str; 5] = [
        "Google/Chrome/User Data",
        "Microsoft/Edge/User Data",
        "BraveSoftware/Brave-Browser/User Data",
        "Vivaldi/User Data",
        "Yandex/YandexBrowser/User Data",
    ];
    const ROAMING: [&str; 2] = [
        "Opera Software/Opera Stable",
        "Opera Software/Opera GX Stable",
    ];
    let (local, roaming) = (app.path().local_data_dir(), app.path().data_dir());
    let folders = LOCAL
        .iter()
        .filter_map(|one| Some(local.as_ref().ok()?.join(one)))
        .chain(
            ROAMING
                .iter()
                .filter_map(|one| Some(roaming.as_ref().ok()?.join(one))),
        );
    let (mut seen, mut out) = (HashSet::new(), Vec::new());
    for file in folders.flat_map(|folder| profiles(&folder)) {
        let all: Option<Value> = crate::store::read(&file);
        for root in ["bookmark_bar", "other", "synced"] {
            if let Some(all) = &all {
                gather(&all["roots"][root], &mut seen, &mut out);
            }
        }
    }
    out
}

/// Dışarıdan gelen istekler (bkz. `bounce_core::gate`). Arayüz hazır değilse burada bekler.
#[derive(Default)]
pub struct Links {
    waiting: Mutex<Vec<String>>,
    things: Mutex<Vec<Thing>>,
    ready: Mutex<bool>,
}

/// Tarayıcının "Stüdyoya gönder" düğmesinden gelen. Ne yapılacağını kullanıcı seçer.
#[derive(Clone, Serialize)]
pub struct Thing {
    kind: &'static str,
    /// Dosyanın yolu ya da bağlantının kendisi.
    place: String,
    size: u64,
}

/// Arayüz çalışmaya başladı mı?
pub fn is_ready(app: &AppHandle) -> bool {
    *app.state::<Links>().ready.lock().unwrap()
}

/// Dosya, gerçekten duruyorsa kabul edilir.
fn accept((kind, place): (Kind, String)) -> Option<Thing> {
    let (kind, file) = match kind {
        Kind::Song => ("song", true),
        Kind::Picture => ("picture", true),
        Kind::Link => ("link", false),
    };
    let size = match fs::metadata(&place) {
        Ok(meta) if file && meta.is_file() => meta.len(),
        _ if file => return None,
        _ => 0,
    };
    Some(Thing { kind, place, size })
}

/// Komut satırından gelenleri yerine ulaştırır. Hepsi kendi tarayıcımızda açıldıysa `true`:
/// Bounce'un penceresinin öne gelmesi gerekmez.
pub fn arrive(app: &AppHandle, args: &[String]) -> bool {
    let state = app.state::<Links>();
    let ready = *state.ready.lock().unwrap();
    match gate::read(args) {
        Ask::Open => false,
        Ask::Links(links) => {
            let (gone, here): (Vec<_>, Vec<_>) = links
                .into_iter()
                .partition(|url| browsers::send(app, url, false));
            for url in &here {
                if ready {
                    let _ = app.emit_to("ui", "open-link", url);
                } else {
                    state.waiting.lock().unwrap().push(url.clone());
                }
            }
            here.is_empty() && !gone.is_empty()
        }
        Ask::Take(things) => {
            let things: Vec<Thing> = things.into_iter().filter_map(accept).collect();
            if ready {
                let _ = app.emit_to("ui", "things", things);
            } else {
                state.things.lock().unwrap().extend(things);
            }
            false
        }
    }
}

/// Arayüz açılınca bir kez sorar.
#[tauri::command]
pub fn links_waiting(links: State<'_, Links>) -> Vec<String> {
    *links.ready.lock().unwrap() = true;
    std::mem::take(&mut *links.waiting.lock().unwrap())
}

/// Arayüz açılmadan gönderilenler; o da bir kez sorulur.
#[tauri::command]
pub fn things_waiting(links: State<'_, Links>) -> Vec<Thing> {
    std::mem::take(&mut *links.things.lock().unwrap())
}

/// Bounce'u Windows'a tarayıcı olarak tanıtır ve son onayın verildiği ayarı açar.
/// Kayıtlar yalnızca bu kullanıcınındır; Windows seçimi programa bırakmaz.
#[tauri::command(async)]
pub fn browser_default(store: State<'_, Store>) -> Result<(), String> {
    #[cfg(windows)]
    register()?;
    store.update(|settings| settings.browser_known = true);
    tauri_plugin_opener::open_url(
        "ms-settings:defaultapps?registeredAppUser=Bounce",
        None::<&str>,
    )
    .map_err(|error| error.to_string())
}

/// Tanıtılmışsa kaydı tazeler; güncelleme ya da taşıma sonrası adres değişmiş olabilir.
pub fn keep_known(app: &AppHandle) {
    if app.state::<Store>().settings().browser_known {
        #[cfg(windows)]
        std::thread::spawn(register);
    }
}

#[cfg(windows)]
fn register() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    let exe = exe.to_string_lossy();
    let (icon, open) = (format!("{exe},0"), format!("\"{exe}\" \"%1\""));
    let start = format!("\"{exe}\"");
    let me = r"Software\Clients\StartMenuInternet\Bounce";
    let (can, kind) = (format!(r"{me}\Capabilities"), r"Software\Classes\BounceURL");
    let (about, links) = (
        "Müzik yapanlar için sade tarayıcı",
        format!(r"{can}\URLAssociations"),
    );
    let lines: [(&str, &str, &str); 14] = [
        (me, "", "Bounce"),
        (&format!(r"{me}\DefaultIcon"), "", &icon),
        (&format!(r"{me}\shell\open\command"), "", &start),
        (&can, "ApplicationName", "Bounce"),
        (&can, "ApplicationDescription", about),
        (&can, "ApplicationIcon", &icon),
        (&format!(r"{can}\StartMenu"), "StartMenuInternet", "Bounce"),
        (&links, "http", "BounceURL"),
        (&links, "https", "BounceURL"),
        (kind, "", "Bounce bağlantısı"),
        (kind, "URL Protocol", ""),
        (&format!(r"{kind}\DefaultIcon"), "", &icon),
        (&format!(r"{kind}\shell\open\command"), "", &open),
        (r"Software\RegisteredApplications", "Bounce", &can),
    ];
    crate::registry::write(&lines)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_error_page_is_no_icon() {
        assert!(drawn(b"\x89PNG\r\n"));
        assert!(drawn(b"\0\0\x01\0\x02\0"));
        assert!(!drawn(b"<!doctype html>"));
        assert!(!drawn(b""));
    }
}
