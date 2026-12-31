//! Kendi derlediğimiz tarayıcılar: Chromium sürümü (Bounce) ve Firefox sürümü (Bounce Gecko).
//! Kayıtlardan okunan komutların hangisinin bizim olduğunu ve nasıl çağrılacağını bilir.
//! Kayıt defterine ve diske `src-tauri/src/browsers.rs` bakar. Yollar Windows yoludur.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Engine {
    Chromium,
    Gecko,
}

impl Engine {
    /// Ayar dosyasında ve arayüzde geçen adı.
    pub fn id(self) -> &'static str {
        match self {
            Self::Chromium => "bounce",
            Self::Gecko => "gecko",
        }
    }
}

/// Bounce'un kendi içindeki eski tarayıcı.
pub const BUILT_IN: &str = "eski";

/// `engine/chromium/prepare.py` programın adını değiştirmez, klasörünü değiştirir.
const CHROMIUM: &str = r"\kuzuw\bounce\application\chrome.exe";
/// `engine/firefox/prepare.py`: program adı `bouncegecko`, klasörü kurarken seçilir.
const GECKO: &str = r"\bouncegecko.exe";

/// Bilinen yerler; kayıt defteri boş olsa da bakılır.
pub fn places(local: &str, programs: &str) -> Vec<String> {
    let fine = [local, programs].map(|root| root.trim_end_matches('\\'));
    let [local, programs] = fine;
    [
        (local, r"\Kuzuw\Bounce\Application\chrome.exe"),
        (programs, r"\Kuzuw\Bounce\Application\chrome.exe"),
        (programs, r"\Bounce Gecko\bouncegecko.exe"),
        (local, r"\Bounce Gecko\bouncegecko.exe"),
    ]
    .iter()
    .filter(|(root, _)| !root.is_empty())
    .map(|(root, rest)| format!("{root}{rest}"))
    .collect()
}

/// Kayıttaki komutun programı: `"C:\a b\c.exe" -url "%1"` -> `C:\a b\c.exe`.
pub fn program(command: &str) -> Option<&str> {
    let command = command.trim();
    if let Some(rest) = command.strip_prefix('"') {
        return rest.split_once('"').map(|(path, _)| path);
    }
    // Tırnaksız yolda boşluk olabilir; ".exe" biten ilk yer alınır.
    let end = command.to_ascii_lowercase().find(".exe")? + 4;
    command.get(..end)
}

/// Bu program bizim tarayıcılarımızdan biri mi? Ağdaki ve göreli yollar hiç kabul edilmez.
pub fn engine_of(path: &str) -> Option<Engine> {
    if !crate::gate::on_disk(path) {
        return None;
    }
    let path = path.to_ascii_lowercase();
    if path.ends_with(CHROMIUM) {
        Some(Engine::Chromium)
    } else if path.ends_with(GECKO) {
        Some(Engine::Gecko)
    } else {
        None
    }
}

/// Kurulu olanlar, her birinden bir tane. `commands`: kayıt defterinden okunanlar, önce onlara bakılır.
pub fn installed(
    commands: &[String],
    places: &[String],
    exists: impl Fn(&str) -> bool,
) -> Vec<(Engine, String)> {
    let written = commands.iter().filter_map(|command| program(command));
    let all: Vec<&str> = written.chain(places.iter().map(String::as_str)).collect();
    [Engine::Chromium, Engine::Gecko]
        .into_iter()
        .filter_map(|engine| {
            let mine = |path: &&&str| engine_of(path) == Some(engine) && exists(path);
            let path = all.iter().find(mine)?;
            Some((engine, path.to_string()))
        })
        .collect()
}

/// Sayfaları kim açsın? `None`: Bounce'un içindeki tarayıcı. Seçim yapılmadıysa ya da seçilen
/// kaldırıldıysa kurulu olan ilk tarayıcımız.
pub fn choose<'a>(picked: &str, installed: &'a [(Engine, String)]) -> Option<&'a (Engine, String)> {
    if picked == BUILT_IN {
        return None;
    }
    let wanted = installed.iter().find(|(engine, _)| engine.id() == picked);
    wanted.or(installed.first())
}

/// Tarayıcının komut satırı. Boş adres yeni pencere açar. Site adresi olmayan hiçbir şey geçmez;
/// "-" ile başlayan bir yazı seçenek sanılmasın.
pub fn arguments(engine: Engine, url: &str, secret: bool) -> Option<Vec<String>> {
    if !url.is_empty() && !crate::gate::is_link(url) {
        return None;
    }
    let mut all = Vec::new();
    match engine {
        Engine::Chromium if secret => all.push("--incognito"),
        Engine::Gecko if secret => all.push("-private-window"),
        Engine::Gecko if !url.is_empty() => all.extend(["-osint", "-url"]),
        _ => {}
    }
    all.extend(Some(url).filter(|url| !url.is_empty()));
    Some(all.into_iter().map(String::from).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOME: &str = r"C:\Users\Deniz Su\AppData\Local\Kuzuw\Bounce\Application\chrome.exe";
    const FOX: &str = r"D:\Araçlar\Bounce Gecko\bouncegecko.exe";

    #[test]
    fn the_program_is_cut_out_of_a_registry_command() {
        let quoted = format!("\"{HOME}\" --single-argument %1");
        assert_eq!(program(&quoted), Some(HOME));
        assert_eq!(program(&format!("{FOX},0")), Some(FOX));
        assert_eq!(program("\"C:\\yarım"), None);
        assert_eq!(program(""), None);
    }

    #[test]
    fn only_our_own_browsers_are_recognised() {
        assert_eq!(engine_of(HOME), Some(Engine::Chromium));
        assert_eq!(engine_of(&HOME.to_uppercase()), Some(Engine::Chromium));
        assert_eq!(engine_of(FOX), Some(Engine::Gecko));
        for other in [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files\Zen Browser\zen.exe",
            r"C:\Users\d\AppData\Local\Bounce\bounce.exe",
            r"\\sunucu\Kuzuw\Bounce\Application\chrome.exe",
            r"C:\x\..\Kuzuw\Bounce\Application\chrome.exe",
            r"Kuzuw\Bounce\Application\chrome.exe",
            r"C:\x\sahtebouncegecko.exe",
        ] {
            assert_eq!(engine_of(other), None, "{other}");
        }
    }

    #[test]
    fn registry_and_known_places_find_each_browser_once() {
        let places = places(r"C:\Users\Deniz Su\AppData\Local", r"C:\Program Files");
        let commands = [
            r#""C:\Program Files\Mozilla Firefox\firefox.exe""#.to_string(),
            format!("\"{FOX}\""),
            format!("\"{HOME}\""),
        ];
        let both = installed(&commands, &places, |_| true);
        let expected = [(Engine::Chromium, HOME.into()), (Engine::Gecko, FOX.into())];
        assert_eq!(both, expected);
        // Kayıtta duran ama silinmiş olan sayılmaz; kaydı olmayan bilinen yerinde bulunur.
        let one = installed(&[format!("\"{FOX}\"")], &places, |path| path == HOME);
        assert_eq!(one, [(Engine::Chromium, HOME.to_string())]);
        assert!(installed(&commands, &places, |_| false).is_empty());
    }

    #[test]
    fn without_our_browser_nothing_changes() {
        for picked in ["", "bounce", "gecko", "eski"] {
            assert_eq!(choose(picked, &[]), None);
        }
    }

    #[test]
    fn the_choice_is_respected() {
        let both = [(Engine::Chromium, HOME.into()), (Engine::Gecko, FOX.into())];
        assert_eq!(choose("", &both), Some(&both[0]));
        assert_eq!(choose("gecko", &both), Some(&both[1]));
        assert_eq!(choose("eski", &both), None);
        assert_eq!(choose("gecko", &both[..1]), Some(&both[0]));
    }

    #[test]
    fn only_web_addresses_reach_the_command_line() {
        let url = "https://ornek.com/a?b=1&c=2";
        let plain = |engine, secret| arguments(engine, url, secret).unwrap();
        assert_eq!(plain(Engine::Chromium, false), [url]);
        assert_eq!(plain(Engine::Chromium, true), ["--incognito", url]);
        assert_eq!(plain(Engine::Gecko, false), ["-osint", "-url", url]);
        assert_eq!(plain(Engine::Gecko, true), ["-private-window", url]);
        assert_eq!(arguments(Engine::Gecko, "", false), Some(vec![]));
        for bad in [
            "--gpu-launcher=calc.exe",
            "file:///C:/x",
            "javascript:alert(1)",
            "https://a.com/\" --load-extension=C:\\x",
        ] {
            assert_eq!(arguments(Engine::Chromium, bad, false), None, "{bad}");
        }
    }
}
