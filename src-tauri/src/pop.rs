//! Sekmenin üstünde açılan küçük kutu: adres önerileri, menüler, indirilenler. Açık sayfa arayüzün
//! üstünde durduğu için menüler onun altında kalırdı; bu kutu ikisinin de üstünde ayrı bir sayfadır.

use std::sync::Mutex;

use serde::Deserialize;
use serde_json::Value;
use tauri::{
    webview::WebviewBuilder, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State,
    Webview, WebviewUrl,
};

use crate::{embed, tabs};

#[derive(Default)]
pub struct Pop {
    /// Kutunun şu an gösterdiği; sayfası yeni açılıyorsa gelip buradan alır.
    shown: Mutex<Value>,
    /// Aynı anda iki kez kurulmasın.
    making: tauri::async_runtime::Mutex<()>,
}

#[derive(Clone, Copy, Deserialize)]
pub struct Place {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

fn put(app: &AppHandle, webview: &Webview, place: Place) {
    let zoom = tabs::scale(app);
    let _ = webview.set_zoom(zoom);
    let _ = webview.set_position(LogicalPosition::new(place.left * zoom, place.top * zoom));
    let _ = webview.set_size(LogicalSize::new(place.width * zoom, place.height * zoom));
    let _ = webview.show();
    raise(webview, 10.0 * zoom);
}

/// Yeni açılan sekmeler kutunun üstüne çıkmış olabilir; öne alır ve köşelerini yuvarlar.
#[cfg(windows)]
pub fn raise(webview: &Webview, corner: f64) {
    use windows::Win32::{
        Foundation::{HWND, RECT},
        Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn},
        UI::{
            HiDpi::GetDpiForWindow,
            WindowsAndMessaging::{
                GetClientRect, SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            },
        },
    };
    let _ = webview.with_webview(move |webview| unsafe {
        let mut hwnd = HWND::default();
        if webview.controller().ParentWindow(&mut hwnd).is_err() {
            return;
        }
        let still = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
        let _ = SetWindowPos(hwnd, Some(HWND_TOP), 0, 0, 0, 0, still);
        let mut size = RECT::default();
        if GetClientRect(hwnd, &mut size).is_ok() {
            let round = (corner * 2.0 * f64::from(GetDpiForWindow(hwnd)) / 96.0) as i32;
            let shape = CreateRoundRectRgn(0, 0, size.right + 1, size.bottom + 1, round, round);
            SetWindowRgn(hwnd, Some(shape), true);
        }
    });
}
#[cfg(not(windows))]
pub fn raise(_: &Webview, _: f64) {}

/// Kutuyu gösterir ya da açıksa içini değiştirir. Yazı yazılan yerden odağı almaz.
#[tauri::command]
pub async fn pop_show(
    app: AppHandle,
    pop: State<'_, Pop>,
    place: Place,
    data: Value,
) -> Result<(), String> {
    *pop.shown.lock().unwrap() = data.clone();
    embed::cover(&app, true);
    let _one = pop.making.lock().await;
    // Beklerken kapatılmış olabilir.
    if pop.shown.lock().unwrap().is_null() {
        return Ok(());
    }
    if let Some(webview) = app.get_webview("pop") {
        let _ = app.emit_to("pop", "pop", data);
        put(&app, &webview, place);
        return Ok(());
    }
    let window = app.get_window("main").ok_or("Pencere yok")?;
    let builder = WebviewBuilder::new("pop", WebviewUrl::App("pop.html".into()))
        .additional_browser_args(crate::privacy::ARGUMENTS)
        .background_color(tabs::BACKGROUND)
        .browser_extensions_enabled(true)
        .focused(false)
        .on_navigation(|url| url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri");
    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(place.left, place.top),
            LogicalSize::new(place.width, place.height),
        )
        .map_err(|error| error.to_string())?;
    put(&app, &webview, place);
    Ok(())
}

pub fn hide(app: &AppHandle) {
    let was = std::mem::take(&mut *app.state::<Pop>().shown.lock().unwrap());
    embed::cover(app, false);
    if let Some(webview) = app.get_webview("pop").filter(|_| !was.is_null()) {
        let _ = webview.hide();
        let _ = app.emit_to("ui", "pop-gone", ());
    }
}

#[tauri::command(async)]
pub fn pop_hide(app: AppHandle) {
    hide(&app);
}

/// Kutunun sayfası açılınca ne göstereceğini sorar.
#[tauri::command]
pub fn pop_now(pop: State<'_, Pop>) -> Value {
    pop.shown.lock().unwrap().clone()
}

/// Kutuda bir satır seçildi; ne yapılacağına arayüz karar verir.
#[tauri::command]
pub fn pop_pick(app: AppHandle, pick: Value) {
    let _ = app.emit_to("ui", "pop-pick", pick);
}
