#!/bin/zsh
# Installs the Galds server as a login service (launchd) so it runs whenever this Mac is on.
# Undo with scripts/uninstall-service.sh.
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
case "$DIR" in
  "$HOME/Downloads"*|"$HOME/Desktop"*|"$HOME/Documents"*)
    echo "✗ $DIR is inside Downloads/Desktop/Documents, which macOS blocks for background services."
    echo "  Move the project (e.g. to ~/Galds) and run this again."
    exit 1;;
esac
NODE="$(command -v node)"
LABEL="lv.galds.server"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$DIR/state" "$HOME/Library/LaunchAgents"
(cd "$DIR" && npm run build >/dev/null)
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/server/index.js</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DIR/state/server.log</string>
  <key>StandardErrorPath</key><string>$DIR/state/server.log</string>
</dict>
</plist>
PLIST
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
sleep 1
curl -fsS http://127.0.0.1:5174/api/health >/dev/null && echo "✓ Galds server running on http://127.0.0.1:5174 (log: state/server.log)"
