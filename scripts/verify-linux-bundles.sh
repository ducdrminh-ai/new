#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

TMP_BASE="$(mktemp -d /tmp/fp-bundle-verify-XXXXXX)"
cleanup() {
  rm -rf "$TMP_BASE"
}
trap cleanup EXIT

EXPECTED_VERSION="$(node -p "require('$ROOT_DIR/package.json').version")"

echo "=== Locating Linux Release Bundles (v${EXPECTED_VERSION}) ==="
DEB="$ROOT_DIR/src-tauri/target/release/bundle/deb/FilePilot_${EXPECTED_VERSION}_amd64.deb"
if [[ ! -f "$DEB" ]]; then
  DEB="$(find "$ROOT_DIR/src-tauri/target/release/bundle/deb" -maxdepth 1 -name '*.deb' | head -n 1)"
fi
if [[ -z "$DEB" || ! -f "$DEB" ]]; then
  echo "ERROR: No .deb bundle found under src-tauri/target/release/bundle/deb" >&2
  exit 1
fi

APPIMAGE="$ROOT_DIR/src-tauri/target/release/bundle/appimage/FilePilot_${EXPECTED_VERSION}_amd64.AppImage"
if [[ ! -f "$APPIMAGE" ]]; then
  APPIMAGE="$(find "$ROOT_DIR/src-tauri/target/release/bundle/appimage" -maxdepth 1 -name '*.AppImage' | head -n 1)"
fi
if [[ -z "$APPIMAGE" || ! -f "$APPIMAGE" ]]; then
  echo "ERROR: No .AppImage bundle found under src-tauri/target/release/bundle/appimage" >&2
  exit 1
fi

echo "Found .deb:      $DEB"
echo "Found .AppImage: $APPIMAGE"
echo ""
echo "=== Checksums ==="
sha256sum "$DEB" "$APPIMAGE"

echo ""
echo "=== Verifying .deb Metadata & Contents ==="
DEB_INFO="$(dpkg-deb --info "$DEB")"
echo "$DEB_INFO"
echo "$DEB_INFO" | grep -Eq "Package: file-?pilot"
echo "$DEB_INFO" | grep -q "Version: ${EXPECTED_VERSION}"
echo "$DEB_INFO" | grep -q "Section: utils"
echo "$DEB_INFO" | grep -q "Priority: optional"

dpkg-deb --contents "$DEB"

TMP_DEB="$TMP_BASE/deb-root"
mkdir -p "$TMP_DEB"
dpkg-deb -x "$DEB" "$TMP_DEB"

test -x "$TMP_DEB/usr/bin/filepilot"
file "$TMP_DEB/usr/bin/filepilot" | grep -q "ELF"
if ldd "$TMP_DEB/usr/bin/filepilot" | grep -q "not found"; then
  echo "ERROR: Unresolved shared library dependency in packaged binary" >&2
  ldd "$TMP_DEB/usr/bin/filepilot" >&2
  exit 1
fi

DEB_DESKTOP="$(find "$TMP_DEB/usr/share/applications" -maxdepth 1 -name '*.desktop' | head -n 1)"
test -f "$DEB_DESKTOP"
echo ""
echo "=== Validating .deb Desktop Entry ($DEB_DESKTOP) ==="
cat "$DEB_DESKTOP"
desktop-file-validate "$DEB_DESKTOP"
grep -q "^Keywords=files;search;notes;workspace;pdf;markdown;document;fts5;" "$DEB_DESKTOP"
grep -q "^StartupWMClass=filepilot" "$DEB_DESKTOP"
grep -q "^Categories=" "$DEB_DESKTOP"
grep -q "^Icon=filepilot" "$DEB_DESKTOP"
grep -q "^Exec=filepilot" "$DEB_DESKTOP"

echo ""
echo "=== Verifying .deb Hicolor Icons ==="
ICON_FILES="$(find "$TMP_DEB/usr/share/icons/hicolor" -type f -name '*.png' | sort)"
echo "$ICON_FILES"
ICON_COUNT="$(echo "$ICON_FILES" | grep -c '\.png$' || true)"
test "$ICON_COUNT" -ge 4
while IFS= read -r icon_path; do
  file "$icon_path" | grep -q "PNG image data"
done <<< "$ICON_FILES"

echo ""
echo "=== Simulating .deb Install Compatibility ==="
sudo dpkg --dry-run -i "$DEB"

echo ""
echo "=== Clean-Environment Launch Test (.deb extracted binary) ==="
TMP_DEB_HOME="$TMP_BASE/deb-home"
mkdir -p "$TMP_DEB_HOME/.local/share" "$TMP_DEB_HOME/.config"
set +e
HOME="$TMP_DEB_HOME" \
  XDG_DATA_HOME="$TMP_DEB_HOME/.local/share" \
  XDG_CONFIG_HOME="$TMP_DEB_HOME/.config" \
  WEBKIT_DISABLE_DMABUF_RENDERER=1 \
  LIBGL_ALWAYS_SOFTWARE=1 \
  timeout 6s "$TMP_DEB/usr/bin/filepilot"
DEB_CODE=$?
set -e
echo "deb_launch_exit_code=$DEB_CODE"
test "$DEB_CODE" -eq 124
test -f "$TMP_DEB_HOME/.local/share/io.filepilot.desktop/filepilot.db"
ls -la "$TMP_DEB_HOME/.local/share/io.filepilot.desktop/"

echo ""
echo "=== Verifying .AppImage Contents & Desktop Entry ==="
chmod +x "$APPIMAGE"
file "$APPIMAGE" | grep -q "ELF"

TMP_APPIMG="$TMP_BASE/appimage-extract"
mkdir -p "$TMP_APPIMG"
(cd "$TMP_APPIMG" && "$APPIMAGE" --appimage-extract >/dev/null)

SQUASH="$TMP_APPIMG/squashfs-root"
test -d "$SQUASH"
test -x "$SQUASH/AppRun"
test -x "$SQUASH/usr/bin/filepilot"
test -e "$SQUASH/.DirIcon"

APPIMG_DESKTOP="$(find "$SQUASH" -maxdepth 1 -name '*.desktop' | head -n 1)"
test -f "$APPIMG_DESKTOP"
desktop-file-validate "$APPIMG_DESKTOP"

APPIMG_ICONS="$(find "$SQUASH" -maxdepth 3 -name '*.png' | sort)"
echo "$APPIMG_ICONS"
test -n "$APPIMG_ICONS"

echo ""
echo "=== Clean-Environment Launch Test (.AppImage APPIMAGE_EXTRACT_AND_RUN=1) ==="
TMP_APPIMG_HOME="$TMP_BASE/appimage-home"
mkdir -p "$TMP_APPIMG_HOME/.local/share" "$TMP_APPIMG_HOME/.config"
set +e
APPIMAGE_EXTRACT_AND_RUN=1 \
  HOME="$TMP_APPIMG_HOME" \
  XDG_DATA_HOME="$TMP_APPIMG_HOME/.local/share" \
  XDG_CONFIG_HOME="$TMP_APPIMG_HOME/.config" \
  WEBKIT_DISABLE_DMABUF_RENDERER=1 \
  LIBGL_ALWAYS_SOFTWARE=1 \
  timeout 8s "$APPIMAGE"
APPIMG_CODE=$?
set -e
echo "appimage_launch_exit_code=$APPIMG_CODE"
test "$APPIMG_CODE" -eq 124
test -f "$TMP_APPIMG_HOME/.local/share/io.filepilot.desktop/filepilot.db"
ls -la "$TMP_APPIMG_HOME/.local/share/io.filepilot.desktop/"

echo ""
echo "ALL LINUX BUNDLE VERIFICATIONS PASSED."
