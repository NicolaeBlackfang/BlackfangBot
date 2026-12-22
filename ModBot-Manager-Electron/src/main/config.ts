import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { app } from 'electron';
import type { Settings, ValidationResult } from '../shared/types';

export const DEFAULT_VERSION = '26.1.2';
export const DEFAULT_MODS_DIR = path.join(os.homedir(), '.minecraft', 'mods');
export const DEFAULT_MAX_BOTS = 20;

export function defaultSettings(): Settings {
  const envDir = process.env.MODBOT_DIR?.trim();
  const appPath = app.getAppPath();
  const siblingModBot = app.isPackaged
    ? path.resolve(appPath, '../../ModBot')
    : path.resolve(appPath, '../ModBot');
  const fallback = fs.existsSync(siblingModBot) ? siblingModBot : 'ModBot';
  return {
    modbot_dir: envDir || fallback,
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
  if (!available('node')) errors.push('`node` not found. Install Node.js 22+ (Arch: `sudo pacman -S --needed nodejs npm`).');
  if (!available('npm')) errors.push('`npm` not found. Install npm (Arch: `sudo pacman -S --needed nodejs npm`).');
  const dir = settings.modbot_dir;
  if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    errors.push(`ModBot folder not found: ${dir || '(empty)'}. Set the ModBot folder or MODBOT_DIR.`);
  } else {
    if (!fs.existsSync(path.join(dir, 'package.json'))) errors.push(`ModBot package.json not found in ${dir}.`);
    if (!fs.existsSync(path.join(dir, 'node_modules'))) {
      errors.push(`ModBot dependencies missing in ${dir}. Run: (cd ${shellQuote(dir)} && npm install)`);
    }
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
