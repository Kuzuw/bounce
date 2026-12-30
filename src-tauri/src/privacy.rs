//! Gizlilik: motorun kendiliğinden yaptığı bildirimler, siteler arası izleme ve sitelere özel izinler.
//! Reklam ve izleyici engelleme uzantıdadır (extensions.rs, uzantilar/kalkan). Gizli sekmeye uzantı
//! girmez: orada aynı kuralların siteye bakanları ile takip eki silme burada uygulanır.

use std::{
    collections::HashSet,
    sync::{atomic::AtomicBool, Arc, OnceLock, RwLock},
};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, State, Webview};

use crate::{
    extensions,
    store::{Settings, Store},
    tabs,
};

/// Motorun ek ayarları. Aynı profili paylaşan bütün sayfalara harfi harfine aynısı verilmelidir,
/// yoksa WebView2 açılmaz. İlk iki satır wry'ın kendi verdikleridir; burası onların yerine geçer.
/// Gerisi: çökme dökümü ve ağ hata raporu gitmez, tıklanan bağlantı ayrıca bildirilmez, görüşme
/// (WebRTC) yalnızca dışarıya bakan adresi kullanır.
pub const ARGUMENTS: &str = concat!(
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    " --autoplay-policy=no-user-gesture-required",
    " --disable-breakpad",
    " --disable-domain-reliability",
    " --no-pings",
    " --force-webrtc-ip-handling-policy=default_public_interface_only",
);

pub static RULES: &str = include_str!("../uzantilar/kalkan/kurallar.json");
pub static PRIVACY: &str = include_str!("../uzantilar/kalkan/gizlilik.json");
/// Sayfaya "verilerimi satma" isteğini söyleyen satır.
pub static WISH: &str = include_str!("../uzantilar/kalkan/istek.js");

fn parsed(text: &str) -> Vec<Value> {
    serde_json::from_str(text).unwrap_or_default()
}

fn words(list: &Value) -> impl Iterator<Item = String> + '_ {
    let list = list.as_array().into_iter().flatten();
    list.filter_map(|one| one.as_str().map(Into::into))
}

/// Uzantının kurallarından yalnızca "bu siteye hiç gitme" diyenler. İlk gizli sekmede bir kez okunur.
fn blocked() -> &'static HashSet<String> {
    static ALL: OnceLock<HashSet<String>> = OnceLock::new();
    ALL.get_or_init(|| {
        let rules = parsed(RULES);
        let plain = rules.iter().filter(|rule| {
            let about = rule["condition"].as_object();
            rule["action"]["type"] == "block"
                && about.is_some_and(|about| {
                    about
                        .keys()
                        .all(|key| key == "requestDomains" || key == "domainType")
                })
        });
        plain
            .flat_map(|rule| words(&rule["condition"]["requestDomains"]))
            .collect()
    })
}

/// Bağlantılara takip için eklenen adlar.
fn tails() -> &'static HashSet<String> {
    static ALL: OnceLock<HashSet<String>> = OnceLock::new();
    ALL.get_or_init(|| {
        let rules = parsed(PRIVACY);
        let cut = rules.iter().flat_map(|rule| {
            words(&rule["action"]["redirect"]["transform"]["queryTransform"]["removeParams"])
        });
        cut.collect()
    })
}

/// Adresin takip ekleri silinmiş hali; silinecek bir şey yoksa boş. Gerisine dokunulmaz.
fn stripped(url: &str) -> Option<String> {
    let (whole, hash) = url.split_at(url.find('#').unwrap_or(url.len()));
    let (page, query) = whole.split_once('?')?;
    let all: Vec<&str> = query.split('&').collect();
    let good: Vec<&str> = all
        .iter()
        .filter(|one| !tails().contains(one.split('=').next().unwrap_or_default()))
        .copied()
        .collect();
    if good.len() == all.len() {
        return None;
    }
    let mark = if good.is_empty() { "" } else { "?" };
    Some(format!("{page}{mark}{}{hash}", good.join("&")))
}

fn within(host: &str, site: &str) -> bool {
    host.strip_suffix(site)
        .is_some_and(|rest| rest.is_empty() || rest.ends_with('.'))
}

/// `top` sayfası açıkken `host`a gidilmesin mi? Sitenin kendisi hiç engellenmez.
fn refused(host: &str, top: &str) -> bool {
    let mut rest = host;
    loop {
        if blocked().contains(rest) {
            return !within(top, rest);
        }
        match rest.split_once('.') {
            Some((_, wider)) => rest = wider,
            None => return false,
        }
    }
}

/// Engelleyici uzantının manifest'indeki adı.
const SHIELD_NAME: &str = "Bounce Kalkan";

/// Gizli sekmelerin her istekte baktığı ayar; dosyadan okunmaz.
#[derive(Default)]
struct Watch {
    on: bool,
    free: Vec<String>,
}
static WATCH: RwLock<Option<Arc<Watch>>> = RwLock::new(None);

/// Engelleyici ya da izinli siteler değişince çağrılır.
pub fn refresh(settings: &Settings) {
    let watch = Watch {
        on: !settings
            .extensions_off
            .iter()
            .any(|name| name == SHIELD_NAME),
        free: settings.shield_free.clone(),
    };
    *WATCH.write().unwrap_or_else(|broken| broken.into_inner()) = Some(Arc::new(watch));
}

/// Bu sayfada engelleme açık mı?
fn guarded(top: &str) -> bool {
    let watch = WATCH.read().unwrap_or_else(|broken| broken.into_inner());
    watch
        .as_ref()
        .is_some_and(|watch| watch.on && !watch.free.iter().any(|site| within(top, site)))
}

#[cfg(windows)]
mod imp {
    use std::{
        cell::RefCell,
        rc::Rc,
        sync::{
            atomic::{AtomicBool, Ordering},
            Arc,
        },
    };

    use tauri::{Url, Webview};
    use webview2_com::{
        take_pwstr,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2, ICoreWebView2Profile3, ICoreWebView2_13, ICoreWebView2_2,
            ICoreWebView2_22, COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_BALANCED,
            COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_STRICT, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
        },
        NavigationStartingEventHandler, WebResourceRequestedEventHandler,
    };
    use windows_core::{Interface, BOOL, HSTRING, PWSTR};

    pub fn guard(webview: &Webview, strict: bool) {
        let _ = webview.with_webview(move |webview| unsafe {
            let profile = webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_13>())
                .and_then(|core| core.Profile())
                .and_then(|profile| profile.cast::<ICoreWebView2Profile3>());
            if let Ok(profile) = profile {
                let _ = profile.SetPreferredTrackingPreventionLevel(if strict {
                    COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_STRICT
                } else {
                    COREWEBVIEW2_TRACKING_PREVENTION_LEVEL_BALANCED
                });
            }
        });
    }

    fn host(url: &str) -> String {
        let url = Url::parse(url).ok();
        url.and_then(|url| url.host_str().map(Into::into))
            .unwrap_or_default()
    }

    pub fn shelter(webview: &Webview, first: &str, held: Arc<AtomicBool>) {
        let first = first.to_string();
        let _ = webview.with_webview(move |webview| unsafe {
            if let Ok(core) = webview.controller().CoreWebView2() {
                let ready = listen(&core, first.clone()).is_ok();
                // Durdurma daha gelmediyse ilk sayfayı `listen` açar.
                if held.load(Ordering::SeqCst) || !ready {
                    let _ = core.Navigate(&HSTRING::from(first));
                }
            }
        });
    }

    unsafe fn listen(core: &ICoreWebView2, first: String) -> windows_core::Result<()> {
        unsafe {
            let environment = core.cast::<ICoreWebView2_2>()?.Environment()?;
            let top = Rc::new(RefCell::new(host(&first)));

            let mine = top.clone();
            let handler = NavigationStartingEventHandler::create(Box::new(move |core, args| {
                let (Some(core), Some(args)) = (core, args) else {
                    return Ok(());
                };
                let mut url = PWSTR::null();
                args.Uri(&mut url)?;
                let url = take_pwstr(url);
                if url == super::WAIT {
                    args.SetCancel(true)?;
                    return core.Navigate(&HSTRING::from(first.as_str()));
                }
                let to = host(&url);
                // Form gönderiliyorsa dokunulmaz: baştan açılınca içindekiler kaybolurdu.
                let mut form = BOOL::default();
                let headers = args.RequestHeaders()?;
                let _ = headers.Contains(&HSTRING::from("Content-Type"), &mut form);
                if let Some(clean) = super::stripped(&url) {
                    if super::guarded(&to) && !form.as_bool() {
                        args.SetCancel(true)?;
                        return core.Navigate(&HSTRING::from(clean));
                    }
                }
                *mine.borrow_mut() = to;
                Ok(())
            }));
            core.add_NavigationStarting(&handler, &mut 0)?;

            let (all, kinds) = (
                HSTRING::from("*"),
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            );
            let context = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
            match core.cast::<ICoreWebView2_22>() {
                Ok(new) => {
                    new.AddWebResourceRequestedFilterWithRequestSourceKinds(&all, context, kinds)?
                }
                Err(_) => core.AddWebResourceRequestedFilter(&all, context)?,
            }
            let handler = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let request = args.Request()?;
                let mut url = PWSTR::null();
                request.Uri(&mut url)?;
                let to = host(&take_pwstr(url));
                let top = top.borrow();
                // Bounce'un kendi haberleşmesi ".localhost" ile biter.
                if to.is_empty() || to.ends_with("localhost") || !super::guarded(&top) {
                    return Ok(());
                }
                if super::refused(&to, &top) {
                    let (why, none) = (HSTRING::from("Blocked"), HSTRING::new());
                    let answer = environment.CreateWebResourceResponse(None, 403, &why, &none)?;
                    return args.SetResponse(&answer);
                }
                let headers = request.Headers()?;
                headers.SetHeader(&HSTRING::from("Sec-GPC"), &HSTRING::from("1"))
            }));
            core.add_WebResourceRequested(&handler, &mut 0)
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn guard(_: &tauri::Webview, _: bool) {}
    pub fn shelter(_: &tauri::Webview, _: &str, _: super::Arc<super::AtomicBool>) {}
}

/// Gizli sekme önce buraya gönderilir; istek hiç yola çıkmadan durdurulur ve yerine ilk sayfa açılır.
pub const WAIT: &str = "http://bekle.localhost/";

/// Gizli sekmenin engelleyicisi. Yerleşince `first` açılır, böylece ilk istek de korunur.
/// `held`: `WAIT` engelleyici yerleşmeden durduruldu mu?
pub fn shelter(webview: &Webview, first: &str, held: Arc<AtomicBool>) {
    imp::shelter(webview, first, held);
}

/// Siteler arası izleme düzeyi profilindir: arayüzden bir kez ayarlamak bütün sekmelere yeter.
/// Gizli sekmelerin profili ayrıdır ve hep sıkıdır.
pub fn guard(webview: &Webview, strict: bool) {
    imp::guard(webview, strict);
}

#[derive(Serialize)]
pub struct Privacy {
    strict: bool,
    /// Engellemenin kapatıldığı siteler.
    free: Vec<String>,
    /// Reklamı kim engelliyor: "kalkan", "ublock" ya da "yok".
    blocker: &'static str,
    /// Şifreleri kim saklıyor: "bounce", "bitwarden" ya da "yok".
    passwords: String,
}

#[tauri::command]
pub fn privacy_get(store: State<'_, Store>) -> Privacy {
    let settings = store.settings();
    Privacy {
        strict: settings.strict,
        blocker: match (
            settings.other_blocker,
            settings.extensions_off.iter().any(|one| one == SHIELD_NAME),
        ) {
            (true, _) => "ublock",
            (_, true) => "yok",
            _ => "kalkan",
        },
        passwords: match settings.passwords_here() {
            true => "bounce".into(),
            false => settings.passwords,
        },
        free: settings.shield_free,
    }
}

#[tauri::command(async)]
pub fn privacy_strict(app: AppHandle, store: State<'_, Store>, on: bool) {
    store.update(|settings| settings.strict = on);
    if let Some(ui) = tabs::ui(&app) {
        guard(&ui, on);
    }
}

fn host_of(text: &str) -> Option<String> {
    let host = text.trim().to_ascii_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host);
    let fine = |c: char| c.is_ascii_alphanumeric() || c == '.' || c == '-';
    (!host.is_empty() && host.len() < 254 && host.chars().all(fine)).then(|| host.into())
}

/// Bir sitede reklam ve izleyici engellemeyi kapatır ya da yeniden açar. Sayfa yenilenince geçerli olur.
#[tauri::command(async)]
pub fn shield_site(
    app: AppHandle,
    store: State<'_, Store>,
    host: String,
    on: bool,
) -> Result<(), String> {
    let host = host_of(&host).ok_or("Site adı geçersiz")?;
    store.update(|settings| {
        settings.shield_free.retain(|one| *one != host);
        if !on {
            settings.shield_free.push(host);
        }
    });
    extensions::prepare(&app);
    if let Some(ui) = tabs::ui(&app) {
        extensions::apply(&app, &ui);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tails_are_cut() {
        let cut = |url| stripped(url).unwrap_or_default();
        assert_eq!(
            cut("https://a.com/x?utm_source=q&q=a%20b+c&fbclid=1#son"),
            "https://a.com/x?q=a%20b+c#son"
        );
        assert_eq!(cut("https://a.com/?gclid=1"), "https://a.com/");
        assert_eq!(cut("https://a.com/?q=utm_source"), "");
        assert_eq!(cut("https://a.com/#?utm_source=1"), "");
    }

    #[test]
    fn trackers_are_refused_elsewhere() {
        assert!(blocked().len() > 50_000 && tails().len() > 30);
        assert!(refused("sb.scorecardresearch.com", "ornek.com"));
        assert!(!refused(
            "scorecardresearch.com",
            "www.scorecardresearch.com"
        ));
        assert!(!refused("soundcloud.com", "ornek.com"));
        assert!(within("a.ornek.com", "ornek.com") && !within("kornek.com", "ornek.com"));
    }

    #[test]
    fn hosts_are_plain_names() {
        assert_eq!(host_of("www.Ornek.com").as_deref(), Some("ornek.com"));
        assert_eq!(host_of("a.com\"]"), None);
        assert_eq!(host_of(""), None);
    }
}
