//! Tarayıcı sekmeleri. Arayüz pencerenin tamamını kaplar; açık sekme onun üst çubuğunun
//! altına, üstüne gelecek şekilde yerleşir. Listeyi ve sırayı arayüz tutar, burada
//! yalnızca açık sayfalar vardır.

use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    window::Color,
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, Url, Webview, WebviewUrl,
    Window,
};

use crate::{
    bubble, embed, extensions, fonts,
    policy::{self, Target},
    pop, privacy, saver,
    store::{Settings, Skin, Store},
    watch,
};

pub const BACKGROUND: Color = Color(20, 21, 26, 255);
/// Arayüz ölçüsünü söyleyene kadar sekme şeridi ile adres çubuğunun yüksekliği.
const TOP: f64 = 80.0;
const SLEEP_AFTER: Duration = Duration::from_secs(5 * 60);
/// Bundan uzun CSS (içinde arka plan resmi var) büyük görünüm sayılır.
const BIG_LOOK: usize = 40_000;

#[derive(Default)]
pub struct Tabs {
    active: Mutex<Option<String>>,
    /// Arayüzün sekmenin üstünde tuttuğu yer.
    top: Mutex<Option<f64>>,
    /// Sekmenin sağında Bounce'un paneli için bırakılan genişlik.
    side: Mutex<f64>,
    /// Solda dik duran sekme listesinin genişliği.
    left: Mutex<f64>,
    /// Arayüzün büyütmesi; çubuk da onunla büyür. 0: henüz değişmedi.
    zoom: Mutex<f64>,
    /// Tam ekranda çubuk da görünmez.
    full: Mutex<bool>,
    /// Arka plana geçme anı; uyutulunca kayıttan çıkar.
    idle: Mutex<HashMap<String, Instant>>,
}

/// Arayüzün verdiği kısa ad; başka bir pencerenin adına dönüşemez.
fn label(id: &str) -> Option<String> {
    let fine = !id.is_empty() && id.len() <= 16 && id.bytes().all(|b| b.is_ascii_alphanumeric());
    fine.then(|| format!("tab-{id}"))
}

fn page(app: &AppHandle, id: &str) -> Option<Webview> {
    app.get_webview(&label(id)?)
}

pub fn ui(app: &AppHandle) -> Option<Webview> {
    app.get_webview("ui")
}

fn active(app: &AppHandle) -> Option<Webview> {
    let id = app.state::<Tabs>().active.lock().unwrap().clone();
    page(app, &id?)
}

/// Arayüzün üstünde açık bir site var mı?
pub fn in_front(app: &AppHandle) -> bool {
    active(app).is_some()
}

/// Öndeki sitenin adresi.
pub fn address_now(app: &AppHandle) -> Option<String> {
    Some(active(app)?.url().ok()?.into())
}

/// Arayüzün büyütmesi.
pub fn scale(app: &AppHandle) -> f64 {
    match *app.state::<Tabs>().zoom.lock().unwrap() {
        zoom if zoom > 0.0 => zoom,
        _ => 1.0,
    }
}

/// Pencere boyutu değişince arayüzü ve açık sekmeyi yeniden yerleştirir.
pub fn layout(window: &Window) {
    let (Ok(size), Ok(scale_factor)) = (window.inner_size(), window.scale_factor()) else {
        return;
    };
    let size: LogicalSize<f64> = size.to_logical(scale_factor);
    let app = window.app_handle();
    if let Some(ui) = ui(app) {
        let _ = ui.set_size(size);
    }
    if let Some(tab) = active(app) {
        let (tabs, zoom) = (app.state::<Tabs>(), scale(app));
        let (top, side, left) = if *tabs.full.lock().unwrap() {
            (0.0, 0.0, 0.0)
        } else {
            let top = tabs.top.lock().unwrap().unwrap_or(TOP);
            let (side, left) = (*tabs.side.lock().unwrap(), *tabs.left.lock().unwrap());
            (top * zoom, side * zoom, left * zoom)
        };
        let _ = tab.set_position(LogicalPosition::new(left, top));
        let _ = tab.set_size(LogicalSize::new(
            (size.width - side - left).max(1.0),
            (size.height - top).max(1.0),
        ));
    }
    embed::arrange(app);
}

fn arrange(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        layout(&window);
    }
}

/// Sayfaya görünümü giydiren betik. Kurucu stil sayfası kullanır, sitenin kendi
/// güvenlik kuralı buna karışmaz. Bounce kapanmadan yapılan değişiklik sitenin
/// kendi kaydında durur ki sayfa değişince de geçerli olsun.
const WEAR: &str = r#"(() => {
  if (window.top !== window || window.__bounceGorunum) return;
  const key = 'bounce-gorunum', sheet = new CSSStyleSheet();
  const all = BAKED, host = location.hostname.replace(/^www\./, '');
  let look = all[Object.keys(all).find((one) => host === one || host.endsWith('.' + one))] ?? { at: 0, css: '' };
  try { const kept = JSON.parse(localStorage.getItem(key)); if (kept && kept.at > look.at) look = kept; } catch {}
  const put = () => { if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; };
  const wear = (next) => { sheet.replaceSync(next.css); put(); };
  wear(look);
  addEventListener('DOMContentLoaded', put);
  addEventListener('load', put);
  // Yazı tipi dosyadan değil bellekten açılır; sitenin güvenlik kuralı buna da karışmaz.
  const faces = new Set();
  Object.defineProperty(window, '__bounceYazi', { value(name, data) {
    if (faces.has(name)) return;
    faces.add(name);
    const bytes = Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (letter) => letter.charCodeAt(0));
    new FontFace('Bounce ' + name, bytes, { weight: '100 900' }).load().then((face) => document.fonts.add(face), () => {});
  } });
  Object.defineProperty(window, '__bounceGorunum', { value(next) { wear(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch {} } });
})()"#;

/// Bütün sitelerin görünümleri: sayfa hangi siteye giderse onunkini giyer.
fn wardrobe(store: &Store) -> String {
    let all = store.skins();
    // Resimli görünüm büyüktür: her sayfaya taşınmaz, sayfa açılınca verilir ve sitenin kendi kaydında durur.
    let looks = all.iter().map(|(host, skin)| {
        let big = skin.css.len() > BIG_LOOK;
        let (at, css) = if big {
            (0, "")
        } else {
            (skin.at, skin.css.as_str())
        };
        (host.clone(), serde_json::json!({ "at": at, "css": css }))
    });
    serde_json::Value::Object(looks.collect()).to_string()
}

fn dress(skin: &Skin) -> String {
    serde_json::json!({ "at": skin.at, "css": skin.css }).to_string()
}

/// Görünümün yazı tiplerini açık sayfaya verir.
fn send_fonts(webview: &Webview, families: &[String]) {
    for family in families.iter().take(4) {
        if let Some(data) = fonts::embedded(webview.app_handle(), family) {
            let name = serde_json::Value::from(family.as_str());
            let _ = webview.eval(format!("window.__bounceYazi?.({name}, \"{data}\")"));
        }
    }
}

/// Sıfır, büyütmeye hiç dokunulmadığı anlamına gelir.
fn set_zoom(webview: &Webview, percent: f64) {
    if percent > 0.0 {
        let _ = webview.set_zoom(percent.clamp(50.0, 200.0) / 100.0);
    }
}

/// Adresin sitesine seçilmiş görünüm.
fn skin_of(store: &Store, url: &Url) -> Option<Skin> {
    let host = url.host_str()?;
    let host = host.strip_prefix("www.").unwrap_or(host);
    let all = store.skins();
    all.iter()
        .find(|(one, _)| {
            host == one
                || host
                    .strip_suffix(one.as_str())
                    .is_some_and(|rest| rest.ends_with('.'))
        })
        .map(|(_, skin)| skin.clone())
}

/// Görünümü o sitenin açık sekmelerinde hemen değiştirir; kaydı arayüz `skins` olarak yapar.
#[tauri::command]
pub fn tab_style(app: AppHandle, id: String, skin: Skin) -> Result<(), String> {
    let Some(webview) = page(&app, &id) else {
        return Ok(());
    };
    send_fonts(&webview, &skin.fonts);
    set_zoom(&webview, skin.zoom);
    webview
        .eval(format!("window.__bounceGorunum?.({})", dress(&skin)))
        .map_err(|error| error.to_string())
}

/// Arayüzün yazı ve düğme boyutu.
#[tauri::command]
pub fn ui_zoom(app: AppHandle, tabs: State<'_, Tabs>, scale: f64) -> Result<(), String> {
    let scale = scale.clamp(0.7, 1.6);
    *tabs.zoom.lock().unwrap() = scale;
    if let Some(ui) = ui(&app) {
        ui.set_zoom(scale).map_err(|error| error.to_string())?;
    }
    arrange(&app);
    Ok(())
}

/// Sekmenin üstünde, sağında ve solunda Bounce'a kalan yer.
#[tauri::command]
pub fn tab_frame(
    app: AppHandle,
    tabs: State<'_, Tabs>,
    top: Option<f64>,
    side: Option<f64>,
    left: Option<f64>,
) {
    if let Some(left) = left {
        *tabs.left.lock().unwrap() = left.clamp(0.0, 600.0);
    }
    if let Some(top) = top {
        *tabs.top.lock().unwrap() = Some(top.clamp(0.0, 300.0));
    }
    if let Some(side) = side {
        *tabs.side.lock().unwrap() = side.clamp(0.0, 600.0);
    }
    arrange(&app);
}

/// Tam ekran: sitenin videosu isteyince ya da F11 ile.
pub fn set_full(app: &AppHandle, on: bool) {
    let tabs = app.state::<Tabs>();
    if std::mem::replace(&mut *tabs.full.lock().unwrap(), on) == on {
        return;
    }
    if let Some(window) = app.get_window("main") {
        let _ = window.set_fullscreen(on);
    }
    arrange(app);
    let _ = app.emit_to("ui", "full", on);
}

#[tauri::command(async)]
pub fn tab_full(app: AppHandle, on: Option<bool>) {
    let now = *app.state::<Tabs>().full.lock().unwrap();
    set_full(&app, on.unwrap_or(!now));
}

/// Şifreleri kim saklasın. "bounce": Windows'un kasasında, "bitwarden": uzantısı, "yok": kimse.
#[tauri::command(async)]
pub fn passwords_set(app: AppHandle, store: State<'_, Store>, who: String) -> Result<(), String> {
    if !["bounce", "bitwarden", "yok"].contains(&who.as_str()) {
        return Err("Bilinmeyen seçenek".into());
    }
    store.update(|settings| settings.passwords = who);
    let keep = store.settings().passwords_here();
    for (name, webview) in app.webviews() {
        if name.starts_with("tab-") {
            watch::passwords(&webview, keep);
        }
    }
    Ok(())
}

/// Pencere tepsiye inince ya da geri gelince görünen her şeyi uyarlar.
pub fn set_background(app: &AppHandle, background: bool) {
    pop::hide(app);
    embed::background(app, background);
    for webview in active(app).into_iter().chain(ui(app)) {
        saver::set_background(&webview, background);
    }
}

/// Beş dakikadır bakılmayan ve ses çalmayan sekmeleri uyutur.
pub fn start_sleep_timer(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(60));
        let state = app.state::<Tabs>();
        let tired: Vec<String> = state
            .idle
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, since)| since.elapsed() >= SLEEP_AFTER)
            .map(|(id, _)| id.clone())
            .collect();
        for id in tired {
            if let Some(tab) = page(&app, &id) {
                saver::sleep_if_silent(&tab);
            }
        }
    });
}

fn address(text: &str) -> Result<Url, String> {
    let url: Url = text.parse().map_err(|_| "Adres geçersiz".to_string())?;
    match policy::same_tab(url.scheme(), url.host_str()) {
        Target::Block => Err("Bu adres sekmede açılamaz".into()),
        _ => Ok(url),
    }
}

fn create(window: &Window, id: &str, url: Url, secret: bool) -> Result<Webview, String> {
    let name = label(id).ok_or("Sekme adı geçersiz")?;
    let (app, opener) = (window.app_handle().clone(), id.to_string());
    let first = url.to_string();
    // Gizli sekmenin ilk sayfası, engelleyicisi yerleşince açılır (bkz. privacy::shelter).
    let held = Arc::new(AtomicBool::new(false));
    let seen = held.clone();
    let start = if secret && cfg!(windows) {
        address(privacy::WAIT)?
    } else {
        url
    };
    let builder = WebviewBuilder::new(name, WebviewUrl::External(start)).additional_browser_args(privacy::ARGUMENTS)
        // İlk sayfa gelene kadar koyu; sonra her tarayıcıdaki gibi beyaz (bkz. watch.rs).
        .background_color(BACKGROUND)
        // Dosya sürükleyince Tauri değil, sitenin kendisi karşılasın.
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(true)
        .browser_extensions_enabled(true)
        .incognito(secret)
        .initialization_script(WEAR.replace("BAKED", &wardrobe(&window.state::<Store>())))
        // Sayfa her açıldığında yazı tipleri yeniden verilir. İlk anda sayfa hazır
        // değilse bitince bir daha denenir; aynı yazı tipi iki kez açılmaz.
        .on_page_load(move |webview, page| {
            if let Some(skin) = skin_of(&webview.state::<Store>(), page.url()) {
                send_fonts(&webview, &skin.fonts);
                set_zoom(&webview, skin.zoom);
                if skin.css.len() > BIG_LOOK {
                    let _ = webview.eval(format!("window.__bounceGorunum?.({})", dress(&skin)));
                }
            }
        })
        .on_navigation(move |url| {
            if url.as_str() == privacy::WAIT {
                seen.store(true, Ordering::SeqCst);
                return false;
            }
            policy::same_tab(url.scheme(), url.host_str()) != Target::Block
        })
        .on_new_window(move |url, features| {
            // Uzantının kendi sayfası sekmede değil, kutusunda açılır.
            if extensions::owns(&url) {
                bubble::wants(&app, &url);
                return NewWindowResponse::Deny;
            }
            match policy::new_window(url.scheme(), url.host_str(), features.size().is_some()) {
                Target::Popup => NewWindowResponse::Allow,
                Target::Tab => {
                    let behind = watch::wants_background();
                    let request = serde_json::json!({ "url": url.as_str(), "opener": opener, "behind": behind });
                    let _ = app.emit_to("ui", "tab-new", request);
                    NewWindowResponse::Deny
                }
                Target::Block => NewWindowResponse::Deny,
            }
        });
    let builder = if secret {
        builder.initialization_script_for_all_frames(privacy::WISH)
    } else {
        builder
    };
    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(0.0, TOP),
            LogicalSize::new(1.0, 1.0),
        )
        .map_err(|error| error.to_string())?;
    let keep = !secret && window.state::<Store>().settings().passwords_here();
    watch::start(&webview, id, keep);
    if secret {
        privacy::guard(&webview, true);
        privacy::shelter(&webview, &first, held);
    }
    Ok(webview)
}

/// Öndeki sekmeyi değiştirir; `id` boşsa hepsi gizlenir ve Bounce'un kendi sayfası görünür.
fn bring(app: &AppHandle, id: Option<String>) {
    let tabs = app.state::<Tabs>();
    let previous = std::mem::replace(&mut *tabs.active.lock().unwrap(), id.clone());
    if id.is_none() {
        set_full(app, false);
    }
    if let Some(webview) = id.as_deref().and_then(|id| page(app, id)) {
        tabs.idle
            .lock()
            .unwrap()
            .remove(id.as_deref().unwrap_or_default());
        arrange(app);
        saver::set_background(&webview, false);
        let _ = webview.show();
        let _ = webview.set_focus();
    } else if let Some(ui) = ui(app) {
        let _ = ui.set_focus();
    }
    if let Some(old) = previous.filter(|old| Some(old) != id.as_ref()) {
        if let Some(webview) = page(app, &old) {
            let _ = webview.hide();
            saver::set_background(&webview, true);
            tabs.idle.lock().unwrap().insert(old, Instant::now());
        }
    }
}

/// Sekmeyi açar. `behind`: arkada açılsın, önündeki değişmesin.
// Eşzamansız olmalı: Windows'ta ana iş parçacığından sekme oluşturmak kilitlenir.
#[tauri::command]
pub async fn tab_open(
    app: AppHandle,
    id: String,
    url: String,
    behind: bool,
    secret: bool,
) -> Result<(), String> {
    let window = app.get_window("main").ok_or("Pencere yok")?;
    let url = address(&url)?;
    match page(&app, &id) {
        Some(webview) => webview.navigate(url).map_err(|error| error.to_string())?,
        None => {
            let webview = create(&window, &id, url, secret)?;
            if behind {
                let _ = webview.hide();
                saver::set_background(&webview, true);
                let tabs = app.state::<Tabs>();
                tabs.idle.lock().unwrap().insert(id.clone(), Instant::now());
            }
        }
    }
    if !behind {
        bring(&app, Some(id));
    }
    Ok(())
}

#[tauri::command]
pub async fn tab_show(app: AppHandle, id: Option<String>) -> Result<(), String> {
    bring(&app, id);
    Ok(())
}

/// Sekmeyi kapatır: sesi susar, belleği boşalır.
#[tauri::command]
pub async fn tab_close(app: AppHandle, id: String) -> Result<(), String> {
    let tabs = app.state::<Tabs>();
    tabs.idle.lock().unwrap().remove(&id);
    let front = {
        let mut active = tabs.active.lock().unwrap();
        let front = active.as_ref() == Some(&id);
        if front {
            *active = None;
        }
        front
    };
    if front {
        set_full(&app, false);
    }
    if let Some(webview) = page(&app, &id) {
        let _ = webview.close();
    }
    Ok(())
}

#[tauri::command]
pub fn tab_act(app: AppHandle, id: String, action: String) -> Result<(), String> {
    let webview = page(&app, &id).ok_or("Sekme açık değil")?;
    match action.as_str() {
        "focus" => webview.set_focus().map_err(|error| error.to_string()),
        "print" => webview.print().map_err(|error| error.to_string()),
        "back" | "forward" | "reload" | "fresh" | "stop" | "mute" | "larger" | "smaller"
        | "normal" | "inspect" => {
            watch::act(&webview, &action);
            Ok(())
        }
        _ => Err("Bilinmeyen işlem".into()),
    }
}

/// Sayfayı bilgisayarın varsayılan tarayıcısında açar (Google girişi gömülü motoru reddederse).
#[tauri::command]
pub fn tab_outside(url: String) -> Result<(), String> {
    let url = address(&url)?;
    if !["http", "https"].contains(&url.scheme()) {
        return Err("Bu adres dışarıda açılamaz".into());
    }
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn settings_get(store: State<'_, Store>) -> Settings {
    store.settings()
}
