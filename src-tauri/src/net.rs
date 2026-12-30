//! İnternet istekleri, Windows'un kendi curl'üyle. Anahtarlar ve metinler komut satırında
//! görünmesin, Türkçe harfler de bozulmasın diye hepsi borudan verilir.

use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};

use serde_json::Value;

use crate::lyrics::{hidden, system};

pub const AGENT: &str = concat!(
    "Bounce/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/Kuzuw/bounce)"
);

/// Otomatik denemede sitelerin yerine bu bilgisayardaki sahte sunucu geçer.
/// Yalnızca kapı numarası kabul edilir, istekler başka bir yere yönlendirilemez.
fn rehearsal() -> Option<u16> {
    std::env::var("BOUNCE_DENEME_KAPISI").ok()?.parse().ok()
}

/// Sitenin adres başı: `https://ad`.
pub fn site(host: &str) -> String {
    match rehearsal() {
        Some(port) => format!("http://127.0.0.1:{port}/{host}"),
        None => format!("https://{host}"),
    }
}

/// Adres bu sitelerden birinin mi? Baştaki nokta alt alanları da kapsar.
pub fn belongs(url: &str, hosts: &[&str]) -> bool {
    if let Some(port) = rehearsal() {
        return url.starts_with(&format!("http://127.0.0.1:{port}/"));
    }
    let Ok(url) = url.parse::<tauri::Url>() else {
        return false;
    };
    let host = url.host_str().unwrap_or_default();
    url.scheme() == "https"
        && url.port().is_none()
        && hosts.iter().any(|one| match one.strip_prefix('.') {
            Some(root) => host == root || host.ends_with(one),
            None => host == *one,
        })
}

pub struct Answer {
    pub code: u16,
    /// Yönlendirme ya da yükleme adresi.
    pub location: String,
    pub body: Vec<u8>,
}

impl Answer {
    pub fn json(&self) -> Result<Value, String> {
        serde_json::from_slice(&self.body).map_err(|_| "Sitenin cevabı okunamadı".into())
    }

    pub fn ok(&self) -> bool {
        (200..300).contains(&self.code)
    }
}

pub struct Call {
    config: String,
    folder: Option<PathBuf>,
    /// Saniye; 0 ise yalnızca bağlantı durursa vazgeçilir.
    limit: u32,
    follow: bool,
}

/// curl ayar dosyasında tırnak içi değer.
fn quoted(value: &str) -> String {
    let mut out = String::from('"');
    for letter in value.chars() {
        match letter {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\0' => {}
            _ => out.push(letter),
        }
    }
    out.push('"');
    out
}

impl Call {
    pub fn new(method: &str, url: &str) -> Self {
        let mut call = Self {
            config: String::new(),
            folder: None,
            limit: 40,
            follow: false,
        };
        call.line("url", url);
        call.line("request", method);
        call
    }

    fn line(&mut self, name: &str, value: &str) {
        self.config += &format!("{name} = {}\n", quoted(value));
    }

    pub fn header(mut self, name: &str, value: &str) -> Self {
        self.line("header", &format!("{name}: {value}"));
        self
    }

    pub fn json(mut self, body: &Value) -> Self {
        self = self.header("Content-Type", "application/json; charset=utf-8");
        self.line("data-raw", &body.to_string());
        self
    }

    /// Form alanı (`application/x-www-form-urlencoded`).
    pub fn field(mut self, name: &str, value: &str) -> Self {
        self.line("data-urlencode", &format!("{name}={value}"));
        self
    }

    /// Dosyalı formun yazı alanı.
    pub fn text(mut self, name: &str, value: &str) -> Self {
        self.line("form-string", &format!("{name}={value}"));
        self
    }

    /// Dosyalı formun dosya alanı; `file` iş klasöründe düz bir addır.
    pub fn file(mut self, name: &str, file: &str, kind: &str) -> Self {
        self.line("form", &format!("{name}=@{file};type={kind}"));
        self
    }

    /// Dosyanın kendisini gönderir; `from` bayttan başlayarak.
    pub fn upload(mut self, file: &str, from: u64) -> Self {
        self.line("upload-file", file);
        if from > 0 {
            self.line("continue-at", &from.to_string());
        }
        self
    }

    pub fn within(mut self, folder: &Path) -> Self {
        self.folder = Some(folder.to_path_buf());
        self
    }

    /// Bekletmeye değmeyen iş: bu saniyede gelmezse vazgeçilir.
    pub fn quick(mut self, seconds: u32) -> Self {
        self.limit = seconds;
        self
    }

    /// Büyük dosyada toplam süre sınırı yok, yalnızca durma sınırı var.
    pub fn patient(mut self) -> Self {
        self.limit = 0;
        self
    }

    /// Cevabın başlıkları da gövdenin başında gelsin.
    pub fn heads(mut self) -> Self {
        self.config += "include\n";
        self
    }

    pub fn follow(mut self) -> Self {
        self.follow = true;
        self
    }

    fn start(&self, meter: bool) -> Result<Child, String> {
        let proto = if rehearsal().is_some() {
            "=http,https"
        } else {
            "=https"
        };
        let mut curl = hidden(system("curl.exe"));
        curl.args(["--proto", proto, "--proto-redir", proto])
            .args(["--globoff", "--connect-timeout", "20"])
            .args(["--user-agent", AGENT, "--config", "-"])
            .args([
                "--write-out",
                "\n%{http_code}\n%{redirect_url}\n%header{location}",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped());
        if meter {
            curl.arg("--progress-bar").stderr(Stdio::piped());
        } else {
            curl.arg("--silent");
        }
        if self.follow {
            curl.arg("--location");
        }
        if self.limit > 0 {
            curl.args(["--max-time", &self.limit.to_string()]);
        } else {
            curl.args(["--speed-limit", "500", "--speed-time", "60"]);
        }
        if let Some(folder) = &self.folder {
            curl.current_dir(folder);
        }
        let mut child = curl
            .spawn()
            .map_err(|error| format!("Bağlantı başlatılamadı: {error}"))?;
        if let Some(mut pipe) = child.stdin.take() {
            let _ = pipe.write_all(self.config.as_bytes());
        }
        Ok(child)
    }

    pub fn send(self) -> Result<Answer, String> {
        let output = self
            .start(false)?
            .wait_with_output()
            .map_err(|error| error.to_string())?;
        read(output.stdout)
    }

    /// Yüzdeyi bildirerek gönderir; `stop` doğru olunca yarıda keser.
    pub fn watch(self, stop: &AtomicBool, mut progress: impl FnMut(u32)) -> Result<Answer, String> {
        let mut child = self.start(true)?;
        let (mut out, mut err) = (child.stdout.take(), child.stderr.take());
        let body = thread::spawn(move || {
            let mut bytes = Vec::new();
            if let Some(pipe) = &mut out {
                let _ = pipe.read_to_end(&mut bytes);
            }
            bytes
        });
        let percent = Arc::new(AtomicU32::new(0));
        let seen = percent.clone();
        thread::spawn(move || {
            let (mut text, mut part) = (String::new(), [0; 512]);
            while let Some(Ok(size @ 1..)) = err.as_mut().map(|pipe| pipe.read(&mut part)) {
                text += &String::from_utf8_lossy(&part[..size]);
                if let Some(value) = last_percent(&text) {
                    seen.store(value, Ordering::Relaxed);
                }
                let keep = text.len().saturating_sub(64);
                text = text.get(keep..).unwrap_or_default().to_string();
            }
        });
        let mut told = u32::MAX;
        loop {
            match child.try_wait() {
                Ok(None) => {}
                _ => break,
            }
            if stop.load(Ordering::Relaxed) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(STOPPED.into());
            }
            let now = percent.load(Ordering::Relaxed);
            if now != told {
                told = now;
                progress(now);
            }
            thread::sleep(Duration::from_millis(120));
        }
        read(body.join().unwrap_or_default())
    }
}

pub const STOPPED: &str = "Durduruldu";

/// Son "45.3%" yazısı.
fn last_percent(text: &str) -> Option<u32> {
    let before = &text[..text.rfind('%')?];
    let number = before
        .rsplit(|one: char| !one.is_ascii_digit() && one != '.')
        .next()?;
    let value: f32 = number.parse().ok()?;
    Some(value.clamp(0.0, 100.0) as u32)
}

/// Gövdenin ardındaki üç satır: kod, yönlendirme, `Location` başlığı.
fn read(mut bytes: Vec<u8>) -> Result<Answer, String> {
    let mut cut = || -> Option<String> {
        let at = bytes.iter().rposition(|&byte| byte == b'\n')?;
        let line = String::from_utf8_lossy(&bytes[at + 1..]).trim().to_string();
        bytes.truncate(at);
        Some(line)
    };
    let header = cut().unwrap_or_default();
    let redirect = cut().unwrap_or_default();
    let code = cut().and_then(|code| code.parse().ok()).unwrap_or(0);
    if code == 0 {
        return Err("Siteye ulaşılamadı. İnternetini kontrol edip tekrar dene.".into());
    }
    let location = if redirect.is_empty() {
        header
    } else {
        redirect
    };
    Ok(Answer {
        code,
        location,
        body: bytes,
    })
}

/// Adres parçası olarak yazılabilsin diye.
pub fn encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                char::from(byte).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

/// Geçici iş klasörü. Dosyalar düz adla durur ki yoldaki Türkçe harfler programları
/// şaşırtmasın; iş bitince silinir.
pub struct Desk(PathBuf);

impl Desk {
    pub fn open(app: &tauri::AppHandle) -> Result<Self, String> {
        use tauri::Manager;
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let root = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        let name = format!(
            "is-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let folder = root.join("isler").join(name);
        std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
        Ok(Self(folder))
    }

    pub fn path(&self) -> &Path {
        &self.0
    }

    /// Dosyayı düz bir adla iş klasörüne getirir; aynı diskteyse yer kaplamaz.
    pub fn bring(&self, from: &Path, name: &str) -> Result<(), String> {
        let target = self.0.join(name);
        if std::fs::hard_link(from, &target).is_ok() {
            return Ok(());
        }
        let megabytes = from.metadata().map_or(0, |meta| meta.len() / 1_000_000);
        crate::disk::need(&self.0, megabytes + 100)?;
        std::fs::copy(from, target)
            .map(|_| ())
            .map_err(|error| format!("Dosya okunamadı: {error}"))
    }
}

impl Drop for Desk {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_are_split_from_the_end() {
        let answer = read(b"ilk\nikinci\n201\n\nhttps://a/b".to_vec()).unwrap();
        assert_eq!(
            (answer.code, answer.location.as_str()),
            (201, "https://a/b")
        );
        assert_eq!(answer.body, b"ilk\nikinci");
        assert!(read(b"\n000\n\n".to_vec()).is_err());
        assert_eq!(last_percent("###   3.1%\r####  45.9%"), Some(45));
        assert_eq!(quoted("a\"b\\\nş"), "\"a\\\"b\\\\\\nş\"");
    }
}
