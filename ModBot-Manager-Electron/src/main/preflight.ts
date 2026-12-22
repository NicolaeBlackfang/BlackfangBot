import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { PreflightResult, Settings } from '../shared/types';
import { isHostAuthorized, parseTargetHost, validateHost } from './config';

function describeComponent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const obj = value as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof obj.text === 'string') parts.push(obj.text);
  if (typeof obj.translate === 'string') parts.push(obj.translate);
  if (Array.isArray(obj.extra)) parts.push(...obj.extra.map(describeComponent));
  if (Array.isArray(obj.with)) parts.push(...obj.with.map(describeComponent));
  return parts.join('').trim();
}

function tcpReachable(host: string, port: number, timeoutMs = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    socket.setTimeout(timeoutMs, () => finish(new Error(`Timed out after ${timeoutMs}ms`)));
    socket.once('connect', () => finish());
    socket.once('error', (err) => finish(err));
  });
}

function loadModbotModule(modbotDir: string, name: string): any {
  const req = createRequire(path.join(modbotDir, 'package.json'));
  return req(name);
}

/**
 * Read-only connection check. Never uses or stores a password, and never
 * connects unless the target is loopback or in the user's authorized list.
 */
export async function runPreflight(settings: Settings, authorizedHosts: string[]): Promise<PreflightResult> {
  const parsed = parseTargetHost(settings.host);
  const port = parsed.port ?? (settings.port && Number.isInteger(settings.port) ? settings.port : 25565);
  const target = parsed.key || parsed.base || '(empty)';
  const warnings: string[] = [];
  const errors: string[] = [];
  const authorized = isHostAuthorized(settings.host, authorizedHosts);

  const result: PreflightResult = {
    host: parsed.base || settings.host.trim(),
    port,
    authorized,
    ok: false,
    checked_at: new Date().toISOString(),
    warnings,
    errors,
  };

  const hostErrors = validateHost(settings.host);
  if (hostErrors.length) errors.push(...hostErrors);
  if (!authorized) {
    errors.push('This server is not in your authorized targets. Confirm you own or have permission to test it before connecting.');
  }
  if (errors.length) return result;

  try {
    await tcpReachable(parsed.connectHost, port);
  } catch (err: any) {
    errors.push(`Cannot reach ${target}: ${err?.code || err?.message || 'connection failed'}.`);
    return result;
  }

  try {
    const version = loadModbotModule(settings.modbot_dir, './src/version').resolveVersion(settings.version.trim() || '26.1.2');
    const mc = loadModbotModule(settings.modbot_dir, 'minecraft-protocol');
    const timeoutMs = 7000;
    const pingPromise = mc.ping({
      host: parsed.connectHost,
      port,
      version: version.clientVersion,
      closeTimeout: timeoutMs,
      noPongTimeout: 1500,
    });
    const status: any = await Promise.race([
      pingPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Status ping timed out')), timeoutMs)),
    ]);

    result.latency_ms = typeof status.latency === 'number' ? status.latency : undefined;
    result.version = status.version?.name ? String(status.version.name) : undefined;
    result.protocol = typeof status.version?.protocol === 'number' ? status.version.protocol : undefined;
    result.motd = describeComponent(status.description) || undefined;
    if (status.players && Number.isFinite(status.players.online)) {
      result.players = { online: Number(status.players.online), max: Number(status.players.max || 0) };
    }
    if (result.protocol && result.protocol !== version.protocolVersion) {
      warnings.push(`Server protocol ${result.protocol} differs from ModBot's ${version.protocolVersion} (${version.requested}); the join may fail.`);
    }
    if (status.modinfo || status.forgeData || status.fml) {
      warnings.push('Modded server detected. Scan your mods folder before starting so handshake metadata is available.');
    }
  } catch (err: any) {
    warnings.push(`Server status ping failed (${err?.code || err?.message || 'unknown error'}), but the port is reachable.`);
  }

  result.ok = authorized && errors.length === 0;
  return result;
}
