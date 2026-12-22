# Changelog

All notable changes to this project are documented here.

## 0.2.0 - 2026-12-22

### Project

- Replaced the MIT license with **GPL-3.0-or-later** (`LICENSE`) and updated both
  package manifests and the packaged app to ship the license text.
- Rewrote the root `README.md` with full feature descriptions, install and
  checksum steps, safety model, layout, development commands, and license terms.

### ModBot Manager (Electron)

- Replaced the Tauri/Rust manager with an Electron + React + TypeScript app.
- Moved `ModBot/` inside `ModBot-Manager-Electron/ModBot/` and bundled it with
  its runtime dependencies into the manager zip. The installed app no longer
  needs a separate ModBot checkout or `MODBOT_DIR`, and existing configs that
  point at the old standalone folder migrate automatically. Removed the root
  `scripts/` folder; release packaging now lives in
  `ModBot-Manager-Electron/scripts/package-release.sh`.
- Added `checkJs` and JSDoc type annotations to the bundled ModBot production
  code (32 files), wired into `npm run lint` and the release workflow, without
  adding a runtime build step.
- The Node.js backend now runs inside Electron's main process and starts with
  the app; no Rust, Cargo, or Tauri toolchain is required.
- Secure `contextBridge` IPC with `contextIsolation: true` and
  `nodeIntegration: false`.
- UI pages: Dashboard, Server, Bots, Accounts, Chat, Behaviors, Mods, Safety &amp; test, Profiles, and Logs.
- Start/stop/restart ModBot, live status and logs, chat commands, mod scan and
  jar upload, and name generation.
- Passwords stay in memory, are masked in logs, and are never written to
  config.
- Rebuilt the UI as a flat, dense control-desk interface: crisp borders,
  monospace telemetry, a fixed fleet table with per-bot controls, a compact
  metric strip, grouped navigation, toast notifications, and a filterable log
  console. Removed ambient gradients, blur blobs, animated rings, and sparklines.
  Table cells and long paths ellipsize cleanly without horizontal overflow at
  1280x820, 1024x700, and 900x620.
- Replaced the old robot icon with a crisp pixel-monogram `M` logo
  (`assets/modbot-manager.svg` and `assets/modbot-manager.png`), used for both
  the app/window icon and the desktop launcher.
- Cleaned up live logs: stripped terminal/Minecraft colour codes, removed npm
  banners, deduplicated repeated bot/fleet events, and fixed severity detection
  so benign messages are not marked as errors.
- Launches ModBot directly through Node and closes its stdin control listener on
  shutdown, so Stop and Restart exit cleanly without a `SIGKILL` fallback.
- Added a strict Content-Security-Policy, fixed the default mods directory,
  reused real mod scan metadata for handshakes, and made Restart reuse the
  in-memory password without writing it to disk.
- Added an authorized-target gate and read-only server preflight (MOTD, version,
  protocol, latency, player count) before connecting to a remote server.
- Added a local loopback self-test (`node scripts/self-test.js`) that verifies
  login, spawn, jump/roam/greet behaviors, chat control, and clean shutdown.
- Added saved run profiles (settings only; never passwords), per-bot
  pause/resume/reconnect/disconnect controls, backoff reconnect with quarantine,
  and an auto-stop failure threshold.
- Packaged as `modbot-manager-v0.2.0-linux-x64.zip` with a SHA256 checksum.

### Project cleanup

- Removed the old Tauri `ModBot-Manager/` folder and its release binary.
- Removed the separate `AntiBot/` server mod and its jar artifact.

## 0.1.0 - 2026-11-19

First prepared public release.

### ModBot

- Node.js bot library for a single bot or a coordinated fleet.
- Chat/auth handling and mod-handshake metadata scanning without loading mod
  jars.
- Own-position/own-chat behavior events: timed jump, bounded roam around spawn,
  and chat greeting on login. No combat, weapons, or player targeting.
- Offline smoke and behavior tests; packaged as `modbot-0.1.0.zip` with local
  config, credentials, bot state, mod metadata, and jar files excluded.
