#!/bin/bash
# Söz motoru, vokal ayırıcı, harf kulağı ve MP3 motoru, Mac için. Windows'takilerle aynı sabit sürümler
# (bkz. build-engines.ps1, harf/build.ps1, lame/build.ps1); ekran kartını Metal ile kullanır.
set -euo pipefail
out=src-tauri/vendor/mac; mkdir -p "$out"
export MACOSX_DEPLOYMENT_TARGET=13.3
common=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON)

git clone --quiet --depth 1 --branch "$WHISPER" https://github.com/ggml-org/whisper.cpp whisper-src
cmake -S whisper-src -B whisper-build "${common[@]}" -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF > /dev/null
cmake --build whisper-build --parallel --target whisper-cli | tail -3
cp whisper-build/bin/whisper-cli whisper-src/LICENSE "$out/"; mv "$out/LICENSE" "$out/whisper-LICENSE.txt"

git init --quiet stems-src; git -C stems-src fetch --quiet --depth 1 https://github.com/betweentwomidnights/stems.cpp "$STEMS"
git -C stems-src checkout --quiet FETCH_HEAD; git -C stems-src submodule update --init --depth 1 --quiet
cmake -S stems-src -B stems-build "${common[@]}" -DSTEMS_METAL=ON -DBUILD_TESTING=OFF > /dev/null
cmake --build stems-build --parallel | tail -3
cp stems-build/bin/stems-split "$out/"; cp stems-src/LICENSE "$out/stems-LICENSE.txt"

ort=1.23.2; arch=$(uname -m)
curl -fsSL --retry 3 -o ort.tgz "https://github.com/microsoft/onnxruntime/releases/download/v$ort/onnxruntime-osx-$arch-$ort.tgz"
shasum -a 256 ort.tgz; grep -q "$(shasum -a 256 ort.tgz | cut -d' ' -f1)" scripts/harf/mac.sha256
tar -xf ort.tgz; here="$PWD/onnxruntime-osx-$arch-$ort"
cmake -S scripts/harf -B harf-build -DCMAKE_BUILD_TYPE=Release "-DORT=$here" "-DCMAKE_INSTALL_RPATH=@executable_path" -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON > /dev/null
cmake --build harf-build --parallel | tail -3
cp harf-build/harf "$here/lib/libonnxruntime.$ort.dylib" "$out/"
cp "$here/LICENSE" "$out/onnxruntime-LICENSE.txt"; cp "$here/ThirdPartyNotices.txt" "$out/onnxruntime-NOTICES.txt"

commit=$(sed -n "s/^\$commit = '\(.*\)'/\1/p" scripts/lame/build.ps1)
git init --quiet lame-src; git -C lame-src fetch --quiet --depth 1 https://github.com/lameproject/lame "$commit"; git -C lame-src checkout --quiet FETCH_HEAD
cmake -S scripts/lame -B lame-build -DCMAKE_BUILD_TYPE=Release "-DLAME=$PWD/lame-src" > /dev/null
cmake --build lame-build --parallel | tail -3
cp lame-build/lame "$out/"; cp lame-src/COPYING "$out/lame-LICENSE.txt"
printf 'LAME 3.100, https://github.com/lameproject/lame/tree/%s\n' "$commit" > "$out/lame-KAYNAK.txt"
ls -la "$out"; otool -L "$out/harf" "$out/stems-split" | grep -v "/usr/lib\|/System" || true
"$out/whisper-cli" --version; "$out/stems-split" --version; "$out/harf" yok; "$out/lame" --version | head -1
