# Changelog

All notable changes to this project are documented here.

## 0.2.0 - 2026-12-20

### ModBot Manager (Electron)

- Replaced the Tauri/Rust manager with an Electron + React + TypeScript app.
- The Node.js backend now runs inside Electron's main process and starts with
  the app; no Rust, Cargo, or Tauri toolchain is required.
- Secure `contextBridge` IPC with `contextIsolation: true` and
  `nodeIntegration: false`.
- UI pages: Dashboard, Server, Bots, Accounts, Chat, Behaviors, Mods, and Logs.
- Start/stop/restart ModBot, live status and logs, chat commands, mod scan and
  jar upload, and name generation.
- Passwords stay in memory, are masked in logs, and are never written to
  config.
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
