#!/bin/bash
# @title        MotionToolkit installer (macOS)
# @version      0.1.0
# @author       La Gia Huy
# @since        2026-12-06
# @updated      2026-12-06
# @engine       bash 3.2 (macOS default)
# @target       macOS; After Effects 2022+ (CEP)
# @about        Double-click to install the MotionToolkit CEP extension for After Effects
#               (current user). Mac counterpart of install.ps1 -Copy: enables PlayerDebugMode
#               for CSXS 11-13, replaces any previous install with a fresh copy (dev files left
#               out, quarantine flag cleared) and removes old ScriptUI MotionToolkit_v* scripts.
#               "install.command --uninstall" removes the extension.
#               Must keep LF line endings and the executable bit (package_mac.py takes care of both).

NAME="MotionToolkit"
APP="After Effects"
APP_PROCESS="Adobe After Effects"
BUNDLE_ID="com.lagiahuy.motiontoolkit"
LEGACY_RE='^MotionToolkit_v[0-9][0-9.]*\.(jsx|jsxbin)$'

SRC="$(cd "$(dirname "$0")" && pwd)"
EXT_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions"
TARGET="$EXT_DIR/$BUNDLE_ID"

finish() {
    echo
    read -r -p "Press Return to close this window. " _
    exit "$1"
}

fail() {
    echo
    echo "INSTALLATION FAILED: $1"
    finish 1
}

remove_legacy_scripts() {
    local removed=0 dir f n
    for dir in "$HOME/Library/Preferences/Adobe/After Effects"/*/Scripts \
               "$HOME/Library/Preferences/Adobe/After Effects"/*/Scripts/"ScriptUI Panels"; do
        [ -d "$dir" ] || continue
        for f in "$dir"/*; do
            [ -f "$f" ] || continue
            n="$(basename "$f")"
            if [[ $n =~ $LEGACY_RE ]]; then
                if rm -f "$f"; then
                    echo "Removed old version: $f"
                    removed=$((removed + 1))
                else
                    echo "Warning: could not remove $f"
                fi
            fi
        done
    done
    if [ "$removed" -eq 0 ]; then
        echo "No old ScriptUI versions of $NAME found."
    fi
}

echo "=== $NAME installer for $APP ==="
echo

if [ "$1" = "--uninstall" ]; then
    rm -rf "$TARGET" || fail "Could not remove $TARGET."
    echo "Removed $NAME."
    echo "PlayerDebugMode was left on (other extensions may rely on it)."
    finish 0
fi

[ -f "$SRC/CSXS/manifest.xml" ] || fail "Keep install.command inside the $NAME folder (next to the CSXS folder) and run it again."

# 1. Let $APP load unsigned extensions.
for v in 11 12 13; do
    defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1 || fail "Could not turn on PlayerDebugMode."
done
echo "Enabled PlayerDebugMode for CSXS 11-13."

# 2. Fresh copy: remove the previous install, then copy everything except dev files.
mkdir -p "$EXT_DIR" || fail "Could not create $EXT_DIR."
rm -rf "$TARGET" || fail "Could not remove the previous install at $TARGET."
mkdir -p "$TARGET" || fail "Could not create $TARGET."
rsync -a \
    --exclude 'install.command' --exclude 'install.ps1' --exclude 'install.bat' \
    --exclude 'package_mac.py' --exclude 'README.md' --exclude 'How to install on Mac.txt' \
    --exclude '.debug' --exclude '.git' --exclude '.gitignore' --exclude '.gitattributes' \
    --exclude '.vscode' --exclude '__pycache__' --exclude '.DS_Store' \
    --exclude 'Thumbs.db' --exclude 'desktop.ini' \
    "$SRC/" "$TARGET/" || fail "Could not copy the files to $TARGET."
xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null
echo "Installed to $TARGET"

# 3. Old ScriptUI versions.
remove_legacy_scripts

echo
echo "Done."
if pgrep -f "$APP_PROCESS" >/dev/null 2>&1; then
    echo "$APP is open: quit it and start it again."
else
    echo "Start $APP."
fi
echo "Then open Window > Extensions > $NAME."
finish 0
