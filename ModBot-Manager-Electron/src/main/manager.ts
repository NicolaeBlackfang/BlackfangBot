import fs from 'node:fs';
import path from 'node:path';
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import { BrowserWindow, app, dialog } from 'electron';
import type { BotAction, BootstrapDto, LogEntry, ModInfo, PreflightResult, SavedProfile, SelfTestResult, Settings, StartRunRequest, StatusSnapshot, ValidationResult } from '../shared/types';
import {
  addAuthorizedHost, configPath, createProfile, fullValidation, generateNames,
  isHostAuthorized, loadAuthorizedHosts, loadProfiles, loadSettings, normalizeLimits,
  removeAuthorizedHost, saveProfiles, saveSettings, startupChecks,
} from './config';
import { loadInstalledMods, modsReportPath, scanMods, uploadJars } from './mods';
import { runPreflight } from './preflight';

type BotState = 'waiting' | 'connecting' | 'configuring' | 'connected' | 'playing' | 'stopped' | 'error' | 'restarting';
interface BotRow { name: string; state: BotState; progress: number; last_event: string; time: string; error: string; }

const MAX_LOGS = 4000;

function nowClock(): string {
  const d = new Date();
  return d.toLocaleTimeString('en-GB', { hour12: false });
}

function maskLine(line: string, secret?: string): string {
  let out = line;
  if (secret) out = out.split(secret).join('***');
  out = out.replace(/BOT_PASSWORD=([^\s,]+)/g, 'BOT_PASSWORD=***');
  return out;
}

// Remove terminal colour codes and Minecraft § formatting so the log panel
// stays readable. This never changes the meaning of a message.
function cleanLine(line: string): string {
  return line
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/§[0-9a-fk-or]/gi, '')
    .trimEnd();
}

// npm prints these banners on every `npm run`; they are not useful in a live
// bot log and were the main source of noise in the manager panel.
const NOISE_PATTERNS = [
  /^npm notice$/i,
  /^npm notice /i,
  /^> modbot@/i,
  /^npm warn using --force/i,
];

function isNoise(line: string): boolean {
  return NOISE_PATTERNS.some((re) => re.test(line));
}

function inferLevel(text: string): 'info' | 'warn' | 'error' {
  const t = text.toLowerCase();
  // Benign mentions of "error" (counts, docs, npm metadata) must not be
  // painted red. Only real failure language escalates.
  if (/\b(errors?|failed|failure|exception|crash(ed)?)\b/.test(t) && !/\b(0 errors?|no errors?|errors?: 0)\b/.test(t)) return 'error';
  if (/\bkicked\b/.test(t)) return 'error';
  if (/\bwarn(ing)?\b|deprecated|incomplete|not found|skipped/i.test(t)) return 'warn';
  if (/signal=sigkill|force stopping/i.test(t)) return 'warn';
  return 'info';
}

function botFromLine(text: string, names: string[]): string {
  const joined = text.match(/bot joined:\s*([A-Za-z0-9_]+)/i);
  if (joined) return joined[1];
  for (const n of names) {
    if (text.includes(`[${n}]`) || text.includes(` ${n} `) || text.startsWith(`${n} `)) return n;
  }
  return 'system';
}

// ModBot and its fleet wrapper often print the same event twice, once with a
// [fleet] prefix. Compare the meaningful part so the log panel shows it once.
function eventKey(bot: string, text: string): string {
  let value = text.trim().replace(/^\[fleet\]\s*/i, '');
  const botPrefix = `[${bot}] `.toLowerCase();
  const barePrefix = `${bot} `.toLowerCase();
  const lower = value.toLowerCase();
  if (lower.startsWith(botPrefix)) value = value.slice(botPrefix.length);
  else if (lower.startsWith(barePrefix)) value = value.slice(barePrefix.length);
  return `${bot.toLowerCase()}|${value.toLowerCase().replace(/\s+/g, ' ')}`;
}

export class Manager {
  private settings: Settings;
  private mods: ModInfo[] = [];
  private rows: BotRow[] = [];
  private logs: LogEntry[] = [];
  private logId = 1;
  private running: { proc: ChildProcessWithoutNullStreams; label: string; startedAt: number; endsAt: number; stopRequestedAt?: number; forceSent?: boolean } | null = null;
  private secret: string | null = null;
  // Kept in memory only so Restart can reuse the password without ever
  // writing it to disk. Cleared on a normal stop or when the app exits.
  private lastRequest: StartRunRequest | null = null;
  private lastSystemLog = '';
  private lastEvents = new Map<string, number>();
  private starting = false;
  private restartPending = false;
  private scanInFlight = false;
  private uploadInFlight = false;
  private statusMessage = 'Ready.';
  private errorMessage: string | undefined;
  private behaviorReady = false;
  private behaviorReason = 'Running ModBot behavior tests…';
  private behaviorCheckedDir: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  private authorizedHosts: string[] = [];
  private profiles: SavedProfile[] = [];
  private preflight: PreflightResult | null = null;
  private preflightKey = '';
  private selfTest: SelfTestResult | null = null;
  private failureTimes: number[] = [];
  private autoStopped = false;

  constructor() {
    this.settings = loadSettings();
    this.mods = loadInstalledMods(this.settings.modbot_dir);
    this.rows = this.settings.names.map((n) => this.newRow(n));
    this.authorizedHosts = loadAuthorizedHosts();
    this.profiles = loadProfiles();
  }

  private newRow(name: string, state: BotState = 'waiting'): BotRow {
    return { name, state, progress: state === 'waiting' ? 0 : 0.05, last_event: 'ready', time: nowClock(), error: '' };
  }

  getWindow(): BrowserWindow | null {
    return BrowserWindow.getAllWindows()[0] ?? null;
  }

  emit(channel: string, payload: unknown) {
    const w = this.getWindow();
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
  }

  pushLog(source: string, text: string, forcedBot?: string) {
    const cleaned = cleanLine(text);
    if (!cleaned || isNoise(cleaned)) return;
    const masked = maskLine(cleaned, this.secret ?? undefined);
    const bot = forcedBot ?? botFromLine(masked, this.settings.names);
    // Control-channel JSON is protocol, not log output; interpret it silently.
    if (parseChatResult(masked) || parseBotActionResult(masked)) {
      this.interpretLine(masked, bot);
      return;
    }
    const level = inferLevel(masked);
    // Collapse repeated lines (e.g. two timers firing, or a bot event echoed
    // by the fleet wrapper) without hiding later occurrences of the event.
    const key = eventKey(bot, masked);
    const lastAt = this.lastEvents.get(key) ?? 0;
    if (Date.now() - lastAt < 2000) return;
    if (this.lastEvents.size > 1000) this.lastEvents.clear();
    this.lastEvents.set(key, Date.now());
    if (source === 'system' && masked === this.lastSystemLog) return;
    if (source === 'system') this.lastSystemLog = masked;
    const entry: LogEntry = { id: this.logId++, time: nowClock(), level, bot, source, text: masked };
    this.logs.push(entry);
    if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS);
    this.emit('bot-log', entry);
    this.interpretLine(masked, bot);
  }

  private interpretLine(line: string, botName: string) {
    const row = this.rows.find((r) => r.name === botName);
    const l = line.toLowerCase();
    const set = (r: BotRow, state: BotState, progress: number, event: string) => {
      r.state = state; r.progress = progress; r.last_event = event; r.time = nowClock();
    };

    // chat result JSON from ModBot
    const chatResult = parseChatResult(line);
    if (chatResult) {
      this.pushStatusToast(`Chat ${chatResult.status} for ${chatResult.bot}`);
      return;
    }
    const actionResult = parseBotActionResult(line);
    if (actionResult) {
      if (actionResult.status === 'ok' || actionResult.status === 'paused' || actionResult.status === 'disconnected') {
        if (row) set(row, 'stopped', 0, actionResult.status);
        this.pushStatusToast(`${actionResult.name}: ${actionResult.status}`);
      } else if (actionResult.status === 'resuming' || actionResult.status === 'reconnecting') {
        if (row) set(row, 'connecting', 0.15, actionResult.status);
        this.pushStatusToast(`${actionResult.name}: ${actionResult.status}`);
      } else {
        this.pushStatusToast(`${actionResult.name}: ${actionResult.status}`);
      }
      return;
    }
    // Chat traffic is display-only; it must not rewrite bot state. Translation
    // keys such as multiplayer.player.joined are not lifecycle events.
    if (/chat\s*\[|chat\s*:/i.test(line)) return;

    if (l.includes('reconnecting') || l.includes('quarantined')) this.recordFailure(line);
    if (l.includes('starting')) { if (row) set(row, 'connecting', 0.15, 'starting'); this.starting = false; }
    if (l.includes('reconnected')) { this.failureTimes = []; if (row) set(row, 'connecting', 0.4, 'reconnected'); }
    if (l.includes('login') || l.includes('logged in')) { if (row) set(row, 'playing', 1, 'in play'); }
    if (l.includes('spawn')) { if (row) set(row, 'playing', 1, 'spawned'); }
    if (l.includes('configuration')) { if (row) set(row, 'configuring', 0.6, 'configuration'); }
    if (l.includes('connected') || l.includes('joined')) { if (row) set(row, 'connected', 0.8, 'connected'); }
    if (l.includes('kicked')) {
      this.recordFailure(line);
      if (row) { set(row, 'error', 1, 'kicked'); row.error = line.slice(0, 200); this.errorMessage = `${row.name}: kicked`; }
    }
    if (l.includes('error') && row && row.state !== 'stopped') { this.recordFailure(line); row.last_event = 'error'; row.time = nowClock(); if (!row.error) row.error = line.slice(0, 200); }
    if (l.includes('end:') || l.includes('disconnected') || l.includes('quit')) { if (row && row.state !== 'error') set(row, 'stopped', 1, 'stopped'); }
  }

  private recordFailure(line: string) {
    if (!this.running || this.running.stopRequestedAt || !this.settings.auto_stop_enabled) return;
    if (line.toLowerCase().includes('quarantined') && !line.toLowerCase().includes('fatal kick')) return;
    const now = Date.now();
    this.failureTimes.push(now);
    this.failureTimes = this.failureTimes.filter((t) => now - t <= 30000);
    const total = this.settings.names.length;
    const threshold = Math.max(1, Math.ceil((total * this.settings.auto_stop_threshold) / 100));
    if (this.failureTimes.length >= threshold && !this.autoStopped) {
      this.autoStopped = true;
      this.pushLog('system', `Auto-stop: ${this.failureTimes.length} failure(s) in 30s reached the ${this.settings.auto_stop_threshold}% threshold.`);
      this.stopAll('Auto-stop threshold reached');
    }
  }

  private pushStatusToast(text: string) {
    this.statusMessage = text;
  }

  bootstrap(): BootstrapDto {
    this.refreshMods();
    const validation = fullValidation(this.settings);
    return {
      settings: this.settings,
      config_path: configPath(),
      mods: this.mods,
      validation,
      status: this.snapshot(),
    };
  }

  refreshMods() { this.mods = loadInstalledMods(this.settings.modbot_dir); }

  snapshot(): StatusSnapshot {
    const run = this.running;
    const now = Date.now();
    const elapsedMs = run ? Math.max(0, now - run.startedAt) : 0;
    const remainingMs = run ? Math.max(0, run.endsAt - now) : 0;
    const state = this.computeState();
    return {
      state,
      status: this.statusLine(state),
      message: this.statusMessage,
      error: this.errorMessage,
      elapsed: fmtDur(elapsedMs),
      remaining: fmtDur(remainingMs),
      rows: this.rows.map((r) => ({ ...r })),
      mods_count: this.mods.length,
      name_preview: namePreview(this.settings.names),
      config_path: configPath(),
      startup_errors: startupChecks(this.settings),
      behavior: { ready: this.behaviorReady, reason: this.behaviorReason },
      run_active: !!run,
      starting: this.starting,
      scan_in_flight: this.scanInFlight,
      upload_in_flight: this.uploadInFlight,
      restart_pending: this.restartPending,
      preflight: this.preflight,
      self_test: this.selfTest,
      profiles: this.profiles,
      authorized_hosts: this.authorizedHosts,
    };
  }

  private computeState(): string {
    if (this.running) {
      if (this.running.stopRequestedAt) return 'stopping';
      if (this.starting) return 'starting';
      const anyPlay = this.rows.some((r) => r.state === 'playing' || r.state === 'connected');
      return anyPlay ? 'running' : 'starting';
    }
    if (this.errorMessage) return 'error';
    return 'idle';
  }

  private statusLine(state: string): string {
    const playing = this.rows.filter((r) => r.state === 'playing').length;
    const total = this.rows.length;
    const label = state.charAt(0).toUpperCase() + state.slice(1);
    if (state === 'running') return `${label} • ${playing} of ${total} bots in play`;
    return label;
  }

  saveConfig(settings: Settings): ValidationResult {
    normalizeLimits(settings);
    const oldDir = this.settings.modbot_dir;
    this.settings = settings;
    saveSettings(this.settings);
    if (!this.running) this.rows = this.settings.names.map((n) => this.newRow(n));
    if (oldDir !== this.settings.modbot_dir) {
      this.behaviorReady = false;
      this.behaviorCheckedDir = null;
      this.behaviorReason = 'Running ModBot behavior tests…';
      this.refreshMods();
      this.runBehaviorCheck();
    }
    if (!isHostAuthorized(this.settings.host, this.authorizedHosts)) {
      this.preflight = null;
      this.preflightKey = '';
    }
    this.statusMessage = `Config saved: ${configPath()}`;
    this.pushLog('system', 'Settings saved. No passwords were written.');
    this.emitStatus();
    return fullValidation(this.settings);
  }

  validate(settings: Settings): ValidationResult { return fullValidation(settings); }

  generateNamesAction(length: number, count: number, existing: string[]): string[] {
    const names = generateNames(length, count, existing);
    this.settings.names = names;
    this.settings.bot_count = names.length;
    if (this.settings.max_bots < names.length) this.settings.max_bots = names.length;
    if (!this.running) this.rows = names.map((n) => this.newRow(n));
    saveSettings(this.settings);
    this.statusMessage = 'Random names generated';
    this.emitStatus();
    return names;
  }

  async startRun(request: StartRunRequest): Promise<{ ok: boolean; error?: string }> {
    if (this.running) return { ok: false, error: 'A run is already active.' };
    const check = this.checkRequest(request);
    if (!check.ok) return check;

    const targetKey = `${request.settings.host}|${request.settings.port}|${request.settings.version}|${request.settings.modbot_dir}`;
    if (!request.skip_preflight || this.preflightKey !== targetKey || !this.preflight?.ok) {
      this.preflight = await runPreflight(request.settings, this.authorizedHosts);
      this.preflightKey = targetKey;
      this.emitStatus();
      if (!this.preflight.ok) {
        return { ok: false, error: `Connection preflight blocked the run: ${this.preflight.errors.join(' ')}` };
      }
    }
    if (!isHostAuthorized(request.settings.host, this.authorizedHosts)) {
      return { ok: false, error: 'Confirm you own or have permission to test this server before starting.' };
    }

    // Password stays in memory only — never in saveSettings(). It is kept
    // solely so Restart can relaunch the same run.
    this.lastRequest = {
      settings: { ...request.settings, names: [...request.settings.names] },
      register_password: request.register_password,
      login_password: request.login_password,
    };
    return this.launch(request);
  }

  private checkRequest(request: StartRunRequest): { ok: boolean; error?: string } {
    normalizeLimits(request.settings);
    const v = fullValidation(request.settings);
    if (!v.valid) return { ok: false, error: `Cannot start: ${[...v.errors, ...v.startup_errors].join(' ')}` };
    if (!isHostAuthorized(request.settings.host, this.authorizedHosts)) {
      return { ok: false, error: 'This server is not in your authorized targets. Confirm you own or have permission to test it first.' };
    }
    if (request.settings.auth_enabled) {
      if (!request.register_password || !request.login_password) return { ok: false, error: 'Both password fields are required when authentication is enabled.' };
      if (request.register_password !== request.login_password) return { ok: false, error: 'Register and login passwords differ; set them to the same value.' };
    }
    if (!this.behaviorReady) return { ok: false, error: `ModBot behavior tests are not ready: ${this.behaviorReason}` };
    return { ok: true };
  }

  private launch(request: StartRunRequest): { ok: boolean; error?: string } {
    if (this.running) return { ok: false, error: 'A run is already active.' };
    this.settings = request.settings;
    saveSettings(this.settings);
    const modbotDir = this.settings.modbot_dir;

    const botsJson = path.join(modbotDir, 'bots.json');
    fs.writeFileSync(botsJson, JSON.stringify(
      this.settings.names.map((name) => ({ username: name, version: this.settings.version })),
      null,
      2,
    ));

    // Reuse a real scan report when available. Writing an empty `mods` array
    // here used to make every modded-server handshake start with no mod data.
    const modsInfoFile = path.join(modsReportPath(), 'mods-info.generated.json');
    const legacyReport = path.join(modbotDir, 'mods-info', 'mods.json');
    const loader = this.settings.server_type === 'vanilla' ? null : this.settings.server_type;
    let generated: Record<string, unknown> = { loader, mods: [] };
    for (const report of [legacyReport, modsInfoFile]) {
      try {
        const parsed = JSON.parse(fs.readFileSync(report, 'utf8')) as Record<string, unknown>;
        if (parsed && Array.isArray(parsed.mods)) {
          generated = { ...parsed, loader: !parsed.loader || parsed.loader === 'NOT_FOUND' ? loader : parsed.loader };
        }
      } catch { /* no scan report yet — fall back to loader-only metadata */ }
    }
    fs.mkdirSync(path.dirname(modsInfoFile), { recursive: true });
    fs.writeFileSync(modsInfoFile, JSON.stringify(generated, null, 2));

    const plan = buildLaunchPlan(this.settings, request.register_password, modsInfoFile);
    this.pushLog('system', `Starting ${plan.display} with ${this.settings.names.length} bot(s)`);

    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = spawn(plan.program, plan.args, {
        cwd: modbotDir,
        env: { ...process.env, ...plan.env },
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
      });
    } catch (err: any) {
      return { ok: false, error: `Launch failed: ${err?.message || err}` };
    }

    this.secret = request.settings.auth_enabled ? request.register_password : null;
    this.rows = this.settings.names.map((n) => this.newRow(n, 'connecting'));
    this.running = {
      proc,
      label: plan.display,
      startedAt: Date.now(),
      endsAt: Date.now() + this.settings.run_seconds * 1000,
    };
    this.starting = true;
    this.restartPending = false;
    this.failureTimes = [];
    this.autoStopped = false;
    this.errorMessage = undefined;
    this.statusMessage = `Running: ${plan.display}`;

    const onData = (source: string) => (data: Buffer) => {
      data.toString('utf8').split(/\r?\n/).filter(Boolean).forEach((line) => this.pushLog(source, line));
    };
    proc.stdout.on('data', onData('stdout'));
    proc.stderr.on('data', onData('stderr'));
    proc.on('error', (err) => {
      if (!this.running?.stopRequestedAt) {
        this.pushLog('system', `Launch error: ${err.message}`);
        this.errorMessage = err.message;
      }
      this.emitStatus();
    });
    proc.on('close', (code, signal) => {
      const wasRestart = this.restartPending;
      const intentional = !!this.running?.stopRequestedAt;
      this.running = null;
      this.starting = false;

      if (!wasRestart) {
        this.rows = this.rows.map((r) => (r.state === 'error' ? r : { ...r, state: 'stopped', progress: 1, last_event: 'stopped', time: nowClock() }));
        this.secret = null;
        this.lastRequest = null;
        if (!intentional && code !== 0 && code !== null) {
          this.errorMessage = `ModBot exited unexpectedly (code ${code})`;
          this.pushLog('system', this.errorMessage);
        } else {
          this.statusMessage = intentional ? 'Stopped.' : 'Run finished.';
          this.pushLog('system', intentional ? 'Run stopped.' : 'Run finished.');
        }
      }
      this.emitStatus();

      if (wasRestart) {
        this.restartPending = false;
        const next = this.lastRequest;
        if (next) {
          this.pushLog('system', 'Restarting run…');
          setTimeout(() => {
            const result = this.launch(next);
            if (!result.ok) {
              this.errorMessage = result.error || 'Restart failed.';
              this.pushLog('system', this.errorMessage);
              this.secret = null;
              this.lastRequest = null;
              this.emitStatus();
            }
          }, 250);
        } else {
          this.secret = null;
          this.statusMessage = 'Restart unavailable: start the run again.';
          this.pushLog('system', this.statusMessage);
          this.emitStatus();
        }
      }
    });

    this.emitStatus();
    return { ok: true };
  }

  stopAll(reason = 'Stop All clicked') {
    if (!this.running) { this.statusMessage = 'No active run to stop.'; this.emitStatus(); return; }
    if (this.running.stopRequestedAt) return;
    this.running.stopRequestedAt = Date.now();
    this.statusMessage = `${reason} — stopping ${this.running.label}`;
    this.pushLog('system', `Stopping: ${reason}.`);
    try {
      // negative pid signals the whole detached process group (npm + node)
      if (this.running.proc.pid) process.kill(-this.running.proc.pid, 'SIGINT');
    } catch {
      try { this.running.proc.kill('SIGINT'); } catch { /* already gone */ }
    }
    // Closing stdin sends EOF to ModBot's JSON-lines control listener, which
    // otherwise keeps the child alive after all bots have disconnected.
    try { this.running.proc.stdin.end(); } catch { /* already closed */ }
    this.emitStatus();
    setTimeout(() => this.forceStopIfNeeded(), 5000);
  }

  private forceStopIfNeeded() {
    if (!this.running || this.running.forceSent) return;
    this.running.forceSent = true;
    this.pushLog('system', 'Force stopping process group (graceful stop timed out).');
    try { if (this.running.proc.pid) process.kill(-this.running.proc.pid, 'SIGKILL'); } catch {
      try { this.running.proc.kill('SIGKILL'); } catch { /* already gone */ }
    }
  }

  restart() {
    if (!this.running) { this.statusMessage = 'No active run to restart.'; this.emitStatus(); return; }
    this.restartPending = true;
    this.stopAll('Restart requested');
  }

  sendChat(message: string): { ok: boolean; error?: string } {
    const len = [...message].length;
    if (len === 0) return { ok: false, error: 'Chat message cannot be empty.' };
    if (len > 256) return { ok: false, error: 'Chat message must be at most 256 characters.' };
    if (!this.running || !this.running.proc.stdin.writable) return { ok: false, error: 'No active run. Start bots first.' };
    const payload = JSON.stringify({ type: 'chat', message }) + '\n';
    this.running.proc.stdin.write(payload);
    this.pushLog('system', `Chat command sent to all bots: ${message}`);
    this.emitStatus();
    return { ok: true };
  }

  async preflightAction(settings?: Settings): Promise<PreflightResult> {
    const target = settings || this.settings;
    this.preflight = await runPreflight(target, this.authorizedHosts);
    this.preflightKey = `${target.host}|${target.port}|${target.version}|${target.modbot_dir}`;
    if (this.preflight.ok) {
      this.statusMessage = `Preflight OK: ${this.preflight.host}:${this.preflight.port}${this.preflight.latency_ms !== undefined ? ` (${this.preflight.latency_ms}ms)` : ''}`;
    } else {
      this.statusMessage = `Preflight blocked: ${this.preflight.errors.join(' ')}`;
    }
    for (const warning of this.preflight.warnings) this.pushLog('system', `Preflight warning: ${warning}`);
    this.emitStatus();
    return this.preflight;
  }

  async authorizeHost(host: string): Promise<string[]> {
    this.authorizedHosts = addAuthorizedHost(host, this.authorizedHosts);
    this.preflight = null;
    this.preflightKey = '';
    this.pushLog('system', `Authorized target saved: ${host}. No passwords were stored.`);
    this.statusMessage = `Authorized ${host}`;
    this.emitStatus();
    return [...this.authorizedHosts];
  }

  async revokeHost(host: string): Promise<string[]> {
    this.authorizedHosts = removeAuthorizedHost(host, this.authorizedHosts);
    this.preflight = null;
    this.preflightKey = '';
    this.pushLog('system', `Removed authorization for ${host}.`);
    this.statusMessage = `Revoked ${host}`;
    this.emitStatus();
    return [...this.authorizedHosts];
  }

  async saveProfile(name: string, settings: Settings): Promise<SavedProfile[]> {
    this.profiles = createProfile(name, settings, this.profiles);
    this.statusMessage = `Saved profile: ${name.trim() || 'Untitled profile'}`;
    this.pushLog('system', `Profile saved (settings only; no passwords).`);
    this.emitStatus();
    return this.profiles;
  }

  async deleteProfile(id: string): Promise<SavedProfile[]> {
    this.profiles = this.profiles.filter((p) => p.id !== id);
    saveProfiles(this.profiles);
    this.statusMessage = 'Profile deleted.';
    this.emitStatus();
    return this.profiles;
  }

  async applyProfile(id: string): Promise<Settings> {
    const profile = this.profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Profile not found.');
    const cloned: Settings = { ...profile.settings, names: [...profile.settings.names], common_names: [...profile.settings.common_names] };
    this.saveConfig(cloned);
    this.statusMessage = `Loaded profile: ${profile.name}`;
    this.emitStatus();
    return cloned;
  }

  async botAction(name: string, action: BotAction): Promise<{ ok: boolean; error?: string }> {
    if (!this.running || !this.running.proc.stdin.writable) return { ok: false, error: 'No active run. Start bots first.' };
    const valid: BotAction[] = ['pause', 'resume', 'reconnect', 'disconnect'];
    if (!valid.includes(action)) return { ok: false, error: 'Invalid bot action.' };
    const payload = JSON.stringify({ type: 'botAction', name, action }) + '\n';
    this.running.proc.stdin.write(payload);
    this.pushLog('system', `${action} requested for ${name}`);
    this.emitStatus();
    return { ok: true };
  }

  async runSelfTest(): Promise<SelfTestResult> {
    if (this.selfTest?.running) return this.selfTest;
    const startedAt = new Date().toISOString();
    this.selfTest = { running: true, started_at: startedAt, steps: [] };
    this.statusMessage = 'Running local loopback self-test…';
    this.pushLog('system', 'Running local loopback self-test on 127.0.0.1 (no remote server, no password).');
    this.emitStatus();

    return new Promise<SelfTestResult>((resolve) => {
      const proc = spawn('node', ['scripts/self-test.js'], {
        cwd: this.settings.modbot_dir,
        env: { ...process.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      const finish = () => {
        this.statusMessage = this.selfTest?.ok ? 'Local self-test passed.' : 'Local self-test failed.';
        this.emitStatus();
        resolve(this.selfTest!);
      };
      const onData = (data: Buffer) => {
        for (const line of data.toString('utf8').split(/\r?\n/).filter(Boolean)) {
          if (line.startsWith('MODSELFTEST ')) {
            try {
              const parsed = JSON.parse(line.slice('MODSELFTEST '.length)) as SelfTestResult;
              this.selfTest = { ...parsed, running: false, started_at: startedAt, finished_at: new Date().toISOString() };
              for (const step of parsed.steps) {
                this.pushLog('system', `Self-test ${step.ok ? 'passed' : 'FAILED'}: ${step.name} (${step.detail})`);
              }
            } catch { /* ignore malformed summary */ }
          } else {
            out += `${cleanLine(line)}\n`;
          }
        }
      };
      proc.stdout.on('data', onData);
      proc.stderr.on('data', onData);
      proc.on('error', (err) => {
        this.selfTest = {
          running: false, ok: false, started_at: startedAt, finished_at: new Date().toISOString(),
          steps: [{ name: 'Launch', ok: false, detail: err.message }],
          summary: 'Could not start local self-test.', error: err.message,
        };
        this.statusMessage = 'Self-test could not start.';
        finish();
      });
      proc.on('close', (code) => {
        if (this.selfTest?.running) {
          const tail = out.split(/\r?\n/).filter(Boolean).slice(-5).join(' | ');
          this.selfTest = {
            running: false, ok: false, started_at: startedAt, finished_at: new Date().toISOString(),
            steps: [{ name: 'Self-test', ok: false, detail: tail || `exit ${code}` }],
            summary: 'Local self-test failed.', error: tail || `exit ${code}`,
          };
        }
        finish();
      });
    });
  }

  async scanModsAction(): Promise<void> {
    if (this.scanInFlight) return;
    this.scanInFlight = true;
    this.statusMessage = 'Scanning mods…';
    this.emitStatus();
    const result = await scanMods(this.settings);
    for (const l of result.logs) this.pushLog('scan', l);
    if (result.error) { this.errorMessage = result.error; this.pushLog('system', result.error); }
    else { this.statusMessage = `Scan complete. ${result.mods.length} mod(s) found.`; }
    this.mods = result.mods;
    this.scanInFlight = false;
    this.emit('mods-updated', this.mods);
    this.emitStatus();
  }

  async uploadModsAction(paths: string[]): Promise<{ count: number; messages: string[] }> {
    if (this.uploadInFlight) return { count: 0, messages: ['Upload already in progress.'] };
    this.uploadInFlight = true;
    this.emitStatus();
    const messages = await uploadJars(paths, this.settings.mods_dir);
    for (const m of messages) this.pushLog('mods', m);
    this.uploadInFlight = false;
    this.statusMessage = `Upload finished (${messages.length} item(s)).`;
    this.emitStatus();
    return { count: paths.length, messages };
  }

  async pickModFiles(): Promise<string[]> {
    const w = this.getWindow();
    if (!w) return [];
    const res = await dialog.showOpenDialog(w, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Jars', extensions: ['jar'] }] });
    if (res.canceled) return [];
    return res.filePaths;
  }

  runBehaviorCheck() {
    const dir = this.settings.modbot_dir;
    if (this.behaviorCheckedDir === dir && this.behaviorReady) return;
    this.behaviorCheckedDir = dir;
    this.behaviorReady = false;
    this.behaviorReason = 'Running ModBot behavior tests…';
    this.emitStatus();
    // Run a quick offline test to ensure ModBot is usable.
    const proc = spawn('node', ['tests/smoke.js'], { cwd: dir, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    proc.stdout.on('data', (d) => (out += d.toString()));
    proc.stderr.on('data', (d) => (out += d.toString()));
    proc.on('error', (err) => {
      this.behaviorReady = false;
      this.behaviorReason = `Could not run ModBot tests: ${err.message}`;
      this.pushLog('system', this.behaviorReason);
      this.emitStatus();
    });
    proc.on('close', (code) => {
      if (code === 0) {
        this.behaviorReady = true;
        this.behaviorReason = 'ModBot tests passed. Behaviors are available.';
        this.pushLog('system', this.behaviorReason);
      } else {
        this.behaviorReady = false;
        this.behaviorReason = `ModBot tests failed (exit ${code}). Fix ModBot before using behaviors.`;
        this.pushLog('system', this.behaviorReason);
        const tail = out.split(/\r?\n/).map(cleanLine).filter((l) => l && !isNoise(l)).slice(-6).join('\n');
        if (tail.trim()) this.pushLog('system', tail);
      }
      this.emitStatus();
    });
  }

  emitStatus() { this.emit('bot-status', this.snapshot()); }

  tick() {
    if (this.running) {
      const now = Date.now();
      if (!this.running.stopRequestedAt && now >= this.running.endsAt) {
        this.stopAll('Run timer elapsed');
      }
      if (this.running?.stopRequestedAt && !this.running.forceSent && (now - this.running.stopRequestedAt) > 5000) {
        this.forceStopIfNeeded();
      }
    }
    // periodically emit status to keep elapsed/remaining fresh
    this.emitStatus();
  }

  startTicker() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000);
  }

  stopTicker() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}

function fmtDur(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}m ${String(r).padStart(2, '0')}s`;
}

function namePreview(names: string[]): string {
  if (names.length <= 1) return '';
  if (names.length <= 4) return `${names.length} names ready: ${names.join(', ')}`;
  return `${names.length} names ready: ${names.slice(0, 3).join(', ')}, +${names.length - 3} more`;
}

function parseChatResult(line: string): { bot: string; status: string } | null {
  try {
    const obj = JSON.parse(line);
    if (obj && obj.type === 'chatResult' && typeof obj.bot === 'string' && typeof obj.status === 'string') {
      return { bot: obj.bot, status: obj.status };
    }
  } catch { /* not json */ }
  return null;
}

function parseBotActionResult(line: string): { name: string; action: string; status: string } | null {
  try {
    const obj = JSON.parse(line);
    if (obj && obj.type === 'botActionResult' && typeof obj.name === 'string' && typeof obj.status === 'string') {
      return { name: obj.name, action: String(obj.action || ''), status: obj.status };
    }
  } catch { /* not json */ }
  return null;
}

function buildLaunchPlan(settings: Settings, password: string, modsInfoFile: string) {
  const behaviors: string[] = [];
  if (settings.jump_enabled) behaviors.push('jump');
  if (settings.roam_enabled) behaviors.push('roam');
  if (settings.greet_enabled) behaviors.push('greet');
  const single = settings.names.length === 1;
  const env: Record<string, string> = {
    TEST_HOST: settings.host.trim(),
    PORT: settings.port ? String(settings.port) : '',
    BOT_VERSION: settings.version.trim(),
    BOT_LIMIT: String(settings.max_bots),
    BOT_STAGGER_MS: String(settings.stagger_ms),
    MODS_DIR: settings.mods_dir,
    MODS_INFO_FILE: modsInfoFile,
    MODS_INFO_OUT_DIR: modsReportPath(),
    BOT_AUTH_ENABLED: settings.auth_enabled ? '1' : '0',
    BOT_PASSWORD: settings.auth_enabled ? password : '',
    BOT_BEHAVIORS: behaviors.join(','),
    BOT_JUMP_INTERVAL_S: String(settings.jump_interval_s),
    BOT_ROAM_RADIUS: String(settings.roam_radius),
    BOT_GREETING: settings.greet_enabled ? settings.greeting.trim() : '',
    BOT_AUTO_RECONNECT: settings.auto_reconnect ? '1' : '0',
    BOT_RECONNECT_MAX: String(settings.max_reconnect_attempts),
    BOT_RECONNECT_DELAY_MS: String(settings.reconnect_delay_ms),
  };
  if (single) {
    env.BOT_USERNAME = settings.names[0];
    env.BOT_NAMES = '';
    env.BOT_COUNT = '';
  } else {
    env.BOT_NAMES = settings.names.join(',');
    env.BOT_COUNT = String(settings.names.length);
    env.BOT_USERNAME = settings.names[0];
  }
  // Launch the Node script directly instead of through `npm run`. This avoids
  // npm banners in the log and gives SIGINT/SIGTERM straight to the bot process
  // so Stop does not need a SIGKILL fallback.
  const script = single ? 'scripts/run-bot.js' : 'scripts/run-fleet.js';
  return { program: 'node', args: [script], env, display: `node ${script}` };
}
