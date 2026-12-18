// V5 复用的 v4b 黏土材质/特效/背景（assets/v4b/clay），打成独立的 `clay` 图集，格式与 atlas-v5.mjs 相同
// （Pixi spritesheet 页 + index.json，帧名即文件名去扩展名，如 `mat-teal`、`fx-clay-ring`、`bg-map`）。
//   web: WebP 原尺寸，背景/标题/材质/特效分页，按需解码；wx: 索引色 PNG，按显示尺寸缩小，页 ≤ 1024²。
// 运行时用 render/atlas.ts 的 loadAtlas(platform.clayAtlasDir) 读取。
//   node scripts/atlas-clay-v5.mjs --out <dir> [--format webp|png]
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'assets/v4b/clay');
const padding = 6;
const powerOfTwo = size => 2 ** Math.ceil(Math.log2(size));

export const CLAY_FRAMES = Object.freeze([
  'mat-teal', 'mat-red', 'mat-honey', 'mat-jade', 'mat-ivory', 'mat-gilt',
  'fx-clay-ring', 'fx-clay-slash', 'fx-clay-fire-puff', 'fx-clay-bell', 'fx-clay-thunder-cloud', 'fx-light',
  'bg-cover', 'bg-map', 'title-ink', 'end-victory', 'end-defeat',
]);

// 微信包按 393 逻辑宽、约 1.0–1.5 倍采样决定像素宽；九宫材质与特效 128 已足够。
function wxWidth(id) {
  if (id.startsWith('bg-')) return 405;
  if (id === 'title-ink' || id.startsWith('end-')) return 512;
  if (id === 'fx-light') return 96;
  return 128;
}
const groupOf = id => id.startsWith('bg-') ? 'bg' : id === 'title-ink' || id.startsWith('end-') ? 'title'
  : id.startsWith('mat-') ? 'materials' : 'fx';

export const CLAY_FORMATS = {
  webp: { maxPage: 2048 },
  png: { maxPage: 1024 },
};

export async function buildClayAtlas(destination, format = 'webp') {
  const { maxPage } = CLAY_FORMATS[format];
  const sprites = await Promise.all(CLAY_FRAMES.map(async id => {
    const file = path.join(source, id + '.webp');
    const meta = await sharp(file).metadata();
    const width = format === 'png' ? Math.min(meta.width, wxWidth(id)) : meta.width;
    const height = Math.round(meta.height * width / meta.width);
    // 微信包把所有小图并为一页，网页按用途分页（标题页不必解码特效页）。
    const group = format === 'png' && groupOf(id) !== 'bg' ? 'sprites' : groupOf(id);
    return { id, file, width, height, group };
  }));
  sprites.sort((a, b) => b.height - a.height || b.width - a.width || a.id.localeCompare(b.id));

  const pages = [];
  for (const sprite of sprites) {
    const width = sprite.width + 2 * padding, height = sprite.height + 2 * padding;
    if (width > maxPage || height > maxPage) throw new Error(`${sprite.id} does not fit a ${maxPage} page`);
    let page, shelf;
    for (const candidate of pages) {
      if (candidate.group !== sprite.group) continue;
      // 背景各占一页：它们不做 mipmap，按原尺寸上传。
      if (sprite.group === 'bg') continue;
      shelf = candidate.shelves.find(row => row.height >= height && row.x + width <= maxPage);
      if (shelf || candidate.height + height <= maxPage) { page = candidate; break; }
    }
    if (!page) pages.push(page = { group: sprite.group, shelves: [], placements: [], width: 0, height: 0 });
    if (!shelf) {
      shelf = { x: 0, y: page.height, height };
      page.shelves.push(shelf);
      page.height += height;
    }
    page.placements.push({ ...sprite, x: shelf.x, y: shelf.y });
    shelf.x += width;
    page.width = Math.max(page.width, shelf.x);
  }

  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  const index = { format, pages: [], frames: {} };
  for (const [n, page] of pages.entries()) {
    const image = `page-${n}.${format}`;
    const bg = page.group === 'bg';
    const w = bg ? page.width : powerOfTwo(page.width), h = bg ? page.height : powerOfTwo(page.height);
    const composites = await Promise.all(page.placements.map(async s => ({
      left: s.x, top: s.y,
      input: await sharp(s.file).resize(s.width, s.height, { kernel: 'lanczos3' }).ensureAlpha()
        .extend({ top: padding, bottom: padding, left: padding, right: padding, extendWith: 'copy' }).png().toBuffer(),
    })));
    const atlas = sharp({ create: { width: w, height: h, channels: 4, background: '#00000000' } }).composite(composites);
    const out = format === 'png'
      ? atlas.png({ palette: true, colours: 256, dither: bg ? 0.6 : 0, compressionLevel: 9, effort: 10 })
      : atlas.webp({ quality: bg ? 82 : 92, alphaQuality: 100, effort: 6 });
    await out.toFile(path.join(destination, image));
    const anchor = { x: 0.5, y: 0.5 };
    await writeFile(path.join(destination, `page-${n}.json`), JSON.stringify({
      frames: Object.fromEntries(page.placements.map(s => [s.id, {
        frame: { x: s.x + padding, y: s.y + padding, w: s.width, h: s.height }, rotated: false, trimmed: false, anchor,
      }])),
      meta: { image, scale: '1', size: { w, h } },
    }));
    index.pages.push(`page-${n}.json`);
    for (const s of page.placements) index.frames[s.id] = { page: n, w: s.width, h: s.height, anchor };
  }
  index.frames = Object.fromEntries(Object.keys(index.frames).sort().map(k => [k, index.frames[k]]));
  await writeFile(path.join(destination, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  return index;
}

/**
 * 打包到 destination。编码 WebP 约需 10 秒，所以结果缓存在 build/clay-v5/<format>/，
 * 以脚本本身与源图的大小、修改时间为键；未变化时直接复制。
 */
export async function copyClayAtlas(destination, format = 'webp') {
  const hash = createHash('sha256').update(await readFile(fileURLToPath(import.meta.url)));
  for (const id of CLAY_FRAMES) {
    const { size, mtimeMs } = await stat(path.join(source, id + '.webp'));
    hash.update(`${id}:${size}:${mtimeMs}\n`);
  }
  const key = hash.digest('hex');
  const cache = path.join(root, 'build/clay-v5', format);
  const stamp = path.join(cache, '.key');
  if (await readFile(stamp, 'utf8').catch(() => '') !== key) {
    await buildClayAtlas(cache, format);
    await writeFile(stamp, key);
  }
  await rm(destination, { recursive: true, force: true });
  await cp(cache, destination, { recursive: true, filter: file => path.basename(file) !== '.key' });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const out = path.resolve(root, arg('--out') ?? 'build/clay-v5');
  const format = arg('--format') ?? 'webp';
  const index = await buildClayAtlas(out, format);
  const sizes = await Promise.all(index.pages.map(p => stat(path.join(out, p.replace('.json', '.' + format))).then(s => s.size)));
  console.log(`${format}: ${Object.keys(index.frames).length} frames, ${index.pages.length} pages, ` +
    `${(sizes.reduce((a, b) => a + b, 0) / 1024).toFixed(0)} KiB (${sizes.map(s => Math.round(s / 1024)).join(' + ')})`);
}
