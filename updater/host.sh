#!/bin/bash
# Plus updater — Chrome native-messaging helper.
# Installed by "Auto-Update installieren.command". The extension asks it to update the extension
# folder this script lives in: "git pull" for a git checkout, otherwise download the GitHub
# release zip and copy it over the folder. Everything is inside main() so bash has read the whole
# script before the update replaces this file.

main() {
  export PATH=/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin
  export LC_ALL=C
  local DIR; DIR="$(cd "$(dirname "$0")/.." && pwd -P)"

  send() { # native messaging: 4-byte length (little endian) + JSON
    local m="$1" n=${#1}
    printf "$(printf '\\%03o\\%03o\\%03o\\%03o' $((n & 255)) $(((n >> 8) & 255)) $(((n >> 16) & 255)) $(((n >> 24) & 255)))"
    printf '%s' "$m"
  }
  json_str() { local s="${1//\\/\\\\}"; s="${s//\"/\\\"}"; s="${s//$'\n'/\\n}"; s="${s//$'\r'/}"; s="${s//$'\t'/ }"; printf '"%s"' "$s"; }
  fail() { send "{\"ok\":false,\"error\":$(json_str "$1")}"; exit 0; }

  local len msg action
  len=$(dd bs=1 count=4 2>/dev/null | od -An -tu4 | tr -d ' \n')
  [ -n "$len" ] || exit 0
  msg=$(dd bs=1 count="$len" 2>/dev/null)
  action=$(printf '%s' "$msg" | sed -n 's/.*"action"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')

  local homepage repo_url mode=zip
  homepage=$(sed -n 's/.*"homepage_url"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$DIR/manifest.json" | head -1)
  repo_url="${homepage%/}"
  [ -d "$DIR/.git" ] && git -C "$DIR" rev-parse >/dev/null 2>&1 && mode=git

  case "$action" in
    ping) send "{\"ok\":true,\"mode\":\"$mode\",\"dir\":$(json_str "$DIR")}" ;;
    update)
      if [ "$mode" = git ]; then
        local out before
        before=$(git -C "$DIR" rev-parse HEAD)
        out=$(git -C "$DIR" pull --ff-only 2>&1) || fail "git pull: $out"
        # Source checkout with a build step (almanus): install changed deps and rebuild.
        if [ -f "$DIR/package.json" ] && grep -q '"build"' "$DIR/package.json"; then
          if ! git -C "$DIR" diff --quiet "$before" HEAD -- package.json package-lock.json; then
            out=$(cd "$DIR" && npm install --no-audit --no-fund 2>&1) || fail "npm install: $(printf '%s' "$out" | tail -5)"
          fi
          out=$(cd "$DIR" && npm run build 2>&1) || fail "build: $(printf '%s' "$out" | tail -5)"
        fi
        send '{"ok":true,"mode":"git"}'
        return
      fi
      local url
      url=$(printf '%s' "$msg" | sed -n 's/.*"zipUrl"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
      case "$url" in
        "$repo_url"/releases/download/*.zip) ;;
        *) fail "Unerwartete Download-Adresse: $url" ;;
      esac
      case "$url" in *..*|*\'*|*\ *) fail "Ungültige Adresse" ;; esac
      local tmp; tmp=$(mktemp -d) || fail "mktemp"
      trap 'rm -rf "$tmp"' EXIT
      curl -fsSL --max-time 120 -o "$tmp/u.zip" "$url" || fail "Download fehlgeschlagen"
      ditto -x -k "$tmp/u.zip" "$tmp/x" || fail "Entpacken fehlgeschlagen"
      local src="$tmp/x"
      [ -f "$src/manifest.json" ] || src=$(dirname "$(find "$tmp/x" -maxdepth 2 -name manifest.json | head -1)")
      [ -f "$src/manifest.json" ] || fail "Kein manifest.json im Download"
      grep -q "\"homepage_url\"[[:space:]]*:[[:space:]]*\"$repo_url" "$src/manifest.json" || fail "Download gehört nicht zu dieser Erweiterung"
      ditto "$src" "$DIR" || fail "Kopieren fehlgeschlagen"
      xattr -dr com.apple.quarantine "$DIR" 2>/dev/null
      chmod +x "$DIR/updater/host.sh" 2>/dev/null
      send '{"ok":true,"mode":"zip"}'
      ;;
    *) fail "Unbekannte Aktion" ;;
  esac
}
main "$@"; exit 0
