import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { ModInfo, Settings } from '../shared/types';
import { configPath } from './config';

export function modsReportPath(): string {
  return path.dirname(configPath());
}

function readModsReport(file: string): ModInfo[] | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { mods?: any[] };
    if (!Array.isArray(parsed.mods)) return null;
    return parsed.mods.map((m) => ({
      file: String(m.file ?? ''),
      loader: String(m.loader ?? ''),
      id: String(m.id ?? ''),
      name: String(m.name ?? ''),
      version: String(m.version ?? ''),
    }));
  } catch {
    return null;
  }
}

export function loadInstalledMods(modbotDir: string): ModInfo[] {
  return readModsReport(path.join(modsReportPath(), 'mods-info.generated.json'))
    ?? readModsReport(path.join(modbotDir, 'mods-info', 'mods.json'))
    ?? [];
}

export function scanMods(settings: Settings): Promise<{ logs: string[]; error?: string; mods: ModInfo[] }> {
  return new Promise((resolve) => {
    const child = spawn('node', ['scripts/scan-mods.js'], {
      cwd: settings.modbot_dir,
      env: { ...process.env, MODS_DIR: settings.mods_dir, MODS_INFO_OUT_DIR: modsReportPath() },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const logs: string[] = [];
    child.stdout.on('data', (d) => d.toString('utf8').split(/\r?\n/).filter(Boolean).forEach((l: string) => logs.push(`[scan-mods] ${l}`)));
    child.stderr.on('data', (d) => d.toString('utf8').split(/\r?\n/).filter(Boolean).forEach((l: string) => logs.push(`[scan-mods:stderr] ${l}`)));
    child.on('error', (err) => resolve({ logs, error: `spawn node scripts/scan-mods.js: ${err.message}`, mods: loadInstalledMods(settings.modbot_dir) }));
    child.on('close', (code) => {
      resolve({ logs, error: code === 0 ? undefined : `scan-mods exited with code ${code}`, mods: loadInstalledMods(settings.modbot_dir) });
    });
  });
}

const MOD_MARKERS = ['fabric.mod.json', 'META-INF/mods.toml', 'META-INF/neoforge.mods.toml'];

export async function uploadJars(paths: string[], modsDir: string): Promise<string[]> {
  const messages: string[] = [];
  fs.mkdirSync(modsDir, { recursive: true });
  for (const src of paths) {
    try {
      if (!src.toLowerCase().endsWith('.jar')) {
        messages.push(`Skipped (not a .jar): ${src}`);
        continue;
      }
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
        messages.push(`Not found: ${src}`);
        continue;
      }
      // light validation: check zip contains a known marker using unzip -l fallback? keep simple: accept jar and copy.
      // but we should do a basic check with Node's built-in? no zip builtin. We'll use `python3 -m zipfile -l`/`unzip` not guaranteed.
      // Simple heuristic: verify file is a zip by signature.
      const fd = fs.openSync(src, 'r');
      const buf = Buffer.alloc(4);
      fs.readSync(fd, buf, 0, 4, 0);
      fs.closeSync(fd);
      if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
        messages.push(`Skipped (not a valid jar/zip): ${src}`);
        continue;
      }
      // marker check via spawning `python3` if available; else allow.
      const hasMarker = await jarHasMarker(src);
      if (hasMarker === false) {
        messages.push(`Skipped (no fabric.mod.json / META-INF/mods.toml / META-INF/neoforge.mods.toml): ${src}`);
        continue;
      }
      const dest = path.join(modsDir, path.basename(src));
      fs.copyFileSync(src, dest);
      messages.push(`Copied: ${path.basename(src)}`);
    } catch (err: any) {
      messages.push(`Error copying ${src}: ${err?.message || err}`);
    }
  }
  return messages;
}

function jarHasMarker(jarPath: string): Promise<boolean | null> {
  return new Promise((resolve) => {
    // Use python3 to inspect zip; if not present, return null (allow copy).
    const py = spawn('python3', ['-c', `import zipfile,sys
p=sys.argv[1]
names=set(zipfile.ZipFile(p).namelist())
markers=${JSON.stringify(MOD_MARKERS)}
print('yes' if any(m in names for m in markers) else 'no')`, jarPath], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    py.stdout.on('data', (d) => (out += d.toString()));
    py.on('error', () => resolve(null));
    py.on('close', (code) => {
      if (code !== 0) return resolve(null);
      resolve(out.trim() === 'yes');
    });
  });
}
