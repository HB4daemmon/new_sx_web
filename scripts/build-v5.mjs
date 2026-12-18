// V5 共用编译输出。正式游戏放 dist-v5/game/，--game --serve 在 4207 打开。
// 加 --serve 在 PORT（缺省 4205）上提供灰盒页。
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
await rm('build/v5', { recursive: true, force: true });
const compile = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.v5.json', '--pretty', 'false'], { stdio: 'inherit' });
if (compile.status !== 0) process.exit(compile.status ?? 1);
await rm('dist-v5', { recursive: true, force: true });
await mkdir('dist-v5/game', { recursive: true });
await writeFile('dist-v5/.gitignore', '*\n');
await Promise.all([
  build({ entryPoints: { dev: 'src/v5/dev/main.ts' }, outdir: 'dist-v5', bundle: true, minify: false, platform: 'browser', target: 'es2022', format: 'esm' }),
  build({ entryPoints: ['src/v5/game/main.ts'], outfile: 'dist-v5/game/game.js', bundle: true, minify: true, platform: 'browser', target: 'es2022', format: 'esm' }),
  copyFile('src/v5/index.html', 'dist-v5/game/index.html'),
  copyFile('assets/fonts/zhi-mang-xing-subset.woff2', 'dist-v5/game/brush.woff2'),
  copyFile('assets/fonts/ZhiMangXing-OFL.txt', 'dist-v5/game/ZhiMangXing-OFL.txt'),
  copyFile('src/v5/dev/index.html', 'dist-v5/index.html'),
]);
console.log('V5 一掷下山 build OK: build/v5/core, dist-v5/index.html, dist-v5/game/index.html');
if (process.argv.includes('--serve')) {
  const game = process.argv.includes('--game');
  const port = process.env.PORT || (game ? '4207' : '4205');
  const server = spawn(process.execPath, ['scripts/serve.mjs'], { stdio: 'inherit', env: { ...process.env, SERVE_DIR: game ? 'dist-v5/game' : 'dist-v5', PORT: port } });
  server.on('exit', code => { process.exitCode = code ?? 1; });
  process.once('SIGINT', () => server.kill('SIGINT'));
  process.once('SIGTERM', () => server.kill('SIGTERM'));
}
