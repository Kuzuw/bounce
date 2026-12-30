//! Sekmelerden inen dosyalar. İndirmeyi tarayıcı motoru yapar; ilerlemeyi arayüz gösterir.

use std::{fs, path::PathBuf};

use tauri::{AppHandle, Manager};

use crate::{
    library::{self, Watch},
    store::Store,
};

#[cfg(windows)]
mod imp {
    use std::{
        cell::{Cell, RefCell},
        collections::HashMap,
        time::{Duration, Instant, SystemTime, UNIX_EPOCH},
    };

    use serde_json::json;
    use tauri::{AppHandle, Emitter};
    use webview2_com::{
        take_pwstr, BytesReceivedChangedEventHandler,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2DownloadOperation, ICoreWebView2DownloadStartingEventArgs,
            COREWEBVIEW2_DOWNLOAD_STATE, COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED,
            COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED,
        },
        StateChangedEventHandler,
    };
    use windows_core::PWSTR;

    thread_local! {
        /// Süren indirmeler. WebView2 nesneleri yalnızca ana iş parçacığında kullanılabilir.
        static RUNNING: RefCell<HashMap<String, ICoreWebView2DownloadOperation>> = RefCell::default();
    }

    fn tell(app: &AppHandle, id: &str, one: &ICoreWebView2DownloadOperation) {
        let (mut state, mut got, mut total) = (COREWEBVIEW2_DOWNLOAD_STATE::default(), 0, 0);
        let (mut path, mut url) = (PWSTR::null(), PWSTR::null());
        let (path, url) = unsafe {
            let _ = one.State(&mut state);
            let _ = one.BytesReceived(&mut got);
            let _ = one.TotalBytesToReceive(&mut total);
            let _ = one.ResultFilePath(&mut path);
            let _ = one.Uri(&mut url);
            (take_pwstr(path), take_pwstr(url))
        };
        let state = match state {
            COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED => "done",
            COREWEBVIEW2_DOWNLOAD_STATE_INTERRUPTED => "stopped",
            _ => "going",
        };
        let news = json!({ "id": id, "path": path, "url": url, "state": state, "got": got, "total": total });
        let _ = app.emit_to("ui", "download", news);
    }

    pub fn follow(
        app: &AppHandle,
        args: &ICoreWebView2DownloadStartingEventArgs,
    ) -> windows_core::Result<()> {
        unsafe {
            let one = args.DownloadOperation()?;
            // Motorun kendi indirme kutusu açılmasın; yeri ve adı Windows'un İndirilenler'i.
            args.SetHandled(true)?;
            let now = SystemTime::now().duration_since(UNIX_EPOCH);
            let id = now.unwrap_or_default().as_micros().to_string();
            tell(app, &id, &one);

            let mut token = 0;
            let (mine, name) = (app.clone(), id.clone());
            let last = Cell::new(Instant::now());
            let handler = BytesReceivedChangedEventHandler::create(Box::new(move |one, _| {
                if let Some(one) = one.filter(|_| last.get().elapsed() > Duration::from_millis(250))
                {
                    last.set(Instant::now());
                    tell(&mine, &name, &one);
                }
                Ok(())
            }));
            one.add_BytesReceivedChanged(&handler, &mut token)?;

            let (mine, name) = (app.clone(), id.clone());
            let handler = StateChangedEventHandler::create(Box::new(move |one, _| {
                if let Some(one) = one {
                    tell(&mine, &name, &one);
                    let mut state = COREWEBVIEW2_DOWNLOAD_STATE::default();
                    if one.State(&mut state).is_ok()
                        && state == COREWEBVIEW2_DOWNLOAD_STATE_COMPLETED
                    {
                        RUNNING.with_borrow_mut(|all| all.remove(&name));
                    }
                }
                Ok(())
            }));
            one.add_StateChanged(&handler, &mut token)?;
            RUNNING.with_borrow_mut(|all| all.insert(id, one));
        }
        Ok(())
    }

    pub fn act(id: &str, action: &str) {
        RUNNING.with_borrow(|all| {
            if let Some(one) = all.get(id) {
                let _ = unsafe {
                    match action {
                        "stop" => one.Cancel(),
                        "pause" => one.Pause(),
                        _ => one.Resume(),
                    }
                };
            }
        });
    }
}

#[cfg(windows)]
pub use imp::follow;

/// "stop", "pause" ya da "resume".
#[tauri::command]
pub fn download_act(app: AppHandle, id: String, action: String) -> Result<(), String> {
    #[cfg(windows)]
    app.run_on_main_thread(move || imp::act(&id, &action))
        .map_err(|error| error.to_string())?;
    #[cfg(not(windows))]
    let _ = (app, id, action);
    Ok(())
}

/// İnen dosyayı Windows'un o iş için seçtiği programla açar.
/// Program ve betikler açılmaz: onu kullanıcı klasöründen kendisi yapar.
#[tauri::command(async)]
pub fn download_open(path: PathBuf) -> Result<(), String> {
    const RISKY: [&str; 22] = [
        "exe", "msi", "msix", "appx", "bat", "cmd", "com", "scr", "pif", "ps1", "vbs", "vbe", "js",
        "jse", "wsf", "wsh", "hta", "lnk", "reg", "jar", "cpl", "url",
    ];
    let kind = path.extension().and_then(|kind| kind.to_str());
    if kind.is_none_or(|kind| RISKY.contains(&kind.to_lowercase().as_str())) {
        return library::track_reveal(path);
    }
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|error| error.to_string())
}

/// İnen şarkıyı kütüphaneye alır: Müzik klasöründe Bounce'un kendi yerine kopyalar.
#[tauri::command(async)]
pub fn download_keep(app: AppHandle, path: PathBuf) -> Result<PathBuf, String> {
    let said = |error: std::io::Error| format!("Kütüphaneye alınamadı: {error}");
    let music = app.path().audio_dir().map_err(|error| error.to_string())?;
    let folder = music.join("Bounce İndirilenler");
    fs::create_dir_all(&folder).map_err(said)?;
    let name = path.file_name().ok_or("Dosya adı yok")?;
    let to = folder.join(name);
    if !to.exists() {
        fs::copy(&path, &to).map_err(said)?;
    }
    let settings = app.state::<Store>().settings();
    if !settings.folders.iter().any(|one| folder.starts_with(one)) {
        app.state::<Store>()
            .update(|settings| settings.folders.push(folder));
        app.state::<Watch>().refresh(&app);
    }
    Ok(to)
}
