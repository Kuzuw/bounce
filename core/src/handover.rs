//! Bounce Studio'tan yeni tarayıcıya taşınma. Kimsenin profiline yazılmaz: küçük bir Chromium
//! profili gibi duran ayrı bir klasör hazırlanır, yeni tarayıcı onu kendi "içe aktar"
//! penceresinden, kullanıcı isteyince okur. Aynı favoriler her tarayıcının anladığı HTML
//! dosyası olarak da çıkar. Şifreler burada hiç geçmez.

use crate::{
    gate::is_link,
    sqlite::{file, Table, Value},
};

#[derive(Clone, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Deserialize), serde(default))]
pub struct Favourite {
    pub title: String,
    pub url: String,
    /// `data:image/png;base64,...` ya da boş.
    pub icon: String,
}

#[derive(Clone, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Deserialize), serde(default))]
pub struct Visit {
    pub title: String,
    pub url: String,
    pub visits: u32,
    /// Son gidiş, 1970'ten beri milisaniye.
    pub at: u64,
}

/// `Local State`: içe aktarıcılar profilin adını buradan okur.
pub const LOCAL_STATE: &str =
    r#"{"profile":{"info_cache":{"Default":{"name":"Bounce"}},"last_used":"Default"}}"#;

/// Bir adresin ve başlığın veritabanı satırına sığması için sınır (bayt).
const LONGEST: usize = 2000;
const TITLE: usize = 1000;
const MOST: usize = 10_000;

/// Chromium'un saati: 1601'den beri mikrosaniye.
fn chrome_time(milliseconds: u64) -> u64 {
    (milliseconds.min(253_402_300_799_000) + 11_644_473_600_000) * 1000
}

/// Tek satır, denetim karakteri yok, sığacak kadar.
fn tidy(title: &str) -> String {
    let clean = title.chars().map(|one| match one {
        one if one.is_control() => ' ',
        one => one,
    });
    let mut size = 0;
    let fits = |letter: &char| {
        size += letter.len_utf8();
        size <= TITLE
    };
    clean.take_while(fits).collect::<String>().trim().into()
}

fn fine(url: &str) -> bool {
    url.len() <= LONGEST && is_link(url)
}

fn escaped(text: &str) -> String {
    let mut out = String::new();
    for letter in text.chars() {
        match letter {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            other => out.push(other),
        }
    }
    out
}

fn quoted(text: &str) -> String {
    let mut out = String::from('"');
    for letter in text.chars() {
        match letter {
            '"' | '\\' => out.extend(['\\', letter]),
            other if u32::from(other) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", u32::from(other)));
            }
            other => out.push(other),
        }
    }
    out.push('"');
    out
}

fn picture(icon: &str) -> bool {
    let body = icon
        .strip_prefix("data:image/")
        .and_then(|rest| rest.split_once(";base64,"));
    icon.len() < 60_000
        && body.is_some_and(|(kind, body)| {
            ["png", "jpeg", "webp", "x-icon"].contains(&kind)
                && body
                    .bytes()
                    .all(|one| one.is_ascii_alphanumeric() || b"+/=".contains(&one))
        })
}

/// Bütün tarayıcıların aldığı favori dosyası (Netscape biçimi). `now`: 1970'ten beri milisaniye.
/// Chromium satır satır okur, bu yüzden her öğe kendi satırında durur.
pub fn bookmarks_html(all: &[Favourite], now: u64) -> String {
    let now = now / 1000;
    let mut out = format!(
        "<!DOCTYPE NETSCAPE-Bookmark-file-1>\n\
         <META HTTP-EQUIV=\"Content-Type\" CONTENT=\"text/html; charset=UTF-8\">\n\
         <TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n    \
         <DT><H3 ADD_DATE=\"{now}\" PERSONAL_TOOLBAR_FOLDER=\"true\">Bounce</H3>\n    <DL><p>\n"
    );
    for one in all.iter().filter(|one| fine(&one.url)).take(MOST) {
        let icon = if picture(&one.icon) {
            format!(" ICON=\"{}\"", one.icon)
        } else {
            String::new()
        };
        let (url, title) = (escaped(&one.url), escaped(&tidy(&one.title)));
        out += &format!("        <DT><A HREF=\"{url}\" ADD_DATE=\"{now}\"{icon}>{title}</A>\n");
    }
    out + "    </DL><p>\n</DL><p>\n"
}

/// Chromium profilindeki `Bookmarks` dosyası.
pub fn bookmarks_json(all: &[Favourite], now: u64) -> String {
    let now = chrome_time(now);
    let lines = all.iter().filter(|one| fine(&one.url)).take(MOST);
    let lines = lines.zip(10..).map(|(one, id)| {
        let (title, url) = (quoted(&tidy(&one.title)), quoted(&one.url));
        format!(r#"{{"date_added":"{now}","id":"{id}","name":{title},"type":"url","url":{url}}}"#)
    });
    let folder = |id: u8, name: &str, inside: &str| {
        format!(
            r#"{{"children":[{inside}],"date_added":"{now}","date_modified":"{now}","id":"{id}","name":"{name}","type":"folder"}}"#
        )
    };
    format!(
        r#"{{"roots":{{"bookmark_bar":{},"other":{},"synced":{}}},"version":1}}"#,
        folder(1, "Favoriler", &lines.collect::<Vec<_>>().join(",")),
        folder(2, "Diğer", ""),
        folder(3, "Mobil", ""),
    )
}

/// Chromium profilindeki `History` dosyası; içe aktarıcıların okuduğu iki tablo ve sütunları.
pub fn history(all: &[Visit]) -> Vec<u8> {
    // Zincirin başı ve sonu olan sıradan bir bağlantı. İçe aktarıcı yalnızca zincir sonunu alır.
    const LINK: i64 = 0x3000_0000;
    let number = |value: u64| Value::Number(value.try_into().unwrap_or(i64::MAX));
    let (mut urls, mut visits) = (Vec::new(), Vec::new());
    for one in all.iter().filter(|one| fine(&one.url)).take(MOST) {
        let at = number(chrome_time(one.at));
        urls.push(vec![
            Value::Null,
            Value::Text(one.url.clone()),
            Value::Text(tidy(&one.title)),
            number(one.visits.max(1).into()),
            Value::Number(0),
            at.clone(),
            Value::Number(0),
        ]);
        visits.push(vec![
            Value::Null,
            number(urls.len() as u64),
            at,
            Value::Number(0),
            Value::Number(LINK),
        ]);
    }
    file(&[
        Table {
            name: "urls",
            sql: "CREATE TABLE urls(id INTEGER PRIMARY KEY,url LONGVARCHAR,title LONGVARCHAR,visit_count INTEGER DEFAULT 0 NOT NULL,typed_count INTEGER DEFAULT 0 NOT NULL,last_visit_time INTEGER NOT NULL,hidden INTEGER DEFAULT 0 NOT NULL)",
            rows: urls,
        },
        Table {
            name: "visits",
            sql: "CREATE TABLE visits(id INTEGER PRIMARY KEY,url INTEGER NOT NULL,visit_time INTEGER NOT NULL,from_visit INTEGER,transition INTEGER DEFAULT 0 NOT NULL)",
            rows: visits,
        },
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shelf() -> Vec<Favourite> {
        let one = |title: &str, url: &str, icon: &str| Favourite {
            title: title.into(),
            url: url.into(),
            icon: icon.into(),
        };
        vec![
            one(
                "Şarkı & \"söz\" <b>",
                "https://a.com/?x=1&y='2'",
                "data:image/png;base64,iVBO+/8=",
            ),
            one(
                "ters \\ eğik\nsatır",
                "http://b.com/",
                "data:image/svg+xml;base64,PHN2Zz4=",
            ),
            one("kötü", "javascript:alert(1)", ""),
            one("dosya", "file:///C:/x", ""),
        ]
    }

    #[test]
    fn the_html_file_is_safe_and_line_by_line() {
        let html = bookmarks_html(&shelf(), 1_700_000_000_000);
        let lines: Vec<_> = html.lines().filter(|line| line.contains("<A ")).collect();
        assert_eq!(lines, [
            "        <DT><A HREF=\"https://a.com/?x=1&amp;y=&#39;2&#39;\" ADD_DATE=\"1700000000\" ICON=\"data:image/png;base64,iVBO+/8=\">Şarkı &amp; &quot;söz&quot; &lt;b&gt;</A>",
            "        <DT><A HREF=\"http://b.com/\" ADD_DATE=\"1700000000\">ters \\ eğik satır</A>",
        ]);
        assert!(!html.contains("javascript") && !html.contains("file:"));
        assert_eq!(html.matches("<DL>").count(), html.matches("</DL>").count());
    }

    #[test]
    fn the_profile_file_has_what_importers_read() {
        let json = bookmarks_json(&shelf(), 0);
        assert!(json.contains(r#""name":"Şarkı & \"söz\" <b>""#));
        assert!(json.contains(r#""name":"ters \\ eğik satır""#));
        assert_eq!(json.matches(r#""type":"url""#).count(), 2);
        // İçe aktarıcı tarihi her satırda bekler.
        assert_eq!(
            json.matches(r#""date_added":"11644473600000000""#).count(),
            5
        );
        assert_eq!(quoted("a\u{1}\"\\"), r#""a\u0001\"\\""#);
    }

    #[test]
    fn long_and_odd_history_still_fits() {
        let one = |url: String, title: String| Visit {
            url,
            title,
            visits: 0,
            at: u64::MAX,
        };
        let all = [
            one("https://a.com/".into(), "ş".repeat(5000)),
            one(
                format!("https://a.com/{}", "a".repeat(LONGEST - 14)),
                "ş".repeat(5000),
            ),
            one(
                format!("https://a.com/{}", "a".repeat(LONGEST)),
                String::new(),
            ),
        ];
        assert!(tidy(&all[0].title).len() <= TITLE);
        let made = history(&all);
        let text = String::from_utf8_lossy(&made);
        assert_eq!(text.matches("https://a.com/").count(), 2);
    }
}
