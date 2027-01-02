//! İnen programların içindeki amblem ve adları Bounce'unkilerle değiştirir. ArtCraft amblemleri açık
//! lisansın dışında: değiştirilmiş kopyadan çıkarılmaları gerekiyor (docs/brand/LICENSE-brand.txt).
//! Dosyanın düzeni bozulmaz; her şey kendi yerine, kendi boyunda yazılır.

use std::{
    fs,
    io::{Error, ErrorKind, Result, Seek, SeekFrom, Write},
    path::Path,
};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
const END: &[u8] = b"IEND\xaeB`\x82";
/// Sürümü Bounce seçer; program kendi kendine güncellenirse hem ayrı bir kurulum açılır hem bunlar geri gelir.
const UPDATES: (&[u8], &[u8]) = (
    b"https://api.github.com/repos/",
    b"\xc0\x15/releases?per_page=30",
);
const NOWHERE: &[u8] = b"https://127.0.0.1:9//////////";

fn find(bytes: &[u8], what: &[u8], from: usize) -> Option<usize> {
    let (first, rest) = what.split_first()?;
    let mut at = from;
    loop {
        at += bytes.get(at..)?.iter().position(|byte| byte == first)?;
        if bytes[at + 1..].starts_with(rest) {
            return Some(at);
        }
        at += 1;
    }
}

fn number(bytes: &[u8], at: usize) -> Option<usize> {
    let four = bytes.get(at..at + 4)?;
    Some(u32::from_le_bytes(four.try_into().ok()?) as usize)
}

/// İmzanın dosyadaki yeri ve onu gösteren kaydın yeri.
fn signature(bytes: &[u8]) -> Option<(usize, usize)> {
    let header = number(bytes, 0x3c)?;
    let record = header + 24 + 112 + 4 * 8;
    bytes.get(header..)?.starts_with(b"PE\0\0").then_some(())?;
    let (start, size) = (number(bytes, record)?, number(bytes, record + 4)?);
    (start > 0 && start + size == bytes.len()).then_some((start, record))
}

/// Yazılacak parçalar: nereye, ne.
fn changes(bytes: &[u8], name: &str, texts: &[(&str, &str, &str)]) -> Vec<(usize, Vec<u8>)> {
    let mut all = Vec::new();
    let mut from = 0;
    while let Some(at) = find(bytes, PNG, from) {
        from = at + PNG.len();
        let side = |at: usize| bytes.get(at..at + 4).map(|four| four.to_vec());
        let (wide, high) = (side(at + 16), side(at + 20));
        let ours: &[u8] = match wide.as_deref() {
            Some([0, 0, 0, 128]) => include_bytes!("../icons/128x128.png"),
            // Amblemler 128, 256 ya da 1024 piksellik kareler; öteki resimlere dokunulmaz.
            Some([0, 0, 1, 0] | [0, 0, 4, 0]) => include_bytes!("../icons/128x128@2x.png"),
            _ => continue,
        };
        let Some(end) = find(bytes, END, at).map(|end| end + END.len()) else {
            break;
        };
        if wide == high && end - at >= ours.len() {
            let mut fresh = ours.to_vec();
            fresh.resize(end - at, 0);
            all.push((at, fresh));
        }
    }
    for (was, now, next) in texts {
        let mut fresh = now.replace("{}", name).into_bytes();
        if let Some(at) = find(bytes, format!("{was}{next}").as_bytes(), 0) {
            if fresh.len() <= was.len() {
                fresh.resize(was.len(), b' ');
                all.push((at, fresh));
            }
        }
    }
    if let Some(at) = find(bytes, &[UPDATES.0, UPDATES.1].concat(), 0) {
        all.push((at, NOWHERE.to_vec()));
    }
    all
}

pub fn apply(program: &Path, name: &str, texts: &[(&str, &str, &str)]) -> Result<()> {
    let bytes = fs::read(program)?;
    let missing = || Error::new(ErrorKind::InvalidData, "program beklenen dosya değil");
    let mut all = changes(&bytes, name, texts);
    // İçi değişen dosyanın imzası artık tutmaz; bozuk imza, imzasızdan kötüdür.
    let signed = signature(&bytes).ok_or_else(missing)?;
    all.push((signed.1, vec![0; 8]));
    drop(bytes);
    let mut file = fs::OpenOptions::new().write(true).open(program)?;
    for (at, fresh) in all {
        file.seek(SeekFrom::Start(at as u64))?;
        file.write_all(&fresh)?;
    }
    file.set_len(signed.0 as u64)?;
    file.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(side: u32, size: usize) -> Vec<u8> {
        let mut all = PNG.to_vec();
        all.extend(side.to_be_bytes());
        all.extend(side.to_be_bytes());
        all.resize(size - END.len(), 7);
        all.extend(END);
        all
    }

    #[test]
    fn only_logos_and_marked_names_change() {
        let (logo, other) = (png(128, 9000), png(512, 9000));
        let before = [&b"Craft x"[..], &logo, &other, b"CraftDrop"].concat();
        let mut after = before.clone();
        for (at, fresh) in changes(&before, "Renk", &[("Craft", "{}", "Drop")]) {
            after[at..at + fresh.len()].copy_from_slice(&fresh);
        }
        assert_eq!(after.len(), before.len());
        assert!(after.starts_with(b"Craft x") && after.ends_with(b"Renk Drop"));
        assert!(after[7..].starts_with(include_bytes!("../icons/128x128.png")));
        assert!(find(&after, &other, 0).is_some());
        assert!(changes(&before, "Çok uzun ad", &[("Craft", "{}", "Drop")]).len() == 1);
    }

    #[test]
    fn the_dead_address_fits() {
        assert_eq!(UPDATES.0.len(), NOWHERE.len());
    }
}
