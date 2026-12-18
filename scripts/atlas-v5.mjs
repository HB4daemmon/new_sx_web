// Packs the V5 S2 clay sources (assets/v5/src, described by assets/v5/manifest.json) into atlases:
//   web: WebP pages up to 2048², WeChat: indexed PNG pages up to 1024² (power of two for WebGL 1 mipmaps).
// The sky background gets its own page. Each page JSON is a Pixi spritesheet with per-frame anchors;
// index.json lists the pages and every frame's page, anchor, base width and facing.
//   node scripts/atlas-v5.mjs [--out assets/v5/atlas] [--format webp|png|all]
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const padding = 6;
const powerOfTwo = size => 2 ** Math.ceil(Math.log2(size));

// Long edge (px) a frame is packed at. Web targets ~3× DPR at a 390px-wide portrait board (cell ≈ 45 css px);
// WeChat uses ~3/4 of that to stay inside the main package budget.
const LONG = {
  pawn: 192, item: 208, ground: 160, tile: 128, wall: 160, bg: 720,
  'mon/golem': 240, 'mon/boss': 320, hero: 224, 'prop/flag': 224, 'prop/rock': 160, gate: 400,
  'item/seal': 160, 'item/gourd': 160, 'item/bell': 160,
};
export const FORMATS = {
  webp: { dir: 'web', maxPage: 2048, scale: 1, bgWidth: 720 },
  png: { dir: 'wx', maxPage: 1024, scale: 0.75, bgWidth: 405 },
};

export async function loadManifest() {
  return JSON.parse(await readFile(path.join(root, 'assets/v5/manifest.json'), 'utf8'));
}

/** Packed pixel size of a frame for a format (walls fix their height, everything else its long edge). */
export function packedSize(frame, format) {
  const f = FORMATS[format];
  if (frame.kind === 'bg') return { width: f.bgWidth, height: Math.round(frame.h * f.bgWidth / frame.w) };
  const long = Math.round((LONG[frame.id] ?? LONG[frame.kind]) * f.scale);
  const s = frame.kind === 'wall' ? long / frame.h : long / Math.max(frame.w, frame.h);
  return { width: Math.max(1, Math.round(frame.w * s)), height: Math.max(1, Math.round(frame.h * s)) };
}

export async function buildAtlas(destination, format = 'webp') {
  const { frames } = await loadManifest();
  const { maxPage } = FORMATS[format];
  const sprites = frames.map(frame => ({ ...frame, ...packedSize(frame, format), group: frame.kind === 'bg' ? 'bg' : 'sprites' }));
  sprites.sort((a, b) => b.height - a.height || b.width - a.width || a.id.localeCompare(b.id));

  // First-fit shelves, tallest first; a page grows downward until it is full.
  const pages = [];
  for (const sprite of sprites) {
    const width = sprite.width + 2 * padding, height = sprite.height + 2 * padding;
    if (width > maxPage || height > maxPage) throw new Error(`${sprite.id} does not fit a ${maxPage} page`);
    let page, shelf;
    for (const candidate of pages) {
      if (candidate.group !== sprite.group) continue;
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
    // The background is never mipmapped, so it keeps its own size; sprite pages are power-of-two.
    const w = bg ? page.width : powerOfTwo(page.width), h = bg ? page.height : powerOfTwo(page.height);
    const composites = await Promise.all(page.placements.map(async s => ({
      left: s.x, top: s.y,
      input: await sharp(path.join(root, s.file)).resize(s.width, s.height, { kernel: 'lanczos3' }).ensureAlpha()
        .extend({ top: padding, bottom: padding, left: padding, right: padding, extendWith: 'copy' }).png().toBuffer(),
    })));
    const atlas = sharp({ create: { width: w, height: h, channels: 4, background: '#00000000' } }).composite(composites);
    const out = format === 'png'
      ? atlas.png({ palette: true, colours: 256, dither: bg ? 0.6 : 0, compressionLevel: 9, effort: 10 })
      : atlas.webp({ quality: bg ? 80 : 90, alphaQuality: 100, effort: 6 });
    await out.toFile(path.join(destination, image));
    const sheet = {
      frames: Object.fromEntries(page.placements.map(s => [s.id, {
        frame: { x: s.x + padding, y: s.y + padding, w: s.width, h: s.height },
        rotated: false, trimmed: false, anchor: s.anchor,
      }])),
      meta: { image, scale: '1', size: { w, h } },
    };
    await writeFile(path.join(destination, `page-${n}.json`), JSON.stringify(sheet));
    index.pages.push(`page-${n}.json`);
    for (const s of page.placements) {
      index.frames[s.id] = { page: n, w: s.width, h: s.height, anchor: s.anchor,
        ...(s.base ? { base: s.base } : {}), ...(s.facing ? { facing: s.facing } : {}) };
    }
  }
  index.frames = Object.fromEntries(Object.keys(index.frames).sort().map(k => [k, index.frames[k]]));
  await writeFile(path.join(destination, 'index.json'), JSON.stringify(index, null, 1) + '\n');
  return index;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const out = path.resolve(root, arg('--out') ?? 'assets/v5/atlas');
  const which = arg('--format') ?? 'all';
  for (const format of which === 'all' ? Object.keys(FORMATS) : [which]) {
    const dest = path.join(out, FORMATS[format].dir);
    const index = await buildAtlas(dest, format);
    const { stat } = await import('node:fs/promises');
    const sizes = await Promise.all(index.pages.map(async p => (await stat(path.join(dest, p.replace('.json', `.${format}`)))).size));
    console.log(`${format}: ${Object.keys(index.frames).length} frames, ${index.pages.length} pages, ` +
      `${(sizes.reduce((a, b) => a + b, 0) / 1024).toFixed(0)} KiB (${sizes.map(s => Math.round(s / 1024)).join(' + ')})`);
  }
}
