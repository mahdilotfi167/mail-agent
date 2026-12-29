#!/usr/bin/env bash
#
# Packages the Tauri Linux app (deb + AppImage) in a disposable container.
# No host packages are installed and no cargo output lands on the host root.
#
# Usage: bash apps/desktop/scripts/package-linux.sh [--no-build]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
APP="$ROOT/apps/desktop"
IMAGE="mail-agent-tauri-pack:trixie"
OUT="${TAURI_ARTIFACT_DIR:-$APP/dist-native}"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for the no-sudo packaging path." >&2
  exit 1
fi

if [[ "${1:-}" != "--no-build" ]]; then
  docker build -t "$IMAGE" "$APP/native"
fi

mkdir -p "$OUT"
# The bundler preserves icon permissions, and AppImages must be readable by
# users other than the builder. Normalize a copy, keeping the checkout private.
ICONS=$(mktemp -d)
trap 'rm -rf "$ICONS"' EXIT
cp -R "$APP/src-tauri/icons/." "$ICONS/"
chmod -R a+rX "$ICONS"
docker run --rm \
  --cpus=1 --memory=3g --memory-swap=3g \
  -e CARGO_BUILD_JOBS=1 -e CARGO_PROFILE_RELEASE_LTO=false \
  -v "$ROOT:/work" \
  -v "$ICONS:/work/apps/desktop/src-tauri/icons:ro" \
  -v "$OUT:/artifacts" \
  -e TAURI_BUNDLES="${TAURI_BUNDLES:-deb,appimage}" \
  -e APPIMAGE_EXTRACT_AND_RUN=1 -e NO_STRIP=true \
  -w /work \
  "$IMAGE" \
  bash -lc '
    set -euo pipefail
    umask 022
    cd /work
    npm ci --ignore-scripts >/dev/null
    cd /work/apps/desktop
    npx --no-install tauri build --features app-runtime --bundles "$TAURI_BUNDLES" -- --locked
    mkdir -p /artifacts
    if [ -d /tmp/target/release/bundle ]; then
      cp -a /tmp/target/release/bundle/. /artifacts/
    fi
    cp -a /tmp/target/release/mail-agent-desktop /artifacts/ 2>/dev/null || true
  '

echo "artifacts: $OUT"
find "$OUT" -maxdepth 3 -type f -printf '%P\n' | sed 's/^/  /'
