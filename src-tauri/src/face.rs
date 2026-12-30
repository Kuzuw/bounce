//! Uygulamanın simgesi. Kullanıcı kendi simgesini seçince pencere, görev çubuğu, tepsi ve
//! Windows'taki kısayollar onu giyer. Resimleri arayüz çizer; burada dosyaya ve Windows'a gider.

use std::{
    fs,
    path::{Path, PathBuf},
};

use bounce_core::digest::sha256;
use tauri::{image::Image, AppHandle, Manager};

use crate::update::hex;

pub const TRAY: &str = "tepsi";
/// Tepsi simgesinin kenarı.
const SMALL: u32 = 32;

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_local_data_dir();
    Ok(root.map_err(|error| error.to_string())?.join("simge"))
}

/// Seçilmiş simgenin dosyası. Adı içeriğinden gelir: Windows aynı addaki resmi önbelleğinden gösterir.
fn chosen(folder: &Path) -> Option<PathBuf> {
    let mut files = fs::read_dir(folder).ok()?.flatten().map(|one| one.path());
    files.find(|one| one.extension().is_some_and(|kind| kind == "ico"))
}

fn plain(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut bits, mut held) = (0u32, 0);
    for byte in text.bytes().filter(|byte| *byte != b'=') {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        };
        bits = bits << 6 | u32::from(value);
        held += 6;
        if held >= 8 {
            held -= 8;
            out.push((bits >> held) as u8);
        }
    }
    Some(out)
}

/// PNG'leri tek bir .ico dosyasında toplar. Her resmin boyu kendi başlığından okunur.
fn pack(images: &[Vec<u8>]) -> Option<Vec<u8>> {
    let mut head = vec![0, 0, 1, 0];
    head.extend((images.len() as u16).to_le_bytes());
    let mut at = 6 + 16 * images.len() as u32;
    for image in images {
        let size = |from: usize| {
            let four = image.get(from..from + 4)?;
            Some(u32::from_be_bytes(four.try_into().ok()?))
        };
        let (wide, tall) = (size(16)?, size(20)?);
        if !image.starts_with(b"\x89PNG\r\n\x1a\n") || wide != tall || !(1..=256).contains(&wide) {
            return None;
        }
        // 256, bir bayta sığmadığı için 0 yazılır.
        head.extend([wide as u8, tall as u8, 0, 0, 1, 0, 32, 0]);
        head.extend((image.len() as u32).to_le_bytes());
        head.extend(at.to_le_bytes());
        at += image.len() as u32;
    }
    head.extend(images.iter().flatten());
    Some(head)
}

/// `images`: 16'dan 256'ya PNG'ler; `small`: tepsi için 32x32 RGBA. İkisi de base64. Boşsa Bounce'un
/// kendi simgesine dönülür.
#[tauri::command(async)]
pub fn face_set(app: AppHandle, images: Vec<String>, small: String) -> Result<(), String> {
    let folder = folder(&app)?;
    let bad = "Bu resimden simge yapılamadı";
    if images.is_empty() {
        let _ = fs::remove_dir_all(&folder);
    } else {
        let images: Option<Vec<Vec<u8>>> = images.iter().take(8).map(|one| plain(one)).collect();
        let icon = images.as_deref().and_then(pack).ok_or(bad)?;
        let small = plain(&small).ok_or(bad)?;
        if small.len() as u32 != SMALL * SMALL * 4 || icon.len() > 2 << 20 {
            return Err(bad.into());
        }
        let said = |error: std::io::Error| format!("Simge kaydedilemedi: {error}");
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).map_err(said)?;
        let name = hex(&sha256(&icon)[..6]);
        fs::write(folder.join(format!("{name}.ico")), icon).map_err(said)?;
        fs::write(folder.join("tepsi.rgba"), small).map_err(said)?;
    }
    wear(&app, true);
    Ok(())
}

/// Simgeyi giydirir. `always` değilse yalnızca kullanıcının seçtiği bir simge varken iş yapar.
pub fn wear(app: &AppHandle, always: bool) {
    let folder = folder(app).unwrap_or_default();
    let mine = chosen(&folder);
    if mine.is_none() && !always {
        return;
    }
    if let Some(tray) = app.tray_by_id(TRAY) {
        let small = fs::read(folder.join("tepsi.rgba")).ok();
        let small = small.filter(|all| all.len() as u32 == SMALL * SMALL * 4);
        let icon = match small {
            Some(small) => Some(Image::new_owned(small, SMALL, SMALL)),
            None => app.default_window_icon().cloned(),
        };
        let _ = tray.set_icon(icon);
    }
    #[cfg(windows)]
    {
        let exe = std::env::current_exe().unwrap_or_default();
        let from = mine.unwrap_or_else(|| exe.clone());
        if let Some(window) = app.get_window("main") {
            imp::dress(&window, &from);
        }
        // Güncelleme kısayolları yeniden kurabilir; her açılışta bakılır.
        std::thread::spawn(move || imp::links(&exe, &from));
    }
}

#[cfg(windows)]
mod imp {
    use std::{os::windows::ffi::OsStrExt, path::Path};

    use tauri::Window;
    use windows::Win32::{
        Foundation::{LPARAM, WPARAM},
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED, STGM_READWRITE,
        },
        UI::{
            Shell::{
                ExtractIconExW, IShellLinkW, SHChangeNotify, ShellLink, SHCNE_ASSOCCHANGED,
                SHCNF_IDLIST,
            },
            WindowsAndMessaging::{PostMessageW, HICON, ICON_BIG, ICON_SMALL, WM_SETICON},
        },
    };
    use windows_core::{Interface, HSTRING, PCWSTR};

    fn wide(path: &Path) -> HSTRING {
        HSTRING::from_wide(&path.as_os_str().encode_wide().collect::<Vec<_>>())
    }

    /// Pencerenin ve görev çubuğundaki düğmesinin simgesi.
    pub fn dress(window: &Window, from: &Path) {
        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        let (mut big, mut small) = (HICON::default(), HICON::default());
        unsafe {
            ExtractIconExW(&wide(from), 0, Some(&mut big), Some(&mut small), 1);
            for (kind, icon) in [(ICON_BIG, big), (ICON_SMALL, small)] {
                if !icon.is_invalid() {
                    let icon = LPARAM(icon.0 as isize);
                    let _ = PostMessageW(Some(hwnd), WM_SETICON, WPARAM(kind as usize), icon);
                }
            }
        }
    }

    /// Masaüstü, Başlat menüsü ve görev çubuğundaki "Bounce" kısayolları.
    pub fn links(exe: &Path, from: &Path) {
        let start = r"Microsoft\Windows\Start Menu\Programs\Bounce.lnk";
        let inner = r"Microsoft\Windows\Start Menu\Programs\Bounce\Bounce.lnk";
        let bar = r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Bounce.lnk";
        let place = |root: &str, rest: &str| Some(Path::new(&std::env::var_os(root)?).join(rest));
        let all = [
            place("APPDATA", start),
            place("APPDATA", inner),
            place("APPDATA", bar),
            place("USERPROFILE", r"Desktop\Bounce.lnk"),
            place("OneDrive", r"Desktop\Bounce.lnk"),
            place("OneDrive", r"Masaüstü\Bounce.lnk"),
        ];
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let mut any = false;
            for path in all.into_iter().flatten().filter(|path| path.is_file()) {
                any |= link(&path, exe, from).unwrap_or(false);
            }
            if any {
                SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
            }
            CoUninitialize();
        }
    }

    /// Simgesi değiştiyse `true`. Başka bir programı açan kısayola dokunulmaz.
    unsafe fn link(path: &Path, exe: &Path, from: &Path) -> windows_core::Result<bool> {
        unsafe {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            let file: IPersistFile = link.cast()?;
            let path = wide(path);
            file.Load(PCWSTR(path.as_ptr()), STGM_READWRITE)?;
            let (mut now, mut index) = ([0u16; 520], 0);
            link.GetIconLocation(&mut now, &mut index)?;
            let end = now.iter().position(|one| *one == 0).unwrap_or(now.len());
            let now = String::from_utf16_lossy(&now[..end]);
            let ours = now.is_empty()
                || now.eq_ignore_ascii_case(&exe.to_string_lossy())
                || now.contains("io.github.kuzuw.bounce");
            if !ours || now.eq_ignore_ascii_case(&from.to_string_lossy()) {
                return Ok(false);
            }
            link.SetIconLocation(&wide(from), 0)?;
            file.Save(PCWSTR(path.as_ptr()), true)?;
            Ok(true)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icons_are_packed() {
        assert_eq!(plain("Qm91bmNl").as_deref(), Some(&b"Bounce"[..]));
        assert_eq!(plain("QQ==").as_deref(), Some(&b"A"[..]));
        assert_eq!(plain("a b"), None);
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend([0, 0, 1, 0, 0, 0, 1, 0, 9]);
        let icon = pack(&[png.clone()]).unwrap();
        assert_eq!(&icon[..8], [0, 0, 1, 0, 1, 0, 0, 0]);
        assert_eq!(&icon[22..], png);
        assert!(pack(&[b"GIF8".to_vec()]).is_none());
    }
}
