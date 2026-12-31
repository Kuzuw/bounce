#!/bin/bash
# Compiles our app icon into resources/assets/Assets.car. Run from a helium-macos checkout on a Mac.
# The layered icon needs a recent Xcode; the classic one always works.
set -u
assets="$PWD/resources/assets"; out="$(mktemp -d)"

compile() {  # <source> <oldest macOS>
  rm -rf "$out"; mkdir -p "$out"
  xcrun actool "$1" --compile "$out" --app-icon AppIcon --platform macosx --target-device mac \
    --minimum-deployment-target "$2" --development-region en --enable-on-demand-resources NO \
    --include-all-app-icons --output-format human-readable-text \
    --output-partial-info-plist "$out/p.plist" --errors --warnings 2>&1 | grep -v "^  *[0-9]* " | head -8
  [ -s "$out/Assets.car" ]
}

classic="$(mktemp -d)/Assets.xcassets"
mkdir -p "$classic/AppIcon.appiconset"
echo '{"info":{"author":"xcode","version":1}}' > "$classic/Contents.json"
images=""
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    pixels=$((size * scale))
    sips -z $pixels $pixels "$assets/legacy.png" --out "$classic/AppIcon.appiconset/$pixels-$scale.png" > /dev/null
    images="$images,{\"size\":\"${size}x${size}\",\"idiom\":\"mac\",\"filename\":\"$pixels-$scale.png\",\"scale\":\"${scale}x\"}"
  done
done
echo "{\"images\":[${images#,}],\"info\":{\"author\":\"xcode\",\"version\":1}}" > "$classic/AppIcon.appiconset/Contents.json"

if compile "$assets/AppIcon.icon" 26.0; then kind=layered
elif compile "$assets/AppIcon.icon" 13.0; then kind=layered-13
elif compile "$classic" 13.0; then kind=classic
else echo "No icon could be compiled"; exit 1; fi
cp "$out/Assets.car" "$assets/Assets.car"
echo "Icon: $kind, $(stat -f %z "$assets/Assets.car") bytes"
xcrun assetutil --info "$assets/Assets.car" | grep -E '"(Name|AssetType|SizeOnDisk)"' | sort | uniq -c | head -20
