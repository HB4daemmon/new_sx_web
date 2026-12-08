// Builds the V4-B「墨焰聚灵」demo into dist-v4b/ (native ES modules + WebP art). Independent of the V4 demo in src/v4.
//   node scripts/build-v4b.mjs           build only
//   node scripts/build-v4b.mjs --serve   build, then serve on PORT (default 4176)
import { cp, copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
await rm('build/v4b', { recursive: true, force: true });
const compile = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.v4b.json', '--pretty', 'false'], { stdio: 'inherit' });
if (compile.status !== 0) process.exit(compile.status ?? 1);
await rm('dist-v4b', { recursive: true, force: true });
await mkdir('dist-v4b/assets', { recursive: true });
await cp('build/v4b', 'dist-v4b/v4b', { recursive: true });
await copyFile('src/v4b/style.css', 'dist-v4b/v4b/style.css');
await cp('assets/v4b', 'dist-v4b/assets/v4b', { recursive: true, filter: source => !source.endsWith('manifest.json') });
await copyFile('src/v4b/index.html', 'dist-v4b/index.html');
await writeFile('dist-v4b/.gitignore', '*\n'); // build output never committed; keeps the shared .gitignore untouched
console.log('V4-B 墨焰聚灵 build OK: dist-v4b/index.html');
if (process.argv.includes('--serve')) {
  const port = process.env.PORT || '4176';
  spawn(process.execPath, ['scripts/serve.mjs'], { stdio: 'inherit', env: { ...process.env, SERVE_DIR: 'dist-v4b', PORT: port } });
}
