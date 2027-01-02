#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod accounts;
mod audio;
mod browsers;
mod bubble;
mod chrome;
mod craft;
mod diary;
mod disk;
mod downloads;
mod embed;
mod extensions;
mod face;
mod fonts;
mod handover;
mod home;
mod ideas;
mod library;
mod lynx;
mod lyrics;
mod media;
mod mini;
mod montage;
mod mp3;
mod net;
mod policy;
mod pop;
mod privacy;
#[cfg(windows)]
mod registry;
mod saver;
mod shop;
mod soundcloud;
mod store;
mod tabs;
mod update;
mod watch;
mod web;
mod youtube;

use std::{sync::Once, time::Duration};

use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    window::WindowBuilder,
    App, AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize,
    WebviewUrl, Window, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use store::{Placement, Store};

/// Arayüzün adresi.
const HOME: &str = if cfg!(windows) {
    "http://tauri.localhost/index.html"
} else {
    "tauri://localhost/index.html"
};

const HIDDEN_ARG: &str = "--hidden";

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        // Önce pencere gelsin, sayfa hemen arkasından uyansın.
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        tabs::set_background(app, false);
    }
}

fn hide(window: &Window) {
    let _ = window.hide();
    tabs::set_background(window.app_handle(), true);
}

/// Öndeyse gizler, arkadaysa veya gizliyse öne getirir.
fn toggle_main(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        if window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false) {
            hide(&window);
        } else {
            show_main(app);
        }
    }
}

fn toggle_mini(app: &AppHandle) {
    mini::toggle(app);
    show_main(app);
}

/// Nerede olursan ol fikir defterini açar ve kaydı başlatır.
fn new_idea(app: &AppHandle) {
    show_main(app);
    let _ = app.emit_to("ui", "idea-now", ());
}

/// Kayıtlı yer, o ekran hâlâ takılıysa ve mantıksal piksele çevrilmiş olarak.
fn saved_place(app: &App) -> Option<(Placement, f64)> {
    let place = app.state::<Store>().settings().window?;
    let monitor = app.available_monitors().ok()?.into_iter().find(|monitor| {
        let PhysicalPosition { x, y } = *monitor.position();
        let PhysicalSize { width, height } = *monitor.size();
        place.x < x + width as i32
            && place.x + place.width as i32 > x
            && place.y < y + height as i32
            && place.y + place.height as i32 > y
    })?;
    let scale = monitor.scale_factor();
    (place.width > 0 && place.height > 0).then_some((place, scale))
}

fn remember_place(window: &Window) {
    let store = window.state::<Store>();
    let maximized = window.is_maximized().unwrap_or(false);
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    store.update(|settings| match &mut settings.window {
        // Ekranı kaplarken eski boyut saklı kalır, küçültünce oraya dönülür.
        Some(place) if maximized => place.maximized = true,
        slot => {
            *slot = Some(Placement {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
                maximized,
            });
        }
    });
}

/// Kapanmadan önce toplanacaklar.
fn leave(app: &AppHandle) {
    app.state::<lyrics::Job>().stop();
    app.state::<media::Media>().quit();
    mini::restore(app);
    embed::free_all(app);
    if let Some(window) = app.get_window("main") {
        remember_place(&window);
    }
}

fn quit(app: &AppHandle) {
    leave(app);
    app.exit(0);
}

/// `quiet`: açılışın sebebi başka tarayıcıya geçen bir bağlantıydı, pencere tepside bekler.
fn create_window(app: &App, quiet: bool) -> tauri::Result<()> {
    let hidden = quiet || std::env::args().any(|arg| arg == HIDDEN_ARG);
    let builder = WindowBuilder::new(app, "main")
        .title("Bounce")
        .min_inner_size(400.0, 480.0)
        .theme(Some(tauri::Theme::Dark))
        .background_color(tabs::BACKGROUND)
        // Koyu pencere hemen görünür, WebView2 arkadan hazırlanır.
        .visible(!hidden);
    // Trafik ışıkları kalır, başlık çubuğunun yerine sekme şeridi gelir.
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    let window = match saved_place(app) {
        Some((place, scale)) => builder
            .inner_size(
                f64::from(place.width) / scale,
                f64::from(place.height) / scale,
            )
            .position(f64::from(place.x) / scale, f64::from(place.y) / scale)
            .maximized(place.maximized),
        None => match app.primary_monitor()? {
            // Küçük ekranda pencere görev çubuğunun altına taşmaz.
            Some(monitor) => {
                let (area, scale) = (monitor.work_area(), monitor.scale_factor());
                let room: LogicalSize<f64> = area.size.to_logical(scale);
                let corner: LogicalPosition<f64> = area.position.to_logical(scale);
                let width = room.width.min(1280.0);
                let height = room.height.min(860.0);
                builder.inner_size(width, height).position(
                    corner.x + (room.width - width) / 2.0,
                    corner.y + (room.height - height) / 2.0,
                )
            }
            None => builder.inner_size(1280.0, 860.0).center(),
        },
    }
    .build()?;
    chrome::start(&window);

    let size: LogicalSize<f64> = window.inner_size()?.to_logical(window.scale_factor()?);
    let opener = app.handle().clone();
    let language = told_language().map(|one| {
        format!(
            "window.BOUNCE_LANG = '{one}'; for (const kind of ['error', 'unhandledrejection']) addEventListener(kind, (event) => {{ const box = document.createElement('pre'); box.style.cssText = 'position:fixed;left:0;bottom:0;z-index:99999;background:#fff;color:#c00;font-size:13px;white-space:pre-wrap'; const what = event.reason ?? event.error ?? event.message ?? event.target?.src; box.textContent = `${{what}} ${{what?.stack ?? ''}} ${{event.filename ?? ''}}:${{event.lineno ?? ''}}`; document.documentElement.append(box); }}, true)"
        )
    });
    let ui = WebviewBuilder::new("ui", WebviewUrl::App("index.html".into()))
        .initialization_script(language.unwrap_or_default())
        .initialization_script(test_page())
        .additional_browser_args(privacy::ARGUMENTS)
        .background_color(tabs::BACKGROUND)
        // Aynı profili paylaşan bütün sekmelerde aynı olmalı, yoksa sekme açılmaz.
        .browser_extensions_enabled(true)
        // Uzantıların açtığı sayfalar da buradan gelir.
        .on_new_window(move |url, _features| {
            bubble::wants(&opener, &url);
            NewWindowResponse::Deny
        })
        // Uzantılar profile arayüz geldikten sonra yerleşir; ikisi aynı anda işe girişmesin.
        .on_page_load(|webview, page| {
            static ONCE: Once = Once::new();
            if page.event() == PageLoadEvent::Finished {
                ONCE.call_once(|| {
                    let strict = webview.state::<Store>().settings().strict;
                    privacy::guard(&webview, strict);
                    extensions::apply(webview.app_handle(), &webview);
                });
            }
        })
        // Arayüz hep kendi sayfalarında kalır.
        .on_navigation(|url| url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri");
    let ui = window.add_child(ui, LogicalPosition::new(0.0, 0.0), size)?;
    watch::revive(&ui);
    insist(app.handle().clone());
    if hidden {
        saver::set_background(&ui, true);
    }
    Ok(())
}

/// WebView2 çok seyrek de olsa ilk sayfayı hiç göstermiyor. Boş pencere kalmasın diye
/// arayüzden ses gelene kadar sayfa yeniden istenir.
fn insist(app: AppHandle) {
    std::thread::spawn(move || {
        for seconds in [7, 12, 20] {
            std::thread::sleep(Duration::from_secs(seconds));
            let (false, Some(ui)) = (web::is_ready(&app), tabs::ui(&app)) else {
                return;
            };
            diary::note("arayüz gelmedi, yeniden isteniyor");
            if let Ok(home) = HOME.parse() {
                let _ = ui.navigate(home);
            }
        }
    });
}

/// Sınamalar arayüzü bilinen bir dilde açar; makinenin dili ne olursa olsun.
fn told_language() -> Option<String> {
    let told = std::env::var("BOUNCE_DIL").ok()?;
    matches!(told.as_str(), "tr" | "en").then_some(told)
}

/// Mac'te sayfanın içine dışarıdan bakılamıyor; sınama betiğini Bounce kendisi yükler.
fn test_page() -> String {
    let path = std::env::var_os("BOUNCE_SINAMA").filter(|_| cfg!(target_os = "macos"));
    path.and_then(|path| std::fs::read_to_string(path).ok())
        .unwrap_or_default()
}

/// Arayüz açılınca dilini bildirir; tepsi menüsü sonraki açılışta o dilde kurulur.
#[tauri::command(async)]
fn language_set(app: AppHandle, language: String) -> Result<(), String> {
    if !matches!(language.as_str(), "tr" | "en") {
        return Err("Dil geçersiz".into());
    }
    let store = app.state::<Store>();
    if store.settings().language != language {
        store.update(|settings| settings.language = language);
    }
    Ok(())
}

fn create_tray(app: &App) -> tauri::Result<()> {
    let language = told_language().unwrap_or(app.state::<Store>().settings().language);
    let word = |turkish: &'static str, english: &'static str| match language.as_str() {
        "en" => english,
        _ => turkish,
    };
    let keys = app.state::<Store>().settings().keys;
    let show = MenuItem::with_id(
        app,
        "show",
        word("Göster / gizle", "Show / hide"),
        true,
        Some(&keys.toggle),
    )?;
    let mini = CheckMenuItem::with_id(
        app,
        "mini",
        word("Mini pencere (hep üstte)", "Mini window (always on top)"),
        true,
        false,
        Some(&keys.mini),
    )?;
    let idea = MenuItem::with_id(
        app,
        "idea",
        word("Fikir kaydet", "Record an idea"),
        true,
        Some(&keys.idea),
    )?;
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        word("Windows ile başlat", "Start with Windows"),
        true,
        app.autolaunch().is_enabled().unwrap_or(false),
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "quit", word("Çıkış", "Quit"), true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[&show, &mini, &idea, &autostart, &separator, &quit_item],
    )?;
    app.manage(KeyLabels {
        toggle: show.clone(),
        mini: mini.clone(),
        idea,
    });
    app.manage(mini::Mini::new(mini));

    let mut tray = TrayIconBuilder::with_id(face::TRAY)
        .tooltip("Bounce")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            // Menü açılınca pencere odağı kaybeder, bu yüzden yalnızca görünürlüğe bakılır.
            "show" => match app.get_window("main") {
                Some(window) if window.is_visible().unwrap_or(false) => hide(&window),
                _ => show_main(app),
            },
            "mini" => toggle_mini(app),
            "idea" => new_idea(app),
            "autostart" => {
                let launcher = app.autolaunch();
                let _ = if launcher.is_enabled().unwrap_or(false) {
                    launcher.disable()
                } else {
                    launcher.enable()
                };
                // İşaret, isteneni değil gerçek durumu göstersin.
                let _ = autostart.set_checked(launcher.is_enabled().unwrap_or(false));
            }
            "quit" => quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Tepsi menüsünde kısayolların yazdığı satırlar.
struct KeyLabels {
    toggle: MenuItem<tauri::Wry>,
    mini: CheckMenuItem<tauri::Wry>,
    idea: MenuItem<tauri::Wry>,
}

fn register(app: &AppHandle, keys: &str, run: fn(&AppHandle)) -> bool {
    app.global_shortcut()
        .on_shortcut(keys, move |app, _, event| {
            if event.state == ShortcutState::Pressed {
                run(app);
            }
        })
        .is_ok()
}

/// Kısayolu başka bir program almışsa uygulama yine de açılır, menü çalışmaya devam eder.
fn register_shortcuts(app: &App) {
    let keys = app.state::<Store>().settings().keys;
    register(app.handle(), &keys.toggle, toggle_main);
    register(app.handle(), &keys.mini, toggle_mini);
    register(app.handle(), &keys.idea, new_idea);
}

/// Kısayolu değiştirir; yenisi alınamazsa eskisi yerinde kalır.
#[tauri::command(async)]
fn keys_set(app: AppHandle, id: String, keys: String) -> Result<(), String> {
    let now = app.state::<Store>().settings().keys;
    let (old, run): (String, fn(&AppHandle)) = match id.as_str() {
        "toggle" => (now.toggle, toggle_main as fn(&AppHandle)),
        "mini" => (now.mini, toggle_mini as fn(&AppHandle)),
        "idea" => (now.idea, new_idea as fn(&AppHandle)),
        _ => return Err("Bilinmeyen kısayol".into()),
    };
    if keys == old {
        return Ok(());
    }
    if !register(&app, &keys, run) {
        return Err("Bu kısayolu başka bir program kullanıyor, başka bir tane dene".into());
    }
    let _ = app.global_shortcut().unregister(old.as_str());
    let labels = app.state::<KeyLabels>();
    let _ = match id.as_str() {
        "toggle" => labels.toggle.set_accelerator(Some(&keys)),
        "idea" => labels.idea.set_accelerator(Some(&keys)),
        _ => labels.mini.set_accelerator(Some(&keys)),
    };
    app.state::<Store>().update(|settings| match id.as_str() {
        "toggle" => settings.keys.toggle = keys,
        "idea" => settings.keys.idea = keys,
        _ => settings.keys.mini = keys,
    });
    Ok(())
}

/// Komutların çoğu iş bitene kadar bir iş parçacığını tutar (curl, dosya, ses çözümleme).
/// Varsayılan sayı çekirdek kadardır; az çekirdekte birkaç yavaş iş bütün uygulamayı bekletirdi.
const WORKERS: &str = "16";

fn main() {
    std::env::set_var("TOKIO_WORKER_THREADS", WORKERS);
    tauri::Builder::default()
        // Tek kopya eklentisi ilk sırada olmalı.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !web::arrive(app, &args) {
                show_main(app);
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN_ARG]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .register_asynchronous_uri_scheme_protocol("montaj", montage::serve)
        .register_asynchronous_uri_scheme_protocol("photocraft", craft::photocraft)
        .register_asynchronous_uri_scheme_protocol("lightcraft", craft::lightcraft)
        .register_asynchronous_uri_scheme_protocol("effectcraft", craft::effectcraft)
        .manage(audio::Cache::default())
        .manage(embed::Guests::default())
        .manage(library::Watch::default())
        .manage(accounts::Accounts::default())
        .manage(update::Updates::default())
        .manage(lyrics::Job::default())
        .manage(media::Media::default())
        .manage(tabs::Tabs::default())
        .manage(pop::Pop::default())
        .manage(web::Links::default())
        .invoke_handler(tauri::generate_handler![
            keys_set,
            language_set,
            tabs::settings_get,
            tabs::tab_open,
            tabs::tab_show,
            tabs::tab_close,
            tabs::tab_act,
            tabs::tab_style,
            tabs::tab_frame,
            tabs::tab_full,
            tabs::tab_outside,
            tabs::ui_zoom,
            chrome::window_act,
            pop::pop_show,
            pop::pop_hide,
            pop::pop_now,
            pop::pop_pick,
            watch::browser_forget,
            downloads::download_act,
            downloads::download_open,
            downloads::download_keep,
            web::suggest,
            web::site_icon,
            web::favourites_import,
            web::links_waiting,
            web::things_waiting,
            web::browser_default,
            browsers::browsers_get,
            browsers::browsers_pick,
            browsers::browsers_open,
            handover::handover_make,
            handover::handover_clear,
            library::folder_add,
            library::folder_remove,
            library::tracks_list,
            library::track_analyze,
            library::track_audio,
            library::track_phrases,
            library::project_load,
            library::project_save,
            mp3::track_export,
            mp3::sound_level,
            library::track_reveal,
            library::file_read,
            library::file_save,
            library::media_allow,
            library::media_pick,
            library::folder_pick,
            library::media_folder,
            library::clip_fetch,
            library::clip_cancel,
            library::stock_search,
            library::link_open,
            library::song_echoes,
            library::sound_pick,
            store::data_load,
            store::data_save,
            library::file_write,
            library::take_sync,
            library::takes_folder,
            fonts::fonts_list,
            fonts::font_read,
            fonts::font_add,
            fonts::font_save,
            fonts::font_remove,
            lyrics::lyrics_status,
            lyrics::lyrics_download,
            lyrics::lyrics_start,
            lyrics::lyrics_align,
            lyrics::lyrics_cancel,
            lyrics::stems_export,
            lyrics::parts_export,
            lyrics::engine_check,
            disk::storage_get,
            disk::storage_set,
            disk::model_remove,
            media::media_status,
            media::media_setup,
            media::media_stop,
            media::media_choose,
            media::media_look,
            media::media_make,
            montage::montage_status,
            montage::montage_download,
            montage::montage_remove,
            montage::montage_folder,
            montage::montage_media,
            montage::montage_read,
            montage::montage_open,
            montage::montage_save,
            montage::montage_export,
            embed::guest_place,
            embed::guest_state,
            embed::guest_inside,
            embed::guest_close,
            lynx::lynx_status,
            lynx::lynx_download,
            lynx::lynx_remove,
            lynx::lynx_pick,
            lynx::lynx_open,
            craft::craft_status,
            craft::craft_download,
            craft::craft_remove,
            craft::craft_media,
            craft::craft_read,
            craft::craft_folder,
            library::page_open,
            library::cover_save,
            library::cover_load,
            accounts::login_cancel,
            soundcloud::sc_me,
            soundcloud::sc_connect,
            soundcloud::sc_disconnect,
            soundcloud::sc_call,
            soundcloud::sc_sound,
            soundcloud::sc_bytes,
            soundcloud::sc_upload,
            soundcloud::sc_upload_stop,
            youtube::yt_channels,
            youtube::yt_connect,
            youtube::yt_remove,
            youtube::yt_upload,
            youtube::yt_stop,
            ideas::ideas_folder,
            ideas::idea_midi,
            ideas::idea_remove,
            extensions::extensions_list,
            extensions::extension_set,
            shop::shop_list,
            shop::shop_get,
            shop::blocker_set,
            bubble::bubble_show,
            bubble::bubble_page,
            bubble::bubble_hide,
            face::face_set,
            tabs::passwords_set,
            privacy::privacy_get,
            privacy::privacy_strict,
            privacy::shield_site,
            extensions::extension_add,
            update::update_state,
            update::update_check,
            update::update_fetch,
            update::update_install,
            diary::diary_note,
            diary::diary_facts,
            home::home_state,
            home::home_move,
        ])
        .setup(|app| {
            embed::rescue();
            home::settle(app.handle());
            diary::open(app.handle());
            app.manage(Store::open(app.path().app_data_dir()?));
            extensions::prepare(app.handle());
            let args: Vec<String> = std::env::args().collect();
            let quiet = web::arrive(app.handle(), &args);
            web::keep_known(app.handle());
            browsers::keep_door(app.handle());
            handover::forget_old(app.handle());
            create_window(app, quiet)?;
            create_tray(app)?;
            face::wear(app.handle(), false);
            shop::keep_fresh(app.handle().clone());
            register_shortcuts(app);
            tabs::start_sleep_timer(app.handle().clone());
            audio::start_rest_timer(app.handle().clone());
            library::start_reminders(app.handle().clone());
            // Klasör izleyici açılışı bekletmesin.
            let handle = app.handle().clone();
            std::thread::spawn(move || handle.state::<library::Watch>().refresh(&handle));
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                if !mini::is_active(window.app_handle()) {
                    remember_place(window);
                }
                hide(window);
                // Tepside beklerken çözülmüş şarkılar bellekte durmasın.
                window.state::<audio::Cache>().clear();
            }
            WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
                tabs::layout(window);
            }
            WindowEvent::Moved(_) | WindowEvent::Focused(true) => {
                embed::arrange(window.app_handle());
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("Bounce başlatılamadı")
        .run(|_app, _event| {
            // Mac'te pencere kapanınca program Dock'ta kalır; simgesine basınca geri gelir.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main(_app);
            }
        });
}
