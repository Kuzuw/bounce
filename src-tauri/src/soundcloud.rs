//! SoundCloud'un resmî arayüzü. Anahtar kullanıcının kendisinindir (Artist Pro ister);
//! arayüz yalnızca buradan geçerek istek yapabilir, anahtarı hiç görmez. Şarkılar
//! çalınırken akar, diske kaydedilmez.

use std::{
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State};

use crate::{
    accounts::{self, Accounts, Door},
    net::{belongs, encode, site, Answer, Call, Desk},
};

const KEY: &str = "soundcloud";
/// SoundCloud uygulama kaydında dönüş adresi olarak yazılacak kapı.
const PORT: u16 = 8765;

fn door() -> Door {
    let host = site("secure.soundcloud.com");
    Door {
        authorize: format!("{host}/authorize"),
        token: format!("{host}/oauth/token"),
        port: PORT,
        extra: &[],
    }
}

fn api() -> String {
    site("api.soundcloud.com")
}

#[derive(Serialize)]
pub struct Me {
    connected: bool,
    name: String,
    picture: String,
    page: String,
    back: String,
}

#[tauri::command(async)]
pub fn sc_me(app: AppHandle, accounts: State<'_, Accounts>) -> Me {
    let login = accounts.get(&app, KEY);
    let connected = login.is_some();
    let login = login.unwrap_or_default();
    Me {
        connected,
        name: login.name,
        picture: login.picture,
        page: login.page,
        back: format!("http://127.0.0.1:{PORT}/callback"),
    }
}

/// Giriş tarayıcıda yapılır; bitene kadar bekler.
#[tauri::command(async)]
pub fn sc_connect(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    client: String,
    secret: String,
) -> Result<Me, String> {
    let mut login = accounts::login(&door(), &client, &secret)?;
    let me = Call::new("GET", &format!("{}/me", api()))
        .header("Authorization", &format!("OAuth {}", login.access))
        .send()?
        .json()?;
    let text = |name: &str| me[name].as_str().unwrap_or_default().to_string();
    login.name = text("username");
    login.picture = text("avatar_url");
    login.page = text("permalink_url");
    accounts.put(&app, KEY, login)?;
    if let Some(window) = app.get_window("main") {
        let _ = window.set_focus();
    }
    Ok(sc_me(app.clone(), accounts))
}

#[tauri::command(async)]
pub fn sc_disconnect(app: AppHandle, accounts: State<'_, Accounts>) -> Result<(), String> {
    // Anahtar SoundCloud'da da geçersiz olsun; ulaşılamazsa yerel kayıt yine silinir.
    let _ = ask(&app, &accounts, |access| {
        signed("POST", &format!("{}/disconnect", api()), access)
    });
    accounts.remove(&app, KEY)
}

fn signed(method: &str, url: &str, access: &str) -> Call {
    Call::new(method, url)
        .header("Authorization", &format!("OAuth {access}"))
        .header("Accept", "application/json; charset=utf-8")
}

/// İsteği yapar; anahtarın süresi dolmuşsa yenileyip bir kez daha dener.
fn ask(
    app: &AppHandle,
    accounts: &Accounts,
    call: impl Fn(&str) -> Call,
) -> Result<Answer, String> {
    let access = accounts.access(app, KEY, &door(), false)?;
    let answer = call(&access).send()?;
    if answer.code != 401 {
        return Ok(answer);
    }
    let access = accounts.access(app, KEY, &door(), true)?;
    call(&access).send()
}

fn fault(answer: &Answer) -> String {
    let said = answer.json().unwrap_or_default();
    let detail = said["errors"][0]["error_message"]
        .as_str()
        .or(said["message"].as_str())
        .unwrap_or_default();
    match answer.code {
        401 => "SoundCloud girişi kabul etmedi. Hesabı kaldırıp yeniden bağla.".into(),
        403 => "SoundCloud buna izin vermedi. Uygulama kaydının ve Artist Pro’nun açık olduğundan emin ol.".into(),
        404 => "SoundCloud’da bulunamadı, silinmiş ya da gizlenmiş olabilir".into(),
        429 => "SoundCloud’un günlük sınırı doldu. Bir süre sonra tekrar dene.".into(),
        code => format!("SoundCloud cevap vermedi ({code}) {detail}").trim_end().into(),
    }
}

/// Yalnızca SoundCloud arayüzünün yolları: `/me/tracks`, `/tracks/soundcloud:tracks:1`.
fn sound_path(path: &str) -> bool {
    path.starts_with('/')
        && path
            .chars()
            .all(|one| one.is_ascii_alphanumeric() || "/:_-".contains(one))
}

/// `next` verilirse listenin SoundCloud'un gösterdiği devamı okunur.
#[tauri::command(async)]
pub fn sc_call(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    method: String,
    path: String,
    query: Vec<(String, String)>,
    body: Option<Value>,
    next: Option<String>,
) -> Result<Value, String> {
    if !["GET", "POST", "PUT", "DELETE"].contains(&method.as_str()) || !sound_path(&path) {
        return Err("Geçersiz istek".into());
    }
    let url = match next {
        Some(next) if belongs(&next, &["api.soundcloud.com"]) && method == "GET" => next,
        Some(_) => return Err("Geçersiz adres".into()),
        None => {
            let pairs: Vec<String> = query
                .iter()
                .map(|(name, value)| format!("{}={}", encode(name), encode(value)))
                .collect();
            let mark = if pairs.is_empty() { "" } else { "?" };
            format!("{}{path}{mark}{}", api(), pairs.join("&"))
        }
    };
    let answer = ask(&app, &accounts, |access| {
        let call = signed(&method, &url, access);
        match &body {
            Some(body) => call.json(body),
            None => call,
        }
    })?;
    if !answer.ok() {
        return Err(fault(&answer));
    }
    Ok(answer.json().unwrap_or(Value::Null))
}

#[derive(Serialize)]
pub struct Sound {
    /// "hls" ya da "mp3".
    kind: &'static str,
    /// Çalma listesindeki kısa adresler buna göre açılır.
    url: String,
    list: String,
    /// Yalnızca kısa önizlemesi dinlenebiliyor.
    preview: bool,
}

#[tauri::command(async)]
pub fn sc_sound(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    urn: String,
) -> Result<Sound, String> {
    if !sound_path(&format!("/{urn}")) || urn.contains('/') {
        return Err("Geçersiz şarkı".into());
    }
    let url = format!("{}/tracks/{urn}/streams", api());
    let answer = ask(&app, &accounts, |access| signed("GET", &url, access))?;
    if !answer.ok() {
        return Err(fault(&answer));
    }
    let streams = answer.json()?;
    let pick = |name: &str| streams[name].as_str().map(str::to_string);
    let full = pick("hls_aac_160_url").or_else(|| pick("hls_aac_96_url"));
    let preview = full.is_none();
    let first = full
        .or_else(|| pick("preview_mp3_128_url"))
        .ok_or("Bu şarkı SoundCloud dışında çalınamıyor")?;
    if !belongs(&first, MEDIA) {
        return Err("SoundCloud beklenmeyen bir ses adresi verdi".into());
    }
    // Ses adresi imzalı başka bir adrese yönlendirir; giriş anahtarı oraya gönderilmez.
    let answer = ask(&app, &accounts, |access| {
        Call::new("GET", &first).header("Authorization", &format!("OAuth {access}"))
    })?;
    let url = match answer.code {
        300..=399 => answer.location.clone(),
        200..=299 => first,
        _ => return Err(fault(&answer)),
    };
    if !belongs(&url, MEDIA) {
        return Err("SoundCloud beklenmeyen bir ses adresi verdi".into());
    }
    if preview {
        return Ok(Sound {
            kind: "mp3",
            url,
            list: String::new(),
            preview,
        });
    }
    let list = match answer.code {
        200..=299 => answer.body,
        _ => Call::new("GET", &url).send()?.body,
    };
    let list = String::from_utf8_lossy(&list).into_owned();
    if !list.starts_with("#EXTM3U") {
        return Err("Şarkının akışı okunamadı".into());
    }
    Ok(Sound {
        kind: "hls",
        url,
        list,
        preview,
    })
}

const MEDIA: &[&str] = &[".sndcdn.com", ".soundcloud.cloud", ".soundcloud.com"];

/// Akışın bir parçası ya da dalga formu resmi. Belleğe gelir, diske yazılmaz.
#[tauri::command(async)]
pub fn sc_bytes(url: String, range: Option<String>) -> Result<Response, String> {
    if !belongs(&url, MEDIA) {
        return Err("Bu adres SoundCloud’un değil".into());
    }
    let mut call = Call::new("GET", &url).follow();
    if let Some(range) = range {
        let plain = |one: char| one.is_ascii_digit() || one == '-';
        if !range.chars().all(plain) {
            return Err("Geçersiz aralık".into());
        }
        call = call.header("Range", &format!("bytes={range}"));
    }
    let answer = call.send()?;
    match answer.ok() {
        true => Ok(Response::new(answer.body)),
        false => Err(fault(&answer)),
    }
}

static STOP: AtomicBool = AtomicBool::new(false);

/// Süren yüklemeyi durdurur.
#[tauri::command]
pub fn sc_upload_stop() {
    STOP.store(true, Ordering::Relaxed);
}

/// Şarkıyı kullanıcının kendi hesabına yükler. `cover`: JPEG, base64.
#[tauri::command(async)]
pub fn sc_upload(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    path: PathBuf,
    fields: Vec<(String, String)>,
    cover: Option<String>,
) -> Result<Value, String> {
    const ALLOWED: [&str; 14] = [
        "title",
        "artist",
        "description",
        "genre",
        "tag_list",
        "sharing",
        "downloadable",
        "commentable",
        "license",
        "purchase_url",
        "label_name",
        "release_date",
        "isrc",
        "reveal_stats",
    ];
    if !crate::audio::is_audio(&path) {
        return Err("Bu bir ses dosyası değil".into());
    }
    STOP.store(false, Ordering::Relaxed);
    let desk = Desk::open(&app)?;
    let kind = path.extension().unwrap_or_default().to_string_lossy();
    let sound = format!("ses.{}", kind.to_lowercase());
    desk.bring(&path, &sound)?;
    let picture = cover.as_deref().and_then(bounce_core::digest::base64);
    if let Some(picture) = &picture {
        std::fs::write(desk.path().join("kapak.jpg"), picture).map_err(|e| e.to_string())?;
    }
    let access = accounts.access(&app, KEY, &door(), false)?;
    let mut call = signed("POST", &format!("{}/tracks", api()), &access)
        .header("Expect", "")
        .patient()
        .within(desk.path());
    for (name, value) in fields {
        if ALLOWED.contains(&name.as_str()) && !value.trim().is_empty() {
            call = call.text(&format!("track[{name}]"), value.trim());
        }
    }
    call = call.file("track[asset_data]", &sound, "application/octet-stream");
    if picture.is_some() {
        call = call.file("track[artwork_data]", "kapak.jpg", "image/jpeg");
    }
    let answer = call.watch(&STOP, |percent| {
        let _ = app.emit_to("ui", "send-progress", json!([KEY, percent]));
    })?;
    if !answer.ok() {
        return Err(match answer.code {
            422 => {
                "SoundCloud dosyayı ya da bilgileri kabul etmedi. Yükleme hakkın dolmuş olabilir."
                    .into()
            }
            _ => fault(&answer),
        });
    }
    answer.json()
}
