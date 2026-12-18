// V5 共用编译输出。正式游戏放 dist-v5/game/，--game --serve 在 4207 打开。
// 加 --serve 在 PORT（缺省 4205）上提供灰盒页。
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
await rm('build/v5', { recursive: true, force: true });
const game = process.argv.includes('--game');
const compile = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.v5.json', '--pretty', 'false', ...(game ? ['--noEmitOnError', 'false'] : [])], { encoding: 'utf8' });
process.stdout.write(compile.stdout || '');
process.stderr.write(compile.stderr || '');
// 仅独立试玩允许旧外层引用尚未恢复的心法表。常规构建、类型检查仍严格失败。
const diagnostics = compile.stdout?.trim().split(/\r?\n/) ?? [];
const missingXinfa = game && compile.status === 2 && diagnostics.length && diagnostics.every(line =>
  /^src\/v5\/meta\/(play|trial)\.ts\(.*error TS(2305|2353|2339): .*['"](?:XINFA|xinfa)['"]/.test(line));
if (compile.status !== 0 && !missingXinfa) process.exit(compile.status ?? 1);
if (missingXinfa) console.warn('试玩兼容模式：内核暂无心法，试炼只提供其他选项。');
const plugins = missingXinfa ? [{
  name: 'preview-without-xinfa',
  setup(b) {
    b.onLoad({ filter: /\/v5\/core\/index\.ts$/ }, async ({ path }) => ({
      contents: await readFile(path, 'utf8') + '\nexport const XINFA = {};', loader: 'ts',
    }));
  },
}] : [];
await rm('dist-v5', { recursive: true, force: true });
await mkdir('dist-v5/game', { recursive: true });
await writeFile('dist-v5/.gitignore', '*\n');
const json = async name => JSON.parse(await readFile(name, 'utf8'));
const chapter = (await json('content/v5/manifest.json')).chapters[0];
const levels = await Promise.all(chapter.levels.map(name => json('content/v5/' + name)));
await writeFile('dist-v5/game/chapter.json', JSON.stringify({ name: chapter.name, levels }));

// 只打包游戏使用的图集/帧。美术还没合入时仍生成空清单，避免启动时的 404。
const art = process.env.V5_ART_DIR || 'assets/v5';
const web = path.join(art, 'atlas/web');
const optional = name => json(name).catch(e => { if (e.code === 'ENOENT') return null; throw e; });
const index = await optional(path.join(web, 'index.json'));
const frames = {};
await mkdir('dist-v5/game/art', { recursive: true });
if (index) {
  for (const file of index.pages) {
    const sheet = await json(path.join(web, file));
    const image = sheet.meta.image;
    await copyFile(path.join(web, image), path.join('dist-v5/game/art', image));
    for (const [id, entry] of Object.entries(sheet.frames)) {
      frames[id] = { ...index.frames[id], image, rect: entry.frame };
    }
  }
} else {
  const manifest = await optional(path.join(art, 'manifest.json'));
  for (const { id, file, anchor, base, facing } of manifest?.frames ?? []) {
    const image = id.replace('/', '-') + path.extname(file);
    await copyFile(path.join(art, path.relative('assets/v5', file)), path.join('dist-v5/game/art', image));
    frames[id] = { image, anchor, base, facing };
  }
}
await writeFile('dist-v5/game/art.json', JSON.stringify(frames));
await Promise.all([
  build({ entryPoints: { dev: 'src/v5/dev/main.ts' }, outdir: 'dist-v5', bundle: true, minify: false, platform: 'browser', target: 'es2022', format: 'esm' }),
  build({ plugins, entryPoints: { game: 'src/v5/game/main.ts', preview: 'src/v5/game/preview.worker.ts' }, outdir: 'dist-v5/game', bundle: true, minify: true, platform: 'browser', target: 'es2022', format: 'esm' }),
  copyFile('src/v5/index.html', 'dist-v5/game/index.html'),
  copyFile('assets/fonts/zhi-mang-xing-subset.woff2', 'dist-v5/game/brush.woff2'),
  copyFile('assets/fonts/ZhiMangXing-OFL.txt', 'dist-v5/game/ZhiMangXing-OFL.txt'),
  copyFile('src/v5/dev/index.html', 'dist-v5/index.html'),
]);
console.log('V5 一掷下山 build OK: build/v5/core, dist-v5/index.html, dist-v5/game/index.html');
if (process.argv.includes('--serve')) {
  const port = process.env.PORT || (game ? '4207' : '4205');
  const server = spawn(process.execPath, ['scripts/serve.mjs'], { stdio: 'inherit', env: { ...process.env, SERVE_DIR: game ? 'dist-v5/game' : 'dist-v5', PORT: port } });
  server.on('exit', code => { process.exitCode = code ?? 1; });
  process.once('SIGINT', () => server.kill('SIGINT'));
  process.once('SIGTERM', () => server.kill('SIGTERM'));
}
