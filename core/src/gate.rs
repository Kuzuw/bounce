//! Bounce'a dışarıdan gelen istekler: komut satırı ve `bounce-studio:` adresi.
//!
//! İki kapı vardır. Adres kapısını her web sayfası çalabilir, bu yüzden arkasında ne yazarsa
//! yazsın yalnızca pencereyi açar. Eşya kapısı komut satırıdır: onu ancak bu bilgisayardaki bir
//! program kullanabilir, web sayfası kullanamaz. Hangi kapı olduğunu yalnızca ilk sözcük belirler;
//! adresin içine tırnak kaçırıp ikinci bir sözcük eklemek kapıyı değiştirmez.

/// Windows'a yazılan adres türü.
pub const SCHEME: &str = "bounce-studio";
/// Adres kapısından gelindiğini söyler; gerisi okunmaz.
pub const KNOCK: &str = "--kapi";
/// Tarayıcının "Stüdyoya gönder" düğmesi: arkasından dosya yolları ya da bağlantılar gelir.
pub const HAND: &str = "--al";
/// Bir seferde alınan en çok eşya.
const MOST: usize = 20;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Song,
    Picture,
    Link,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ask {
    /// Yalnızca pencere.
    Open,
    /// Başka programda tıklanan bağlantılar.
    Links(Vec<String>),
    /// Stüdyoya gönderilenler. Diskte olup olmadıklarına çağıran bakar.
    Take(Vec<(Kind, String)>),
}

/// `args`: programın kendi yolu başta olmak üzere komut satırı.
pub fn read(args: &[String]) -> Ask {
    let rest = args.get(1..).unwrap_or_default();
    match rest.first().map(String::as_str) {
        Some(KNOCK) => Ask::Open,
        Some(HAND) => {
            let things = rest[1..].iter().filter_map(|text| thing(text));
            let things: Vec<_> = things.take(MOST).collect();
            if things.is_empty() {
                Ask::Open
            } else {
                Ask::Take(things)
            }
        }
        _ => {
            let web = |text: &&String| text.starts_with("https://") || text.starts_with("http://");
            let links: Vec<String> = rest.iter().filter(web).cloned().collect();
            if links.is_empty() {
                Ask::Open
            } else {
                Ask::Links(links)
            }
        }
    }
}

fn thing(text: &str) -> Option<(Kind, String)> {
    let kind = if is_link(text) {
        Kind::Link
    } else {
        kind_of(text)?
    };
    Some((kind, text.to_string()))
}

/// Site adresi mi? Boşluk, tırnak ve satır sonu olan adres geçerli değildir.
pub fn is_link(text: &str) -> bool {
    let rest = text
        .strip_prefix("https://")
        .or_else(|| text.strip_prefix("http://"));
    let odd =
        |letter: char| letter.is_whitespace() || letter.is_control() || "\"<>\\".contains(letter);
    text.len() <= 8000
        && !text.contains(odd)
        && rest.is_some_and(|rest| rest.starts_with(|letter: char| letter.is_alphanumeric()))
}

/// Bu bilgisayardaki tam bir yol mu? Ağ yolu (`\\sunucu`) açılırsa Windows oraya kullanıcının
/// kimliğini gösterir, aygıt yolu (`\\.\`) dosya değildir; ikisi de geçmez.
pub fn on_disk(path: &str) -> bool {
    if cfg!(not(windows)) && path.starts_with('/') {
        let plain = |part: &str| !part.is_empty() && part != ".." && part != ".";
        return path.len() <= 1000
            && !path.contains(char::is_control)
            && path[1..].split('/').all(plain);
    }
    let bytes = path.as_bytes();
    let rooted = bytes.len() > 3 && bytes[0].is_ascii_alphabetic() && &bytes[1..3] == b":\\";
    rooted && path.len() <= 1000 && path[3..].split('\\').all(plain)
}

/// Yolun bir parçası: `..`, dosyanın gizli eki (`a.wav:x`), aygıt adı (`NUL`) olamaz.
fn plain(name: &str) -> bool {
    const DEVICES: [&str; 6] = ["con", "prn", "aux", "nul", "conin$", "conout$"];
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let stem = stem.to_lowercase();
    let port = stem
        .strip_prefix("com")
        .or(stem.strip_prefix("lpt"))
        .is_some_and(|rest| rest.chars().count() == 1);
    let odd = |letter: char| letter.is_control() || "\"*/:<>?|".contains(letter);
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name.contains(odd)
        && !port
        && !DEVICES.contains(&stem.as_str())
}

/// Stüdyonun alabildiği dosya türü.
fn kind_of(path: &str) -> Option<Kind> {
    if !on_disk(path) {
        return None;
    }
    let name = path.rsplit(['\\', '/']).next()?;
    let (stem, kind) = name.rsplit_once('.')?;
    if stem.is_empty() {
        return None;
    }
    match kind.to_lowercase().as_str() {
        "wav" | "mp3" | "flac" | "aif" | "aiff" | "ogg" | "m4a" => Some(Kind::Song),
        "png" | "jpg" | "jpeg" | "webp" => Some(Kind::Picture),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(rest: &[&str]) -> Ask {
        let all = ["C:\\Bounce\\bounce.exe"].iter().chain(rest);
        read(&all.map(|one| one.to_string()).collect::<Vec<_>>())
    }

    #[test]
    fn a_web_page_can_only_open_the_window() {
        for address in [
            "bounce-studio:",
            "bounce-studio://al?dosya=C:\\Windows\\win.ini",
            "bounce-studio:https://a.com",
            "bounce-studio:%22%20--al%20C:\\x.wav",
        ] {
            assert_eq!(ask(&[KNOCK, address]), Ask::Open);
            // Kayıt bozulup işaret düşse bile.
            assert_eq!(ask(&[address]), Ask::Open);
        }
        // Tırnak kaçırıp yeni sözcükler ekleyebilse bile.
        let broken = [KNOCK, "bounce-studio:", HAND, "C:\\x.wav", "https://a.com"];
        assert_eq!(ask(&broken), Ask::Open);
    }

    #[test]
    fn a_link_cannot_turn_into_a_delivery() {
        let link = "https://a.com/";
        let expected = Ask::Links(vec![link.into()]);
        assert_eq!(ask(&[link, HAND, "C:\\x.wav"]), expected);
        assert_eq!(ask(&["--hidden", HAND, "C:\\x.wav"]), Ask::Open);
        assert_eq!(ask(&["--hidden"]), Ask::Open);
        assert_eq!(ask(&["file:///c:/x", link]), expected);
        assert_eq!(read(&[]), Ask::Open);
    }

    #[test]
    fn songs_pictures_and_links_are_taken() {
        let song = "C:\\Users\\Deniz Su\\Downloads\\gece döngüsü.WAV";
        let sent = [
            HAND,
            song,
            "D:\\kapak.png",
            "https://soundcloud.com/a/b?x=1",
        ];
        let expected = vec![
            (Kind::Song, sent[1].to_string()),
            (Kind::Picture, sent[2].to_string()),
            (Kind::Link, sent[3].to_string()),
        ];
        assert_eq!(ask(&sent), Ask::Take(expected));
        let many = [&[HAND][..], &["C:\\a.wav"; 50]].concat();
        assert!(matches!(ask(&many), Ask::Take(all) if all.len() == MOST));
    }

    #[test]
    fn everything_else_is_left_at_the_door() {
        for bad in [
            "C:\\a.exe",
            "C:\\a.wav.lnk",
            "C:\\a",
            "C:\\.wav",
            "a.wav",
            "C:a.wav",
            "\\\\sunucu\\pay\\a.wav",
            "//sunucu/pay/a.wav",
            "\\\\?\\C:\\a.wav",
            "\\\\.\\pipe\\a.wav",
            "C:\\x\\..\\a.wav",
            "C:\\x\\\\a.wav",
            "C:\\a.txt:b.wav",
            "C:\\nul.wav",
            "C:\\COM1.wav",
            "C:\\a.wav ",
            "C:/a.wav",
            "C:\\a\n.wav",
            "file:///C:/a.wav",
            "javascript:a.wav",
            "ftp://a.com/a.wav",
            "https://",
            "https:///a",
            "https://a.com/a b",
            "https://a.com/\"x",
            "",
            "é:\\a.wav",
        ] {
            assert_eq!(ask(&[HAND, bad]), Ask::Open, "{bad:?}");
        }
        assert_eq!(ask(&[HAND]), Ask::Open);
        let long = format!("https://a.com/{}", "a".repeat(9000));
        assert_eq!(ask(&[HAND, &long]), Ask::Open);
    }
}
