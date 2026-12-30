# Contributing

[Türkçe](#katkı)

Found a bug? Open an issue. In Bounce, **Ayarlar > Sorun bildir** (Settings > Report a problem) collects what we need. Song names and your Windows user name are removed, and you copy the text yourself.

## Adding a skin

1. Make Bounce look the way you want.
2. Open **Özelleştir > Sakla ve paylaş > Dosya olarak kaydet** (Customize > Save and share > Save as file).
3. Put the file in `skins/` with a lowercase dashed name, like `night-road.bounce-tema`.
4. Open a pull request with a screenshot.

Use a background you made or may share. No film, game or brand art, and no CSS that loads anything from outside.

## Code

- The interface lives in `ui/` as plain JavaScript, with no build step.
- Interface text and comments are in Turkish for now. Pull requests in English are welcome.
- Run `cargo fmt` and `cargo clippy` for Rust, and `cargo test --manifest-path core/Cargo.toml` for the audio code.
- A new command also needs its permission in `src-tauri/build.rs` and `src-tauri/capabilities/ui.json`. `python scripts/izinler.py` checks that.

Contributions are released under GPL-3.0.

---

# Katkı

Hata bildirmek için issue aç. **Ayarlar > Sorun bildir** gereken bilgileri toplar.

## Skin eklemek

1. Bounce'u istediğin gibi yap.
2. **Özelleştir > Sakla ve paylaş > Dosya olarak kaydet**.
3. Dosyayı `skins/` klasörüne koy, adını küçük harfle ve tireyle yaz.
4. Pull request aç, içine bir ekran görüntüsü ekle.

Arka plan resmin ya sana ait olsun ya da paylaşmana izin versin. Film, oyun ya da marka görselleri kabul edilmez. CSS'in dışarıdan bir şey yüklemesin.

Türkçe yazabilirsin. Gönderdiğin kod GPL-3.0 ile yayınlanır.
