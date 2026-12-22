# ModBot Manager (Electron)

Electron + React + TypeScript replacement for the old Tauri/Rust manager. It bundles the Node.js `ModBot` library and its runtime dependencies, so the installed app is self-contained.

## Requirements

- Arch Linux
- Node.js 22+ (to run the bundled ModBot scripts)
- npm only when installing/building from source
- Rust is not required

The Electron backend/UI is written in TypeScript. Bundled ModBot remains
directly runnable JavaScript with `checkJs` + JSDoc types enabled
(`npm --prefix ModBot run check:js`); `npm run lint` checks both.

## Develop

```bash
cd ModBot-Manager-Electron/ModBot && npm install && cd ..
npm install
npm start
```

## Build zip package

```bash
npm run package
# output: out/make/zip/linux/x64/modbot-manager-v0.2.0-linux-x64.zip
# checksum: out/make/zip/linux/x64/modbot-manager-v0.2.0-linux-x64.sha256
```

The package script bundles the renderer with Vite, bundles the Electron main/preload code with esbuild, copies `assets/` and `ModBot/` (with only the PC Minecraft data and runtime dependencies) into `resources/app`, extracts the pinned Electron binary, and writes a ready-to-unpack Linux x64 zip. No Rust toolchain is involved.

## Direct download commands (copy-paste)

After publishing a release with `modbot-manager-v0.2.0-linux-x64.zip`:

```bash
VERSION=v0.2.0
curl -fL -o "modbot-manager-$VERSION-linux-x64.zip" \
  "https://github.com/NicolaeBlackfang/BlackfangBot/releases/download/$VERSION/modbot-manager-$VERSION-linux-x64.zip"
mkdir -p ~/Apps/modbot-manager ~/.local/bin
bsdtar -xf "modbot-manager-$VERSION-linux-x64.zip" -C ~/Apps/modbot-manager
ln -sf "$HOME/Apps/modbot-manager/modbot-manager-$VERSION-linux-x64/modbot-manager" ~/.local/bin/modbot-manager
./scripts/install-desktop-entry.sh   # from a source checkout
```

## Notes

- The Electron main process is the backend and starts with the app.
- Passwords are held only in memory, masked in logs, and never saved to config.
- Config is stored in `~/.config/modbot-manager/config.json`; authorized targets
  live in `targets.json` and saved profiles (settings only) in `profiles.json`
  in the same folder.
- Only loopback addresses or servers you explicitly authorize in **Safety &amp; test**
  can be started, and a read-only preflight checks reachability before launch.
- **Safety &amp; test** also includes a local loopback self-test
  (`ModBot/scripts/self-test.js` inside the bundled copy) that verifies login, spawn, behaviors, chat
  control, and clean shutdown without contacting a remote server.
- **Bots** and the dashboard provide per-bot pause/resume/reconnect/disconnect,
  backoff reconnect with quarantine, and an auto-stop failure threshold.
