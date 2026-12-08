#!/usr/bin/env bash
# Build the single-file Linux app (AppImage): one file to open and close, no
# install, no root.
#
# Tauri's own AppImage step fails on this machine in two places, both handled
# here:
#   1. it downloads linuxdeploy as an AppImage, which needs FUSE — this runs it
#      with APPIMAGE_EXTRACT_AND_RUN=1 so it unpacks itself instead;
#   2. the desktop file declares "Icon=app" while the staging folder ships
#      "PASADA.png", so appimagetool refuses to package — this copies the icon
#      to the name the desktop file asks for.
#
# Everything is cached after the first run; later runs only redo the changed
# parts.
set -euo pipefail

cd "$(dirname "$0")/.."

export APPIMAGE_EXTRACT_AND_RUN=1
export NO_STRIP=1

# Absolute paths: the packaging plugin runs appimagetool from a temporary
# folder, so a relative AppDir would not resolve.
BUNDLE="$(pwd)/src-tauri/target/release/bundle/appimage"
APPDIR="$BUNDLE/PASADA.AppDir"
CACHE="$HOME/.cache/tauri"
VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
OUTPUT="$BUNDLE/PASADA_${VERSION}_amd64.AppImage"

# THE SIDECAR IS A RESOURCE, NOT A TAURI OUTPUT. Tauri copies whatever sits in
# src-tauri/backend/, so a local build used to package the previous backend
# while the frontend was fresh. Rebuild the PyInstaller ONEDIR first and copy
# it in, then every AppImage contains the engine from this source tree. Set
# SKIP_BACKEND_REBUILD=1 only when a caller has just built and copied it.
if [ "${SKIP_BACKEND_REBUILD:-}" != "1" ]; then
  BACKEND="$(cd .. && pwd)/backend"
  # `python -m PyInstaller`, not the pyinstaller shim: a copied/moved venv
  # can leave the shim's shebang pointing at an old absolute path.
  (cd "$BACKEND" && venv/bin/python -m PyInstaller --clean --noconfirm pasada-backend.spec)
  rm -rf src-tauri/backend/*
  cp -r "$BACKEND/dist/pasada-backend/." src-tauri/backend/
fi

# The frontend, then the Rust shell. The bundle step is expected to fail at
# its last stage on this machine, so that failure is tolerated. Any other
# failure is not: a stale AppDir left by an earlier run would package old
# code, so a fresh app binary is required before going on.
MARKER="$(mktemp)"
if ! npx tauri build --bundles appimage; then
  if [ ! "$APPDIR/usr/bin/app" -nt "$MARKER" ]; then
    echo "The Tauri build did not produce a fresh app, so nothing is packaged." >&2
    exit 1
  fi
  echo "Tauri's last packaging step failed (expected here); finishing by hand."
fi

# The icon name must match "Icon=" in PASADA.desktop.
cp -f "$APPDIR/PASADA.png" "$APPDIR/app.png"

ARCH=x86_64 OUTPUT="$OUTPUT" "$CACHE/linuxdeploy-plugin-appimage.AppImage" --appdir "$APPDIR"
echo "Built: $OUTPUT"
