import { rm, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as esbuild } from 'esbuild';
import { build as viteBuild } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildDir = path.join(root, '.vite');

await rm(buildDir, { recursive: true, force: true });
await mkdir(path.join(buildDir, 'build'), { recursive: true });

const define = {
  MAIN_WINDOW_VITE_DEV_SERVER_URL: 'undefined',
  MAIN_WINDOW_VITE_NAME: JSON.stringify('main_window'),
};

await Promise.all([
  esbuild({
    entryPoints: [path.join(root, 'src/main/main.ts')],
    outfile: path.join(buildDir, 'build/main.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    define,
    logLevel: 'warning',
  }),
  esbuild({
    entryPoints: [path.join(root, 'src/preload/preload.ts')],
    outfile: path.join(buildDir, 'build/preload.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    define,
    logLevel: 'warning',
  }),
  viteBuild({
    root,
    configFile: path.join(root, 'vite.renderer.config.ts'),
    build: {
      outDir: path.join(buildDir, 'renderer/main_window'),
      emptyOutDir: true,
    },
    logLevel: 'warn',
  }),
]);

console.log('Built Electron app into .vite/');
