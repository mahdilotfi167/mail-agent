#!/usr/bin/env bash
set -euo pipefail

installer=$1
platform=$2
version=$3
test -s "$installer"

case "$platform:$installer" in
  linux-*:*.deb)
    test "$(dpkg-deb -f "$installer" Version)" = "$version"
    test "$(dpkg-deb -f "$installer" Architecture)" = amd64
    contents=$(dpkg-deb --contents "$installer")
    grep -Eq ' (\./)?usr/bin/mail-agent-desktop$' <<< "$contents"
    ;;
  linux-*:*.AppImage)
    temp=$(mktemp -d)
    trap 'rm -rf "$temp"' EXIT
    cp "$installer" "$temp/installer"
    chmod +x "$temp/installer"
    cd "$temp"
    ./installer --appimage-extract >/dev/null
    test -x squashfs-root/AppRun
    ;;
  windows-*:*-setup.exe)
    test "$(wc -c < "$installer")" -gt 100000
    test "$(head -c 2 "$installer")" = MZ
    ;;
  macos-*:*.dmg)
    hdiutil verify "$installer"
    mount=$(mktemp -d)
    trap 'hdiutil detach "$mount" -quiet; rmdir "$mount"' EXIT
    hdiutil attach "$installer" -readonly -nobrowse -mountpoint "$mount" -quiet
    app="$mount/Mail Agent.app"
    entry=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
    test -x "$app/Contents/MacOS/$entry"
    expected=${platform#macos-}
    test "$(lipo -archs "$app/Contents/MacOS/$entry")" = "$expected"
    test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")" = "$version"
    codesign --verify --strict "$app"
    ;;
  *) echo "Unexpected package for $platform: $installer" >&2; exit 1 ;;
esac
