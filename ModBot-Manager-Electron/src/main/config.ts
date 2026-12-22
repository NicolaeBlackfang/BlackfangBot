import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { app } from 'electron';
import type { SavedProfile, Settings, ValidationResult } from '../shared/types';

export const DEFAULT_VERSION = '26.1.2';
export const DEFAULT_MODS_DIR = path.join(os.homedir(), '.minecraft', 'mods');
export const DEFAULT_MAX_BOTS = 20;

export function bundledModBotDir(): string {
  const appPath = app.getAppPath();
  const inside = path.join(appPath, 'ModBot');
  if (fs.existsSync(path.join(inside, 'scripts', 'run-fleet.js'))) return inside;
  // Development fallback before the first rebuild of ModBot-Manager-Electron.
  const sibling = path.resolve(appPath, '../ModBot');
  if (fs.existsSync(path.join(sibling, 'scripts', 'run-fleet.js'))) return sibling;
  return inside;
}

export function validModBotDir(dir: string): boolean {
  return !!dir
    && fs.existsSync(path.join(dir, 'scripts', 'run-fleet.js'))
    && fs.existsSync(path.join(dir, 'node_modules'));
}

export function defaultSettings(): Settings {
  const envDir = process.env.MODBOT_DIR?.trim();
  return {
    modbot_dir: envDir || bundledModBotDir(),
    mods_dir: DEFAULT_MODS_DIR,
    host: '',
    port: null,
    version: DEFAULT_VERSION,
    server_type: 'fabric',
    bot_count: 1,
    max_bots: DEFAULT_MAX_BOTS,
    run_seconds: 60,
    stagger_ms: 2000,
    random_name_length: 6,
    names: ['MyBot'],
    common_names: [],
    auth_enabled: true,
    jump_enabled: false,
    jump_interval_s: 5,
    roam_enabled: false,
    roam_radius: 10,
    greet_enabled: false,
    greeting: 'Hello from ModBot!',
    auto_reconnect: true,
    max_reconnect_attempts: 3,
    reconnect_delay_ms: 2000,
    auto_stop_enabled: true,
    auto_stop_threshold: 50,
  };
}

export function configPath(): string {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'modbot-manager', 'config.json');
}

export function loadSettings(): Settings {
  const p = configPath();
  try {
    const raw = fs.readFileSync(p, 'utf8');
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const d = defaultSettings();
    // Never load passwords (not stored) - nothing to do.
    const merged = { ...d, ...parsed } as Settings;
    merged.names = Array.isArray(parsed.names) ? parsed.names.map(String) : d.names;
    merged.common_names = Array.isArray(parsed.common_names) ? parsed.common_names.map(String) : d.common_names;
    if (merged.port === 0 || merged.port === undefined) merged.port = merged.port === 0 ? null : (parsed.port ?? null);
    // Seamless upgrade: configs pointing at the old standalone ModBot folder
    // now fall back to the copy bundled inside the manager.
    if (!validModBotDir(merged.modbot_dir) && validModBotDir(d.modbot_dir)) {
      merged.modbot_dir = d.modbot_dir;
    }
    normalizeLimits(merged);
    return merged;
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: Settings): void {
  const p = configPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  // strip any accidental secret fields
  const { ...safe } = settings as Settings & Record<string, unknown>;
  delete (safe as Record<string, unknown>).register_password;
  delete (safe as Record<string, unknown>).login_password;
  delete (safe as Record<string, unknown>).password;
  fs.writeFileSync(p, JSON.stringify(safe, null, 2) + '\n', 'utf8');
}

export function normalizeLimits(settings: Settings): void {
  settings.max_bots = Math.max(1, Math.floor(settings.max_bots || 1));
  settings.bot_count = Math.max(1, Math.floor(settings.bot_count || 1));
  settings.max_reconnect_attempts = Math.max(0, Math.min(10, Math.floor(Number(settings.max_reconnect_attempts ?? 3))));
  settings.reconnect_delay_ms = Math.max(200, Math.min(30000, Math.floor(Number(settings.reconnect_delay_ms ?? 2000))));
  settings.auto_stop_threshold = Math.max(10, Math.min(100, Math.floor(Number(settings.auto_stop_threshold ?? 50))));
  settings.auto_reconnect = settings.auto_reconnect !== false;
  settings.auto_stop_enabled = settings.auto_stop_enabled !== false;
  if (settings.bot_count > settings.max_bots) settings.max_bots = settings.bot_count;
  if (settings.names.length !== settings.bot_count) {
    settings.names = resizeNames(settings.names, settings.bot_count, settings.random_name_length || 6);
  }
}

export function resizeNames(names: string[], count: number, length: number): string[] {
  const out = names.slice(0, count);
  const used = new Set(out.map((n) => n.toLowerCase()));
  while (out.length < count) {
    const n = randomName(length, used);
    used.add(n.toLowerCase());
    out.push(n);
  }
  return out;
}

const ALPHANUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export function randomName(length: number, used: Set<string>): string {
  const len = Math.min(16, Math.max(3, Math.floor(length)));
  for (let attempt = 0; attempt < 5000; attempt++) {
    let n = '';
    for (let i = 0; i < len; i++) n += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
    if (!used.has(n.toLowerCase())) return n;
  }
  return `Bot${Date.now().toString().slice(-6)}`;
}

export function generateNames(length: number, count: number, existing: string[]): string[] {
  const used = new Set(existing.map((n) => n.toLowerCase()));
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const n = randomName(length, used);
    used.add(n.toLowerCase());
    out.push(n);
  }
  return out;
}

function isValidName(name: string): boolean {
  return /^[A-Za-z0-9_]{3,16}$/.test(name);
}

export function validateSettings(settings: Settings): string[] {
  const errors: string[] = [];
  const host = settings.host.trim();
  if (!host) errors.push('Server host is required.');
  else errors.push(...validateHost(host));
  if (settings.port !== null && settings.port !== undefined) {
    if (!Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) {
      errors.push('Port must be in range 1-65535.');
    }
  }
  if (!settings.version.trim()) errors.push('Minecraft version is required.');
  if (!Number.isInteger(settings.bot_count) || settings.bot_count < 1 || settings.bot_count > Math.max(1, settings.max_bots)) {
    errors.push(`Bot count must be between 1 and ${Math.max(1, settings.max_bots)}.`);
  }
  if (settings.names.length !== settings.bot_count) {
    errors.push(`Name list has ${settings.names.length} entries but bot count is ${settings.bot_count}.`);
  }
  if (settings.random_name_length < 3 || settings.random_name_length > 16) {
    errors.push('Random name length must be between 3 and 16.');
  }
  if (!Number.isInteger(settings.max_bots) || settings.max_bots < 1) errors.push('Max bots must be at least 1.');
  if (settings.jump_enabled && (!Number.isInteger(settings.jump_interval_s) || settings.jump_interval_s < 1 || settings.jump_interval_s > 3600)) {
    errors.push('Jump interval must be between 1 and 3600 seconds.');
  }
  if (settings.roam_enabled && (!Number.isFinite(settings.roam_radius) || settings.roam_radius < 0 || settings.roam_radius > 100)) {
    errors.push('Roam radius must be between 0 and 100 blocks.');
  }
  if (settings.greet_enabled && !settings.greeting.trim()) errors.push('Greeting message is required when greeting is enabled.');
  if (settings.greeting.trim().startsWith('/')) errors.push('Greeting must be a chat message, not a slash command.');
  if ([...settings.greeting].length > 256) errors.push('Greeting message must be at most 256 characters.');
  if (!Number.isInteger(settings.max_reconnect_attempts) || settings.max_reconnect_attempts < 0 || settings.max_reconnect_attempts > 10) {
    errors.push('Max reconnect attempts must be between 0 and 10.');
  }
  if (!Number.isInteger(settings.reconnect_delay_ms) || settings.reconnect_delay_ms < 200 || settings.reconnect_delay_ms > 30000) {
    errors.push('Reconnect delay must be between 200 and 30000 ms.');
  }
  if (!Number.isInteger(settings.auto_stop_threshold) || settings.auto_stop_threshold < 10 || settings.auto_stop_threshold > 100) {
    errors.push('Auto-stop threshold must be between 10% and 100%.');
  }
  const seen = new Set<string>();
  settings.names.forEach((name, i) => {
    if (!isValidName(name)) errors.push(`Name #${i + 1} (${JSON.stringify(name)}) must be 3-16 letters, digits, or underscores.`);
    const key = name.toLowerCase();
    if (seen.has(key)) errors.push(`Duplicate name: ${JSON.stringify(name)}.`);
    seen.add(key);
  });
  return errors;
}

export function validateHost(value: string): string[] {
  const host = value.trim();
  const errors: string[] = [];
  let portPart: string | null = null;
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end === -1) errors.push("Invalid host: missing ']' in IPv6 address.");
    else {
      const rest = host.slice(end + 1);
      if (rest === '') portPart = null;
      else if (rest.startsWith(':')) portPart = rest.slice(1);
      else errors.push("Invalid host: expected '[::1]:25565' for IPv6 with a port.");
    }
  } else {
    const idx = host.lastIndexOf(':');
    if (idx > -1 && !host.slice(0, idx).includes(':') && host.slice(idx + 1)) {
      portPart = host.slice(idx + 1);
    } else if (idx > -1 && host.slice(0, idx).includes(':') && /^[0-9]+$/.test(host.slice(idx + 1))) {
      errors.push("Invalid host: use '[::1]:25565' for IPv6 with a port.");
    }
  }
  if (portPart !== null) {
    if (!/^[0-9]+$/.test(portPart)) errors.push('Port must be a number from 1 to 65535.');
    else {
      const n = Number(portPart);
      if (!Number.isInteger(n) || n < 1 || n > 65535) errors.push('Port must be in range 1-65535.');
    }
  }
  return errors;
}

export function startupChecks(settings: Settings): string[] {
  const errors: string[] = [];
  const available = (cmd: string) => spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 5000 }).status === 0;
  if (!available('node')) errors.push('`node` not found. Install Node.js 22+ (Arch: `sudo pacman -S --needed nodejs`).');
  if (!validModBotDir(settings.modbot_dir)) {
    errors.push(`Bundled ModBot is missing or incomplete at ${settings.modbot_dir || '(empty)'}. Reinstall the manager or choose a complete ModBot folder.`);
  }
  return errors;
}

export function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:=-]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function fullValidation(settings: Settings): ValidationResult {
  const errors = validateSettings(settings);
  const startup_errors = startupChecks(settings);
  return { valid: errors.length === 0 && startup_errors.length === 0, errors, startup_errors };
}

// --- Authorized target gate -------------------------------------------------

export interface ParsedTarget {
  key: string;
  base: string;
  port: number | null;
  connectHost: string;
  loopback: boolean;
}

export function parseTargetHost(value: string): ParsedTarget {
  const raw = value.trim().toLowerCase();
  let base = raw;
  let port: number | null = null;
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    if (end !== -1) {
      base = raw.slice(0, end + 1);
      const rest = raw.slice(end + 1);
      if (rest.startsWith(':')) {
        const n = Number(rest.slice(1));
        if (Number.isInteger(n) && n >= 1 && n <= 65535) port = n;
      }
    }
  } else {
    const idx = raw.lastIndexOf(':');
    if (idx > -1 && !raw.slice(0, idx).includes(':')) {
      base = raw.slice(0, idx);
      const n = Number(raw.slice(idx + 1));
      if (Number.isInteger(n) && n >= 1 && n <= 65535) port = n;
    }
  }
  const key = port ? `${base}:${port}` : base;
  const connectHost = base.startsWith('[') && base.endsWith(']') ? base.slice(1, -1) : base;
  const loopback = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(base);
  return { key, base, port, connectHost, loopback };
}

function targetsPath(): string {
  return path.join(path.dirname(configPath()), 'targets.json');
}

export function saveAuthorizedHosts(hosts: string[]): string[] {
  const clean = Array.from(new Set(hosts.map((h) => h.trim()).filter(Boolean)));
  fs.mkdirSync(path.dirname(targetsPath()), { recursive: true });
  fs.writeFileSync(targetsPath(), JSON.stringify({ updated_at: new Date().toISOString(), hosts: clean }, null, 2) + '\n', 'utf8');
  return clean;
}

export function loadAuthorizedHosts(): string[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(targetsPath(), 'utf8')) as { hosts?: unknown };
    if (Array.isArray(parsed.hosts)) return parsed.hosts.map(String).filter(Boolean);
  } catch { /* first run or unreadable file */ }
  // The already-saved test server is pre-authorized so existing users are not
  // blocked by the gate on upgrade. New or changed hosts still require consent.
  const saved = loadSettings().host.trim();
  if (saved) return saveAuthorizedHosts([parseTargetHost(saved).base]);
  return [];
}

export function addAuthorizedHost(value: string, hosts: string[]): string[] {
  const parsed = parseTargetHost(value);
  if (!parsed.base) return hosts;
  return saveAuthorizedHosts([...hosts, parsed.port ? parsed.key : parsed.base]);
}

export function removeAuthorizedHost(value: string, hosts: string[]): string[] {
  const parsed = parseTargetHost(value);
  return saveAuthorizedHosts(hosts.filter((h) => h !== parsed.key && h !== parsed.base));
}

export function isHostAuthorized(value: string, hosts: string[]): boolean {
  const parsed = parseTargetHost(value);
  if (!parsed.base) return false;
  if (parsed.loopback) return true;
  return hosts.includes(parsed.key) || hosts.includes(parsed.base);
}

// --- Saved run profiles -----------------------------------------------------

function profilesPath(): string {
  return path.join(path.dirname(configPath()), 'profiles.json');
}

function cleanSettings(settings: Settings): Settings {
  const copy = { ...settings, names: [...settings.names], common_names: [...settings.common_names] };
  const extra = copy as Settings & Record<string, unknown>;
  delete extra.register_password;
  delete extra.login_password;
  delete extra.password;
  return copy;
}

export function saveProfiles(profiles: SavedProfile[]): SavedProfile[] {
  fs.mkdirSync(path.dirname(profilesPath()), { recursive: true });
  fs.writeFileSync(profilesPath(), JSON.stringify(profiles, null, 2) + '\n', 'utf8');
  return profiles;
}

export function loadProfiles(): SavedProfile[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(profilesPath(), 'utf8')) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((p): p is SavedProfile => Boolean(p && typeof p === 'object' && (p as SavedProfile).id && (p as SavedProfile).settings));
    }
  } catch { /* first run or unreadable file */ }
  const saved = loadSettings();
  if (saved.host.trim()) {
    const now = new Date().toISOString();
    return saveProfiles([{
      id: randomUUID(),
      name: 'Saved test server',
      created_at: now,
      updated_at: now,
      settings: cleanSettings(saved),
    }]);
  }
  return [];
}

export function createProfile(name: string, settings: Settings, profiles: SavedProfile[]): SavedProfile[] {
  const trimmed = name.trim().slice(0, 60) || 'Untitled profile';
  const now = new Date().toISOString();
  const clean = cleanSettings(settings);
  const existing = profiles.find((p) => p.name.toLowerCase() === trimmed.toLowerCase());
  if (existing) {
    existing.settings = clean;
    existing.updated_at = now;
  } else {
    profiles.unshift({ id: randomUUID(), name: trimmed, created_at: now, updated_at: now, settings: clean });
  }
  return saveProfiles(profiles.slice(0, 50));
}
