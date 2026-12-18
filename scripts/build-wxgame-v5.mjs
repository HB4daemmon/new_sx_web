// V5 微信小游戏工程：dist-wxgame-v5/（与 v4b 的 dist-wxgame/ 并存，互不覆盖）。
//   game.js            src/v5/game/wx-entry.ts，IIFE / es2019，不含动态代码生成
//   workers/preview.js 瞄准预演后台线程（game.json 的 workers 根）
//   atlas/             assets/v5/atlas/wx（索引色 PNG，≤ 1024²）
//   clay/              复用的 v4b 黏土材质/特效/背景（scripts/atlas-clay-v5.mjs，PNG 缩小版）
//   assets/tap.wav     短音效；chapter.json 第一章关卡
//   music/             分包：配乐与技能采样，复用 v4b 音频
// 主包（除 music/ 外）目标 < 2.5 MiB，硬限 4 MiB；iOS < 15.4 缺失的内建 API 直接拒绝出包。
import { copyFile, cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { writeTapSound } from './atlas-v4b.mjs';
import { copyClayAtlas } from './atlas-clay-v5.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const wxDistV5 = path.join(root, 'dist-wxgame-v5');

const tracks = ['roam.mp3', 'battle.mp3', 'rest.mp3', 'sword.wav', 'fire.wav', 'greatsword.wav',
  'bell.wav', 'thunder.wav', 'ultimate.wav'];
export const musicFilesV5 = [...tracks, 'game.js'].map(name => 'music/' + name);
const TARGET = 2.5 * 1024 ** 2;
const LIMIT = 4 * 1024 ** 2;
const MUSIC_LIMIT = 2 * 1024 ** 2;

// es2019 只做语法降级，不补内建 API；这些在 iOS < 15.4 的微信里缺失或报语法错，会白屏。
export const LEGACY_IOS_BLOCKLIST = [
  'Object.hasOwn(', '.at(-', 'structuredClone(', '.findLast(', '.findLastIndex(',
  '.toSorted(', '.toReversed(', '.toSpliced(', 'Object.groupBy(', 'Map.groupBy(', 'Promise.withResolvers(',
  'Array.prototype.at', 'String.prototype.at', 'WeakRef(', 'FinalizationRegistry(',
  '(?<=', '(?<!',
];

export function legacyIosViolations(source) {
  return LEGACY_IOS_BLOCKLIST.filter(api => source.includes(api));
}

const mib = size => `${(size / 1024 ** 2).toFixed(2)} MiB`;

/** 打印并校验体积；返回 { main, music }（字节）。 */
export function reportWxSizeV5(label, files) {
  const music = Object.entries(files).reduce((sum, [name, size]) => sum + (name.startsWith('music/') ? size : 0), 0);
  const main = Object.values(files).reduce((sum, size) => sum + size, 0) - music;
  for (const [name, size] of Object.entries(files)) console.log(`  ${name}  ${size} B`);
  console.log(`WeChat V5 music subpackage: ${music} B (${mib(music)})`);
  if (music > MUSIC_LIMIT) throw new Error('Music exceeds its 2 MiB budget');
  console.log(`${label}: ${main} B (${mib(main)}). Target < 2.5 MiB, hard limit 4 MiB.`);
  if (main > LIMIT) throw new Error(`WeChat main package exceeds the 4 MiB limit: ${main} B`);
  if (main >= TARGET) console.warn('WeChat main package is over the 2.5 MiB target.');
  return { main, music };
}

function typecheck() {
  const result = spawnSync(process.execPath, [
    'node_modules/typescript/bin/tsc', '-p', 'tsconfig.v5.json', '--noEmit', '--pretty', 'false',
  ], { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) throw result.error ?? new Error('V5 TypeScript typecheck failed');
}

async function chapterJson() {
  const json = async name => JSON.parse(await readFile(path.join(root, name), 'utf8'));
  const chapter = (await json('content/v5/manifest.json')).chapters[0];
  const levels = await Promise.all(chapter.levels.map(name => json('content/v5/' + name)));
  return JSON.stringify({ name: chapter.name, levels });
}

async function listFiles(directory, prefix = '') {
  const out = [];
  for (const entry of await readdir(path.join(directory, prefix), { withFileTypes: true })) {
    const name = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(directory, name));
    else if (entry.name !== '.gitignore' && name !== 'project.config.json') out.push(name);
  }
  return out.sort();
}

export async function buildWxgameV5() {
  typecheck();
  const dist = wxDistV5;
  await rm(dist, { force: true, recursive: true });
  await mkdir(path.join(dist, 'music'), { recursive: true });
  await writeFile(path.join(dist, '.gitignore'), '*\n');
  const writeJson = (name, data) => writeFile(path.join(dist, name), JSON.stringify(data, null, 2) + '\n');
  const iife = { absWorkingDir: root, bundle: true, minify: true, platform: 'browser', target: 'es2019', format: 'iife',
    legalComments: 'inline', charset: 'utf8' };

  await Promise.all([
    build({ ...iife, entryPoints: ['src/v5/game/wx-entry.ts'], outfile: path.join(dist, 'game.js') }),
    build({ ...iife, entryPoints: ['src/v5/platform/wx-worker.ts'], outfile: path.join(dist, 'workers/preview.js') }),
    cp(path.join(root, 'assets/v5/atlas/wx'), path.join(dist, 'atlas'), { recursive: true }),
    copyClayAtlas(path.join(dist, 'clay'), 'png'),
    writeTapSound(path.join(dist, 'assets')),
    chapterJson().then(text => writeFile(path.join(dist, 'chapter.json'), text)),
    ...tracks.map(name => copyFile(path.join(root, 'assets/v4b/audio', name), path.join(dist, 'music', name))),
    writeFile(path.join(dist, 'music/game.js'), "'use strict';\n"),
    writeJson('game.json', {
      deviceOrientation: 'portrait',
      workers: 'workers',
      subpackages: [{ name: 'music', root: 'music' }],
    }),
    writeJson('project.config.json', {
      appid: process.env.WX_APPID?.trim() || 'touristappid',
      compileType: 'game',
      setting: { es6: false, minify: false, useCompilerPlugins: false },
    }),
  ]);
  for (const script of ['game.js', 'workers/preview.js']) {
    const unsupported = legacyIosViolations(await readFile(path.join(dist, script), 'utf8'));
    if (unsupported.length) throw new Error(`${script} uses built-ins missing on older WeChat iOS: ${unsupported.join(', ')}`);
  }
  const files = await listFiles(dist);
  const sizes = Object.fromEntries(await Promise.all(files.map(async name => [name, (await stat(path.join(dist, name))).size])));
  return reportWxSizeV5('WeChat V5 main package (build files)', sizes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildWxgameV5();
}
