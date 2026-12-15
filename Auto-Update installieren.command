#!/bin/bash
# Doppelklicken, um Ein-Klick- und Auto-Updates für diese Erweiterung zu aktivieren.
# Registriert updater/host.sh als "Native Messaging Host" für alle installierten Chromium-Browser
# (Chrome, Brave, Edge, Arc, Vivaldi, Chromium, Opera, Thorium). Rückgängig: mit --uninstall starten.
set -e
DIR="$(cd "$(dirname "$0")" && pwd -P)"
HOMEPAGE=$(sed -n 's/.*"homepage_url"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$DIR/manifest.json" | head -1)
OWNER=$(echo "$HOMEPAGE" | sed -n 's#.*github\.com/\([^/]*\)/\([^/]*\).*#\1#p')
REPO=$(echo "$HOMEPAGE" | sed -n 's#.*github\.com/\([^/]*\)/\([^/]*\).*#\2#p')
HOST=$(echo "com.$OWNER.$REPO" | tr 'A-Z' 'a-z' | sed 's/[^a-z0-9_.]/_/g')
NAME=$(sed -n 's/.*"name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$DIR/manifest.json" | head -1)

# ID einer entpackten Erweiterung = SHA-256 des Ordnerpfads, erste 32 Hex-Zeichen als a–p.
ID=$(printf '%s' "$DIR" | shasum -a 256 | cut -c1-32 | tr '0-9a-f' 'a-p')
IDS="\"chrome-extension://$ID/\""
for extra in "$@"; do
  case "$extra" in [a-p][a-p][a-p][a-p]*) IDS="$IDS, \"chrome-extension://$extra/\"" ;; esac
done

SUPPORT="$HOME/Library/Application Support"
BROWSERS=("Google/Chrome" "Google/Chrome Beta" "Google/Chrome Canary" "Chromium" "BraveSoftware/Brave-Browser"
          "Microsoft Edge" "Arc/User Data" "Vivaldi" "com.operasoftware.Opera" "Thorium")

if [ "$1" = "--uninstall" ]; then
  for b in "${BROWSERS[@]}"; do rm -f "$SUPPORT/$b/NativeMessagingHosts/$HOST.json"; done
  echo "Auto-Update für $NAME entfernt."; exit 0
fi

chmod +x "$DIR/updater/host.sh"
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null || true

n=0
for b in "${BROWSERS[@]}"; do
  [ -d "$SUPPORT/$b" ] || continue
  mkdir -p "$SUPPORT/$b/NativeMessagingHosts"
  cat > "$SUPPORT/$b/NativeMessagingHosts/$HOST.json" <<JSON
{
  "name": "$HOST",
  "description": "$NAME updater",
  "path": "$DIR/updater/host.sh",
  "type": "stdio",
  "allowed_origins": [ $IDS ]
}
JSON
  echo "✓ $b"
  n=$((n + 1))
done

echo
if [ "$n" = 0 ]; then echo "Kein Chromium-Browser gefunden."; exit 1; fi
echo "Auto-Update für $NAME ist eingerichtet (Erweiterungs-ID $ID)."
echo "Wichtig: Den Ordner nicht verschieben – sonst dieses Skript erneut ausführen."
echo "Lade die Erweiterung unter chrome://extensions einmal neu. Dieses Fenster kann geschlossen werden."
