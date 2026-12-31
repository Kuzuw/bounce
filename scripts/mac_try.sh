#!/bin/bash
# Mac'te derlenen Bounce'u açar; komutlarını, motorlarını ve sayfalarını içeriden dener (mac_page.js).
set -uo pipefail
mkdir -p sonuc "/tmp/bounce sınama"
app=src-tauri/target/release/bundle/macos/Bounce.app
data="$HOME/Library/Application Support/io.github.kuzuw.bounce"
say -o /tmp/k.aiff "And so my fellow Americans, ask not what your country can do for you, ask what you can do for your country."
afconvert -f WAVE -d LEI16@44100 -c 2 /tmp/k.aiff "/tmp/bounce sınama/konuşma.wav"
BOUNCE_DIL=en BOUNCE_SINAMA="$PWD/scripts/mac_page.js" "$app/Contents/MacOS/bounce" > sonuc/cikti.txt 2>&1 &
pid=$!
sleep 12; screencapture -x sonuc/acilis.png
log=$(find "$data" -name "gunluk.txt" | head -1)
for turn in $(seq 60); do sleep 10; [ $turn = 9 ] && ! grep -q SINAMA "$log" && break; grep -q 'SINAMA \["bitti"' "$log" && break; done
screencapture -x sonuc/son.png
kill -0 $pid && echo "GEÇTİ Bounce açık kaldı" || echo "KALDI Bounce kapandı"
kill $pid
cp "$log" sonuc/
find "$HOME/Library" -name "soz-hatasi.txt" -exec cp {} sonuc/ \; 2>/dev/null
python3 - <<'P'
import json,sys
import re
# Uzun satırı günlük kısaltır, o yüzden adı ve sonucu okunur, gerisi olduğu gibi basılır.
all_=[(*re.match(r'\["([^"]*)",(true|false)',one).groups(),one) for one in (line.split('SINAMA ',1)[1] for line in open('sonuc/gunluk.txt') if 'SINAMA ' in line)];bad=0
for name,ok,line in all_:
    ok=ok=='true'; print('GEÇTİ' if ok else 'KALDI',line.strip()[:400]); bad+=not ok and name!='indir'
sys.exit(bool(bad or not all_ or all_[-1][0]!='bitti'))
P
