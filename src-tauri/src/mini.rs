//! Mini pencere: pencereyi küçültür, sağ alta alır ve diğer pencerelerin üstünde tutar.

use std::sync::Mutex;

use tauri::{
    menu::CheckMenuItem, AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Window,
    Wry,
};

use crate::chrome;

const SIZE: LogicalSize<f64> = LogicalSize::new(400.0, 640.0);
const MARGIN: f64 = 16.0;

struct Normal {
    size: PhysicalSize<u32>,
    position: PhysicalPosition<i32>,
    maximized: bool,
}

pub struct Mini {
    /// Mini açıkken pencerenin eski hali, kapalıyken `None`.
    normal: Mutex<Option<Normal>>,
    menu_item: CheckMenuItem<Wry>,
}

impl Mini {
    pub fn new(menu_item: CheckMenuItem<Wry>) -> Self {
        Self {
            normal: Mutex::new(None),
            menu_item,
        }
    }
}

fn enter(window: &Window) -> tauri::Result<Normal> {
    let maximized = window.is_maximized()?;
    if maximized {
        window.unmaximize()?;
    }
    let inner = window.inner_size()?;
    let outer = window.outer_size()?;
    let normal = Normal {
        size: inner,
        position: window.outer_position()?,
        maximized,
    };

    let monitor = window.current_monitor()?;
    let scale = window.scale_factor()?;
    let size: PhysicalSize<u32> = SIZE.to_physical(scale);
    chrome::fit(window, size);
    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        let margin = (MARGIN * scale) as i32;
        let width = (size.width + outer.width - inner.width) as i32;
        let height = (size.height + outer.height - inner.height) as i32;
        window.set_position(PhysicalPosition::new(
            area.position.x + area.size.width as i32 - width - margin,
            area.position.y + area.size.height as i32 - height - margin,
        ))?;
    }
    window.set_always_on_top(true)?;
    Ok(normal)
}

fn leave(window: &Window, normal: Normal) -> tauri::Result<()> {
    window.set_always_on_top(false)?;
    chrome::fit(window, normal.size);
    window.set_position(normal.position)?;
    if normal.maximized {
        window.maximize()?;
    }
    Ok(())
}

pub fn toggle(app: &AppHandle) {
    let mini = app.state::<Mini>();
    let Some(window) = app.get_window("main") else {
        return;
    };
    let mut normal = mini.normal.lock().unwrap();
    match normal.take() {
        Some(previous) => {
            let _ = leave(&window, previous);
        }
        None => *normal = enter(&window).ok(),
    }
    let _ = mini.menu_item.set_checked(normal.is_some());
}

pub fn is_active(app: &AppHandle) -> bool {
    app.state::<Mini>().normal.lock().unwrap().is_some()
}

/// Çıkmadan önce eski boyuta döner, yoksa sonraki açılış mini boyutta olur.
pub fn restore(app: &AppHandle) {
    if is_active(app) {
        toggle(app);
    }
}
