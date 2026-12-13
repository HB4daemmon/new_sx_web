// Builds the V4-B Pixi game, the Canvas2D legacy demo and the Pixi renderer fixture.
// Run with --serve to serve the build on PORT (default 4176).
import { cp, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { buildAtlas, writeTapSound } from './atlas-v4b.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
await rm('build/v4b', { recursive: true, force: true });
const compile = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.v4b.json', '--pretty', 'false'], { stdio: 'inherit' });
if (compile.status !== 0) process.exit(compile.status ?? 1);
await rm('dist-v4b', { recursive: true, force: true });
await mkdir('dist-v4b/assets', { recursive: true });
await mkdir('dist-v4b/v4b/core', { recursive: true });
await writeFile('dist-v4b/.gitignore', '*\n');
const { COPY } = await import('../build/v4b/content/copy.js');
const escapeHtml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const entryHtml = (await readFile('src/v4b/index.html', 'utf8'))
  .replaceAll('{gameTitle}', escapeHtml(COPY.ui.gameTitle))
  .replaceAll('{subtitle}', escapeHtml(COPY.ui.subtitle));
await Promise.all([
  build({
    entryPoints: { 'v4b/ui/main': 'src/v4b/ui/main.ts', pixi: 'src/v4b/render/web-entry.ts', game: 'src/v4b/game/web-entry.ts' },
    outdir: 'dist-v4b', bundle: true, minify: true, platform: 'browser', target: 'es2022', format: 'esm',
    legalComments: 'inline',
  }),
  copyFile('src/v4b/style.css', 'dist-v4b/v4b/style.css'),
  copyFile('build/v4b/core/sim.js', 'dist-v4b/v4b/core/sim.js'),
  copyFile('build/v4b/core/data.js', 'dist-v4b/v4b/core/data.js'),
  cp('assets/v4b', 'dist-v4b/assets/v4b', { recursive: true, filter: source => !source.endsWith('manifest.json') &&
    (path.basename(path.dirname(source)) !== 'clay' || path.basename(source).startsWith('bg-')) }),
  writeFile('dist-v4b/index.html', entryHtml),
  writeFile('dist-v4b/legacy.html', entryHtml.replace('<body ', '<body class="legacy" ').replace('src="game.js"', 'src="v4b/ui/main.js"')),
  copyFile('src/v4b/pixi.html', 'dist-v4b/pixi.html'),
  buildAtlas('dist-v4b/atlas'),
  buildAtlas('dist-v4b/atlas-clay', 'webp', 'clay'),
  writeTapSound('dist-v4b/assets'),
]);
console.log('V4-B 墨焰聚灵 build OK: dist-v4b/{index,legacy,pixi}.html');
if (process.argv.includes('--serve')) {
  const port = process.env.PORT || '4176';
  const server = spawn(process.execPath, ['scripts/serve.mjs'], {
    stdio: 'inherit', env: { ...process.env, SERVE_DIR: 'dist-v4b', PORT: port },
  });
  server.on('exit', code => { process.exitCode = code ?? 1; });
  process.once('SIGINT', () => server.kill('SIGINT'));
  process.once('SIGTERM', () => server.kill('SIGTERM'));
}
