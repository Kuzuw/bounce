use bounce_core::{digest, id3, pitch};

#[test]
fn known_digests() {
    let hex = |bytes: &[u8]| bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
    assert_eq!(
        hex(&digest::sha256(b"")),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert_eq!(
        hex(&digest::sha256(
            b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"
        )),
        "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
    );
    // RFC 7636, Ek B: PKCE örneği.
    let challenge = digest::base64url(&digest::sha256(
        b"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    ));
    for text in ["", "a", "ab", "abc", "Işık?>"] {
        let there = format!(
            "data:image/jpeg;base64,{}",
            digest::base64url(text.as_bytes())
        );
        assert_eq!(digest::base64(&there).unwrap(), text.as_bytes());
    }
    assert_eq!(digest::base64("QUI=").unwrap(), b"AB");
    assert_eq!(digest::base64("a!"), None);
    assert_eq!(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
}

#[test]
fn tag_size_and_turkish() {
    let tags = id3::Tags {
        title: "Işık".into(),
        bpm: Some(139.6),
        lines: vec![(1500, "bir satır".into())],
        ..Default::default()
    };
    let out = id3::tag(&tags, Some(("image/jpeg", b"resim")));
    let size = out[6..10]
        .iter()
        .fold(0usize, |size, &byte| size << 7 | usize::from(byte));
    assert_eq!(size + 10, out.len());
    let has = |part: &[u8]| out.windows(part.len()).any(|window| window == part);
    assert!(has(b"TBPM\0\0\0\x04\0\0\x00140") && has(b"image/jpeg\0\x03\0resim"));
    assert!(has(&"Işık"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect::<Vec<_>>()));
    assert!(id3::tag(&id3::Tags::default(), None).is_empty());
}

/// Titrek, 30 sent kaymış, harmonikli bir mırıldanma.
fn hum(melody: &[(f64, f64, f64)], rate: f64) -> Vec<f32> {
    let total = melody
        .iter()
        .map(|note| note.0 + note.1)
        .fold(0.0, f64::max)
        + 0.3;
    let mut out = vec![0f32; (total * rate) as usize];
    let mut phase = 0.0;
    for &(start, length, note) in melody {
        for i in 0..(length * rate) as usize {
            let t = i as f64 / rate;
            let wobble = 0.15 * (std::f64::consts::TAU * 5.5 * t).sin();
            phase += 440.0 * 2f64.powf((note + 0.3 + wobble - 69.0) / 12.0) / rate;
            let shape = (t / 0.03).min(1.0) * ((length - t) / 0.05).clamp(0.0, 1.0);
            let wave: f64 = (1..=5)
                .map(|h| (std::f64::consts::TAU * phase * h as f64).sin() / h as f64)
                .sum();
            out[(start * rate) as usize + i] += (0.25 * shape * wave) as f32;
        }
    }
    let mut seed = 1u32;
    for value in &mut out {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        *value += (seed as f32 / u32::MAX as f32 - 0.5) * 0.01;
    }
    out
}

#[test]
fn humming_becomes_notes() {
    for low in [48.0, 57.0, 69.0] {
        let steps = [0.0, 3.0, 7.0, 7.0, 5.0, -2.0];
        let melody: Vec<_> = steps
            .iter()
            .enumerate()
            .map(|(i, step)| (0.2 + i as f64 * 0.4, 0.38, low + step))
            .collect();
        let found = pitch::notes(&hum(&melody, 44_100.0), 44_100);
        let pitches: Vec<f64> = found
            .iter()
            .map(|note| f64::from(note.pitch) - low)
            .collect();
        assert_eq!(pitches, steps, "{found:?}");
        for (note, (start, length, _)) in found.iter().zip(&melody) {
            assert!(
                (note.start - start).abs() < 0.05 && (note.end - start - length).abs() < 0.08,
                "{note:?} {start}"
            );
        }
    }
    assert!(pitch::notes(&vec![0.0; 44_100], 44_100).is_empty());
    assert!(pitch::notes(&[], 44_100).is_empty());
}

#[test]
fn midi_file() {
    let note = |start, end, pitch| pitch::Note {
        start,
        end,
        pitch,
        velocity: 90,
    };
    // 120 BPM'de yarım saniye bir vuruş; ızgaraya oturunca sapmalar gider.
    let out = pitch::midi(&[note(1.0, 1.48, 60), note(1.52, 1.98, 62)], 120.0, 0.25);
    assert_eq!(&out[..14], b"MThd\0\0\0\x06\0\0\0\x01\x01\xe0");
    let track = &out[22..];
    assert_eq!(
        track,
        [
            0, 0xff, 0x51, 3, 7, 0xa1, 0x20, 0, 0x90, 60, 90, 0x83, 0x60, 0x80, 60, 0, 0, 0x90, 62,
            90, 0x83, 0x60, 0x80, 62, 0, 0, 0xff, 0x2f, 0
        ]
    );
    assert_eq!(
        u32::from_be_bytes([out[18], out[19], out[20], out[21]]) as usize,
        track.len()
    );
}
