import fs from 'node:fs';
import path from 'node:path';
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import { BrowserWindow, app, dialog } from 'electron';
import type { BootstrapDto, LogEntry, ModInfo, Settings, StartRunRequest, StatusSnapshot, ValidationResult } from '../shared/types';
import { configPath, defaultSettings, fullValidation, generateNames, loadSettings, normalizeLimits, saveSettings, startupChecks } from './config';
import { loadInstalledMods, scanMods, uploadJars } from './mods';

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
  // mask BOT_PASSWORD=... env echoes if any
  out = out.replace(/BOT_PASSWORD=([^\s,]+)/g, 'BOT_PASSWORD=***');
  return out;
}

function inferLevel(text: string): 'info' | 'warn' | 'error' {
  const t = text.toLowerCase();
  if (t.includes('error') || t.includes('failed') || t.includes('kicked') || t.includes('exception')) return 'error';
  if (t.includes('warn')) return 'warn';
  return 'info';
}

function botFromLine(text: string, names: string[]): string {
  for (const n of names) {
    if (text.includes(`[${n}]`) || text.includes(` ${n} `) || text.startsWith(`${n} `)) return n;
  }
  return 'system';
}

export class Manager {
  private settings: Settings;
  private mods: ModInfo[] = [];
  private rows: BotRow[] = [];
  private logs: LogEntry[] = [];
  private logId = 1;
  private running: { proc: ChildProcessWithoutNullStreams; label: string; startedAt: number; endsAt: number; stopRequestedAt?: number; forceSent?: boolean } | null = null;
  private secret: string | null = null;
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

  constructor() {
    this.settings = loadSettings();
    this.mods = loadInstalledMods(this.settings.modbot_dir);
    this.rows = this.settings.names.map((n) => this.newRow(n));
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
    const masked = maskLine(text, this.secret ?? undefined);
    const bot = forcedBot ?? botFromLine(masked, this.settings.names);
    const entry: LogEntry = { id: this.logId++, time: nowClock(), level: inferLevel(masked), bot, source, text: masked };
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

    if (l.includes('starting')) { if (row) set(row, 'connecting', 0.15, 'starting'); this.starting = false; }
    if (l.includes('login') || l.includes('logged in')) { if (row) set(row, 'playing', 1, 'in play'); }
    if (l.includes('spawn')) { if (row) set(row, 'playing', 1, 'spawned'); }
    if (l.includes('configuration')) { if (row) set(row, 'configuring', 0.6, 'configuration'); }
    if (l.includes('connected') || l.includes('joined')) { if (row) set(row, 'connected', 0.8, 'connected'); }
    if (l.includes('kicked')) { if (row) { set(row, 'error', 1, 'kicked'); row.error = line.slice(0, 200); this.errorMessage = `${row.name}: kicked`; } }
    if (l.includes('error') && row && row.state !== 'stopped') { row.last_event = 'error'; row.time = nowClock(); if (!row.error) row.error = line.slice(0, 200); }
    if (l.includes('end:') || l.includes('disconnected') || l.includes('quit')) { if (row && row.state !== 'error') set(row, 'stopped', 1, 'stopped'); }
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
    normalizeLimits(request.settings);
    const v = fullValidation(request.settings);
    if (!v.valid) return { ok: false, error: `Cannot start: ${[...v.errors, ...v.startup_errors].join(' ')}` };
    if (request.settings.auth_enabled) {
      if (!request.register_password || !request.login_password) return { ok: false, error: 'Both password fields are required when authentication is enabled.' };
      if (request.register_password !== request.login_password) return { ok: false, error: 'Register and login passwords differ; set them to the same value.' };
    }
    if (!this.behaviorReady) return { ok: false, error: `ModBot behavior tests are not ready: ${this.behaviorReason}` };

    this.settings = request.settings;
    saveSettings(this.settings);
    const modbotDir = this.settings.modbot_dir;

    // write bots.json
    const botsJson = path.join(modbotDir, 'bots.json');
    const botEntries = this.settings.names.map((name) => ({ username: name, version: this.settings.version }));
    fs.writeFileSync(botsJson, JSON.stringify(botEntries, null, 2));

    // mods info file
    const modsInfoFile = path.join(path.dirname(configPath()), 'mods-info.generated.json');
    const modsInfo = { loader: this.settings.server_type === 'vanilla' ? null : this.settings.server_type, mods: [] as any[] };
    fs.mkdirSync(path.dirname(modsInfoFile), { recursive: true });
    fs.writeFileSync(modsInfoFile, JSON.stringify(modsInfo, null, 2));

    const plan = buildLaunchPlan(this.settings, request.register_password, modsInfoFile);
    this.pushLog('system', `Starting: ${plan.display}`);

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
    this.errorMessage = undefined;
    this.statusMessage = `Running: ${plan.display}`;

    const onData = (source: string) => (data: Buffer) => {
      data.toString('utf8').split(/\r?\n/).filter(Boolean).forEach((line) => this.pushLog(source, line));
    };
    proc.stdout.on('data', onData('stdout'));
    proc.stderr.on('data', onData('stderr'));
    proc.on('error', (err) => {
      this.pushLog('system', `Process error: ${err.message}`);
      this.errorMessage = err.message;
      this.emitStatus();
    });
    proc.on('close', (code, signal) => {
      this.pushLog('system', `Process exited (code=${code}, signal=${signal ?? 'none'})`);
      const wasRestart = this.restartPending;
      this.running = null;
      this.starting = false;
      this.secret = null;
      if (!wasRestart) {
        this.rows = this.rows.map((r) => (r.state === 'error' ? r : { ...r, state: 'stopped', progress: 1, last_event: 'stopped', time: nowClock() }));
        if (code !== 0 && code !== null) this.errorMessage = `Exited with code ${code}`;
        this.statusMessage = 'Run finished.';
      }
      this.emitStatus();
      if (wasRestart) {
        this.restartPending = false;
        // re-start with last request isn't stored for safety (password). Ask user to start again.
        this.statusMessage = 'Restart requested: please press Start again (password is not stored).';
        this.pushLog('system', this.statusMessage);
        this.emitStatus();
      }
    });

    this.emitStatus();
    return { ok: true };
  }

  stopAll(reason = 'Stop All clicked') {
    if (!this.running) { this.statusMessage = 'No active run to stop.'; this.emitStatus(); return; }
    if (this.running.stopRequestedAt) return;
    this.running.stopRequestedAt = Date.now();
    this.statusMessage = `${reason}; stopping ${this.running.label}`;
    this.pushLog('system', this.statusMessage);
    try {
      // negative pid kills the process group (detached)
      if (this.running.proc.pid) process.kill(-this.running.proc.pid, 'SIGINT');
    } catch {
      try { this.running.proc.kill('SIGINT'); } catch { /* ignore */ }
    }
    this.emitStatus();
    setTimeout(() => this.forceStopIfNeeded(), 3000);
  }

  private forceStopIfNeeded() {
    if (!this.running || this.running.forceSent) return;
    this.running.forceSent = true;
    this.pushLog('system', 'Force stopping process group.');
    try { if (this.running.proc.pid) process.kill(-this.running.proc.pid, 'SIGKILL'); } catch {
      try { this.running.proc.kill('SIGKILL'); } catch { /* ignore */ }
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
    const proc = spawn('npm', ['test'], { cwd: dir, env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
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
        // include tail for debugging
        const tail = out.split(/\r?\n/).slice(-10).join('\n');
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
        this.pushLog('system', 'Run time limit reached; stopping bots.');
        this.stopAll('Run timer elapsed');
      }
      if (this.running?.stopRequestedAt && !this.running.forceSent && (now - this.running.stopRequestedAt) > 3000) {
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
    BOT_AUTH_ENABLED: settings.auth_enabled ? '1' : '0',
    BOT_PASSWORD: settings.auth_enabled ? password : '',
    BOT_BEHAVIORS: behaviors.join(','),
    BOT_JUMP_INTERVAL_S: String(settings.jump_interval_s),
    BOT_ROAM_RADIUS: String(settings.roam_radius),
    BOT_GREETING: settings.greet_enabled ? settings.greeting.trim() : '',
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
  const args = single ? ['run', 'bot'] : ['run', 'fleet'];
  return { program: 'npm', args, env, display: `npm ${args.join(' ')}` };
}
