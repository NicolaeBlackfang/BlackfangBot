#!/usr/bin/env bash
# Build the release artifact set from already-built project outputs.
# Usage: bash scripts/package-release.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST="$ROOT/dist"
VERSION="$(node -p "require('$ROOT/ModBot/package.json').version")"

MANAGER_BIN="${MANAGER_BIN:-$ROOT/ModBot-Manager/target/release/modbot-manager}"
MANAGER_ARTIFACT="modbot-manager-linux-x86_64"
ANTIBOT_ARTIFACT="antibot-${VERSION}.jar"
MODBOT_ARTIFACT="modbot-${VERSION}.zip"

if [[ ! -f "$MANAGER_BIN" ]]; then
	echo "Missing manager binary: $MANAGER_BIN" >&2
	echo "Build it first with: cargo build --release --manifest-path ModBot-Manager/Cargo.toml" >&2
	exit 1
fi

JAR="$(find "$ROOT/AntiBot/build/libs" -maxdepth 1 -type f \
	-name "AntiBot-${VERSION}.jar" -print -quit 2>/dev/null || true)"
if [[ -z "$JAR" ]]; then
	echo "Missing AntiBot jar for version ${VERSION} in AntiBot/build/libs" >&2
	echo "Build it first with: ./gradlew -p AntiBot build --no-daemon" >&2
	exit 1
fi

rm -rf "$DIST"
mkdir -p "$DIST"

install -m 0755 "$MANAGER_BIN" "$DIST/$MANAGER_ARTIFACT"
cp "$JAR" "$DIST/$ANTIBOT_ARTIFACT"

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
	sha256sum "$MANAGER_ARTIFACT" "$ANTIBOT_ARTIFACT" "$MODBOT_ARTIFACT" > SHA256SUMS
)

echo "Release artifacts written to: $DIST"
ls -lh "$DIST"
echo
echo "SHA256SUMS:"
cat "$DIST/SHA256SUMS"
