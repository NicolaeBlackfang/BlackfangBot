# Changelog

All notable changes to this project are documented here.

## 0.1.0 - 2026-11-19

First prepared public release.

### ModBot-Manager

- Rust/egui desktop GUI for starting, monitoring, and stopping ModBot runs.
- Per-user installation script for the Linux desktop entry and icon.
- Finds ModBot via a saved folder setting or `MODBOT_DIR`; passwords are never
  saved to disk and are masked as `***` in the log panel.
- Packaged for Linux x86_64 as `modbot-manager-linux-x86_64`.

### ModBot

- Node.js bot library for a single bot or a coordinated fleet.
- Chat/auth handling and mod-handshake metadata scanning without loading mod
  jars.
- Offline smoke tests; packaged as `modbot-0.1.0.zip` with local config,
  credentials, bot state, mod metadata, and jar files excluded.

### AntiBot

- Server-side Fabric mod for Minecraft 26.1.2 with pre-login ban/name/rate
  checks and an in-game stand-still, walk, and sneak challenge.
- Added an additive score-based detection layer with reasons for join rate,
  repeated or sequential names, no chat/movement, and fast reconnects.
- New heuristics default to **LOG ONLY**; kicking and banned actions require
  explicit opt-in, and bans remain reversible with `/antibot unban`.
- Whitelisted admin/ModBot test accounts bypass the new heuristics by default.
- Added 20 unit tests covering every detector, false positives, and threshold
  boundaries.
- Packaged as `antibot-0.1.0.jar`.
