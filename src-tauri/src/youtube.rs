//! YouTube'a doğrudan yükleme. Anahtar kullanıcının kendi Google projesinindir.
//! YouTube, denetimden geçmemiş projeyle yüklenen videoyu gizliye kilitler; bunu
//! arayüz yüklemeden önce söyler, burada da sonuçtan anlaşılır.

use std::{
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    accounts::{self, Accounts, Door},
    net::{belongs, site, Answer, Call, Desk, STOPPED},
};

const START: &str = "youtube:";

fn door() -> Door {
    Door {
        authorize: format!("{}/o/oauth2/v2/auth", site("accounts.google.com")),
        token: format!("{}/token", site("oauth2.googleapis.com")),
        port: 0,
        extra: &[
            ("scope", "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"),
            ("access_type", "offline"),
            // Kanal her seferinde sorulsun; yenileme anahtarı da ancak böyle gelir.
            ("prompt", "consent select_account"),
        ],
    }
}

fn api() -> String {
    site("www.googleapis.com")
}

#[derive(Serialize)]
pub struct Channel {
    id: String,
    name: String,
    picture: String,
}

#[tauri::command(async)]
pub fn yt_channels(app: AppHandle, accounts: State<'_, Accounts>) -> Vec<Channel> {
    accounts
        .list(&app, START)
        .into_iter()
        .map(|(key, login)| Channel {
            id: key[START.len()..].into(),
            name: login.name,
            picture: login.picture,
        })
        .collect()
}

/// Kanal bağlar. Anahtar boş gelirse önceki kanalın anahtarı kullanılır.
#[tauri::command(async)]
pub fn yt_connect(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    client: String,
    secret: String,
) -> Result<Vec<Channel>, String> {
    let (mut client, mut secret) = (client, secret);
    if client.trim().is_empty() {
        let (_, known) = accounts
            .list(&app, START)
            .pop()
            .ok_or("Önce Google anahtarını yapıştır")?;
        (client, secret) = (known.client, known.secret);
    }
    let mut login = accounts::login(&door(), &client, &secret)?;
    let answer = Call::new(
        "GET",
        &format!("{}/youtube/v3/channels?part=snippet&mine=true", api()),
    )
    .header("Authorization", &format!("Bearer {}", login.access))
    .send()?;
    if !answer.ok() {
        return Err(fault(&answer));
    }
    let found = answer.json()?;
    let channel = &found["items"][0];
    let id = channel["id"]
        .as_str()
        .ok_or("Bu Google hesabında YouTube kanalı yok")?;
    login.name = channel["snippet"]["title"]
        .as_str()
        .unwrap_or("Kanal")
        .into();
    login.picture = channel["snippet"]["thumbnails"]["default"]["url"]
        .as_str()
        .unwrap_or_default()
        .into();
    accounts.put(&app, &format!("{START}{id}"), login)?;
    if let Some(window) = app.get_window("main") {
        let _ = window.set_focus();
    }
    Ok(yt_channels(app.clone(), accounts))
}

#[tauri::command(async)]
pub fn yt_remove(app: AppHandle, accounts: State<'_, Accounts>, id: String) -> Result<(), String> {
    accounts.remove(&app, &format!("{START}{id}"))
}

fn fault(answer: &Answer) -> String {
    let said = answer.json().unwrap_or_default();
    let reason = said["error"]["errors"][0]["reason"]
        .as_str()
        .unwrap_or_default();
    match (answer.code, reason) {
        (_, "quotaExceeded") => "Google’ın günlük sınırı doldu, yarın yeniden dene".into(),
        (_, "uploadLimitExceeded") => "Kanalın günlük video sınırı doldu, yarın yeniden dene".into(),
        (_, "accessNotConfigured") => "Google projesinde “YouTube Data API v3” açık değil. Açıp birkaç dakika bekle.".into(),
        (_, "youtubeSignupRequired") => "Bu Google hesabında YouTube kanalı yok".into(),
        (_, "invalidPublishAt") => "Yayın zamanı geçmiş ya da geçersiz".into(),
        (_, "invalidTitle" | "invalidDescription" | "invalidTags") => "YouTube başlığı, açıklamayı ya da etiketleri kabul etmedi. Uzunluklarına ve < > işaretlerine bak.".into(),
        (401, _) => "Google girişi kabul etmedi. Kanalı kaldırıp yeniden bağla.".into(),
        (code, _) => format!(
            "YouTube kabul etmedi ({code}) {}",
            said["error"]["message"].as_str().unwrap_or_default()
        ),
    }
}

#[derive(Deserialize)]
pub struct Video {
    title: String,
    description: String,
    tags: Vec<String>,
    /// "public", "unlisted" ya da "private".
    privacy: String,
    /// Verilirse video o ana kadar gizli kalır (RFC 3339).
    publish_at: Option<String>,
}

#[derive(Serialize)]
pub struct Sent {
    id: String,
    url: String,
    /// YouTube'un sonunda verdiği görünürlük.
    privacy: String,
    /// Kapak resmi konamadıysa nedeni.
    cover_problem: Option<String>,
}

static STOP: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn yt_stop() {
    STOP.store(true, Ordering::Relaxed);
}

/// Videoyu yükler; bağlantı koparsa kaldığı yerden sürer. `cover`: JPEG, base64.
#[tauri::command(async)]
pub fn yt_upload(
    app: AppHandle,
    accounts: State<'_, Accounts>,
    channel: String,
    path: PathBuf,
    video: Video,
    cover: Option<String>,
) -> Result<Sent, String> {
    STOP.store(false, Ordering::Relaxed);
    let key = format!("{START}{channel}");
    let size = path
        .metadata()
        .map_err(|_| "Video dosyası bulunamadı".to_string())?
        .len();
    let desk = Desk::open(&app)?;
    desk.bring(&path, "video.mp4")?;
    let tell = |percent: u32| {
        let _ = app.emit_to("ui", "send-progress", json!(["youtube", percent]));
    };

    // Zamanlanan video YouTube'da "gizli + yayın zamanı" olarak durur.
    let mut status = json!({ "privacyStatus": video.privacy, "selfDeclaredMadeForKids": false });
    if let Some(at) = &video.publish_at {
        status["privacyStatus"] = "private".into();
        status["publishAt"] = at.as_str().into();
    }
    let about = json!({
        // 10: Müzik.
        "snippet": { "title": video.title, "description": video.description, "tags": video.tags, "categoryId": "10" },
        "status": status,
    });
    let access = accounts.access(&app, &key, &door(), false)?;
    let bearer = format!("Bearer {access}");
    let opened = Call::new(
        "POST",
        &format!(
            "{}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
            api()
        ),
    )
    .header("Authorization", &bearer)
    .header("X-Upload-Content-Length", &size.to_string())
    .header("X-Upload-Content-Type", "video/mp4")
    .json(&about)
    .send()?;
    if !opened.ok() {
        return Err(fault(&opened));
    }
    let place = opened.location;
    if !belongs(&place, &[".googleapis.com"]) {
        return Err("YouTube yükleme adresi vermedi".into());
    }

    let (mut from, mut tries) = (0u64, 0u32);
    let made: Value = loop {
        let part = move |percent: u32| {
            ((from as f64 + (size - from) as f64 * f64::from(percent) / 100.0) / size as f64
                * 100.0) as u32
        };
        let sent = Call::new("PUT", &place)
            .header("Authorization", &bearer)
            .header("Content-Type", "video/mp4")
            .header("Expect", "")
            .patient()
            .within(desk.path())
            .upload("video.mp4", from)
            .watch(&STOP, |percent| tell(part(percent)));
        match sent {
            Ok(answer) if answer.ok() => break answer.json()?,
            Err(error) if error == STOPPED => return Err(error),
            Ok(answer) if (400..500).contains(&answer.code) && answer.code != 408 => {
                return Err(fault(&answer))
            }
            other => {
                tries += 1;
                if tries > 8 {
                    return Err(match other {
                        Ok(answer) => fault(&answer),
                        Err(error) => error,
                    });
                }
            }
        }
        std::thread::sleep(Duration::from_secs(u64::from(tries.min(5)) * 2));
        // Nerede kaldık? 308 cevabının Range başlığı söyler; curl onu gövdeye katmaz,
        // bu yüzden başlıklar da istenir.
        let asked = Call::new("PUT", &place)
            .header("Authorization", &bearer)
            .header("Content-Range", &format!("bytes */{size}"))
            .header("Content-Length", "0")
            .heads()
            .send();
        let Ok(asked) = asked else { continue };
        if asked.ok() {
            let body = asked.body.split(|&byte| byte == b'{').skip(1);
            let body = body.collect::<Vec<_>>().join(&b'{');
            break serde_json::from_slice(&[b"{", &body[..]].concat())
                .map_err(|_| "Video yüklendi ama YouTube’un cevabı okunamadı".to_string())?;
        }
        let text = String::from_utf8_lossy(&asked.body).to_lowercase();
        let end = text.split("range: bytes=0-").nth(1);
        let digits = end.map(|end| end.split(|c: char| !c.is_ascii_digit()).next());
        from = digits
            .flatten()
            .and_then(|digits| digits.parse::<u64>().ok())
            .map_or(0, |last| (last + 1).min(size));
    };

    let id = made["id"].as_str().unwrap_or_default().to_string();
    if id.is_empty() {
        return Err("YouTube videonun numarasını vermedi, Studio’dan kontrol et".into());
    }
    let mut cover_problem = None;
    if let Some(picture) = cover.as_deref().and_then(bounce_core::digest::base64) {
        std::fs::write(desk.path().join("kapak.jpg"), picture).map_err(|e| e.to_string())?;
        let answer = Call::new(
            "POST",
            &format!("{}/upload/youtube/v3/thumbnails/set?videoId={id}", api()),
        )
        .header("Authorization", &bearer)
        .header("Content-Type", "image/jpeg")
        .within(desk.path())
        .upload("kapak.jpg", 0)
        .send();
        cover_problem = match answer {
            Ok(answer) if answer.ok() => None,
            Ok(answer) if answer.code == 403 => Some(
                "Kapak konamadı: YouTube özel kapak için kanalın telefonla doğrulanmasını istiyor"
                    .into(),
            ),
            Ok(answer) => Some(fault(&answer)),
            Err(error) => Some(error),
        };
    }
    Ok(Sent {
        url: format!("https://youtu.be/{id}"),
        privacy: made["status"]["privacyStatus"]
            .as_str()
            .unwrap_or(&video.privacy)
            .into(),
        id,
        cover_problem,
    })
}
