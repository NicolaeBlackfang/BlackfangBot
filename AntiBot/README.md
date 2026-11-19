# AntiBot (Fabric, Minecraft 26.1.2, server-side only)

## Overview (from code inspection)

Purpose is **clear** from the source, manifest, and configs: this is a separate
server-side Fabric anti-bot mod for offline-mode Minecraft 26.1.2. It filters
joins by name/IP and rate before a player entity is created, then puts unknown
players through a physical challenge (stand still, walk, sneak) while chat,
commands, and interactions are frozen. Failures count per IP/name and can lead
to temporary bans; successful players are whitelisted. Admin commands manage
status, reload, whitelist, bans, and listings. State is persisted as JSON in
Fabric's config directory. No secrets or hardcoded source paths were found in
its source; absolute paths appear only in generated build/cache metadata. A
score-based detector layer was later added **additively**: the existing checks
still behave the same, and the new heuristics are log-only unless explicitly
configured otherwise. The rest of this document is the detailed reference.

A **server-side** Fabric mod for Minecraft **26.1.2** running with
`online-mode=false`. Because offline mode does not verify Mojang accounts, this
mod adds its own verification layer:

1. **Pre-login filtering** — bans, name allow-list checks and per-IP join rate
   limits are checked in a Mixin on the LOGIN-state `handleHello` handler,
   *before* a player entity is created.
2. **In-game action challenge** — unknown players are frozen (no chat, block
   breaks, placing, item use, attacks or commands) and must physically stand
   still, walk a distance and toggle sneak. Typed answers are not accepted.
3. **Persistent state** — verified players, bans and settings are stored as
   atomic JSON writes under the server's `config/` directory.
4. **Admin commands** — `/antibot status|reload|whitelist|unwhitelist|ban|unban|list`.

Players do **not** need to install anything.

---

## How verification works

A fresh (non-whitelisted) player joins and enters an **ActionChallenge**. The
steps run in order and each is a small class implementing the common
`ChallengeStep` interface (`StandStillStep`, `WalkDistanceStep`, `SneakStep`):

| # | Step | What the player must do | Default |
|---|---|---|---|
| 1 | `STAND_STILL` | Do not move at all | 5 seconds |
| 2 | `WALK_DISTANCE` | Move away from the position where the step began | 4 blocks |
| 3 | `SNEAK` | Press sneak (release between presses) | 3 times |

- Each step has its own timeout (**30 seconds** by default). If it expires, the
  player is kicked and the attempt is recorded as a failure.
- The current instruction is shown in the **action bar**, for example
  `Stand still for 5 seconds`, `Walk 4 blocks`, `Sneak 3 times`.
- Movement is measured from the **server-side position** (`ServerPlayer.position()`).
  The client is never asked to report its own progress.
- While a step is active, world interactions, chat and **all** commands are
  blocked. Movement/input packets are only allowed when the current step needs
  them (SNEAK freezes movement; STAND_STILL and WALK_DISTANCE allow movement so
  the server can observe it).

A failed attempt is any of:

- a step timeout,
- disconnecting while the challenge is active,
- moving during `STAND_STILL`.

Failures are counted **per IP and per name**. When either counter reaches
`maxFailedAttempts` (default 3), that IP and/or name receives a temporary ban
(default 10 minutes). Completing all three steps adds the name to
`whitelist.json`; future joins with that name skip the challenge.

### Sneak detection API (26.1.2)

Older versions used `ServerboundPlayerCommandPacket.Action.PRESS_SHIFT_KEY`;
that constant no longer exists. This mod instead mixes into
`ServerGamePacketListenerImpl.handlePlayerInput(ServerboundPlayerInputPacket)`
and reads `packet.input().shift()`. `ServerboundPlayerInputPacket` is a record,
`net.minecraft.world.entity.player.Input` is a record with a `shift()` accessor,
and vanilla then applies it on the server through
`ServerPlayer.setLastClientInput(...)` / `ServerPlayer.setShiftKeyDown(...)`.
This is the current, non-deprecated server-side input API. No Fabric "player
input" event or client-side API is used.

### Pre-login limiter approach

`ServerLoginPacketListenerImplMixin` injects at the head of `handleHello`. At
that point both the requested name (`packet.name()`) and the client IP (via an
`@Accessor` for the private `connection` field) are already available, but the
player has not been added to the world. Rejecting there avoids allocating a
player entity for a bot. The same mixin consumes exactly one token from the
per-IP sliding-window limiter; the later JOIN event deliberately does not
consume a second one.

---

## Score-based detection layer (additive)

The detectors below are an **additional** heuristic layer. They do not replace
the existing ban/name/rate checks or the action challenge. Each detector returns
a numeric **score** and a human-readable **reason** instead of a bare yes/no, so
an admin can see why a connection was flagged.

> **Heuristics are not proof.** They can and will flag real players — for
> example people behind a shared NAT/proxy, players using themed username sets,
> or AFK players who stop sending input. Keep the default log-only mode while
> you tune thresholds for your community.

### Safety defaults

| Setting | Default | Effect |
|---|---|---|
| `detectionLogOnly` | `true` | Flagged joins are logged but never kicked or banned. **You must set this to `false` to allow any action.** |
| `detectionKickScore` | `3` | Minimum combined score for a disconnect (only applies when `detectionLogOnly` is `false`). |
| `detectionBanScore` | `5` | Minimum combined score for a temporary ban (only applies when `detectionLogOnly` is `false`). |
| `tempBanMinutes` | `10` | Length of that ban. It is written to `bans.json` with an expiry and is fully reversible with `/antibot unban <target>`. |
| `detectionWhitelistBypass` | `true` | Whitelisted names bypass **all** new heuristics. Set `false` only if you want to flag your own admin/ModBot test accounts too. |

Add your own accounts and ModBot test accounts with the existing command
`/antibot whitelist <player>`. By default they will never be flagged by the
score-based layer; the legacy hard checks still apply exactly as before.

### Detectors

| Detector | What it observes | Default threshold | Score | Known false positives |
|---|---|---|---|---|
| `JOIN_RATE` | Join timestamps per IP in a sliding window. | More than `maxJoinsPerIpPerMinute` = `3` joins in `joinWindowSeconds` = `60`s. | Excess joins above the limit (4 joins → 1). | Several players sharing one NAT, VPN, hosting proxy, or a player reconnecting during a network outage. |
| `NAME_REPEAT` | Identical names among the last 32 joins. | `namePatternThreshold` = `3` identical names. | `repeats - threshold + 1` (3 → 1). | Friends using the same display name in offline mode, test bots, roleplay clones. |
| `NAME_SEQUENCE` | Consecutive numbered names with the same prefix among the last 32 joins. | `namePatternThreshold` = `3` in a row (e.g. `Bot1`, `Bot2`, `Bot3`). | `run - threshold + 1` (3 → 1). | Legitimate themed groups, server events, families with numbered names. |
| `NO_ACTIVITY` | A connected player has sent no chat, movement, vehicle, or input packet since joining. | `noActivityTimeoutSeconds` = `45`s. | `floor(silence / timeout)`, minimum 1 (45s → 1, 90s → 2). | AFK players, idle spectators, clients with a stuck input device, players reading a book/menu without sending packets. |
| `FAST_RECONNECT` | Reconnects from the same IP shortly after a recorded disconnect. | `fastReconnectThreshold` = `3` within `fastReconnectWindowSeconds` = `60`s. | `count - threshold + 1` (3 → 1). | Flaky internet, switching servers/worlds, mobile network handover, proxy restarts. |
| `MULTI` | Two or more detectors fired on the same join. | Two or more flagged detectors. | Sum of all component scores. | Any combination of the false positives above; always read the reason string. |

When several detectors fire, the combined reason lists each detector and its
own reason. Example log lines:

```
[2026-11-19 01:07:49] DETECTION/JOIN_RATE | player=Example | ip=127.0.0.1
[2026-11-19 01:07:49] [AntiBot] Detection score=1 | reason=join rate 4 in 60s (limit 3)
```

IPs still respect `logIpAddresses`: set it to `false` to print `<hidden>`.
No passwords or config secrets are ever included in a detection reason.

### Migration note

No existing key was renamed or removed, and no command changed. Old
`config/antibot.json` files keep working. On the next load the new keys above
are filled in with their defaults and saved. The only behavioral clarification
is that the old **hardcoded** 60-second window behind
`maxJoinsPerIpPerMinute` is now exposed as `joinWindowSeconds`; its default is
`60`, so an unmodified config behaves exactly as before.

---

## Versions / toolchain actually used

| Component | Version |
|---|---|
| Minecraft | 26.1.2 |
| Java | **25** (26.1 requires Java 25) |
| Fabric Loader | 0.20.1 |
| Fabric API | 0.155.3+26.1.2 |
| Fabric Loom | 1.19-SNAPSHOT (plugin id `net.fabricmc.fabric-loom`) |
| Gradle wrapper | 9.8.2 |
| Mappings | **Mojang official** (26.1 is unobfuscated; no Yarn line) |

Check current values at <https://fabricmc.net/develop> before building. A
mismatch between Minecraft / Loader / Fabric API / Loom is the most common build
failure.

### 26.1 API names used here

| Older name | Name used here (26.1.2) |
|---|---|
| `ServerPlayNetworkHandler` | `ServerGamePacketListenerImpl` |
| `ServerPlayerEntity` | `ServerPlayer` |
| `Text` / `LiteralText` | `Component` / `Component.literal` |
| `ServerTickEvents.START_WORLD_TICK` | `ServerTickEvents.START_SERVER_TICK` |
| `hasPermissionLevel(2)` | `LevelBasedPermissionSet.level()` ≥ `PermissionLevel.GAMEMASTERS` |
| `GameProfile.getName()` | `GameProfile.name()` (authlib 9 record) |
| `UseItemCallback(..., stack)` | `UseItemCallback(player, level, hand)` |
| shift-key command action | `ServerboundPlayerInputPacket.input().shift()` |

---

## Build

```bash
./gradlew build        # Linux/macOS
gradlew.bat build      # Windows
```

Jar: `build/libs/AntiBot-0.1.0.jar` (ignore the `-sources` jar). Requires JDK 25;
the wrapper downloads Gradle 9.8.2 automatically.

## Install on BaoHost

1. Confirm the plan supports a custom Fabric server / uploading mods.
2. Install or upload a Fabric 26.1.2 server jar and start once.
3. Put the matching Fabric API jar (`fabric-api-0.155.3+26.1.2.jar`) in `mods/`.
4. Put `AntiBot-0.1.0.jar` in `mods/`.
5. In `server.properties` set `online-mode=false`.
6. Start; check the console for `[AntiBot] Loaded...` and `config/antibot.json`.

If BaoHost offers connection-level DDoS filtering, enable it as well — a mod
cannot stop traffic that never reaches the server process.

---

## Files written at runtime

| Path | Purpose |
|---|---|
| `config/antibot.json` | settings (generated on first run) |
| `config/antibot/whitelist.json` | verified players: name, IP, timestamp |
| `config/antibot/bans.json` | IP/name bans with expiry (`0` = permanent) |

All writes go to a temp file first and are then atomically renamed. Paths are
resolved from Fabric's config directory — no hard-coded paths.

## Config reference (`config/antibot.json`)

```json
{
  "enabled": true,
  "maxJoinsPerIpPerMinute": 3,
  "maxPendingVerifications": 5,
  "verificationStepTimeoutSeconds": 30,
  "standStillSeconds": 5,
  "walkDistanceBlocks": 4,
  "sneakToggleCount": 3,
  "maxFailedAttempts": 3,
  "tempBanMinutes": 10,
  "nameFilterRegex": "^[A-Za-z0-9_]{3,16}$",
  "whitelistEnabled": true,
  "logBlockedJoins": true,
  "logIpAddresses": true,
  "joinWindowSeconds": 60,
  "namePatternThreshold": 3,
  "noActivityTimeoutSeconds": 45,
  "fastReconnectThreshold": 3,
  "fastReconnectWindowSeconds": 60,
  "detectionLogOnly": true,
  "detectionKickScore": 3,
  "detectionBanScore": 5,
  "detectionWhitelistBypass": true,
  "detectionScanIntervalTicks": 20
}
```

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Master switch. When false, no filtering or challenge. |
| `maxJoinsPerIpPerMinute` | `3` | Sliding 60-second window, checked pre-login. |
| `maxPendingVerifications` | `5` | Global cap on simultaneous active challenges. |
| `verificationStepTimeoutSeconds` | `30` | Timeout for **each** step, not the whole challenge. |
| `standStillSeconds` | `5` | Duration of the STAND_STILL step. |
| `walkDistanceBlocks` | `4` | Blocks the player must move from the step-start position. |
| `sneakToggleCount` | `3` | Number of sneak key presses required. |
| `maxFailedAttempts` | `3` | Failed attempts per IP/name before a temp ban. |
| `tempBanMinutes` | `10` | Length of that automatic ban. |
| `nameFilterRegex` | see above | **Allow-list**: a name must fully match to join. Applied in addition to 3–16 length. |
| `whitelistEnabled` | `true` | If false, every join gets a challenge and completed names are not saved. |
| `logBlockedJoins` | `true` | Log rate-limit rejections. |
| `logIpAddresses` | `true` | Set false to print `<hidden>` instead of IPs in logs. |
| `joinWindowSeconds` | `60` | Sliding window for both the legacy limiter and `JOIN_RATE`. Default matches the old hardcoded value. |
| `namePatternThreshold` | `3` | Minimum repeats/sequential names before `NAME_REPEAT`/`NAME_SEQUENCE`. |
| `noActivityTimeoutSeconds` | `45` | Silence before `NO_ACTIVITY` fires. |
| `fastReconnectThreshold` | `3` | Reconnects in the fast-reconnect window before `FAST_RECONNECT` fires. |
| `fastReconnectWindowSeconds` | `60` | Window for `FAST_RECONNECT`. |
| `detectionLogOnly` | `true` | **Safety default.** Flagged joins are logged only; no kick/ban from the score layer. |
| `detectionKickScore` | `3` | Score required to disconnect when log-only mode is disabled. |
| `detectionBanScore` | `5` | Score required for a reversible temporary ban when log-only mode is disabled. |
| `detectionWhitelistBypass` | `true` | Whitelisted names skip all score-based detectors. Set `false` to flag them too. |
| `detectionScanIntervalTicks` | `20` | How often the server checks for silent connections (20 ticks ≈ 1 second). |

Defaults are generated on first run. On every load each value is validated; an
invalid value is replaced by its default and a warning is logged. Use
`/antibot reload` to apply changes. Already-running steps keep the settings
they were started with, so a reload cannot break an active challenge.

---

## Commands

All commands require permission level 2+ (see below). Console can run them too.

| Command | Description |
|---|---|
| `/antibot status` | Counters: blocked joins, pending sessions, bans, timeouts, whitelist size. |
| `/antibot reload` | Reload `config/antibot.json`; active steps keep their settings. |
| `/antibot whitelist <player>` | Add/refresh a player in the whitelist (IP recorded as `manual`). |
| `/antibot unwhitelist <player>` | Remove from whitelist; they will be challenged again. |
| `/antibot ban <ip\|name> [minutes]` | Ban by IP or name; omit minutes for permanent (1–10080 otherwise). |
| `/antibot unban <ip\|name>` | Remove a ban. |
| `/antibot list` | Pending players with their **current step** and time remaining. |

Challenged players can run **no commands at all**; command packets are cancelled
by the mixin.

### Permission model

Minecraft 26.1 replaced `hasPermissionLevel(int)` with permission sets. This mod
checks `CommandSourceStack.permissions()`; a player needs a
`LevelBasedPermissionSet` of at least **GAMEMASTERS** (the old OP level 2).
Console sources are always allowed.

---

## Logging

Every blocked join, failed challenge, timeout, ban, unban and whitelist change
is written to the server log with a timestamp, player name and IP. Set
`logIpAddresses: false` to redact IPs. Example:

```
[2026-11-19 01:07:49] PRELOGIN_NAME_REJECTED | player=ab | ip=127.0.0.1
```

---

## Known limitations

- **Offline mode cannot prove account ownership.** Anyone can join as any name.
  This verifies *sessions*, not accounts.
- A determined scripted client can simulate movement/sneak; this raises the bar
  over typed answers but is not proof of a human.
- Bans are by IP or name; both are spoofable/changeable in offline mode.
- TCP/SYN floods that never complete a login handshake are outside a mod's
  reach — use host-level/DDoS filtering.
- Rate limiting counts connections per source IP; players sharing a NAT or
  BaoHost proxy may share a quota. Raise `maxJoinsPerIpPerMinute` if needed.
- The score-based heuristics are pattern matching, not identity checks. They can
  flag real players (shared IP, themed names, AFK/idle, unstable network). Keep
  `detectionLogOnly: true` until you have reviewed logs on your own server.

---

## Manual test plan

1. **Normal player completes all three steps and is whitelisted.** Join with a
   fresh name: see `Stand still for 5 seconds`, stand still, then `Walk 4
   blocks`, walk that far, then `Sneak 3 times`, press/release sneak three
   times. After the last step you get "Verification complete", full movement
   returns, and the name+IP appear in `config/antibot/whitelist.json`.
2. **Typed command/chat is rejected with no response.** While challenged, send
   a typed slash command of your choice and normal chat. Both are dropped; the
   command packet is cancelled (only a throttled reminder is shown) and the
   chat message is not broadcast. There is no accepted typed answer command.
3. **Moving during STAND_STILL counts as a failure.** Start step 1, walk a few
   blocks before 5 seconds pass. You are kicked with a failure message;
   `/antibot status` shows one more "Failed challenges".
4. **Step timeout kicks the player.** Set `verificationStepTimeoutSeconds` low
   (e.g. 2), reload, join and do nothing. You are kicked after 2 s and the
   `timeouts` counter increases.
5. **Join-only bot fails by timeout.** Connect with a client that completes the
   login handshake but sends no movement/input. It stays on `STAND_STILL` and is
   kicked on timeout; no whitelist entry is created.
6. **Three failed attempts apply a temp ban.** Repeat case 3 (or 4) three times
   from the same IP/name. On the third failure `bans.json` contains an
   `expiresAt` about 10 minutes in the future, the player is disconnected, and a
   reconnect is refused at login with the ban message.
7. **Reload during an active challenge is safe.** Start a challenge, change
   e.g. `standStillSeconds`/`verificationStepTimeoutSeconds` and run
   `/antibot reload`. The active player keeps their original step values and
   can still finish; the next new player uses the new values.
8. **Whitelisted rejoin:** disconnect after success and rejoin the same name →
   straight in, no challenge.
9. **Flood join:** several quick connections from one IP are refused after
   `maxJoinsPerIpPerMinute` with "Too many connections" in the log.
10. **Ban expiry:** after the temp ban expires the IP may connect again;
    `bans.json` loses the entry on the next tick (`purgeExpired`).
11. **Clean shutdown:** `stop`, confirm stores saved, restart, verify
    whitelist/bans survived.
12. **Privacy:** set `logIpAddresses: false`, reload, trigger a rejection and
    confirm logs show `<hidden>`.
13. **Heuristics stay log-only:** with default `detectionLogOnly: true`, send a
    burst of test joins or numbered names; confirm a `DETECTION/...` line with a
    score and reason appears, but nobody is kicked or banned by the score layer.
14. **Opt-in action and reversible ban:** set `detectionLogOnly: false` only on
    a test server, lower `detectionKickScore`/`detectionBanScore` to reproduce,
    confirm the player is disconnected and `bans.json` gains an `expiresAt`,
    then use `/antibot unban <target>` and confirm the entry disappears.

---

## Project layout

```
AntiBot/
├── build.gradle
├── gradle.properties
├── settings.gradle
├── gradlew / gradlew.bat / gradle/wrapper/*
├── LICENSE
├── README.md
└── src/main/
    ├── java/com/example/antibot/
    │   ├── AntiBotMod.java
    │   ├── config/{AntiBotConfig,ConfigDefaults}.java
    │   ├── core/{JoinRateLimiter,ConnectionTracker,PlayerFreezer,NameFilter}.java
    │   ├── core/detection/{DetectionResult,DetectionSettings,DetectionTracker,
    │   │                  DetectionService,JoinRateDetector,NameSequenceDetector,
    │   │                  NoActivityDetector,FastReconnectDetector}.java
    │   ├── core/challenge/{ChallengeStep,StepResult,ChallengeContext,
    │   │                  StandStillStep,WalkDistanceStep,SneakStep,
    │   │                  ChallengeManager}.java
    │   ├── data/{WhitelistStore,BanStore}.java
    │   ├── events/{JoinListener,ChatListener,ActionListener}.java
    │   ├── commands/AntiBotCommands.java
    │   ├── mixin/{ServerLoginPacketListenerImplAccessor,
    │   │          ServerLoginPacketListenerImplMixin,
    │   │          ServerGamePacketListenerImplMixin}.java
    │   └── util/{AntiBotLogger,TimeUtil,IpUtil,JsonFiles}.java
    └── resources/{fabric.mod.json,antibot.mixins.json}
└── src/test/
    └── java/com/example/antibot/core/detection/*Test.java  (20 unit tests)
```
