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
result=$(find "$data" -name "sinama.json" 2>/dev/null | head -1)
for _ in $(seq 60); do
  sleep 10; result=$(find "$data" -name "sinama.json" 2>/dev/null | head -1)
  [ -n "$result" ] && grep -q bitti "$result" && break
done
screencapture -x sonuc/son.png
kill -0 $pid && echo "GEÇTİ Bounce açık kaldı" || echo "KALDI Bounce kapandı"
kill $pid
find "$data" -name "gunluk.txt" -exec cp {} sonuc/ \;
cp "$data"/**/soz-hatasi.txt "$data"/soz-hatasi.txt sonuc/ 2>/dev/null
[ -n "$result" ] && cp "$result" sonuc/ || { echo "KALDI Sınama hiç yazmadı"; exit 1; }
python3 - <<'P'
import json,sys
all_=json.load(open('sonuc/sinama.json'));bad=0
for name,(ok,*rest) in all_.items():
    print('GEÇTİ' if ok else 'KALDI',name,json.dumps(rest,ensure_ascii=False)[:400]); bad+=not ok and name!='indir'
sys.exit(bool(bad or 'bitti' not in all_))
P
