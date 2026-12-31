//! Kayıt defterinin Bounce'un kullandığı kadarı. Yalnızca bu kullanıcının bölümüne yazar.

use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, RegSetKeyValueW, HKEY,
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, REG_SZ, RRF_RT_REG_SZ,
};
use windows_core::{HSTRING, PWSTR};

/// Programların kendini yazdığı iki yer: önce bu kullanıcı, sonra bütün bilgisayar.
const ROOTS: [HKEY; 2] = [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE];

fn text_at(root: HKEY, key: &str, name: &str) -> Option<String> {
    let mut text = [0u16; 1024];
    let mut size = std::mem::size_of_val(&text) as u32;
    let done = unsafe {
        RegGetValueW(
            root,
            &HSTRING::from(key),
            &HSTRING::from(name),
            RRF_RT_REG_SZ,
            None,
            Some(text.as_mut_ptr().cast()),
            Some(&mut size),
        )
    };
    let end = text.iter().position(|one| *one == 0).unwrap_or(text.len());
    done.is_ok().then(|| String::from_utf16_lossy(&text[..end]))
}

/// Anahtarın altındaki anahtarların adları.
fn children(root: HKEY, key: &str) -> Vec<String> {
    let (mut open, mut names) = (HKEY::default(), Vec::new());
    unsafe {
        if !RegOpenKeyExW(root, &HSTRING::from(key), None, KEY_READ, &mut open).is_ok() {
            return names;
        }
        for index in 0..200 {
            let mut name = [0u16; 256];
            let mut size = name.len() as u32;
            let slot = Some(PWSTR(name.as_mut_ptr()));
            if !RegEnumKeyExW(open, index, slot, &mut size, None, None, None, None).is_ok() {
                break;
            }
            names.push(String::from_utf16_lossy(&name[..size as usize]));
        }
        let _ = RegCloseKey(open);
    }
    names
}

/// İki yerde de aranır.
pub fn read(key: &str, name: &str) -> Vec<String> {
    let found = ROOTS.iter().filter_map(|root| text_at(*root, key, name));
    found.collect()
}

/// `key` altındaki her anahtarın `rest` altındaki adsız değeri.
pub fn read_each(key: &str, rest: &str) -> Vec<String> {
    let mut found = Vec::new();
    for root in ROOTS {
        for name in children(root, key) {
            found.extend(text_at(root, &format!(r"{key}\{name}\{rest}"), ""));
        }
    }
    found
}

/// (anahtar, ad, değer) satırlarını bu kullanıcının bölümüne yazar.
pub fn write(lines: &[(&str, &str, &str)]) -> Result<(), String> {
    for (key, name, value) in lines {
        let text: Vec<u16> = value.encode_utf16().chain([0]).collect();
        let done = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                &HSTRING::from(*key),
                &HSTRING::from(*name),
                REG_SZ.0,
                Some(text.as_ptr().cast()),
                (text.len() * 2) as u32,
            )
        };
        done.ok().map_err(|error| error.message())?;
    }
    Ok(())
}
