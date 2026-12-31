#!/bin/bash
# Mac'te derlenen Bounce'u açar, penceresini ve günlüğünü saklar.
set -uo pipefail
mkdir -p sonuc
app=src-tauri/target/release/bundle/macos/Bounce.app
codesign -dv "$app" 2>&1 | head -5
lipo -archs "$app/Contents/MacOS/"* ; ls -la "$app/Contents/Resources" "$app/Contents/Resources/motor"
data="$HOME/Library/Application Support/io.github.kuzuw.bounce"
BOUNCE_DIL=en "$app/Contents/MacOS/bounce" > sonuc/cikti.txt 2>&1 &
pid=$!
sleep 25
screencapture -x sonuc/acilis.png
kill -0 $pid && echo "GEÇTİ Bounce açık kaldı" || { echo "KALDI Bounce kapandı"; cat sonuc/cikti.txt; exit 1; }
find "$HOME/Library" -path "*io.github.kuzuw.bounce*" -maxdepth 5 | head -40
find "$HOME/Library" -name "gunluk.txt" -path "*bounce*" -exec cp {} sonuc/ \;
cat sonuc/gunluk.txt 2>/dev/null | head -40
osascript -e 'tell application "System Events" to get name of every window of (first process whose name is "bounce")' 2>&1 | head -2
kill $pid
# Arayüz gerçekten geldiyse dilini bildirmiştir.
grep -rq '"language": *"en"' "$data" 2>/dev/null && echo "GEÇTİ Arayüz geldi" || { echo "KALDI Arayüz haber vermedi"; exit 1; }
