# Harf kulağını derler. ONNX Runtime (MIT) Microsoft'un yayınından, özeti denetlenerek alınır.
$ErrorActionPreference = 'Stop'
$version = '1.23.2'
$digest = '0b38df9af21834e41e73d602d90db5cb06dbd1ca618948b8f1d66d607ac9f3cd'
function Check { if ($LASTEXITCODE) { exit $LASTEXITCODE } }

$zip = "$env:RUNNER_TEMP\onnxruntime.zip"
curl.exe -fsSL --retry 3 -o $zip "https://github.com/microsoft/onnxruntime/releases/download/v$version/onnxruntime-win-x64-$version.zip"; Check
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $digest) { throw 'ONNX Runtime beklenen dosya değil' }
Expand-Archive $zip "$env:RUNNER_TEMP\onnxruntime" -Force
$ort = "$env:RUNNER_TEMP\onnxruntime\onnxruntime-win-x64-$version"
cmake -S scripts/harf -B harf-build -A x64 "-DORT=$($ort -replace '\\', '/')"; Check
cmake --build harf-build --config Release --parallel; Check

$out = 'src-tauri/vendor/harf'
New-Item $out -ItemType Directory -Force | Out-Null
Copy-Item harf-build/Release/harf.exe, "$ort/lib/onnxruntime.dll" $out
Copy-Item "$ort/LICENSE" "$out/onnxruntime-LICENSE.txt"
Copy-Item "$ort/ThirdPartyNotices.txt" "$out/onnxruntime-NOTICES.txt"
"Model: Omnilingual ASR 300M CTC (Meta, Apache 2.0), ONNX: k2-fsa/sherpa-onnx`r`nhttps://github.com/facebookresearch/omnilingual-asr" | Out-File "$out/harf-KAYNAK.txt" -Encoding utf8
& "$out/harf.exe" yok; Check
