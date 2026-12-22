#!/usr/bin/env bash
# Install the ModBot Manager desktop entry and icon for the current user.
# No sudo is required. Safe to re-run.
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
assets_dir="$(cd -- "$script_dir/../assets" && pwd)"

apps_dir="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
icons_dir="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/scalable/apps"
binary="$HOME/.local/bin/modbot-manager"
desktop_src="$assets_dir/modbot-manager.desktop"
desktop_dst="$apps_dir/modbot-manager.desktop"

if [[ ! -x "$binary" ]]; then
  echo "Expected an executable at $binary. Install the packaged app first." >&2
  exit 1
fi

# ModBot is bundled inside the installed app. Only pass MODBOT_DIR when the
# caller explicitly overrides it.
mkdir -p "$apps_dir" "$icons_dir"

desktop_tmp="$(mktemp)"
trap 'rm -f "$desktop_tmp"' EXIT

sed_escape() {
  local value=$1
  value=${value//\\/\\\\}
  value=${value//&/\\&}
  value=${value//|/\\|}
  printf '%s' "$value"
}

binary_replacement="$(sed_escape "$binary")"

cp "$desktop_src" "$desktop_tmp"
if [[ -n "${MODBOT_DIR:-}" ]]; then
  modbot_replacement="$(sed_escape "$MODBOT_DIR")"
  exec_line="Exec=env MODBOT_DIR=\"$modbot_replacement\" \"$binary_replacement\""
else
  exec_line="Exec=\"$binary_replacement\""
fi
sed -i -e "s|^Exec=.*|$exec_line|" "$desktop_tmp"
if ! grep -q '^TryExec=' "$desktop_tmp"; then
  sed -i "/^Exec=/a TryExec=$binary_replacement" "$desktop_tmp"
else
  sed -i -e "s|^TryExec=.*|TryExec=$binary_replacement|" "$desktop_tmp"
fi

install -m 644 "$desktop_tmp" "$desktop_dst"
install -m 644 "$assets_dir/modbot-manager.svg" "$icons_dir/modbot-manager.svg"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$apps_dir" || true
fi
if command -v kbuildsycoca6 >/dev/null 2>&1; then
  kbuildsycoca6 --noincremental || true
elif command -v kbuildsycoca5 >/dev/null 2>&1; then
  kbuildsycoca5 || true
fi

echo "Installed desktop entry: $desktop_dst"
echo "Installed icon: $icons_dir/modbot-manager.svg"
echo "Launcher binary: $binary"
echo "MODBOT_DIR override: ${MODBOT_DIR:-none (using bundled ModBot)}"
