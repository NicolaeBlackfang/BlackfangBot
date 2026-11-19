# ModBot Manager

A Rust/egui desktop manager for Arch Linux. It starts, monitors, and stops the
existing Node.js [ModBot](../ModBot/README.md) project; it does **not**
reimplement the Minecraft protocol and does not change ModBot's behavior.

Expected layout (relative to this repository root):

```text
ModBot/          # Node.js project (unchanged behavior)
ModBot-Manager/  # this Rust app
```

The manager finds ModBot via the **ModBot folder** setting or the `MODBOT_DIR`
environment variable (default: `ModBot`). No hardcoded absolute path is needed.

## Install dependencies (Arch Linux)

```bash
sudo pacman -S rust nodejs npm
```

Install ModBot's dependencies once:

```bash
cd ../ModBot
npm install
```

## Build, test, and run

```bash
cd ModBot-Manager   # from the repository root
cargo build --release
cargo test
cargo clippy --all-targets -- -D warnings
./target/release/modbot-manager
```

Startup checks verify `node`, `npm`, the ModBot folder, and ModBot's
`node_modules`. Missing items are shown in the UI with the exact fix.

## GUI features

- **Live status bar** — Idle, Starting, Running (with *X of Y* bots in play),
  Stopping, or Error, plus elapsed and remaining time.
- **Per-bot monitor** — colored state badges (connecting, configuration, play,
  kicked, stopped, error), last event time, last error, and a small progress bar
  while connecting.
- **Log panel** — filter by bot name and level, free-text search, auto-scroll
  toggle, and **Copy visible logs** to the clipboard.
- **Inline validation** — name, count, host/port, and password-match errors are
  shown as you type. Start is disabled with a visible reason until the form is
  valid.
- **Dynamic bot count** — changing the count resizes the name preview and the
  monitor rows immediately.
- **Toasts/status messages** — config saved, mod copied, scan finished, bot
  kicked, and other actions.
- **Responsive layout** — scrollable panels sized for 1024x700 and larger.
- **Window geometry** — size and (on X11) position are saved in the config file.
- **Non-blocking** — child processes, mod scans, and jar uploads run on
  background threads; the UI keeps repainting.

## Settings and passwords

- Settings are saved as JSON using the `directories` crate:
  `~/.config/modbot-manager/config.json`. Geometry is stored there too.
- Passwords are **never** saved to that file and are **never** printed to the
  log panel. They are held in memory only and passed to ModBot as `BOT_PASSWORD`
  at launch. Child-process lines are masked with `***`.
- The register and login fields must match because ModBot sends
  `/register <pw> <pw>` and `/login <pw>` with one `BOT_PASSWORD` value.
- Before each run the manager writes `bots.json` in ModBot and a generated
  mods-info file under the manager config directory. The latter is passed with
  `MODS_INFO_FILE` so the selected server type drives ModBot's handshake loader.

## What it does

- Launches `npm run bot` for one bot and `npm run fleet` for multiple bots.
- Uses only ModBot-supported variables: `TEST_HOST`, `BOT_USERNAME`, `BOT_NAMES`,
  `BOT_COUNT`, `BOT_STAGGER_MS`, `BOT_LIMIT`, `MODS_DIR`, `MODS_INFO_FILE`, and
  `BOT_PASSWORD`.
- Stop All sends SIGINT and escalates to SIGKILL after a short grace period. The
  run timer stops bots automatically.
- Generates exact-length random names (default 6 characters) and validates
  3-16 character unique names against a common-name library.
- Uploads `.jar` files by drag-and-drop or pasted paths after checking that the
  zip contains `fabric.mod.json`, `META-INF/mods.toml`, or
  `META-INF/neoforge.mods.toml`. Originals are never moved or deleted.
- Refreshes the installed-mod list with `npm run scan-mods` and sets `MODS_DIR`.
- Uploaded mods are **handshake metadata only**. The bots do not run the jars.

Jump, roam, and chat greeting remain greyed out with "not implemented in ModBot
yet." Combat, weapons, and player targeting are intentionally excluded.

## App-menu entry (Arch Linux)

`makepkg -si` installs the binary, desktop file, and icon system-wide:

```bash
cd ModBot-Manager
makepkg -si
```

The PKGBUILD reminds you to keep the ModBot folder and run `npm install` in it.

For a user-local install without sudo:

```bash
./ModBot-Manager/scripts/install-desktop-entry.sh
```

This copies `assets/modbot-manager.desktop` and `assets/modbot-manager.svg` into
`~/.local/share/applications` and `~/.local/share/icons/hicolor/scalable/apps`
(or under `$XDG_DATA_HOME`) and runs `update-desktop-database` if available.
The script is not run by the build.
