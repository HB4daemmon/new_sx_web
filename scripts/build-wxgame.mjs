import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { buildAtlas, writeTapSound } from './atlas-v4b.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const wxDist = path.join(root, 'dist-wxgame');
export const wxLocal = path.join(root, 'var/wx-ci');

const tracks = ['roam.mp3', 'battle.mp3', 'rest.mp3', 'sword.wav', 'fire.wav', 'greatsword.wav',
  'bell.wav', 'thunder.wav', 'ultimate.wav'];
export const musicFiles = [...tracks, 'game.js'].map(name => 'music/' + name);

async function buildMusic() {
  const dir = path.join(wxDist, 'music');
  await mkdir(dir, { recursive: true });
  await Promise.all(tracks.map(name => copyFile(path.join(root, 'assets/v4b/audio', name), path.join(dir, name))));
  await writeFile(path.join(dir, 'game.js'), "'use strict';\n");
}

export async function prepareWxLocal() {
  await mkdir(wxLocal, { recursive: true });
  await writeFile(path.join(wxLocal, '.gitignore'), '*\n', { flag: 'wx' }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
}

export function reportWxSize(label, files) {
  const target = 2.5 * 1024 ** 2;
  const limit = 4 * 1024 ** 2;
  const music = Object.entries(files).reduce((sum, [name, size]) => sum + (name.startsWith('music/') ? size : 0), 0);
  const total = Object.values(files).reduce((sum, size) => sum + size, 0) - music;
  const mib = size => `${(size / 1024 ** 2).toFixed(2)} MiB`;
  for (const [name, size] of Object.entries(files)) console.log(`  ${name}  ${size} B`);
  console.log(`WeChat music subpackage: ${music} B (${mib(music)})`);
  if (music > 2 * 1024 ** 2) throw new Error('Music exceeds its 2 MiB budget');
  console.log(`${label}: ${total} B (${mib(total)}). Target < 2.5 MiB, hard limit 4 MiB.`);
  if (total > limit) throw new Error(`WeChat main package exceeds the 4 MiB limit: ${total} B`);
  if (total >= target) console.warn('WeChat main package is over the 2.5 MiB target.');
}

function typecheck() {
  const result = spawnSync(process.execPath, [
    'node_modules/typescript/bin/tsc', '-p', 'tsconfig.v4b.json', '--noEmit', '--pretty', 'false',
  ], { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) throw result.error ?? new Error('V4-B TypeScript typecheck failed');
}

export async function buildWxgame() {
  typecheck();
  await rm(wxDist, { force: true, recursive: true });
  await mkdir(wxDist, { recursive: true });
  await writeFile(path.join(wxDist, '.gitignore'), '*\n');
  await prepareWxLocal();
  const writeJson = (name, data) => writeFile(path.join(wxDist, name), JSON.stringify(data, null, 2) + '\n');

  await Promise.all([
    build({
      absWorkingDir: root, entryPoints: ['src/v4b/game/wx-entry.ts'], outfile: path.join(wxDist, 'game.js'),
      bundle: true, minify: true, platform: 'browser', target: 'es2019', format: 'iife',
      legalComments: 'inline', charset: 'utf8',
    }),
    buildAtlas(path.join(wxDist, 'atlas'), 'png'),
    writeTapSound(path.join(wxDist, 'assets')),
    buildMusic(),
    writeJson('game.json', { deviceOrientation: 'portrait', subpackages: [{ name: 'music', root: 'music' }] }),
    writeJson('project.config.json', {
      appid: process.env.WX_APPID?.trim() || 'touristappid',
      compileType: 'game',
      setting: { es6: false, minify: false, useCompilerPlugins: false },
    }),
  ]);
  // es2020 syntax lowering does not polyfill built-ins; WeChat on iOS < 15.4 lacks these and would white-screen.
  const bundle = await readFile(path.join(wxDist, 'game.js'), 'utf8');
  const unsupported = ['Object.hasOwn(', '.at(-', 'structuredClone(', '.findLast(', '.findLastIndex('].filter(api => bundle.includes(api));
  if (unsupported.length) throw new Error(`game.js uses built-ins missing on older WeChat iOS: ${unsupported.join(', ')}`);
  const atlas = (await readdir(path.join(wxDist, 'atlas'))).map(name => `atlas/${name}`);
  const files = ['game.js', 'game.json', 'assets/tap.wav', ...atlas, ...musicFiles];
  const sizes = await Promise.all(files.map(async name => [name, (await stat(path.join(wxDist, name))).size]));
  reportWxSize('WeChat main package (build files)', Object.fromEntries(sizes));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildWxgame();
}
