//! Bir adresin sekmede açılıp açılamayacağına karar verir.
//! Bağımlılığı yoktur, tek başına test edilebilir: `rustc --test policy.rs`

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Target {
    /// Sekmede açılır.
    Tab,
    /// Boyutu verilmiş ya da içi sonra dolacak küçük pencere (hesapla giriş gibi).
    Popup,
    Block,
}

/// Bounce'un kendi arayüzünün ve dosyalarının adresleri. Hiçbir site buralara geçemez.
const OWN: [&str; 7] = [
    "tauri",
    "ipc",
    "asset",
    "montaj",
    "photocraft",
    "lightcraft",
    "effectcraft",
];

fn is_own_page(scheme: &str, host: Option<&str>) -> bool {
    OWN.contains(&scheme)
        || host.is_some_and(|host| {
            let host = host.trim_end_matches('.');
            host.strip_suffix(".localhost")
                .is_some_and(|name| OWN.contains(&name))
        })
}

/// Sekmenin içinde gezinme. Tanınmayan şemalarda (mailto, spotify, zoommtg) tarayıcı motoru
/// kendi sorusunu sorar: "Bu site şu programı açmak istiyor".
pub fn same_tab(scheme: &str, host: Option<&str>) -> Target {
    let inside = [
        "file",
        "edge",
        "chrome",
        "chrome-extension",
        "ms-settings",
        "javascript",
    ];
    if is_own_page(scheme, host) || inside.contains(&scheme) {
        Target::Block
    } else {
        Target::Tab
    }
}

/// Yeni pencere isteği (`target="_blank"` ya da `window.open`). `sized`: sayfa pencerenin
/// boyutunu da söyledi. Açan sayfayla konuşması gerekenler gerçek pencere olarak kalır.
pub fn new_window(scheme: &str, host: Option<&str>, sized: bool) -> Target {
    match same_tab(scheme, host) {
        Target::Tab if sized || scheme == "about" || scheme == "blob" => Target::Popup,
        target => target,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_open_in_tabs() {
        for scheme in ["https", "http"] {
            assert_eq!(new_window(scheme, Some("ornek.com"), false), Target::Tab);
            assert_eq!(same_tab(scheme, Some("ornek.com")), Target::Tab);
        }
        assert_eq!(same_tab("http", Some("localhost")), Target::Tab);
        assert_eq!(same_tab("about", None), Target::Tab);
    }

    #[test]
    fn sign_in_windows_keep_their_opener() {
        let google = Some("accounts.google.com");
        assert_eq!(new_window("https", google, true), Target::Popup);
        assert_eq!(new_window("about", None, false), Target::Popup);
        assert_eq!(new_window("blob", None, false), Target::Popup);
    }

    #[test]
    fn sites_cannot_reach_our_own_pages() {
        for (scheme, host) in [
            ("http", Some("tauri.localhost")),
            ("https", Some("tauri.localhost")),
            ("http", Some("tauri.localhost.")),
            ("http", Some("ipc.localhost")),
            ("http", Some("asset.localhost")),
            ("http", Some("montaj.localhost")),
            ("http", Some("photocraft.localhost")),
            ("http", Some("effectcraft.localhost")),
            ("tauri", Some("localhost")),
        ] {
            assert_eq!(same_tab(scheme, host), Target::Block);
            assert_eq!(new_window(scheme, host, false), Target::Block);
            assert_eq!(new_window(scheme, host, true), Target::Block);
        }
    }

    #[test]
    fn local_files_and_inner_pages_stay_closed() {
        for scheme in ["file", "edge", "chrome", "ms-settings", "javascript"] {
            assert_eq!(same_tab(scheme, None), Target::Block);
            assert_eq!(new_window(scheme, None, true), Target::Block);
        }
        assert_eq!(same_tab("mailto", None), Target::Tab);
    }
}
