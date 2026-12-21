#!/bin/bash
# Double-click to run Desktop Cookie Cutter from source. Edit any file and it updates by itself:
# window code/styles reload, main.js / capture.js restart the app.
cd "$(dirname "$0")" || exit 1
NAME="Desktop Cookie Cutter"
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js isn't installed. Get the LTS version from https://nodejs.org, then double-click this again."
  read -n 1 -s -r -p "Press any key to close"; exit 1
fi
[ -d node_modules ] || { echo "First run: installing (takes a minute)..."; npm install || { read -n 1 -s -r -p "Install failed. Press any key to close"; exit 1; }; }

# macOS remembers the screen-capture permission per app. Running plain Electron would mean granting it to "Electron"
# (or Terminal) and getting asked again whenever that changes. So make one branded copy of Electron, named after
# the app, signed once. It never changes while you edit the code, so the permission is granted a single time.
# It lives in your Applications folder (not inside Documents / iCloud, where macOS refuses to launch apps from).
mkdir -p "$HOME/Applications"
APP="$HOME/Applications/$NAME.app"
STAMPFILE="$HOME/Applications/.desktop-cookie-cutter-dev"
STAMP="$(node -p "require('./node_modules/electron/package.json').version")-$(shasum icon.icns | cut -c1-8)-4"
if [ ! -d "$APP" ] || [ "$(cat "$STAMPFILE" 2>/dev/null)" != "$STAMP" ]; then
  echo "Preparing $NAME (one time)..."
  pkill -f "$APP/Contents/MacOS" 2>/dev/null; sleep 1
  rm -rf "$APP"
  cp -R node_modules/electron/dist/Electron.app "$APP" || exit 1
  P="$APP/Contents/Info.plist"
  for kv in "CFBundleName:$NAME" "CFBundleDisplayName:$NAME" "CFBundleIdentifier:com.monstertrap.desktopcookiecutter.dev"; do
    k="${kv%%:*}"; v="${kv#*:}"
    /usr/libexec/PlistBuddy -c "Set :$k $v" "$P" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$k string $v" "$P"
  done
  cp icon.icns "$APP/Contents/Resources/electron.icns"
  xattr -cr "$APP" 2>/dev/null
  codesign --force --deep --sign - "$APP" 2>&1 | tail -1
  echo "$STAMP" > "$STAMPFILE"
fi

# only one copy should run, and a running copy keeps its old code
if pkill -f "$APP/Contents/MacOS" 2>/dev/null; then echo "Closed the copy that was already running."; sleep 1.5; fi

# Start it through macOS ("open"), not straight from this Terminal window. A program started from Terminal counts as
# part of Terminal, so macOS would ask for Terminal's permission instead of the app's. Started like this, the app is
# its own app, and "Desktop Cookie Cutter" is what appears in the Screen Recording list.
echo "Starting $NAME. Leave this window open while you work; close it (or press Ctrl+C) to quit the app."
LOG="${TMPDIR:-/tmp}/desktop-cookie-cutter.log"; : > "$LOG"
trap 'pkill -f "$APP/Contents/MacOS" 2>/dev/null' EXIT INT TERM
if ! open -W -n "$APP" --stdout "$LOG" --stderr "$LOG" --args "$PWD"; then
  echo
  echo "macOS wouldn't start it that way. Details:"
  codesign --verify --deep --strict "$APP" 2>&1 | head -5
  echo "Starting it directly instead. In that case macOS lists Terminal (not the app) under Screen Recording: allow that."
  echo
  DCC_VIA=Terminal "$APP/Contents/MacOS/Electron" "$PWD"
fi
echo "$NAME closed."
