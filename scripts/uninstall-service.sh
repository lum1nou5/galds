#!/bin/zsh
# Stops the Galds login service and removes it.
LABEL="lv.galds.server"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null && echo "✓ stopped" || echo "not running"
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
