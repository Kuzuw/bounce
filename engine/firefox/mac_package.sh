#!/bin/bash
# Signs the cross-compiled app for this Mac only ("ad hoc", no Apple account) and packs it again. Run on a Mac.
#   mac_package.sh <dmg from the build> <aarch64|x86_64> <new dmg>
set -euo pipefail
dmg="$1"; arch="$2"; out="$3"
work="$(mktemp -d)"; mkdir -p "$work/in" "$work/stage"

hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$work/in" > /dev/null
app="$(find "$work/in" -maxdepth 1 -name '*.app' -print -quit)"
[ -n "$app" ] || { echo "No app in $dmg"; ls -la "$work/in"; exit 1; }
name="$(basename "$app")"
ditto "$app" "$work/stage/$name"
[ -f "$work/in/.VolumeIcon.icns" ] && cp "$work/in/.VolumeIcon.icns" "$work/icon.icns"
hdiutil detach "$work/in" -force > /dev/null
app="$work/stage/$name"
xattr -cr "$app"

# From the inside out: loose programs and libraries, then bundles, then the app itself.
main="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")"
sign() { codesign --force --sign - --timestamp=none "$1"; }
find "$app/Contents" -type f -print0 | while IFS= read -r -d '' file; do
  [ "$file" = "$app/Contents/MacOS/$main" ] && continue
  case "$(file -b "$file")" in Mach-O*) sign "$file" ;; esac
done
find "$app/Contents" -depth -type d \( -name '*.app' -o -name '*.framework' -o -name '*.xpc' -o -name '*.bundle' -o -name '*.plugin' \) -print0 |
  while IFS= read -r -d '' bundle; do sign "$bundle"; done
sign "$app"
codesign --verify --deep --strict --verbose=1 "$app"

wanted="$arch"; [ "$arch" = aarch64 ] && wanted=arm64
have="$(lipo -archs "$app/Contents/MacOS/$main")"
[ "$have" = "$wanted" ] || { echo "Built for $have, wanted $wanted"; exit 1; }

# Does it start? Intel builds need Rosetta here, so a missing Rosetta is no failure.
if [ "$wanted" = "$(uname -m)" ] || arch "-$wanted" /usr/bin/true 2> /dev/null; then
  "$app/Contents/MacOS/$main" --version
  mkdir -p "$work/profile"
  echo '<body style="background: #d4f53c"><h1>Bounce</h1>' > "$work/page.html"
  perl -e 'alarm 120; exec @ARGV' "$app/Contents/MacOS/$main" --headless --no-remote --profile "$work/profile" \
    --screenshot "$work/page.png" "file://$work/page.html" || true
  [ -s "$work/page.png" ] || { echo "Started, but drew no page"; exit 1; }
  cp "$work/page.png" "$(dirname "$out")/first-page-$arch.png"
else
  echo "This Mac cannot run $wanted, start test skipped"
fi

ln -s /Applications "$work/stage/Applications"
rm -f "$out"
for try in 1 2 3; do
  hdiutil create -volname "${name%.app}" -srcfolder "$work/stage" -fs HFS+ -format UDZO -imagekey zlib-level=9 "$out" > /dev/null && break
  [ $try = 3 ] && exit 1
  sleep 10
done
hdiutil verify "$out" > /dev/null
ls -la "$out"
