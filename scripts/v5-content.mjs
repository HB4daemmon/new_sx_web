// 把 content/v5 的关卡文件（作者格式）打包成 src/v5/tools/content.gen.ts，供外层（章节）与正式游戏同步引用。
// 运行：npm run v5:content（v5:levels --write 也会顺带重写）。tests/v5/tools.test.mjs 检查生成物与 content/v5 一致。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(root, 'content/v5');
export const GEN_FILE = path.join(root, 'src/v5/tools/content.gen.ts');

/** 读清单与关卡文件，返回生成的 TS 源码文本。 */
export async function renderContent() {
  const manifest = JSON.parse(await readFile(path.join(CONTENT, 'manifest.json'), 'utf8'));
  const chapters = [];
  for (const ch of manifest.chapters) {
    const levels = [];
    for (const rel of ch.levels) levels.push(JSON.parse(await readFile(path.join(CONTENT, rel), 'utf8')));
    chapters.push({ id: ch.id, name: ch.name, levels });
  }
  return [
    '// 由 scripts/v5-content.mjs 从 content/v5 生成，勿手改（改 content/v5/*.json 后运行 npm run v5:content）。',
    "import type { LevelFile } from './levelfile.js';",
    '',
    'export interface ContentChapter { id: number; name: string; levels: LevelFile[] }',
    '',
    'export const CONTENT_CHAPTERS: ContentChapter[] = ' + JSON.stringify(chapters, null, 1) + ';',
    '',
  ].join('\n');
}

export async function writeContent() {
  await writeFile(GEN_FILE, await renderContent());
  return GEN_FILE;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log('写入 ' + path.relative(root, await writeContent()));
