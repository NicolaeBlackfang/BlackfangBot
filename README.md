# BlackfangBot

A small collection of three related projects for testing a modded, offline-mode
Minecraft server. This folder is the Git repository root.

> **Only connect bots to servers you own or have explicit permission to test.**
> Follow the server's rules, respect other players, and never share a password.

## Projects

| Folder | What it is | Start here? |
| --- | --- | --- |
| [ModBot-Manager/](ModBot-Manager/README.md) | Rust/egui desktop GUI that starts, monitors, and stops ModBot runs. | **Yes — normal users start here.** |
| [ModBot/](ModBot/README.md) | Node.js bot library: one bot or a fleet, chat/auth handling, and mod-handshake metadata. | Developers and CLI users: [START_HERE.md](ModBot/START_HERE.md). |
| [AntiBot/](AntiBot/README.md) | Separate server-side Fabric mod that challenges unknown players and adds additive, log-only-by-default score detections. | Only if you run the server. |

Normal users should use **ModBot-Manager**. If you want to modify the bot
library or run it from a terminal, use **ModBot** directly.

## Download

Prebuilt binaries and jars are attached to each tagged release:

[Download the latest release](https://github.com/<YOUR_USERNAME>/<REPO>/releases/latest)

The release contains `modbot-manager-linux-x86_64`, `antibot-0.1.0.jar`,
`modbot-0.1.0.zip`, and `SHA256SUMS`.

Before publishing, replace both placeholders in the URL above:

- `<YOUR_USERNAME>` — your GitHub username or organization
- `<REPO>` — this repository's name

## Requirements

- **Arch Linux** for the packaged desktop app and app-menu entry (the Rust app
  also builds on other Linux desktops with X11 or Wayland).
- **Node.js 22+ and npm** for ModBot.
- **Rust and Cargo** to build ModBot-Manager from source.
- **A Java Edition Minecraft server** you are allowed to test against, with the
  matching mod jars in your local `mods` folder for the handshake scan.

## Quick start

```bash
# 1. Install ModBot's dependencies once (from this repository root)
cd ModBot
npm install
cp .env.example .env       # then edit .env locally; never commit it
npm test                   # offline checks only

# 2. Build the manager and run it
cd ../ModBot-Manager
cargo build --release
./target/release/modbot-manager
```

The manager can find ModBot through its **ModBot folder** setting or the
`MODBOT_DIR` environment variable. No absolute source path is required. It
checks for `node`, `npm`, and ModBot's `node_modules` at startup.

To install the app-menu entry for your user (no sudo):

```bash
./ModBot-Manager/scripts/install-desktop-entry.sh
```

## Safety and privacy

- Passwords are kept in memory by the manager and passed to ModBot through the
  environment. They are **not** written to the manager config and are masked as
  `***` in the log panel.
- `.env`, `bots.json`, generated `ModBot/mods-info/`, and `*.jar` files are
  ignored by Git. Do not bypass those rules.
- Bots do not load mod jars; only mod metadata is read for the handshake. No
  combat, weapon-firing, or player-targeting behavior is implemented.

## License

[MIT](LICENSE). Copyright (c) 2026 Nicolae Blackfang.
