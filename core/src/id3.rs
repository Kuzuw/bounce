//! MP3 dosyasının başındaki etiket (ID3v2.3): ad, sanatçı, tempo, ton, kapak, sözler.
//! 2.3 sürümü seçildi çünkü Windows Gezgini, telefonlar ve DJ programları hep onu okur.

#[derive(Clone, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Deserialize), serde(default))]
pub struct Tags {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub genre: String,
    pub year: String,
    pub key: String,
    pub isrc: String,
    pub comment: String,
    pub bpm: Option<f64>,
    /// Söylendiği an (milisaniye) ve satır.
    pub lines: Vec<(u32, String)>,
}

/// `cover`: türü ("image/jpeg") ve dosyanın kendisi.
pub fn tag(tags: &Tags, cover: Option<(&str, &[u8])>) -> Vec<u8> {
    let mut frames = Vec::new();
    let bpm = tags.bpm.filter(|bpm| (20.0..=400.0).contains(bpm));
    let bpm = bpm
        .map(|bpm| format!("{}", bpm.round()))
        .unwrap_or_default();
    for (name, text) in [
        (b"TIT2", &tags.title),
        (b"TPE1", &tags.artist),
        (b"TALB", &tags.album),
        (b"TCON", &tags.genre),
        (b"TYER", &tags.year),
        (b"TKEY", &tags.key),
        (b"TSRC", &tags.isrc),
        (b"TBPM", &bpm),
    ] {
        let text = text.trim();
        if !text.is_empty() {
            let wide = !text.is_ascii();
            let mut body = vec![u8::from(wide)];
            body.extend(encode(text, wide));
            frame(&mut frames, name, &body);
        }
    }
    let comment = tags.comment.trim();
    if !comment.is_empty() {
        frame(&mut frames, b"COMM", &described(comment));
    }
    let lines = tags
        .lines
        .iter()
        .filter(|(_, line)| !line.trim().is_empty());
    let words: Vec<_> = lines.clone().map(|(_, line)| line.trim()).collect();
    if !words.is_empty() {
        frame(&mut frames, b"USLT", &described(&words.join("\n")));
        // Zamanlı sözler: milisaniye (2), şarkı sözü (1).
        let mut body = vec![1];
        body.extend(b"tur\x02\x01");
        body.extend(ended("", true));
        for (at, line) in lines {
            body.extend(ended(line.trim(), true));
            body.extend(at.to_be_bytes());
        }
        frame(&mut frames, b"SYLT", &body);
    }
    if let Some((mime, image)) = cover {
        let mut body = vec![0];
        body.extend(mime.as_bytes());
        // 3: ön kapak, açıklamasız.
        body.extend([0, 3, 0]);
        body.extend(image);
        frame(&mut frames, b"APIC", &body);
    }
    if frames.is_empty() {
        return frames;
    }
    frames.extend([0; 512]);
    let size = frames.len() as u32;
    let mut out = b"ID3\x03\0\0".to_vec();
    out.extend([21, 14, 7, 0].map(|shift| (size >> shift & 0x7f) as u8));
    out.extend(frames);
    out
}

fn frame(out: &mut Vec<u8>, name: &[u8; 4], body: &[u8]) {
    out.extend(name);
    out.extend((body.len() as u32).to_be_bytes());
    out.extend([0, 0]);
    out.extend(body);
}

fn encode(text: &str, wide: bool) -> Vec<u8> {
    if !wide {
        return text.as_bytes().to_vec();
    }
    let units = std::iter::once(0xfeff).chain(text.encode_utf16());
    units.flat_map(u16::to_le_bytes).collect()
}

fn ended(text: &str, wide: bool) -> Vec<u8> {
    let mut out = encode(text, wide);
    out.extend(if wide { &[0, 0][..] } else { &[0] });
    out
}

/// Yorum ve söz çerçeveleri: dil, boş açıklama, metin.
fn described(text: &str) -> Vec<u8> {
    let mut body = vec![1];
    body.extend(b"tur");
    body.extend(ended("", true));
    body.extend(encode(text, true));
    body
}
