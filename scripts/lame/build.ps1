# LAME 3.100'ü (LGPL) resmî deposunun yansımasından sabit sürümle derler.
# Bounce onu ayrı bir program olarak çalıştırır; kaynağı ve lisansı yanında durur.
$ErrorActionPreference = 'Stop'
$commit = '1f5cc9487284d5950343aa5d4f70de433468070a'
function Check { if ($LASTEXITCODE) { exit $LASTEXITCODE } }

git init --quiet lame-src; Check
git -C lame-src fetch --quiet --depth 1 https://github.com/lameproject/lame $commit; Check
git -C lame-src checkout --quiet FETCH_HEAD; Check
cmake -S scripts/lame -B lame-build -A x64 "-DLAME=$((Resolve-Path lame-src).Path -replace '\\', '/')"; Check
cmake --build lame-build --config Release --parallel; Check

$out = 'src-tauri/vendor/mp3'
New-Item $out -ItemType Directory -Force | Out-Null
Copy-Item lame-build/Release/lame.exe $out
Copy-Item lame-src/COPYING "$out/lame-LICENSE.txt"
"LAME 3.100, https://github.com/lameproject/lame/tree/$commit`r`nhttps://lame.sourceforge.io" | Out-File "$out/lame-KAYNAK.txt" -Encoding utf8
& "$out/lame.exe" --version; Check
