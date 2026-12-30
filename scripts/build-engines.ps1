# Söz motorunu (whisper.cpp) ve vokal ayırıcıyı (stems.cpp) sabit sürümden derler.
# İkisi de ekran kartını Vulkan ile kullanır: NVIDIA, AMD ve Intel aynı dosyayla çalışır,
# kart yoksa ya da sürücüsü eskiyse aynı program işlemciyle sürer.
param(
  [Parameter(Mandatory)][string]$Whisper,
  [Parameter(Mandatory)][string]$Stems,
  [Parameter(Mandatory)][string]$Vulkan
)
$ErrorActionPreference = 'Stop'

function Check { if ($LASTEXITCODE) { exit $LASTEXITCODE } }

$sdk = "C:\VulkanSDK\$Vulkan"
if (!(Test-Path "$sdk\Bin\glslc.exe")) {
  curl.exe -fsSL -o "$env:RUNNER_TEMP\vulkansdk.exe" "https://sdk.lunarg.com/sdk/download/$Vulkan/windows/vulkansdk-windows-X64-$Vulkan.exe"; Check
  $run = Start-Process "$env:RUNNER_TEMP\vulkansdk.exe" -Wait -PassThru -WindowStyle Hidden -ArgumentList '--accept-licenses', '--default-answer', '--confirm-command', 'install'
  if ($run.ExitCode) { throw "Vulkan SDK kurulamadı: $($run.ExitCode)" }
}
$env:VULKAN_SDK = $sdk
$env:PATH = "$sdk\Bin;$env:PATH"

# Her işlemci için ayrı dosya: motor açılırken bu bilgisayara uygun olanı seçer.
$common = @(
  '-A', 'x64'
  '-DBUILD_SHARED_LIBS=ON'
  '-DGGML_BACKEND_DL=ON'
  '-DGGML_CPU_ALL_VARIANTS=ON'
  '-DGGML_NATIVE=OFF'
  '-DGGML_OPENMP=OFF'
)
$out = 'src-tauri/vendor/motor'
New-Item $out -ItemType Directory -Force | Out-Null

git clone --quiet --depth 1 --branch $Whisper https://github.com/ggml-org/whisper.cpp whisper-src; Check
cmake -S whisper-src -B whisper-build @common -DGGML_VULKAN=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF; Check
cmake --build whisper-build --config Release --parallel; Check
Copy-Item whisper-build/bin/Release/whisper-cli.exe, whisper-build/bin/Release/whisper.dll, whisper-build/bin/Release/ggml*.dll $out

git init --quiet stems-src
git -C stems-src fetch --quiet --depth 1 https://github.com/betweentwomidnights/stems.cpp $Stems; Check
git -C stems-src checkout --quiet FETCH_HEAD; Check
git -C stems-src submodule update --init --depth 1 --quiet; Check
cmake -S stems-src -B stems-build @common -DSTEMS_VULKAN=ON -DBUILD_TESTING=OFF; Check
cmake --build stems-build --config Release --parallel; Check
Copy-Item stems-build/bin/Release/stems-split.exe, stems-build/bin/Release/stems-ggml*.dll $out

# Visual C++ çalışma dosyaları yanlarında gelir, ayrıca kurulum istemez.
$studio = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -property installationPath
$redist = Get-ChildItem "$studio\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT" | Sort-Object FullName | Select-Object -Last 1
Copy-Item "$redist\msvcp140.dll", "$redist\vcruntime140.dll", "$redist\vcruntime140_1.dll" $out

Copy-Item whisper-src/LICENSE "$out/whisper-LICENSE.txt"
Copy-Item stems-src/LICENSE "$out/stems-LICENSE.txt"
Get-ChildItem $out | Format-Table Name, Length
& "$out/whisper-cli.exe" --version
& "$out/stems-split.exe" --version; Check
