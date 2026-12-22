# BlackfangBot

A small collection of two related projects for testing a modded, offline-mode
Minecraft server. This folder is the Git repository root.

> **Only connect bots to servers you own or have explicit permission to test.**
> Follow the server's rules, respect other players, and never share a password.

## Projects

| Folder | What it is | Start here? |
| --- | --- | --- |
| [ModBot-Manager-Electron/](ModBot-Manager-Electron/README.md) | Electron + React + TypeScript desktop app with the Node.js bot library bundled inside it. Starts, monitors, and stops ModBot runs. | **Yes — normal users start here.** |
| [ModBot-Manager-Electron/ModBot/](ModBot-Manager-Electron/ModBot/README.md) | Bundled Node.js bot library: one bot or a fleet, chat/auth handling, and mod-handshake metadata. | Developers and CLI users: [START_HERE.md](ModBot-Manager-Electron/ModBot/START_HERE.md). |

Normal users should use **ModBot-Manager-Electron**. If you want to modify the
bot library or run it from a terminal, use **ModBot** directly.

## Download

Prebuilt binaries are attached to each tagged release:

[Download the latest release](https://github.com/NicolaeBlackfang/BlackfangBot/releases/latest)

A release contains `modbot-manager-v<version>-linux-x64.zip`,
`modbot-<version>.zip`, and `SHA256SUMS`.

### Copy-paste install (Arch Linux, x86_64)

```bash
VERSION=v0.2.0
curl -fL -o "modbot-manager-$VERSION-linux-x64.zip" \
  "https://github.com/NicolaeBlackfang/BlackfangBot/releases/download/$VERSION/modbot-manager-$VERSION-linux-x64.zip"
mkdir -p ~/Apps/modbot-manager
bsdtar -xf "modbot-manager-$VERSION-linux-x64.zip" -C ~/Apps/modbot-manager
mkdir -p ~/.local/bin
ln -sf "$HOME/Apps/modbot-manager/modbot-manager-$VERSION-linux-x64/modbot-manager" ~/.local/bin/modbot-manager
```

## Requirements

- **Arch Linux** (x86_64) for the desktop app and app-menu entry.
- **Node.js 22+** to run the bundled ModBot scripts (`npm` is only needed when
  installing from source). The installed manager is self-contained: ModBot and
  its runtime dependencies ship inside the zip.
- **No Rust, Cargo, Tauri, or Java toolchain** is needed to build or run the app.
- **A Java Edition Minecraft server** you are allowed to test against, with the
  matching mod jars in your local `mods` folder for the handshake scan.

## Quick start from source

```bash
# 1. Install the bundled ModBot's dependencies once
cd ModBot-Manager-Electron/ModBot
npm install
cp .env.example .env       # optional; never commit it
npm test                   # offline checks only

# 2. Build and run the Electron manager
cd ..
npm install
npm run package            # builds out/make/zip/linux/x64/*.zip
npm start                  # or run the packaged binary directly
```

The manager uses the **bundled ModBot** inside `ModBot-Manager-Electron/ModBot`
by default. You can override it with the **ModBot folder** setting or the
`MODBOT_DIR` environment variable. At startup it checks for `node` and a
complete ModBot installation.

To install the app-menu entry for your user (no sudo):

```bash
./ModBot-Manager-Electron/scripts/install-desktop-entry.sh
```

## Safety and privacy

- Passwords are kept in memory by the manager and passed to ModBot through the
  environment. They are **not** written to the manager config and are masked as
  `***` in the log panel.
- `.env`, `bots.json`, generated `ModBot-Manager-Electron/ModBot/mods-info/`,
  and `*.jar` files are ignored by Git. Do not bypass those rules.
- Remote servers require explicit authorization in the manager's **Safety &amp; test**
  page, and a read-only preflight checks reachability before starting a run.
- The **Safety &amp; test** page also includes a loopback self-test against a
  temporary local server (`ModBot-Manager-Electron/ModBot/scripts/self-test.js`).
- Bots do not load mod jars; only mod metadata is read for the handshake. No
  combat, weapon-firing, or player-targeting behavior is implemented.

## Credits and license

Created by **Nicolae Blackfang**. Released under the [MIT License](LICENSE),
Copyright (c) 2026 Nicolae Blackfang. Third-party Minecraft, Fabric, Node.js,
Electron, and React projects remain under their own licenses.
