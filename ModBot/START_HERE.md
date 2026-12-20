# Start here

## What this project does

ModBot connects one or more bots to a **Java Edition Minecraft server**. It can
join, chat, handle `/register` and `/login` account prompts, and run several bots
at once. It also reads the metadata of the mods in your Minecraft `mods` folder
so it knows which mod IDs, versions, and network channel names to mention during
the server's mod handshake.

> **The bot does not load the mod jars.** It reads their metadata and uses the
> channel names to answer the server's handshake.

**The handshake is still incomplete if any TODO remains in the mods report**
(`mods-info/mods-report.md`). The remaining TODOs are for gameplay payload
formats. The configuration replies needed to leave `configuration` and enter
`play` are implemented and were verified on the real server; gameplay payloads
are not encoded or decoded.

> **Permission reminder:** Only use this on servers you own or have explicit
> permission to test. Never share the password.

## The 5 steps

Open a terminal **in this project folder** for all commands.

### 1. Install Node.js

Install **Node.js 22 or newer** from <https://nodejs.org>. Then check it worked:

```bash
node --version
npm --version
```

### 2. Copy `.env.example` to `.env`

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**Windows CMD**

```cmd
copy .env.example .env
```

**macOS / Linux**

```bash
cp .env.example .env
```

`.env` is your private settings file. Never commit it or send it to anyone.

### 3. Set `BOT_PASSWORD`

Open `.env` in a text editor and replace the `***` after `BOT_PASSWORD=` with
your real password. Keep it in `.env` only — never in a `.js` file, a chat
message, or a report. Logs always show it as `***`.

### 4. Run the mod scan

```bash
npm install
npm run scan-mods
```

This reads your mods folder **without changing any jar** and writes
`mods-info/mods-report.md` and `mods-info/mods.json`.

If your mods folder is not the default, set `MODS_DIR` first:

```bash
MODS_DIR="$HOME/.minecraft/mods" npm run scan-mods
```

### 5. Run one bot

```bash
npm run bot
```

Press `Ctrl+C` to stop. To run several bots instead, see
[Multi-bot setup](README.md#multi-bot-setup) in the README.

### New: guided menu (no file editing)

If you would rather not create `.env` or `bots.json`, run:

```bash
npm run menu
```

It prompts for the server (default `perahinzone.playwithbao.com`), auth and
password with masked input, fleet names, behaviors, and mod handshake options.
Nothing is written to disk: the settings are used for that run only. While the
bots run you can send chat (to all bots or one bot), view status, and quit from
the menu. Passwords are never shown in the menu or logs.

## Which file do I edit?

| I want to… | Open this file |
| --- | --- |
| Get started / check the basic steps | `START_HERE.md` (this file) |
| Try every option without editing files | `npm run menu` |
| Understand every option, event, and command | `README.md` |
| Set the server, username, and password | `.env` (copy from `.env.example`) |
| Change which bots run in a fleet | `bots.json` (copy from `bots.example.json`), or set `BOT_NAMES` / `BOT_COUNT` in `.env` |
| Point the scan at a different mods folder | `.env` → `MODS_DIR=` |
| See what was found in the mod jars | `mods-info/mods-report.md` (generated — don't edit by hand) |
| Add offline checks | `tests/smoke.js` (or a new file in `tests/`) |
| Change library behavior | `src/` — only if you are comfortable with JavaScript |
| Add a new mod-loader handshake | `src/handshake/` — only if you are comfortable with JavaScript |

You normally do **not** need to edit `index.js`, `package.json`, or anything in
`mods-info/` or `scripts/`.

## Commands at a glance

| Command | What it does |
| --- | --- |
| `npm test` | Offline checks. Safe to run anytime. No network, no real password. |
| `npm run scan-mods` | Re-read the mods folder and regenerate `mods-info/*`. |
| `npm run bot` | Start one bot using `.env`. |
| `npm run fleet` | Start several bots from `bots.json` or `BOT_NAMES` / `BOT_COUNT`. |
| `npm run test:remote` | Opt-in test against your own server. Needs `TEST_HOST` and `BOT_PASSWORD`. |
| `npm run menu` | Guided setup and live chat/status/quit menu. Nothing is saved to disk. |

See [README.md](README.md) for the full reference and troubleshooting.
