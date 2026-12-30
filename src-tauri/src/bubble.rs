//! Uzantının düğmesine basınca çubuğun altında açılan kutusu (Bitwarden kasası gibi). WebView2'de
//! bunun hazır karşılığı yoktur; uzantının kendi sayfası küçük bir sekme olarak açılır.

use std::{
    sync::{
        atomic::{AtomicU32, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

use serde::Deserialize;
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl,
};

use crate::{extensions, pop, privacy, tabs};

/// Kapanan kutunun adı hemen boşalmaz; art arda açılanlar çakışmasın diye her birinin sırası vardır.
const NAME: &str = "uzanti";
static TURN: AtomicU32 = AtomicU32::new(0);
/// Son kutunun açıldığı an. Eskisi kapanınca odak bir an siteye döner; yenisi bununla kapanmasın.
static BORN: Mutex<Option<Instant>> = Mutex::new(None);
const SETTLE: Duration = Duration::from_millis(1200);

#[derive(Deserialize)]
pub struct Place {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

/// Kutu ayrı bir sayfa olduğu için uzantı "öndeki sekme" diye kutunun kendisini görürdü. Ona, arkadaki
/// site gösterilir: Bitwarden doğru siteyi doldurur, uBlock doğru sayfanın sayılarını yazar.
const BEHIND: &str = r#"(() => {
  const tabs = globalThis.chrome?.tabs, site = SITE;
  if (!tabs?.query || window.top !== window) return;
  const ask = tabs.query.bind(tabs), bare = (url) => (url ?? '').split('#')[0];
  const pick = (all) => all.find((one) => one.url === site) ?? all.find((one) => bare(one.url) === bare(site));
  // Eski düzende sorular söz (promise) döndürmez; ikisi de geri çağrıyla çalışır.
  const query = (what, done) => {
    const got = new Promise((tell) => (what?.active ? ask({}, (all) => { const one = pick(all); if (one) tell([one]); else ask(what, tell); }) : ask(what, tell)));
    if (typeof done !== 'function') return got;
    got.then(done);
  };
  try { Object.defineProperty(tabs, 'query', { value: query, configurable: true, writable: true }); } catch { tabs.query = query; }
  // uBlock'un ayar ve günlük sayfaları arka plandan değil doğrudan istenir; hangi pencerede açılacağı şaşmaz.
  if (location.pathname.endsWith('/popup-fenix.html')) window.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link || link.origin !== location.origin || !/^\/(dashboard|logger-ui)\.html$/.test(link.pathname)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const tab = new URLSearchParams(location.search).get('tabId');
    window.open(link.getAttribute('href') === 'logger-ui.html#_' && tab ? link.href + tab : link.href);
  }, true);
  // uBlock hangi sekmeye bakacağını adresinden okur.
  if (location.pathname.endsWith('/popup-fenix.html') && !location.search) ask({}, (all) => { const one = pick(all); if (one) location.replace(`?tabId=${one.id}`); });
})()"#;

/// Uzantının kutusu, `options` ise ayar sayfası.
#[tauri::command]
pub async fn bubble_show(
    app: AppHandle,
    id: String,
    options: bool,
    place: Place,
) -> Result<(), String> {
    let url = extensions::address(&app, &id, options)
        .ok_or("Uzantı daha hazır değil. Birkaç saniye sonra yeniden dene.")?;
    open(app, &url, place)
}

/// Uzantının kendi açmak istediği sayfası (uBlock'un ayar tablosu gibi).
#[tauri::command]
pub async fn bubble_page(app: AppHandle, url: String, place: Place) -> Result<(), String> {
    open(app, &url, place)
}

/// Uzantı yeni sayfa açmak istedi. Siteler sekmede, kendi sayfaları kutuda açılır.
pub fn wants(app: &AppHandle, url: &tauri::Url) {
    if extensions::owns(url) {
        let _ = app.emit_to("ui", "plug-page", url.as_str());
    } else if matches!(url.scheme(), "https" | "http") {
        let _ = app.emit_to("ui", "open-link", url.as_str());
    }
}

fn open(app: AppHandle, url: &str, place: Place) -> Result<(), String> {
    let url: tauri::Url = url.parse().map_err(|_| "Uzantının sayfası açılamadı")?;
    if !extensions::owns(&url) {
        return Err("Bu adres bir uzantının değil".into());
    }
    *BORN.lock().unwrap() = Some(Instant::now());
    close(&app);
    let name = format!("{NAME}{}", TURN.fetch_add(1, Ordering::Relaxed));
    let site = tabs::address_now(&app).unwrap_or_default();
    let behind = BEHIND.replace("SITE", &serde_json::Value::from(site).to_string());
    let window = app.get_window("main").ok_or("Pencere yok")?;
    let root = url.host_str().unwrap_or_default().to_string();
    let opener = app.clone();
    let builder = WebviewBuilder::new(name, WebviewUrl::External(url))
        .additional_browser_args(privacy::ARGUMENTS)
        .background_color(tabs::BACKGROUND)
        .browser_extensions_enabled(true)
        .initialization_script(behind)
        // Uzantının kutusu kendi sayfalarında kalır; bağlantıları sekmede açılır.
        .on_navigation(move |url| {
            url.scheme() == "chrome-extension" && url.host_str() == Some(root.as_str())
        })
        .on_new_window(move |url, _| {
            wants(&opener, &url);
            NewWindowResponse::Deny
        });
    let zoom = tabs::scale(&app);
    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(place.left * zoom, place.top * zoom),
            LogicalSize::new(place.width * zoom, place.height * zoom),
        )
        .map_err(|error| error.to_string())?;
    pop::raise(&webview, 10.0 * zoom);
    let _ = webview.set_focus();
    *BORN.lock().unwrap() = Some(Instant::now());
    Ok(())
}

fn close(app: &AppHandle) -> bool {
    let mut any = false;
    for (name, webview) in app.webviews() {
        if name.starts_with(NAME) {
            any |= webview.close().is_ok();
        }
    }
    any
}

pub fn hide(app: &AppHandle) {
    if close(app) {
        let _ = app.emit_to("ui", "bubble-gone", ());
    }
}

/// Siteye tıklanınca. Kutu daha yeni açıldıysa odak onun yüzünden oynamıştır.
pub fn focus_left(app: &AppHandle) {
    let fresh = BORN.lock().unwrap().is_some_and(|at| at.elapsed() < SETTLE);
    if !fresh {
        hide(app);
    }
}

#[tauri::command(async)]
pub fn bubble_hide(app: AppHandle) {
    hide(&app);
}
