//! Pencerenin çerçevesi. Windows'un başlık çubuğu kalkar, yerine arayüzün sekme şeridi gelir;
//! kenarlardan boyutlandırma, gölge ve ekran kenarına yapıştırma Windows'un kendisinde kalır.

use tauri::{PhysicalSize, Window};

#[cfg(windows)]
mod imp {
    use tauri::{PhysicalSize, Window};
    use windows::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM},
        UI::{
            HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi},
            Input::KeyboardAndMouse::ReleaseCapture,
            Shell::{DefSubclassProc, SetWindowSubclass},
            WindowsAndMessaging::{
                GetCursorPos, GetWindowLongW, GetWindowPlacement, IsWindowVisible, IsZoomed,
                PostMessageW, SetWindowPlacement, SetWindowPos, GWL_STYLE, HTTOP,
                NCCALCSIZE_PARAMS, SM_CXPADDEDBORDER, SM_CYFRAME, SWP_FRAMECHANGED, SWP_NOACTIVATE,
                SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WINDOWPLACEMENT, WM_NCCALCSIZE,
                WM_NCLBUTTONDOWN, WS_THICKFRAME,
            },
        },
    };

    /// Pencerenin üstünden başlık çubuğunun payını geri alır, öteki kenarlara dokunmaz.
    unsafe extern "system" fn frame(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        unsafe {
            // Tam ekranda çerçeve zaten yoktur.
            let framed = GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_THICKFRAME.0 != 0;
            if message != WM_NCCALCSIZE || wparam.0 == 0 || !framed {
                return DefSubclassProc(hwnd, message, wparam, lparam);
            }
            let sizes = lparam.0 as *mut NCCALCSIZE_PARAMS;
            let top = (*sizes).rgrc[0].top;
            let result = DefSubclassProc(hwnd, message, wparam, lparam);
            // Ekranı kaplayan pencere, kenar payı kadar ekranın dışına taşar.
            let spill = if IsZoomed(hwnd).as_bool() {
                let dpi = GetDpiForWindow(hwnd);
                GetSystemMetricsForDpi(SM_CYFRAME, dpi)
                    + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, dpi)
            } else {
                0
            };
            (*sizes).rgrc[0].top = top + spill;
            result
        }
    }

    pub fn start(window: &Window) -> Option<()> {
        let hwnd = window.hwnd().ok()?;
        let before = window.inner_size().ok()?;
        unsafe {
            SetWindowSubclass(hwnd, Some(frame), 1, 0).ok().ok()?;
            let still = SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE;
            SetWindowPos(hwnd, None, 0, 0, 0, 0, still | SWP_FRAMECHANGED).ok()?;
            let after = window.inner_size().ok()?;
            let extra = after.height as i32 - before.height as i32;
            if IsZoomed(hwnd).as_bool() {
                // Küçültülünce dönülecek boyut da başlık çubuğu kadar kısalır.
                let mut place = WINDOWPLACEMENT {
                    length: size_of::<WINDOWPLACEMENT>() as u32,
                    ..Default::default()
                };
                if IsWindowVisible(hwnd).as_bool() && GetWindowPlacement(hwnd, &mut place).is_ok() {
                    place.rcNormalPosition.bottom -= extra;
                    let _ = SetWindowPlacement(hwnd, &place);
                }
            } else {
                fit(window, before);
            }
        }
        Some(())
    }

    /// İç boyutu ayarlar. Tauri'nin kendi işlevi artık olmayan başlık çubuğunu da hesaba katıyor.
    pub fn fit(window: &Window, size: PhysicalSize<u32>) -> Option<()> {
        let (outer, inner) = (window.outer_size().ok()?, window.inner_size().ok()?);
        let width = size.width + outer.width - inner.width;
        let height = size.height + outer.height - inner.height;
        let still = SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE;
        unsafe {
            SetWindowPos(
                window.hwnd().ok()?,
                None,
                0,
                0,
                width as i32,
                height as i32,
                still,
            )
        }
        .ok()
    }

    /// Üst kenardan boyutlandırma: orada artık çerçeve değil sayfa vardır, arayüz haber verir.
    pub fn stretch(window: &Window) -> Option<()> {
        let mut at = POINT::default();
        unsafe {
            GetCursorPos(&mut at).ok()?;
            ReleaseCapture().ok()?;
            let place = (at.x as u16 as isize) | ((at.y as u16 as isize) << 16);
            PostMessageW(
                window.hwnd().ok(),
                WM_NCLBUTTONDOWN,
                WPARAM(HTTOP as usize),
                LPARAM(place),
            )
            .ok()
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use tauri::{PhysicalSize, Window};
    pub fn start(_: &Window) -> Option<()> {
        None
    }
    pub fn fit(window: &Window, size: PhysicalSize<u32>) -> Option<()> {
        window.set_size(size).ok()
    }
    pub fn stretch(_: &Window) -> Option<()> {
        None
    }
}

/// Pencere kurulur kurulmaz, ana iş parçacığında.
pub fn start(window: &Window) {
    let _ = imp::start(window);
}

pub fn fit(window: &Window, size: PhysicalSize<u32>) {
    let _ = imp::fit(window, size);
}

/// Sekme şeridinin pencere düğmeleri ve boş yeri.
#[tauri::command]
pub fn window_act(window: Window, action: String) -> Result<(), String> {
    let done = match action.as_str() {
        "drag" => window.start_dragging(),
        "stretch" => {
            let _ = imp::stretch(&window);
            Ok(())
        }
        "small" => window.minimize(),
        "big" if window.is_maximized().unwrap_or(false) => window.unmaximize(),
        "big" => window.maximize(),
        "close" => window.close(),
        _ => return Err("Bilinmeyen işlem".into()),
    };
    done.map_err(|error| error.to_string())
}
