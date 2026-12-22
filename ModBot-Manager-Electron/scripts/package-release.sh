#!/usr/bin/env bash
# Build the release artifact set from the packaged Electron app and bundled ModBot.
# Usage: bash ModBot-Manager-Electron/scripts/package-release.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$ROOT/.." && pwd)"
DIST="$REPO/dist"
VERSION="$(node -p "require('$ROOT/ModBot/package.json').version")"
MANAGER_VERSION="$(node -p "require('$ROOT/package.json').version")"

MANAGER_ZIP_DIR="$ROOT/out/make/zip/linux/x64"
MANAGER_ARTIFACT="modbot-manager-v${MANAGER_VERSION}-linux-x64.zip"
MANAGER_SHA="modbot-manager-v${MANAGER_VERSION}-linux-x64.sha256"
MODBOT_ARTIFACT="modbot-${VERSION}.zip"

if [[ ! -f "$MANAGER_ZIP_DIR/$MANAGER_ARTIFACT" ]]; then
	echo "Missing manager package: $MANAGER_ZIP_DIR/$MANAGER_ARTIFACT" >&2
	echo "Build it first with: cd ModBot-Manager-Electron && npm run package" >&2
	exit 1
fi

rm -rf "$DIST"
mkdir -p "$DIST"

cp "$MANAGER_ZIP_DIR/$MANAGER_ARTIFACT" "$DIST/$MANAGER_ARTIFACT"
if [[ -f "$MANAGER_ZIP_DIR/$MANAGER_SHA" ]]; then
	cp "$MANAGER_ZIP_DIR/$MANAGER_SHA" "$DIST/$MANAGER_SHA"
fi

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
STAGE_DIR="$STAGE/ModBot-${VERSION}"
mkdir -p "$STAGE_DIR"

# Package source only. Never include node_modules, .env, bots.json,
# generated mods-info, or any mod jar files.
(
	cd "$ROOT/ModBot"
	find . \
		\( -name node_modules -o -name .env -o -name bots.json -o -name mods-info -o -name .git \) -prune -o \
		-name '*.jar' -prune -o \
		-type f -print0 |
		while IFS= read -r -d '' file; do
			mkdir -p "$STAGE_DIR/$(dirname "$file")"
			cp -p "$file" "$STAGE_DIR/$file"
		done
)

(
	cd "$STAGE"
	zip -q -r "$DIST/$MODBOT_ARTIFACT" "ModBot-${VERSION}"
)

(
	cd "$DIST"
	sha256sum "$MANAGER_ARTIFACT" "$MODBOT_ARTIFACT" > SHA256SUMS
)

echo "Release artifacts written to: $DIST"
ls -lh "$DIST"
echo
echo "SHA256SUMS:"
cat "$DIST/SHA256SUMS"
