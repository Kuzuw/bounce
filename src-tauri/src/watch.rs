//! Sekmede olanları arayüze bildirir: başlık, adres, simge, yükleniyor mu, ses var mı, tam ekran,
//! indirmeler. Sayfa öndeyken basılan tarayıcı kısayolları da buradan arayüze gider.

use tauri::Webview;

#[cfg(windows)]
mod imp {
    use bounce_core::digest::base64url;
    use serde_json::{json, Value};
    use tauri::{AppHandle, Emitter, Manager, Webview};
    use webview2_com::{
        take_pwstr, AcceleratorKeyPressedEventHandler, CallDevToolsProtocolMethodCompletedHandler,
        ContainsFullScreenElementChangedEventHandler, ContentLoadingEventHandler,
        DocumentTitleChangedEventHandler, DownloadStartingEventHandler, FaviconChangedEventHandler,
        FocusChangedEventHandler, GetFaviconCompletedHandler, HistoryChangedEventHandler,
        IsDocumentPlayingAudioChangedEventHandler,
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2, ICoreWebView2Controller, ICoreWebView2Controller2,
            ICoreWebView2Settings4, ICoreWebView2_13, ICoreWebView2_15, ICoreWebView2_4,
            ICoreWebView2_8, COREWEBVIEW2_COLOR, COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG,
            COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
            COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN, COREWEBVIEW2_PROCESS_FAILED_KIND,
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
        },
        NavigationCompletedEventHandler, NavigationStartingEventHandler, ProcessFailedEventHandler,
        SourceChangedEventHandler, WindowCloseRequestedEventHandler,
    };
    use windows::Win32::{
        System::Com::IStream,
        UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, GetKeyState, VK_CONTROL, VK_MBUTTON, VK_MENU, VK_SHIFT,
        },
    };
    use windows_core::{Interface, BOOL, PWSTR};

    use crate::{diary, downloads, tabs};

    fn text(read: impl FnOnce(*mut PWSTR) -> windows_core::Result<()>) -> String {
        let mut text = PWSTR::null();
        match read(&mut text) {
            Ok(()) => take_pwstr(text),
            Err(_) => String::new(),
        }
    }

    fn truth(read: impl FnOnce(*mut BOOL) -> windows_core::Result<()>) -> bool {
        let mut truth = BOOL::default();
        read(&mut truth).is_ok() && truth.as_bool()
    }

    /// Simge dosyasını okur. Bir simge için akıl dışı büyük olan alınmaz.
    fn drain(stream: &IStream) -> Vec<u8> {
        let (mut all, mut part) = (Vec::new(), [0u8; 4096]);
        while all.len() < 60_000 {
            let mut count = 0u32;
            let size = part.len() as u32;
            let _ = unsafe { stream.Read(part.as_mut_ptr().cast(), size, Some(&mut count)) };
            if count == 0 {
                return all;
            }
            all.extend_from_slice(&part[..count as usize]);
        }
        Vec::new()
    }

    /// Arayüze giden haberler hep aynı biçimde: sekmenin adı ve değişen şey.
    #[derive(Clone)]
    struct Voice {
        app: AppHandle,
        id: String,
    }
    impl Voice {
        fn say(&self, mut news: Value) {
            news["id"] = self.id.clone().into();
            let _ = self.app.emit_to("ui", "tab", news);
        }
    }

    fn held(key: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY) -> bool {
        unsafe { GetKeyState(i32::from(key.0)) < 0 }
    }

    /// Sayfa öndeyken de Bounce'un olan kısayollar; ötekiler sayfada kalır.
    fn shortcut(key: u32) -> Option<String> {
        let (ctrl, shift, alt) = (held(VK_CONTROL), held(VK_SHIFT), held(VK_MENU));
        let letter = char::from_u32(key).unwrap_or_default();
        let name = match (ctrl, alt, shift, key) {
            // AltGr de Ctrl+Alt sayılır; onunla yazılan harfler kısayol değildir.
            (true, true, _, _) => return None,
            (true, _, false, 0x09) | (true, _, _, 0x22) => "next",
            (true, _, true, 0x09) | (true, _, _, 0x21) => "previous",
            (true, _, _, 0x73) => "close",
            (false, false, false, 0x75) => "address",
            (false, false, false, 0x7a) => "full",
            (true, _, false, 0x31..=0x39) => return Some(format!("tab{letter}")),
            (true, _, false, _) => match letter {
                'T' => "new",
                'W' => "close",
                'L' => "address",
                'D' => "favourite",
                'J' => "downloads",
                'H' => "history",
                _ => return None,
            },
            (true, _, true, _) => match letter {
                'T' => "reopen",
                'N' => "secret",
                'B' => "studio",
                _ => return None,
            },
            (_, true, false, _) if letter == 'D' => "address",
            _ => return None,
        };
        Some(name.into())
    }

    /// Orta tuşla ya da Ctrl basılıyken açılan bağlantı arkada açılır.
    pub fn wants_background() -> bool {
        // Alt bit: son sorudan beri basıldı mı? Orta tuş haber gelene kadar bırakılmış olabilir.
        let middle = unsafe { GetAsyncKeyState(i32::from(VK_MBUTTON.0)) } != 0;
        middle || unsafe { GetAsyncKeyState(i32::from(VK_CONTROL.0)) } < 0
    }

    pub fn start(webview: &Webview, id: &str, keep: bool) {
        let voice = Voice {
            app: webview.app_handle().clone(),
            id: id.into(),
        };
        let _ = webview.with_webview(move |webview| {
            let controller = webview.controller();
            let _ = unsafe { listen(&controller, voice, keep) };
        });
    }

    /// Arayüzün süreci çökerse (belleği biten bilgisayarda olur) sayfa yeniden yüklenir.
    pub fn revive(webview: &Webview) {
        let _ = webview.with_webview(|webview| unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else {
                return;
            };
            let handler = ProcessFailedEventHandler::create(Box::new(|core, args| {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                if let Some(args) = args {
                    args.ProcessFailedKind(&mut kind)?;
                }
                if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                    diary::note("arayüzün süreci çöktü, yeniden yükleniyor");
                    if let Some(core) = core {
                        core.Reload()?;
                    }
                }
                Ok(())
            }));
            let _ = core.add_ProcessFailed(&handler, &mut 0);
        });
    }

    unsafe fn listen(
        controller: &ICoreWebView2Controller,
        voice: Voice,
        keep: bool,
    ) -> windows_core::Result<()> {
        unsafe {
            let core = controller.CoreWebView2()?;
            let mut token = 0;

            if let Ok(settings) = core
                .Settings()
                .and_then(|s| s.cast::<ICoreWebView2Settings4>())
            {
                let _ = settings.SetIsPasswordAutosaveEnabled(keep);
                let _ = settings.SetIsGeneralAutofillEnabled(keep);
            }

            let mine = voice.clone();
            let handler = DocumentTitleChangedEventHandler::create(Box::new(move |core, _| {
                if let Some(core) = core {
                    mine.say(json!({ "title": text(|out| core.DocumentTitle(out)) }));
                }
                Ok(())
            }));
            core.add_DocumentTitleChanged(&handler, &mut token)?;

            let mine = voice.clone();
            let handler = SourceChangedEventHandler::create(Box::new(move |core, _| {
                if let Some(core) = core {
                    mine.say(json!({ "url": text(|out| core.Source(out)) }));
                }
                Ok(())
            }));
            core.add_SourceChanged(&handler, &mut token)?;

            let mine = voice.clone();
            let handler = HistoryChangedEventHandler::create(Box::new(move |core, _| {
                if let Some(core) = core {
                    let back = truth(|out| core.CanGoBack(out));
                    let forward = truth(|out| core.CanGoForward(out));
                    mine.say(json!({ "back": back, "forward": forward }));
                }
                Ok(())
            }));
            core.add_HistoryChanged(&handler, &mut token)?;

            let mine = voice.clone();
            let handler = NavigationStartingEventHandler::create(Box::new(move |_, args| {
                if let Some(args) = args {
                    mine.say(json!({ "loading": true, "going": text(|out| args.Uri(out)) }));
                }
                Ok(())
            }));
            core.add_NavigationStarting(&handler, &mut token)?;

            // Sayfaların çoğu zemininin beyaz olduğunu varsayar; koyu zemin yalnızca ilk an içindir.
            let ground = controller.cast::<ICoreWebView2Controller2>().ok();
            let handler = ContentLoadingEventHandler::create(Box::new(move |_, _| {
                if let Some(controller) = &ground {
                    let _ = controller.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR {
                        A: 255,
                        R: 255,
                        G: 255,
                        B: 255,
                    });
                }
                Ok(())
            }));
            core.add_ContentLoading(&handler, &mut token)?;

            let mine = voice.clone();
            let handler = NavigationCompletedEventHandler::create(Box::new(move |core, args| {
                let fine = args.is_some_and(|args| truth(|out| args.IsSuccess(out)));
                let url = core.map(|core| text(|out| core.Source(out)));
                mine.say(json!({ "loading": false, "failed": !fine, "url": url }));
                Ok(())
            }));
            core.add_NavigationCompleted(&handler, &mut token)?;

            let mine = voice.clone();
            let handler = WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
                mine.say(json!({ "close": true }));
                Ok(())
            }));
            core.add_WindowCloseRequested(&handler, &mut token)?;

            let mine = voice.clone();
            let handler = ProcessFailedEventHandler::create(Box::new(move |_, _| {
                mine.say(json!({ "loading": false, "failed": true }));
                Ok(())
            }));
            core.add_ProcessFailed(&handler, &mut token)?;

            let mine = voice.clone();
            let handler =
                ContainsFullScreenElementChangedEventHandler::create(Box::new(move |core, _| {
                    let on =
                        core.is_some_and(|core| truth(|out| core.ContainsFullScreenElement(out)));
                    // Pencere boyutu, haber verme işi bitince değişsin.
                    let app = mine.app.clone();
                    std::thread::spawn(move || tabs::set_full(&app, on));
                    Ok(())
                }));
            core.add_ContainsFullScreenElementChanged(&handler, &mut token)?;

            let mine = voice.clone();
            let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let (mut kind, mut key) = (COREWEBVIEW2_KEY_EVENT_KIND::default(), 0);
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
                let down = kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                    || kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN;
                if let Some(name) = down.then(|| shortcut(key)).flatten() {
                    args.SetHandled(true)?;
                    let _ = mine.app.emit_to("ui", "tab-key", name);
                }
                Ok(())
            }));
            controller.add_AcceleratorKeyPressed(&handler, &mut token)?;

            // Siteye tıklanınca açık uzantı kutusu kapanır.
            let mine = voice.clone();
            let handler = FocusChangedEventHandler::create(Box::new(move |_, _| {
                crate::bubble::focus_left(&mine.app);
                Ok(())
            }));
            controller.add_GotFocus(&handler, &mut token)?;

            if let Ok(core) = core.cast::<ICoreWebView2_8>() {
                let mine = voice.clone();
                let handler =
                    IsDocumentPlayingAudioChangedEventHandler::create(Box::new(move |core, _| {
                        let core = core.and_then(|core| core.cast::<ICoreWebView2_8>().ok());
                        let sound =
                            core.is_some_and(|core| truth(|out| core.IsDocumentPlayingAudio(out)));
                        mine.say(json!({ "sound": sound }));
                        Ok(())
                    }));
                core.add_IsDocumentPlayingAudioChanged(&handler, &mut token)?;
            }

            if let Ok(core) = core.cast::<ICoreWebView2_15>() {
                let mine = voice.clone();
                let handler = FaviconChangedEventHandler::create(Box::new(move |core, _| {
                    let Some(core) = core.and_then(|core| core.cast::<ICoreWebView2_15>().ok())
                    else {
                        return Ok(());
                    };
                    if text(|out| core.FaviconUri(out)).is_empty() {
                        mine.say(json!({ "icon": "" }));
                        return Ok(());
                    }
                    let mine = mine.clone();
                    let done = GetFaviconCompletedHandler::create(Box::new(move |_, stream| {
                        let bytes = stream.as_ref().map(drain).unwrap_or_default();
                        if !bytes.is_empty() {
                            mine.say(json!({ "icon": base64url(&bytes) }));
                        }
                        Ok(())
                    }));
                    core.GetFavicon(COREWEBVIEW2_FAVICON_IMAGE_FORMAT_PNG, &done)
                }));
                core.add_FaviconChanged(&handler, &mut token)?;
            }

            if let Ok(core) = core.cast::<ICoreWebView2_4>() {
                let handler = DownloadStartingEventHandler::create(Box::new(move |_, args| {
                    if let Some(args) = args {
                        let _ = downloads::follow(&voice.app, &args);
                    }
                    Ok(())
                }));
                core.add_DownloadStarting(&handler, &mut token)?;
            }
            Ok(())
        }
    }

    pub fn act(webview: &Webview, action: &str) {
        let action = action.to_string();
        let voice = Voice {
            app: webview.app_handle().clone(),
            id: webview.label().trim_start_matches("tab-").into(),
        };
        let _ = webview.with_webview(move |webview| {
            let controller = webview.controller();
            let _ = unsafe { run(&controller, &voice, &action) };
        });
    }

    unsafe fn run(
        controller: &ICoreWebView2Controller,
        voice: &Voice,
        action: &str,
    ) -> windows_core::Result<()> {
        unsafe {
            let core: ICoreWebView2 = controller.CoreWebView2()?;
            let zoom = |change: f64| {
                let mut now = 1.0;
                controller.ZoomFactor(&mut now)?;
                let next = if change == 0.0 { 1.0 } else { now * change };
                controller.SetZoomFactor(next.clamp(0.25, 5.0))
            };
            match action {
                "back" => core.GoBack(),
                "forward" => core.GoForward(),
                "reload" => core.Reload(),
                "stop" => core.Stop(),
                // Önbelleği atlayan yenileme.
                "fresh" => core.CallDevToolsProtocolMethod(
                    windows_core::w!("Page.reload"),
                    windows_core::w!("{\"ignoreCache\":true}"),
                    &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(()))),
                ),
                "inspect" => core.OpenDevToolsWindow(),
                "larger" => zoom(1.1),
                "smaller" => zoom(1.0 / 1.1),
                "normal" => zoom(0.0),
                "mute" => {
                    let core = core.cast::<ICoreWebView2_8>()?;
                    let quiet = !truth(|out| core.IsMuted(out));
                    core.SetIsMuted(quiet)?;
                    voice.say(json!({ "mute": quiet }));
                    Ok(())
                }
                _ => Ok(()),
            }
        }
    }

    /// Açık sekmede şifre saklama teklifini açar ya da kapatır.
    pub fn passwords(webview: &Webview, keep: bool) {
        let _ = webview.with_webview(move |webview| unsafe {
            let settings = webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.Settings())
                .and_then(|settings| settings.cast::<ICoreWebView2Settings4>());
            if let Ok(settings) = settings {
                let _ = settings.SetIsPasswordAutosaveEnabled(keep);
                let _ = settings.SetIsGeneralAutofillEnabled(keep);
            }
        });
    }

    /// Geçmiş, çerez ve önbelleği siler. Şifreler kalır. Bitince `told` haber alır.
    pub fn forget(webview: &Webview, kinds: i32, told: std::sync::mpsc::Sender<()>) {
        use webview2_com::{
            ClearBrowsingDataCompletedHandler,
            Microsoft::Web::WebView2::Win32::{
                ICoreWebView2Profile2, COREWEBVIEW2_BROWSING_DATA_KINDS,
            },
        };
        let _ = webview.with_webview(move |webview| unsafe {
            let profile = webview
                .controller()
                .CoreWebView2()
                .and_then(|core| core.cast::<ICoreWebView2_13>())
                .and_then(|core| core.Profile())
                .and_then(|profile| profile.cast::<ICoreWebView2Profile2>());
            if let Ok(profile) = profile {
                let done = ClearBrowsingDataCompletedHandler::create(Box::new(move |_| {
                    let _ = told.send(());
                    Ok(())
                }));
                let _ = profile.ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS(kinds), &done);
            }
        });
    }
}

#[cfg(not(windows))]
mod imp {
    use tauri::Webview;
    pub fn wants_background() -> bool {
        false
    }
    pub fn start(_: &Webview, _: &str, _: bool) {}
    pub fn revive(_: &Webview) {}
    pub fn act(_: &Webview, _: &str) {}
    pub fn passwords(_: &Webview, _: bool) {}
    pub fn forget(_: &Webview, _: i32, _: std::sync::mpsc::Sender<()>) {}
}

pub fn wants_background() -> bool {
    imp::wants_background()
}

/// `keep`: bu sekmede yazılan şifreleri saklamayı Bounce teklif etsin.
pub fn start(webview: &Webview, id: &str, keep: bool) {
    imp::start(webview, id, keep);
}

pub fn revive(webview: &Webview) {
    imp::revive(webview);
}

pub fn passwords(webview: &Webview, keep: bool) {
    imp::passwords(webview, keep);
}

pub fn act(webview: &Webview, action: &str) {
    imp::act(webview, action);
}

/// Tarayıcının sakladıklarını siler, bitince döner. `what`: "cookies" (girişler dahil), "cache"
/// ya da "history".
#[tauri::command(async)]
pub fn browser_forget(app: tauri::AppHandle, what: String) -> Result<(), String> {
    // WebView2'nin sayıları. "Bütün site verisi" (128) burada yoktur: Bounce'un kendi sayfasının
    // kayıtlarını, yani klip paketlerini de silerdi.
    let kinds = match what.as_str() {
        "cookies" => 64,
        "cache" => 256,
        "history" => 4096,
        _ => return Err("Bilinmeyen veri".into()),
    };
    let ui = crate::tabs::ui(&app).ok_or("Pencere yok")?;
    let (told, done) = std::sync::mpsc::channel();
    imp::forget(&ui, kinds, told);
    let _ = done.recv_timeout(std::time::Duration::from_secs(5));
    Ok(())
}
