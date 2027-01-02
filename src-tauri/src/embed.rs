//! Başka bir programın kendi penceresini Bounce'un sayfasının içine oturtur. Program web'e çevrilmez,
//! kendi hızında ve kendi sürecinde çalışır; yalnızca penceresinin çerçevesi kalkar ve sayfadaki
//! yerinin tam üstünde durur.
//!
//! Pencere bilerek Bounce'un çocuğu yapılmaz: öyle olsa Bounce çökünce Windows onu da kapatır,
//! kaydedilmemiş iş giderdi; program donunca da Bounce donardı. Yeri, sırası ve görünürlüğü elle
//! eşitlenir. Bounce kapanınca ya da çökünce program kendi penceresiyle yaşamaya devam eder.

use serde::Deserialize;
use tauri::AppHandle;

/// Sayfadaki yer; arayüzün kendi ölçüsüyle.
#[derive(Clone, Copy, Deserialize)]
pub struct Spot {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

pub use imp::{alive, arrange, background, cover, free_all, open, rescue, Guests};

/// Programın penceresini sayfadaki yerine koyar; `spot` boşsa saklar. Program çalışmaya devam eder.
#[tauri::command(async)]
pub fn guest_place(app: AppHandle, id: String, spot: Option<Spot>) {
    imp::place(&app, &id, spot);
}

/// "icinde", "ayri", "aciliyor" ya da "yok".
#[tauri::command(async)]
pub fn guest_state(app: AppHandle, id: String) -> &'static str {
    imp::state(&app, &id)
}

/// Pencereyi Bounce'tan ayırır (`inside` false) ya da geri alır.
#[tauri::command(async)]
pub fn guest_inside(app: AppHandle, id: String, inside: bool) {
    imp::inside(&app, &id, inside);
}

/// Programa "kapan" der; kaydedilmemiş iş varsa kendisi sorar.
#[tauri::command(async)]
pub fn guest_close(app: AppHandle, id: String) {
    imp::close(&app, &id);
}

#[cfg(windows)]
mod imp {
    use std::{
        collections::HashMap,
        process::{Child, Command},
        sync::{
            atomic::{AtomicBool, AtomicIsize, Ordering},
            Mutex,
        },
        time::Duration,
    };

    use tauri::{AppHandle, Emitter, Manager};
    use windows::{
        core::{w, BOOL, PCWSTR},
        Win32::{
            Foundation::{HANDLE, HWND, LPARAM, LRESULT, POINT, WPARAM},
            Graphics::Gdi::ClientToScreen,
            UI::{
                Accessibility::{SetWinEventHook, HWINEVENTHOOK},
                HiDpi::GetDpiForWindow,
                Shell::{DefSubclassProc, SetWindowSubclass},
                WindowsAndMessaging::{
                    EnumWindows, GetForegroundWindow, GetPropW, GetWindow, GetWindowLongPtrW,
                    GetWindowThreadProcessId, IsHungAppWindow, IsIconic, IsWindow, IsWindowVisible,
                    IsZoomed, PostMessageW, RemovePropW, SetForegroundWindow, SetPropW,
                    SetWindowLongPtrW, SetWindowPos, ShowOwnedPopups, ShowWindowAsync,
                    EVENT_SYSTEM_FOREGROUND, GWL_EXSTYLE, GWL_STYLE, GW_HWNDPREV, GW_OWNER,
                    HWND_TOP, SET_WINDOW_POS_FLAGS, SWP_ASYNCWINDOWPOS, SWP_FRAMECHANGED,
                    SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
                    SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNOACTIVATE, WINDOWPOS, WINEVENT_OUTOFCONTEXT,
                    WM_CLOSE, WM_WINDOWPOSCHANGING, WS_CAPTION, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
                    WS_EX_TOPMOST, WS_MAXIMIZE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP,
                    WS_SYSMENU, WS_THICKFRAME, WS_VISIBLE,
                },
            },
        },
    };

    use super::Spot;
    use crate::tabs;

    /// Pencerenin eski biçimi kendi üstünde saklanır; Bounce çökse bile sonraki açılışta geri verilir.
    const STYLE: PCWSTR = w!("BounceMisafir");
    const EX_STYLE: PCWSTR = w!("BounceMisafirEk");
    /// Programlar bundan küçük pencereye sığmaz (96 dpi'de); yer yetmezse pencere saklanır.
    const SMALLEST: (f64, f64) = (800.0, 400.0);

    /// Bounce'un penceresi ve şu an üstünde duran program. Pencere işleyicileri kilit beklemesin diye ayrı durur.
    static OWN: AtomicIsize = AtomicIsize::new(0);
    static FRONT: AtomicIsize = AtomicIsize::new(0);
    /// Sırayı biz değiştirirken işleyici karışmasın.
    static MOVING: AtomicBool = AtomicBool::new(false);

    struct Guest {
        /// 0: penceresi henüz açılmadı.
        window: isize,
        apart: bool,
    }

    #[derive(Default)]
    struct Desk {
        guests: HashMap<String, Guest>,
        wanted: Option<(String, Spot)>,
        covered: bool,
        background: bool,
    }

    #[derive(Default)]
    pub struct Guests(Mutex<Desk>);

    fn handle(window: isize) -> HWND {
        HWND(window as *mut _)
    }
    fn there(window: isize) -> bool {
        window != 0 && unsafe { IsWindow(Some(handle(window))) }.as_bool()
    }
    fn owner_of(window: HWND) -> u32 {
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
        pid
    }
    fn style(window: HWND) -> u32 {
        unsafe { GetWindowLongPtrW(window, GWL_STYLE) as u32 }
    }

    fn windows() -> Vec<HWND> {
        unsafe extern "system" fn each(window: HWND, list: LPARAM) -> BOOL {
            unsafe { (*(list.0 as *mut Vec<HWND>)).push(window) };
            true.into()
        }
        let mut all: Vec<HWND> = Vec::new();
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&raw mut all as isize)) };
        all
    }

    /// Programın ana penceresi: görünür, sahipsiz ve büyütülebilir olan. Açılış kartı ve uyarılar değil.
    fn main_window(pid: u32) -> Option<HWND> {
        let wide = WS_THICKFRAME.0 | WS_MAXIMIZEBOX.0 | WS_VISIBLE.0;
        windows().into_iter().find(|window| {
            owner_of(*window) == pid
                && style(*window) & wide == wide
                && unsafe { GetWindow(*window, GW_OWNER) }.map_or(true, |owner| owner.is_invalid())
        })
    }

    /// Bounce öne gelirken üstündeki program da onunla gelir; arada görünüp kaybolma olmaz.
    unsafe extern "system" fn together(
        window: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        let front = FRONT.load(Ordering::Relaxed);
        if message == WM_WINDOWPOSCHANGING && front != 0 && !MOVING.load(Ordering::Relaxed) {
            unsafe {
                let place = lparam.0 as *mut WINDOWPOS;
                let guest = handle(front);
                let raising = (*place).flags.0 & (SWP_NOZORDER.0 | SWP_HIDEWINDOW.0) == 0
                    && (*place).hwndInsertAfter == HWND_TOP;
                if raising && there(front) && !IsHungAppWindow(guest).as_bool() {
                    let still = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
                    if SetWindowPos(guest, Some(HWND_TOP), 0, 0, 0, 0, still).is_ok() {
                        (*place).hwndInsertAfter = guest;
                    }
                }
            }
        }
        unsafe { DefSubclassProc(window, message, wparam, lparam) }
    }

    /// Programa tıklanınca Bounce da hemen arkasına gelir; yoksa aralarına başka pencere girer.
    unsafe extern "system" fn came_forward(
        _hook: HWINEVENTHOOK,
        _event: u32,
        window: HWND,
        _object: i32,
        _child: i32,
        _thread: u32,
        _time: u32,
    ) {
        let (front, own) = (FRONT.load(Ordering::Relaxed), OWN.load(Ordering::Relaxed));
        if !there(front) || !there(own) || owner_of(window) != owner_of(handle(front)) {
            return;
        }
        let still = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
        MOVING.store(true, Ordering::Relaxed);
        let _ = unsafe { SetWindowPos(handle(own), Some(handle(front)), 0, 0, 0, 0, still) };
        MOVING.store(false, Ordering::Relaxed);
    }

    /// İlk programda bir kez; ikisi de pencerenin kendi iş parçacığında kurulmak zorunda.
    fn prepare(app: &AppHandle) {
        let Some(window) = app.get_window("main") else {
            return;
        };
        let _ = app.run_on_main_thread(move || {
            let Ok(own) = window.hwnd() else { return };
            if OWN.swap(own.0 as isize, Ordering::Relaxed) != 0 {
                return;
            }
            unsafe {
                let _ = SetWindowSubclass(own, Some(together), 2, 0);
                SetWinEventHook(
                    EVENT_SYSTEM_FOREGROUND,
                    EVENT_SYSTEM_FOREGROUND,
                    None,
                    Some(came_forward),
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT,
                );
            }
            settle(window.app_handle());
        });
    }

    fn undress(window: HWND) {
        unsafe {
            if !GetPropW(window, STYLE).is_invalid() {
                return;
            }
            if IsZoomed(window).as_bool() {
                let _ = ShowWindowAsync(window, SW_SHOWNOACTIVATE);
                std::thread::sleep(Duration::from_millis(200));
            }
            let (old, extra) = (style(window), GetWindowLongPtrW(window, GWL_EXSTYLE));
            let _ = SetPropW(window, STYLE, Some(HANDLE(old as usize as *mut _)));
            // Sıfır saklanamaz; en düşük bit işaret olarak durur, geri verirken silinir.
            let _ = SetPropW(window, EX_STYLE, Some(HANDLE((extra | 1) as *mut _)));
            // Görev çubuğundaki düğmesi ancak pencere gizliyken kalkar.
            let _ = SetWindowPos(window, None, 0, 0, 0, 0, STILL | SWP_HIDEWINDOW);
            let frame = WS_CAPTION.0
                | WS_THICKFRAME.0
                | WS_SYSMENU.0
                | WS_MINIMIZEBOX.0
                | WS_MAXIMIZEBOX.0
                | WS_MAXIMIZE.0
                | WS_VISIBLE.0;
            SetWindowLongPtrW(
                window,
                GWL_STYLE,
                (old & !frame | WS_POPUP.0) as i32 as isize,
            );
            let bare = extra & !(WS_EX_APPWINDOW.0 as isize) | WS_EX_TOOLWINDOW.0 as isize;
            SetWindowLongPtrW(window, GWL_EXSTYLE, bare);
            let _ = SetWindowPos(window, None, 0, 0, 0, 0, STILL | SWP_FRAMECHANGED);
        }
    }
    const STILL: SET_WINDOW_POS_FLAGS =
        SET_WINDOW_POS_FLAGS(SWP_NOMOVE.0 | SWP_NOSIZE.0 | SWP_NOZORDER.0 | SWP_NOACTIVATE.0);

    /// Çerçevesini geri verir ve kendi penceresi olarak gösterir.
    fn dress(window: HWND) {
        unsafe {
            let (old, extra) = (GetPropW(window, STYLE), GetPropW(window, EX_STYLE));
            // Donmuşsa beklenmez; sonraki açılışta `rescue` halleder.
            if old.is_invalid() || IsHungAppWindow(window).as_bool() {
                return;
            }
            let _ = SetWindowPos(window, None, 0, 0, 0, 0, STILL | SWP_HIDEWINDOW);
            let frame = old.0 as usize as u32 & !(WS_MAXIMIZE.0 | WS_VISIBLE.0);
            SetWindowLongPtrW(window, GWL_STYLE, frame as i32 as isize);
            SetWindowLongPtrW(window, GWL_EXSTYLE, extra.0 as isize & !1);
            let _ = RemovePropW(window, STYLE);
            let _ = RemovePropW(window, EX_STYLE);
            let flags = STILL | SWP_FRAMECHANGED | SWP_SHOWWINDOW;
            let _ = SetWindowPos(window, None, 0, 0, 0, 0, flags);
            let _ = ShowOwnedPopups(window, true);
        }
    }

    fn veil(window: HWND) {
        unsafe {
            if IsWindowVisible(window).as_bool() {
                if !IsHungAppWindow(window).as_bool() {
                    let _ = ShowOwnedPopups(window, false);
                }
                let _ = ShowWindowAsync(window, SW_HIDE);
            }
        }
    }

    /// Her programı olması gereken yere koyar: istenen sayfadakini yerine, ötekileri gizliye.
    /// Hep pencerenin iş parçacığında çalışır ki art arda gelen yerler birbirini ezmesin.
    pub fn arrange(app: &AppHandle) {
        if OWN.load(Ordering::Relaxed) != 0 {
            let place = app.clone();
            let _ = app.run_on_main_thread(move || settle(&place));
        }
    }

    fn settle(app: &AppHandle) {
        let Some(guests) = app.try_state::<Guests>() else {
            return;
        };
        let own = OWN.load(Ordering::Relaxed);
        if !there(own) {
            return;
        }
        let (own, zoom, site) = (handle(own), tabs::scale(app), tabs::in_front(app));
        let (seen, scale, mut corner) = unsafe {
            (
                IsWindowVisible(own).as_bool() && !IsIconic(own).as_bool(),
                f64::from(GetDpiForWindow(own)) / 96.0,
                POINT::default(),
            )
        };
        let _ = unsafe { ClientToScreen(own, &mut corner) };
        let desk = guests.0.lock().unwrap();
        let open = seen && !site && !desk.covered && !desk.background;
        let held = desk.guests.iter().filter(|(_, guest)| !guest.apart);
        let held: Vec<(isize, Option<Spot>)> = held
            .map(|(id, guest)| {
                let spot = desk.wanted.as_ref().filter(|(wanted, _)| wanted == id);
                (guest.window, spot.map(|(_, spot)| *spot))
            })
            .collect();
        // Başka programın penceresine dokunurken kilit tutulmaz.
        drop(desk);
        let mut front = 0;
        for (id, spot) in held {
            if !there(id) {
                continue;
            }
            let window = handle(id);
            let real = |size: f64| (size * zoom * scale).round() as i32;
            let fits = |spot: &Spot| {
                spot.width * zoom >= SMALLEST.0 - 1.0 && spot.height * zoom >= SMALLEST.1 - 1.0
            };
            let Some(spot) = spot.filter(|spot| open && fits(spot)) else {
                veil(window);
                continue;
            };
            front = id;
            unsafe {
                let hidden = !IsWindowVisible(window).as_bool();
                // Bounce'un hemen üstüne: öndeki başka bir programın üstüne çıkmaz.
                let above = GetWindow(own, GW_HWNDPREV).unwrap_or_default();
                let over = above.is_invalid()
                    || GetWindowLongPtrW(above, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
                let mut flags = SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_ASYNCWINDOWPOS;
                if above == window {
                    flags |= SWP_NOZORDER;
                }
                let _ = SetWindowPos(
                    window,
                    Some(if over || above == window {
                        HWND_TOP
                    } else {
                        above
                    }),
                    corner.x + real(spot.left),
                    corner.y + real(spot.top),
                    real(spot.width),
                    real(spot.height),
                    flags,
                );
                if hidden && !IsHungAppWindow(window).as_bool() {
                    let _ = ShowOwnedPopups(window, true);
                }
            }
        }
        // Öne yeni gelen programa. Gizli olup olmadığına bakılmaz: açılırken kendini de gösterebiliyor.
        if FRONT.swap(front, Ordering::Relaxed) != front && front != 0 {
            std::thread::spawn(move || hand_keys(front));
        }
    }

    /// Yazılan tuşlar artık programın olsun. Gizli pencere öne alınamaz, o yüzden görünmesi beklenir;
    /// Windows gizlenen pencerenin yerine Bounce'u sonradan da seçebilir, o yüzden yerleşene kadar
    /// bakılır. Önde başka bir program varsa odağı çalınmaz.
    fn hand_keys(guest: isize) {
        let (window, mut steady) = (handle(guest), 0);
        for _ in 0..60 {
            std::thread::sleep(Duration::from_millis(50));
            if FRONT.load(Ordering::Relaxed) != guest || !there(guest) || steady == 10 {
                return;
            }
            unsafe {
                let now = GetForegroundWindow();
                let seen = IsWindowVisible(window).as_bool();
                if !now.is_invalid() && owner_of(now) == owner_of(window) {
                    steady = if seen { steady + 1 } else { 0 };
                    continue;
                }
                steady = 0;
                let ours = now.is_invalid() || owner_of(now) == std::process::id();
                if ours && seen {
                    let _ = SetForegroundWindow(window);
                }
            }
        }
    }

    fn change(app: &AppHandle, work: impl FnOnce(&mut Desk)) {
        work(&mut app.state::<Guests>().0.lock().unwrap());
        arrange(app);
    }

    pub fn place(app: &AppHandle, id: &str, spot: Option<Spot>) {
        change(app, |desk| match spot {
            Some(spot) => desk.wanted = Some((id.into(), spot)),
            None if desk.wanted.as_ref().is_some_and(|(now, _)| now == id) => desk.wanted = None,
            None => {}
        });
    }

    /// Menü ya da adres önerileri sayfanın üstüne açılınca program onları kapatmasın.
    pub fn cover(app: &AppHandle, on: bool) {
        if app.state::<Guests>().0.lock().unwrap().covered != on {
            change(app, |desk| desk.covered = on);
        }
    }

    pub fn background(app: &AppHandle, on: bool) {
        change(app, |desk| desk.background = on);
    }

    pub fn state(app: &AppHandle, id: &str) -> &'static str {
        match app.state::<Guests>().0.lock().unwrap().guests.get(id) {
            None => "yok",
            Some(guest) if guest.apart => "ayri",
            Some(guest) if guest.window == 0 => "aciliyor",
            Some(_) => "icinde",
        }
    }

    pub fn alive(app: &AppHandle, id: &str) -> bool {
        state(app, id) != "yok"
    }

    fn tell(app: &AppHandle, id: &str) {
        let _ = app.emit_to("ui", "guest", (id, state(app, id)));
    }

    /// Programı başlatır; penceresi açılınca Bounce'un içine alınır. Kapanınca arayüze haber verilir.
    pub fn open(app: &AppHandle, id: &'static str, command: &mut Command) -> Result<(), String> {
        let guests = app.state::<Guests>();
        let mut desk = guests.0.lock().unwrap();
        if desk.guests.contains_key(id) {
            return Ok(());
        }
        let child = command
            .spawn()
            .map_err(|error| format!("Program başlatılamadı: {error}"))?;
        let guest = Guest {
            window: 0,
            apart: false,
        };
        desk.guests.insert(id.into(), guest);
        drop(desk);
        prepare(app);
        let app = app.clone();
        std::thread::spawn(move || watch(&app, id, child));
        Ok(())
    }

    fn watch(app: &AppHandle, id: &str, mut child: Child) {
        let pid = child.id();
        while matches!(child.try_wait(), Ok(None)) {
            let (known, apart) = {
                let guests = app.state::<Guests>();
                let desk = guests.0.lock().unwrap();
                let guest = desk.guests.get(id);
                guest.map_or((0, true), |guest| (guest.window, guest.apart))
            };
            if !there(known) {
                if let Some(window) = main_window(pid) {
                    // Program penceresini gösterdikten sonra bir süre daha yerleştiriyor.
                    std::thread::sleep(Duration::from_millis(500));
                    if !apart {
                        undress(window);
                    }
                    change(app, |desk| {
                        if let Some(guest) = desk.guests.get_mut(id) {
                            guest.window = window.0 as isize;
                        }
                    });
                    tell(app, id);
                }
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        change(app, |desk| {
            desk.guests.remove(id);
        });
        tell(app, id);
    }

    pub fn inside(app: &AppHandle, id: &str, inside: bool) {
        let window = {
            let guests = app.state::<Guests>();
            let mut desk = guests.0.lock().unwrap();
            let Some(guest) = desk.guests.get_mut(id) else {
                return;
            };
            guest.apart = !inside;
            guest.window
        };
        if there(window) {
            if inside {
                undress(handle(window));
            } else {
                // Artık eşitlenmez; önce bırakılır, sonra çerçevesi gelir.
                let _ = FRONT.compare_exchange(window, 0, Ordering::Relaxed, Ordering::Relaxed);
                dress(handle(window));
                let _ = unsafe { SetForegroundWindow(handle(window)) };
            }
        }
        arrange(app);
        tell(app, id);
    }

    pub fn close(app: &AppHandle, id: &str) {
        let guests = app.state::<Guests>();
        let window = guests
            .0
            .lock()
            .unwrap()
            .guests
            .get(id)
            .map(|one| one.window);
        if let Some(window) = window.filter(|window| there(*window)) {
            let _ = unsafe { PostMessageW(Some(handle(window)), WM_CLOSE, WPARAM(0), LPARAM(0)) };
        }
    }

    /// Bounce kapanırken: programlar açık kalır, kendi pencerelerine döner.
    pub fn free_all(app: &AppHandle) {
        FRONT.store(0, Ordering::Relaxed);
        let guests = app.state::<Guests>();
        let mut desk = guests.0.lock().unwrap();
        for guest in desk.guests.values_mut() {
            guest.apart = true;
            if there(guest.window) {
                dress(handle(guest.window));
            }
        }
    }

    /// Önceki Bounce çöktüyse içindeki program çerçevesiz ya da gizli kalmıştır; geri gösterilir.
    pub fn rescue() {
        for window in windows() {
            dress(window);
        }
    }
}

/// Pencere gömme şimdilik yalnızca Windows'ta.
#[cfg(not(windows))]
mod imp {
    use super::Spot;
    use std::process::Command;
    use tauri::AppHandle;

    #[derive(Default)]
    pub struct Guests;
    pub fn arrange(_: &AppHandle) {}
    pub fn place(_: &AppHandle, _: &str, spot: Option<Spot>) {
        let _ = spot.map(|spot| (spot.left, spot.top, spot.width, spot.height));
    }
    pub fn cover(_: &AppHandle, _: bool) {}
    pub fn background(_: &AppHandle, _: bool) {}
    pub fn state(_: &AppHandle, _: &str) -> &'static str {
        "yok"
    }
    pub fn alive(_: &AppHandle, _: &str) -> bool {
        false
    }
    pub fn open(_: &AppHandle, _: &'static str, _: &mut Command) -> Result<(), String> {
        Err("Bu program Mac'te henüz yok".into())
    }
    pub fn inside(_: &AppHandle, _: &str, _: bool) {}
    pub fn close(_: &AppHandle, _: &str) {}
    pub fn free_all(_: &AppHandle) {}
    pub fn rescue() {}
}
