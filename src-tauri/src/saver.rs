//! Bakılmayan sekmeleri önce küçültür, uzun süre kullanılmayınca uyutur.
//! Ses çalan sekme uyutulmaz, bu yüzden müzik hiç kesilmez.

use tauri::Webview;

#[cfg(windows)]
mod imp {
    use tauri::Webview;
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{
            ICoreWebView2, ICoreWebView2_19, ICoreWebView2_3, ICoreWebView2_8,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        },
        TrySuspendCompletedHandler,
    };
    use windows_core::{Interface, BOOL};

    pub fn set_background(webview: &Webview, background: bool) {
        let _ = webview.with_webview(move |webview| {
            let controller = webview.controller();
            // Eski WebView2 sürümlerinde bellek hedefi yoktur, o zaman yalnızca çizim durur.
            unsafe {
                // Görünür yapmak uyuyan sekmeyi de uyandırır.
                let _ = controller.SetIsVisible(!background);
                let core = controller
                    .CoreWebView2()
                    .and_then(|core| core.cast::<ICoreWebView2_19>());
                if let Ok(core) = core {
                    let _ = core.SetMemoryUsageTargetLevel(if background {
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
                    } else {
                        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
                    });
                }
            }
        });
    }

    fn is_playing(core: &ICoreWebView2) -> bool {
        let mut playing = BOOL::default();
        let known = core
            .cast::<ICoreWebView2_8>()
            .and_then(|core| unsafe { core.IsDocumentPlayingAudio(&mut playing) });
        // Bilinemiyorsa müziği kesme riskine girilmez.
        known.is_err() || playing.as_bool()
    }

    pub fn sleep_if_silent(webview: &Webview) {
        let _ = webview.with_webview(|webview| unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else {
                return;
            };
            if is_playing(&core) {
                return;
            }
            if let Ok(core) = core.cast::<ICoreWebView2_3>() {
                let done = TrySuspendCompletedHandler::create(Box::new(|_, _| Ok(())));
                let _ = core.TrySuspend(&done);
            }
        });
    }
}

#[cfg(not(windows))]
mod imp {
    use tauri::Webview;
    pub fn set_background(_webview: &Webview, _background: bool) {}
    pub fn sleep_if_silent(_webview: &Webview) {}
}

pub fn set_background(webview: &Webview, background: bool) {
    imp::set_background(webview, background);
}

pub fn sleep_if_silent(webview: &Webview) {
    imp::sleep_if_silent(webview);
}
