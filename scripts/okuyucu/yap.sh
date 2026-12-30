#!/bin/sh
# ui/js/lib/mediabunny.js dosyasını kaynağından üretir. Mediabunny 1.66.8, MPL-2.0; kaynağı değiştirilmedi.
set -e
cd "$(dirname "$0")"
[ -d mediabunny ] || git clone -q --depth 1 --branch v1.66.8 https://github.com/Vanilagy/mediabunny mediabunny
npx --yes esbuild@0.25 giris.ts --bundle --format=esm --minify --target=chrome120 \
  --banner:js='/*! Mediabunny 1.66.8, MPL-2.0. Kaynak: https://github.com/Vanilagy/mediabunny */' --outfile=../../ui/js/lib/mediabunny.js
