# ModBot Manager

A Linux desktop app for starting, monitoring, and stopping fleets of Minecraft
Java Edition test bots, with the Node.js bot library bundled inside it.

The repository contains one self-contained product in two layers:

| Layer | Location | Language | Role |
| --- | --- | --- | --- |
| Desktop manager | `ModBot-Manager-Electron/` | TypeScript, React, CSS | UI, safety gate, profiles, logs, process control |
| Bot library (bundled) | `ModBot-Manager-Electron/ModBot/` | JavaScript with `checkJs` JSDoc types | Protocol login, mod handshake, chat/auth, fleet behaviors |

The Electron main process **is** the backend. There is no separate daemon, no
Rust/Tauri toolchain, and no need to install ModBot separately: the packaged zip
ships the bot library and its runtime dependencies in `resources/app/ModBot`.

> **Authorization required.** Only connect bots to servers you own or have
> explicit permission to test. Follow the server's rules, respect other players,
> and never share passwords.

## Features

- **Ten focused pages:** Fleet overview, Server, Bots, Accounts, Chat,
  Behaviors, Mods, Safety & test, Profiles, and Logs.
- **Fleet control:** configurable bot count (up to 20), name generation,
  staggered joins, start/stop/restart, and per-bot pause, resume, reconnect,
  and disconnect from the dashboard and Bots table.
- **Live telemetry:** compact metric strip, per-bot state and progress, chat
  console with one-shot command sending, and a cleanable filterable log view.
- **Safety gate:** remote hosts must be explicitly authorized before a run; a
  read-only preflight (`tcpReachable` + `mc.ping`) reports MOTD, version,
  protocol, latency, and player count. `skip_preflight` only bypasses
  reachability for an already authorized target.
- **Local loopback self-test:** a 6-step offline check against `127.0.0.1`
  covering login, spawn, jump/roam/greet behaviors, chat control, and clean
  shutdown (no remote traffic).
- **Saved profiles:** reusable settings with passwords stripped; only settings
  are persisted in `profiles.json`.
- **Mod handshake:** reads metadata from your local `~/.minecraft/mods` jars
  (never loads or modifies jars) to build Fabric/Forge/NeoForge channel replies.
- **Clean shutdown:** launches `node scripts/run-fleet.js` or `run-bot.js`
  directly and closes the stdin control listener on exit, so Stop/Restart do not
  need a `SIGKILL` fallback.
- **Flat control-desk UI:** graphite surfaces, 1px borders, monospace tabular
  data, and ellipsized table cells with no horizontal overflow down to 900x620.
  Custom pixel-monogram `M` icon (`ModBot-Manager-Electron/assets/`).

## Requirements

- **Arch Linux** (x86_64) for the packaged app and `.desktop` menu entry.
- **Node.js 22+** to run the bundled bot scripts.
- `npm` only when building from source or installing dependencies.
- A Java Edition Minecraft server you are authorized to test, plus matching mod
  jars in `~/.minecraft/mods` for modded handshakes.
- No Rust, Cargo, Tauri, Java, or separate daemon.

## Install (Arch Linux, x86_64)

Download the release zip and checksum file from
[GitHub Releases](https://github.com/NicolaeBlackfang/BlackfangBot/releases/latest),
then verify and unpack:

```bash
VERSION=v0.2.0
cd ~/Downloads
sha256sum -c modbot-manager-$VERSION-linux-x64.sha256

mkdir -p ~/Apps/modbot-manager ~/.local/bin
bsdtar -xf "modbot-manager-$VERSION-linux-x64.zip" -C ~/Apps/modbot-manager
ln -sf "$HOME/Apps/modbot-manager/modbot-manager-$VERSION-linux-x64/modbot-manager" \
  ~/.local/bin/modbot-manager
```

Optionally install the app-menu entry and icon (no sudo) from a source checkout:

```bash
./ModBot-Manager-Electron/scripts/install-desktop-entry.sh
```

Launch with `modbot-manager` or from your application menu. ModBot is already
bundled; `MODBOT_DIR` is only needed if you intentionally override it.

## Safety and privacy

- Passwords live only in memory in the manager, are passed to ModBot via the
  environment, are masked as `***` in the log panel, and are **never** written
  to `config.json`, `targets.json`, or `profiles.json`.
- `.env`, `bots.json`, generated `mods-info.generated.json`, and `*.jar` files
  are excluded from Git and from the packaged app.
- Remote servers require explicit authorization on **Safety & test**, and a
  read-only preflight runs before starting.
- The local self-test binds only to `127.0.0.1` on an ephemeral port.
- Bots do not load mod jars and implement no combat, weapon-firing, or
  player-targeting behavior.

Configuration lives in `~/.config/modbot-manager/`:

| File | Contents |
| --- | --- |
| `config.json` | Settings; `modbot_dir` defaults to the bundled copy |
| `targets.json` | Explicitly authorized hosts |
| `profiles.json` | Saved settings-only profiles |
| `mods-info.generated.json` | Generated mod scan report |

## Project layout

```text
.
├── LICENSE                              # GPL-3.0-or-later
├── CHANGELOG.md
├── ModBot-Manager-Electron/
│   ├── assets/                          # SVG + PNG icon, desktop entry template
│   ├── scripts/                         # build, zip package, release, desktop install
│   ├── src/main/                        # Electron backend (manager, config, preflight, mods)
│   ├── src/preload/                     # contextBridge IPC
│   ├── src/renderer/                    # React UI + styles
│   ├── src/shared/                      # shared IPC types
│   └── ModBot/                          # bundled bot library, scripts, tests
└── .github/workflows/release.yml        # tag-triggered release build
```

## Develop from source

```bash
cd ModBot-Manager-Electron/ModBot
npm install
npm test                  # offline smoke + local integration tests
npm run check:js          # TypeScript checkJs over production JS

cd ..
npm install
npm run lint              # tsc --noEmit + ModBot check:js
npm start                 # Electron dev build
npm run package           # Linux x64 zip in out/make/zip/linux/x64/
bash scripts/package-release.sh   # refresh dist/ + SHA256SUMS
```

## Releases

Pushing a `v*` tag runs `.github/workflows/release.yml`, which installs
dependencies, type-checks both layers, packages the manager zip, and attaches
`dist/` artifacts to the GitHub Release with `CHANGELOG.md` as the body.

## License

Copyright (c) 2026 Nicolae Blackfang.

This project is licensed under the **GNU General Public License v3.0 or later**
(`GPL-3.0-or-later`). See [LICENSE](LICENSE) for the full text.

If you distribute a modified version of this software, you must make its
corresponding source available under the same license. Third-party dependencies
(Minecraft, Fabric, Node.js, Electron, React, and npm packages) remain under
their own respective licenses.

## Credits

Created by **Nicolae Blackfang**.
