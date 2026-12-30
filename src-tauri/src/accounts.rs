//! Bağlı hesaplar. Giriş tarayıcıda yapılır, Bounce şifreyi hiç görmez; sitenin verdiği
//! anahtar Windows'un kendi kilidiyle (DPAPI) şifrelenip yalnızca bu bilgisayarda durur.

use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant, UNIX_EPOCH},
};

use bounce_core::digest::{base64url, sha256};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::net::{encode, Call};

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Login {
    pub client: String,
    pub secret: String,
    pub access: String,
    pub refresh: String,
    /// Erişimin bittiği an, saniye.
    pub until: u64,
    pub name: String,
    pub picture: String,
    pub page: String,
}

/// Bir sitenin giriş adresleri.
pub struct Door {
    pub authorize: String,
    pub token: String,
    /// Sitede kayıtlı dönüş adresinin kapısı; 0 ise boş olan ilk kapı.
    pub port: u16,
    pub extra: &'static [(&'static str, &'static str)],
}

#[derive(Default)]
pub struct Accounts(Mutex<Option<BTreeMap<String, Login>>>);

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(root.join("hesaplar.bin"))
}

fn now() -> u64 {
    UNIX_EPOCH.elapsed().map_or(0, |passed| passed.as_secs())
}

impl Accounts {
    fn with<T>(
        &self,
        app: &AppHandle,
        work: impl FnOnce(&mut BTreeMap<String, Login>) -> T,
    ) -> Result<T, String> {
        let mut slot = self.0.lock().unwrap();
        let all = slot.get_or_insert_with(|| {
            let bytes = file(app).ok().and_then(|path| fs::read(path).ok());
            let plain = bytes.and_then(|bytes| lock::open(&bytes));
            plain
                .and_then(|plain| serde_json::from_slice(&plain).ok())
                .unwrap_or_default()
        });
        Ok(work(all))
    }

    fn save(app: &AppHandle, all: &BTreeMap<String, Login>) -> Result<(), String> {
        let path = file(app)?;
        let plain = serde_json::to_vec(all).map_err(|error| error.to_string())?;
        let bytes = lock::close(&plain).ok_or("Windows anahtarı kilitleyemedi")?;
        if let Some(folder) = path.parent() {
            let _ = fs::create_dir_all(folder);
        }
        let draft = path.with_extension("tmp");
        fs::write(&draft, bytes)
            .and_then(|()| fs::rename(draft, path))
            .map_err(|error| format!("Hesap kaydedilemedi: {error}"))
    }

    pub fn get(&self, app: &AppHandle, key: &str) -> Option<Login> {
        self.with(app, |all| all.get(key).cloned()).ok().flatten()
    }

    /// Adı `start` ile başlayan hesaplar.
    pub fn list(&self, app: &AppHandle, start: &str) -> Vec<(String, Login)> {
        let pick = |all: &mut BTreeMap<String, Login>| {
            all.iter()
                .filter(|(key, _)| key.starts_with(start))
                .map(|(key, login)| (key.clone(), login.clone()))
                .collect()
        };
        self.with(app, pick).unwrap_or_default()
    }

    pub fn put(&self, app: &AppHandle, key: &str, login: Login) -> Result<(), String> {
        self.with(app, |all| {
            all.insert(key.into(), login);
            Self::save(app, all)
        })?
    }

    pub fn remove(&self, app: &AppHandle, key: &str) -> Result<(), String> {
        self.with(app, |all| {
            all.remove(key);
            Self::save(app, all)
        })?
    }

    /// Geçerli erişim anahtarı. Yenileme anahtarları tek kullanımlıktır; aynı anda iki
    /// istek yenilemesin diye iş kilit altında yapılır ve yenisi hemen diske yazılır.
    pub fn access(
        &self,
        app: &AppHandle,
        key: &str,
        door: &Door,
        force: bool,
    ) -> Result<String, String> {
        self.with(app, |all| {
            let login = all.get_mut(key).ok_or("Önce hesabını bağla")?;
            if !force && login.until > now() + 60 {
                return Ok(login.access.clone());
            }
            let answer = Call::new("POST", &door.token)
                .field("grant_type", "refresh_token")
                .field("client_id", &login.client)
                .field("client_secret", &login.secret)
                .field("refresh_token", &login.refresh)
                .send()?;
            if !answer.ok() {
                return Err(match answer.code {
                    400 | 401 => "Bağlantının süresi doldu. Hesabı kaldırıp yeniden bağla.".into(),
                    code => format!("Site şu an cevap vermiyor ({code}). Birazdan tekrar dene."),
                });
            }
            take(login, &answer.json()?)?;
            let access = login.access.clone();
            Self::save(app, all)?;
            Ok(access)
        })?
    }
}

/// Sitenin verdiği anahtarları kayda işler.
fn take(login: &mut Login, answer: &serde_json::Value) -> Result<(), String> {
    let text = |name: &str| answer[name].as_str().unwrap_or_default().to_string();
    login.access = text("access_token");
    if login.access.is_empty() {
        return Err("Site giriş anahtarı vermedi".into());
    }
    // Google yenilemede yeni yenileme anahtarı vermez, eskisi geçerli kalır.
    if !text("refresh_token").is_empty() {
        login.refresh = text("refresh_token");
    }
    login.until = now() + answer["expires_in"].as_u64().unwrap_or(3600);
    Ok(())
}

static STOP: AtomicBool = AtomicBool::new(false);

/// Süren giriş beklemesini bırakır.
#[tauri::command]
pub fn login_cancel() {
    STOP.store(true, Ordering::Relaxed);
}

/// Tarayıcıyı açar, kullanıcı izin verince sitenin gönderdiği kodu anahtara çevirir.
pub fn login(door: &Door, client: &str, secret: &str) -> Result<Login, String> {
    let plain = |text: &str| !text.is_empty() && text.len() < 300 && text.is_ascii();
    let (client, secret) = (client.trim(), secret.trim());
    if !plain(client) || !plain(secret) {
        return Err("Client ID ve Client Secret’ı eksiksiz yapıştır".into());
    }
    let listener = TcpListener::bind(("127.0.0.1", door.port)).map_err(|_| {
        format!(
            "Giriş kapısı ({}) meşgul. Diğer programları kapatıp tekrar dene.",
            door.port
        )
    })?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let back = format!("http://127.0.0.1:{port}/callback");
    let verifier = base64url(&lock::random::<48>());
    let state = base64url(&lock::random::<18>());
    let mut url = format!(
        "{}?response_type=code&client_id={}&redirect_uri={}&code_challenge={}&code_challenge_method=S256&state={state}",
        door.authorize,
        encode(client),
        encode(&back),
        base64url(&sha256(verifier.as_bytes())),
    );
    for (name, value) in door.extra {
        url += &format!("&{name}={}", encode(value));
    }
    tauri_plugin_opener::open_url(&url, None::<&str>)
        .map_err(|_| "Tarayıcı açılamadı".to_string())?;
    let code = wait(&listener, &state)?;
    let answer = Call::new("POST", &door.token)
        .field("grant_type", "authorization_code")
        .field("client_id", client)
        .field("client_secret", secret)
        .field("redirect_uri", &back)
        .field("code_verifier", &verifier)
        .field("code", &code)
        .send()?;
    if !answer.ok() {
        return Err(format!(
            "Site girişi kabul etmedi ({}). Client Secret’ı ve dönüş adresini kontrol et.",
            answer.code
        ));
    }
    let mut login = Login {
        client: client.into(),
        secret: secret.into(),
        ..Login::default()
    };
    take(&mut login, &answer.json()?)?;
    Ok(login)
}

const PATIENCE: Duration = Duration::from_secs(5 * 60);

fn wait(listener: &TcpListener, state: &str) -> Result<String, String> {
    STOP.store(false, Ordering::Relaxed);
    listener
        .set_nonblocking(true)
        .map_err(|error| error.to_string())?;
    let since = Instant::now();
    loop {
        if STOP.load(Ordering::Relaxed) {
            return Err("Giriş iptal edildi".into());
        }
        if since.elapsed() > PATIENCE {
            return Err("Beş dakikada izin gelmedi, baştan dene".into());
        }
        let Ok((stream, _)) = listener.accept() else {
            std::thread::sleep(Duration::from_millis(150));
            continue;
        };
        if let Some(result) = hear(stream, state) {
            return result;
        }
    }
}

/// Tarayıcının isteği. Bizimle ilgisi olmayan istekte `None`.
fn hear(mut stream: TcpStream, state: &str) -> Option<Result<String, String>> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let (mut text, mut part) = (Vec::new(), [0; 2048]);
    // Tarayıcı önden boş bağlantı da açar; ilk satır yeter.
    while !text.contains(&b'\n') && text.len() < 16_000 {
        match stream.read(&mut part) {
            Ok(size @ 1..) => text.extend(&part[..size]),
            _ => return None,
        }
    }
    let text = String::from_utf8_lossy(&text);
    let path = text.split(' ').nth(1)?;
    let mut say = |code: &str, title: &str, note: &str| {
        let page = format!("<!doctype html><html lang=tr><meta charset=utf-8><title>Bounce</title><body style=\"background:#14151a;color:#edebe5;font:18px 'Segoe UI',sans-serif;display:grid;place-content:center;height:90vh;text-align:center\"><h1 style=\"margin:0\">{title}</h1><p>{note}");
        let _ = write!(stream, "HTTP/1.1 {code}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}", page.len());
    };
    let Some(query) = path.strip_prefix("/callback?") else {
        say("404 Not Found", "Burası boş", "");
        return None;
    };
    let url: tauri::Url = format!("http://127.0.0.1/?{query}").parse().ok()?;
    let value = |name: &str| {
        let mut pairs = url.query_pairs();
        pairs
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    // Başka bir sayfanın uydurduğu dönüş kabul edilmez.
    if value("state").as_deref() != Some(state) {
        say(
            "400 Bad Request",
            "Bu giriş Bounce’un başlattığı giriş değil",
            "Bounce’a dönüp baştan dene.",
        );
        return None;
    }
    Some(match value("code").filter(|code| !code.is_empty()) {
        Some(code) => {
            say(
                "200 OK",
                "Tamam, bağlandı",
                "Bu sekmeyi kapatıp Bounce’a dönebilirsin.",
            );
            Ok(code)
        }
        None => {
            say(
                "200 OK",
                "İzin verilmedi",
                "Bounce’a dönüp tekrar deneyebilirsin.",
            );
            Err("Tarayıcıda izin verilmedi".into())
        }
    })
}

#[cfg(windows)]
mod lock {
    use std::{ffi::c_void, ptr};

    #[repr(C)]
    struct Blob {
        size: u32,
        data: *mut u8,
    }

    type Turn = unsafe extern "system" fn(
        *const Blob,
        *const c_void,
        *const c_void,
        *const c_void,
        *const c_void,
        u32,
        *mut Blob,
    ) -> i32;

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            input: *const Blob,
            description: *const c_void,
            entropy: *const c_void,
            reserved: *const c_void,
            prompt: *const c_void,
            flags: u32,
            output: *mut Blob,
        ) -> i32;
        fn CryptUnprotectData(
            input: *const Blob,
            description: *const c_void,
            entropy: *const c_void,
            reserved: *const c_void,
            prompt: *const c_void,
            flags: u32,
            output: *mut Blob,
        ) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(memory: *mut c_void) -> *mut c_void;
    }
    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptGenRandom(algorithm: *mut c_void, buffer: *mut u8, size: u32, flags: u32) -> i32;
    }

    const NO_WINDOWS: u32 = 1;

    fn turn(run: Turn, bytes: &[u8]) -> Option<Vec<u8>> {
        let input = Blob {
            size: bytes.len() as u32,
            data: bytes.as_ptr().cast_mut(),
        };
        let mut output = Blob {
            size: 0,
            data: ptr::null_mut(),
        };
        let none = ptr::null();
        // Güvenli: girdi yalnızca okunur; çıktıyı Windows ayırır, kopyalanıp geri verilir.
        unsafe {
            if run(&input, none, none, none, none, NO_WINDOWS, &mut output) == 0 {
                return None;
            }
            let made = std::slice::from_raw_parts(output.data, output.size as usize).to_vec();
            LocalFree(output.data.cast());
            Some(made)
        }
    }

    pub fn close(plain: &[u8]) -> Option<Vec<u8>> {
        turn(CryptProtectData, plain)
    }

    pub fn open(bytes: &[u8]) -> Option<Vec<u8>> {
        turn(CryptUnprotectData, bytes)
    }

    pub fn random<const N: usize>() -> [u8; N] {
        let mut bytes = [0; N];
        // Güvenli: dizi bu fonksiyonun, boyu doğru; 2: sistemin seçtiği üreteç.
        let failed = unsafe { BCryptGenRandom(ptr::null_mut(), bytes.as_mut_ptr(), N as u32, 2) };
        assert_eq!(failed, 0, "Windows rastgele sayı vermedi");
        bytes
    }
}

#[cfg(not(windows))]
mod lock {
    pub fn close(plain: &[u8]) -> Option<Vec<u8>> {
        Some(plain.to_vec())
    }
    pub fn open(bytes: &[u8]) -> Option<Vec<u8>> {
        Some(bytes.to_vec())
    }
    pub fn random<const N: usize>() -> [u8; N] {
        let mut bytes = [0; N];
        let _ = std::fs::File::open("/dev/urandom")
            .and_then(|mut file| std::io::Read::read_exact(&mut file, &mut bytes));
        bytes
    }
}
