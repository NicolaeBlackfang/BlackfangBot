import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronPkg = JSON.parse(readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8'));
const version = pkg.version;
const electronVersion = electronPkg.version;
const artifactName = `modbot-manager-v${version}-linux-x64`;
const zipPath = path.join(root, 'out/make/zip/linux/x64', `${artifactName}.zip`);
const zipDir = path.dirname(zipPath);
const cacheDir = path.join(root, 'electron-cache');
const zipFile = path.join(cacheDir, `electron-v${electronVersion}-linux-x64.zip`);
const tempRoot = path.join(root, '.vite', 'package-temp');
const appRoot = path.join(tempRoot, artifactName);

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

function hashFile(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

async function ensureElectronZip() {
  if (existsSync(zipFile)) return;
  mkdirSync(cacheDir, { recursive: true });
  const { downloadArtifact } = await import('@electron/get');
  const downloaded = await downloadArtifact({
    version: electronVersion,
    artifactName: 'electron',
    platform: 'linux',
    arch: 'x64',
  });
  copyFileSync(downloaded, zipFile);
}

await ensureElectronZip();

rmSync(tempRoot, { recursive: true, force: true });
mkdirSync(appRoot, { recursive: true });

if (existsSync('/usr/bin/bsdtar')) {
  run('bsdtar', ['-xf', zipFile, '-C', appRoot]);
} else {
  run('unzip', ['-q', '-o', zipFile, '-d', appRoot]);
}
rmSync(path.join(appRoot, 'resources/default_app.asar'), { force: true });

const resourcesApp = path.join(appRoot, 'resources/app');
mkdirSync(resourcesApp, { recursive: true });
cpSync(path.join(root, '.vite/build'), path.join(resourcesApp, '.vite/build'), { recursive: true });
cpSync(path.join(root, '.vite/renderer/main_window'), path.join(resourcesApp, '.vite/renderer/main_window'), { recursive: true });
cpSync(path.join(root, 'assets'), path.join(resourcesApp, 'assets'), { recursive: true });

// Bundle ModBot (and its runtime dependencies) so the installed manager is
// self-contained: no separate ModBot folder or external node_modules needed.
const modbotSrc = path.join(root, 'ModBot');
const modbotDst = path.join(resourcesApp, 'ModBot');
const excludedRoot = new Set(['.env', 'bots.json', 'mods-info', '.git', 'jsconfig.json']);
const excludedDepsDirs = new Set([
  'tests', 'doc', 'docs', '__tests__', 'examples', 'bench', 'benchmark',
  // Dev-only type-checking tools must not bloat the installed runtime package.
  'typescript', '@types', 'undici-types', '.bin',
]);
const bedrockDataPrefix = path.join('node_modules', 'minecraft-data', 'minecraft-data', 'data', 'bedrock');
cpSync(modbotSrc, modbotDst, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(modbotSrc, src);
    if (!rel) return true;
    const parts = rel.split(path.sep);
    if (excludedRoot.has(parts[0])) return false;
    if (src.toLowerCase().endsWith('.jar') || src.toLowerCase().endsWith('.log')) return false;
    if (parts[0] !== 'node_modules') return true;
    // Skip Bedrock version data (~395 MB), but keep bedrock/common which
    // minecraft-data requires at module load time even for Java Edition.
    if (rel.startsWith(bedrockDataPrefix + path.sep)) {
      const sub = rel.slice(bedrockDataPrefix.length + 1).split(path.sep)[0];
      if (sub !== 'common' && sub !== 'latest') return false;
    }
    if (parts.slice(1).some((seg) => excludedDepsDirs.has(seg))) return false;
    if (/\.(d\.ts|md|map)$/i.test(src)) return false;
    return true;
  },
});

// GPL-3.0-or-later requires shipping the license text with distributions.
const rootLicense = path.join(root, '..', 'LICENSE');
if (existsSync(rootLicense)) copyFileSync(rootLicense, path.join(resourcesApp, 'LICENSE'));

writeFileSync(
  path.join(resourcesApp, 'package.json'),
  JSON.stringify({
    name: pkg.name,
    productName: pkg.productName,
    version: pkg.version,
    main: '.vite/build/main.js',
    private: true,
    license: pkg.license,
  }, null, 2) + '\n',
  'utf8',
);

const exe = path.join(appRoot, 'electron');
const targetExe = path.join(appRoot, 'modbot-manager');
if (existsSync(exe)) {
  rmSync(targetExe, { force: true });
  copyFileSync(exe, targetExe);
  chmodSync(targetExe, 0o755);
  // Keep one launcher only: the renamed binary is what users run.
  rmSync(exe, { force: true });
}

mkdirSync(zipDir, { recursive: true });
rmSync(zipPath, { force: true });

if (existsSync('/usr/bin/bsdtar')) {
  run('bsdtar', ['-a', '-cf', zipPath, '-C', path.dirname(appRoot), artifactName]);
} else {
  run('zip', ['-q', '-r', zipPath, artifactName], { cwd: path.dirname(appRoot) });
}

writeFileSync(
  path.join(zipDir, `${artifactName}.sha256`),
  `${hashFile(zipPath)}  ${path.basename(zipPath)}\n`,
  'utf8',
);

console.log(`Created ${zipPath}`);
