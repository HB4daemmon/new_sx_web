// Builds the V4 聚灵玉轮 demo into dist-v4/: native ES modules, one stylesheet, generated WebP art.
import { cp, copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
await rm('build/v4', { recursive: true, force: true });
const compile = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.v4.json', '--pretty', 'false'], { stdio: 'inherit' });
if (compile.status !== 0) process.exit(compile.status ?? 1);
await rm('dist-v4', { recursive: true, force: true });
await mkdir('dist-v4/assets', { recursive: true });
await cp('build/v4', 'dist-v4/v4', { recursive: true });
await copyFile('src/v4/ui/v4.css', 'dist-v4/v4/v4.css');
await cp('assets/v4', 'dist-v4/assets/v4', { recursive: true, filter: source => !source.endsWith('manifest.json') });
await copyFile('src/v4/index.html', 'dist-v4/index.html');
await writeFile('dist-v4/.nojekyll', '');
console.log('随时修仙 V4 demo build OK: dist-v4/index.html');
