#!/bin/bash
# Saves the Gmail app password for Galds (Shopping assistant by email) into state/secrets.env.
# The password is not shown while you paste it and is not written to your shell history.
set -euo pipefail
FILE="$(cd "$(dirname "$0")/.." && pwd)/state/secrets.env"
touch "$FILE" && chmod 600 "$FILE"

echo "Galds: save the Gmail app password"
echo "Paste the 16-letter app password below and press Enter (nothing will appear while you paste)."
SAVED="$(grep -E "^GMAIL_USER=" "$FILE" | head -1 | cut -d= -f2- || true)"
read -r -p "Gmail address${SAVED:+ [$SAVED]}: " GUSER
GUSER="${GUSER:-$SAVED}"
if [ -z "$GUSER" ]; then echo "No Gmail address given. Nothing saved."; exit 1; fi
read -r -s -p "App password: " PW
echo
PW="${PW// /}"
if [ ${#PW} -ne 16 ]; then
  echo "That was ${#PW} characters, not 16. Nothing saved. Run this again with the app password."
  exit 1
fi
# Replace any earlier Gmail lines, keep everything else.
grep -v -E '^(GMAIL_USER|GMAIL_APP_PASSWORD)=' "$FILE" > "$FILE.tmp" || true
printf "GMAIL_USER=%s\nGMAIL_APP_PASSWORD=%s\n" "$GUSER" "$PW" >> "$FILE.tmp"
mv "$FILE.tmp" "$FILE" && chmod 600 "$FILE"
unset PW
echo "Saved. You can close this tab."
