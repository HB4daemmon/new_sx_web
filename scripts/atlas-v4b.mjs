// Packs source WebP with sharp (libvips): decode, extrude transparent edges for
// linear sampling, then encode one local image per sheet. No runtime image processing.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'assets/v4b/clay');
const maxSize = 2048;
// With mipmaps, the smaller icons can be sampled four levels down.
const padding = 8;
const powerOfTwo = size => 2 ** Math.ceil(Math.log2(size));

// Bound the indexed WeChat package by the largest display size of each sprite.
// Web keeps the original dimensions, including all 256px artifact icons.
function offlineWidth(name) {
  if (name.startsWith('bg-')) return 372;
  if (name.startsWith('rl-')) return 96;
  if (name.startsWith('ic-')) return 192;
  if (name.startsWith('fx-clay-')) return 128;
  if (/^en-(boss|caveking|heartdemon)-pose-/.test(name)) return 160;
  if (/^en-[a-z]+-pose-/.test(name)) return 128;
  if (name.startsWith('en-')) return 224;
  return name === 'ui-clay-wheel.webp' ? 448 : 350;
}

// Explicit monster frame allowlist (mirrors CLAY_ACTIVE_MONSTER_FRAMES / CLAY_PREVIEW_ONLY_FRAMES in
// src/v4b/game/clay-motion.ts; tests/v4b/theme-assets.test.mjs keeps the two in step). Every other `en-*`
// source stays on disk but is not packed: the old Blender boss/furnace loops, the replaced base frames and
// the charge/smash/hurt frames that agile mobs now act out procedurally.
const pose = (kind, poses, forms = ['']) => forms.flatMap(form => poses.map(name => `en-${kind}-pose-${form}${name}`));
export const MONSTER_FRAMES = Object.freeze({
  live: Object.freeze([
    ...['crow', 'fox', 'banner', 'golem', 'furnace'].flatMap(kind => pose(kind, ['walk'])),
    ...pose('boss', ['walk', 'charge', 'smash', 'hurt'], ['', 'rage-']),
    ...pose('caveking', ['walk', 'smash'], ['', 'rage-']),
    ...pose('heartdemon', ['walk', 'smash'], ['', 'rage-']),
    'en-bat',
  ]),
  previewOnly: Object.freeze([
    ...pose('spiritboy', ['walk']), ...pose('lanternghost', ['walk', 'smash']), ...pose('burrower', ['walk', 'smash']),
  ]),
});

/** Source sprites packed for a format: web adds the preview-only monsters for the motion bench. */
export function packedSources(names, format = 'webp') {
  const monsters = new Set([...MONSTER_FRAMES.live, ...(format === 'png' ? [] : MONSTER_FRAMES.previewOnly)]);
  return names.filter(name => name.endsWith('.webp') && !name.startsWith('story-') &&
    (!name.startsWith('en-') || monsters.has(path.basename(name, '.webp'))));
}

export async function buildAtlas(destination, format = 'webp') {
  const files = packedSources((await readdir(source)).sort(), format)
    .map(name => [name, path.join(source, name)]);
  const sprites = await Promise.all(files.map(async ([name, file]) => {
    const meta = await sharp(file).metadata();
    const pages = meta.pages;
    const width = format === 'png' ? Math.min(meta.width, offlineWidth(name)) : meta.width;
    const height = Math.round(meta.height * width / meta.width);
    if (!width || !height || pages > 1 || Math.max(width, height) + 2 * padding > maxSize) {
      throw new Error(`Still image with room for padding required: ${name} (${width}×${height})`);
    }
    return { file, id: path.basename(name, '.webp'), width, height };
  }));
  sprites.sort((a, b) => b.height - a.height || b.width - a.width);

  // First-fit shelves, largest heights first. Reuse space on an existing page
  // when smaller sprites still fit, and crop each page to its occupied bounds.
  const pages = [];
  function addShelf(page, height) {
    const shelf = { x: 0, y: page.height, height };
    page.shelves.push(shelf);
    page.height += height;
    return shelf;
  }
  // Avoid decoding all five full-size pages just for the clay title or a UI material.
  // Keep WeChat packed as densely as before.
  const groupOf = id => {
    if (format === 'png') return 'all';
    if (id === 'bg-cover' || id === 'title-ink') return 'title';
    if (id.startsWith('mat-')) return 'materials';
    if (/^en-(spiritboy|lanternghost|burrower)-pose-/.test(id)) return 'art-review';
    if (/^en-[a-z]+-pose-/.test(id)) return 'motion';
    if (/^(ic-|rl-|ui-|fx-)/.test(id)) return 'items';
    return 'scenes';
  };
  for (const sprite of sprites) {
    const group = groupOf(sprite.id);
    const width = sprite.width + 2 * padding;
    const height = sprite.height + 2 * padding;
    let page;
    let shelf;
    for (const candidate of pages) {
      if (candidate.group !== group) continue;
      shelf = candidate.shelves.find(row => row.height >= height && row.x + width <= maxSize);
      if (shelf || candidate.height + height <= maxSize) {
        page = candidate;
        break;
      }
    }
    if (!page) {
      page = { group, shelves: [], placements: [], width: 0, height: 0 };
      pages.push(page);
    }
    shelf ??= addShelf(page, height);
    page.placements.push({ ...sprite, x: shelf.x, y: shelf.y });
    shelf.x += width;
    page.width = Math.max(page.width, shelf.x);
  }

  await mkdir(destination, { recursive: true });
  const sheets = [];
  for (const [index, page] of pages.entries()) {
    const image = `page-${index}.${format}`;
    const frames = Object.fromEntries(page.placements.map(sprite => [sprite.id, {
      frame: { x: sprite.x + padding, y: sprite.y + padding, w: sprite.width, h: sprite.height },
      rotated: false,
      trimmed: false,
    }]));
    const images = await Promise.all(page.placements.map(async sprite => {
      const input = await sharp(sprite.file).resize(sprite.width, sprite.height).ensureAlpha()
        .extend({ top: padding, bottom: padding, left: padding, right: padding, extendWith: 'copy' })
        .png().toBuffer();
      return { input, left: sprite.x, top: sprite.y };
    }));
    // WebGL 1 (WeChat) only generates mipmaps for power-of-two textures.
    const w = powerOfTwo(page.width), h = powerOfTwo(page.height);
    const atlas = sharp({ create: {
      width: w, height: h, channels: 4, background: '#00000000',
    } }).composite(images);
    // CI's offline asset allowlist includes PNG. Indexed color keeps the
    // WeChat pages within the main package budget and retains transparency.
    const output = format === 'png'
      ? atlas.png({ palette: true, colours: 256, dither: 0, compressionLevel: 9 })
      : atlas.webp({ quality: 92, alphaQuality: 100 });
    await output.toFile(path.join(destination, image));
    const sheet = `page-${index}.json`;
    await writeFile(path.join(destination, sheet), JSON.stringify({
      frames, meta: { image, scale: '1', size: { w, h } },
    }));
    sheets.push(sheet);
  }
  await writeFile(path.join(destination, 'index.json'), JSON.stringify({ pages: sheets }));
}

// Synthesized mono cues packed consecutively with a short guard interval of the packaged WAV.
const tones = [
  { seconds: .095, pitch: 740, sweep: -2200, bright: 0 },
  { seconds: .038, pitch: 1120, sweep: -8100, bright: .15 },
  { seconds: .135, pitch: 220, sweep: -680, bright: .20 },
  { seconds: .245, pitch: 130, sweep: -185, bright: .27 },
  { seconds: .46, pitch: 105, sweep: -86, bright: .47, noise: .54 },
  { seconds: .33, pitch: 405, sweep: 370, bright: .42 },
  { seconds: .12, pitch: 1100, sweep: -3400, bright: .29, noise: .56 },
  { seconds: .30, pitch: 153, sweep: -107, bright: .16, noise: .75 },
  { seconds: .42, pitch: 93, sweep: -66, bright: .41, noise: .79 },
  { seconds: .42, pitch: 392, sweep: -1, bright: .48 },
  { seconds: .48, pitch: 125, sweep: -86, bright: .51, noise: .59 },
  { seconds: .15, pitch: 498, sweep: -830, bright: .42, noise: .31 },
  { seconds: .10, pitch: 762, sweep: 690, bright: .16 },
  { seconds: .25, pitch: 660, sweep: 0, bright: .16 },
  { seconds: .25, pitch: 880, sweep: 0, bright: .16 },
  { seconds: .32, pitch: 1175, sweep: 0, bright: .22 },
  { seconds: .30, pitch: 784, sweep: 0, bright: .18, second: 1175 },
  { seconds: .07, pitch: 1500, sweep: 2800, bright: .08, volume: .32 },
  { seconds: .26, pitch: 90, sweep: -92, bright: .2, noise: .54 },
  { seconds: .29, pitch: 120, sweep: -139, bright: .22, noise: .14 },
  { seconds: .12, pitch: 1650, sweep: -615, bright: .3 },
];

export async function writeTapSound(outputDir) {
  const rate = 16000;
  const gap = Math.round(rate * .01);
  const samples = tones.reduce((n, tone) => n + Math.round(rate * tone.seconds) + gap, 0);
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples * 2, 40);
  let noise = 351071;
  let start = 0;
  for (const tone of tones) {
    const length = Math.round(rate * tone.seconds);
    for (let i = 0; i < length; i++) {
      const split = tone.second ? Math.round(rate * .08) : length;
      const second = i >= split;
      const t = (second ? i - split : i) / rate;
      const position = t * (second ? tone.second : tone.pitch) + t * t * tone.sweep;
      const envelope = Math.min(1, t / .004) * (1 - t * rate / (second ? length - split : split)) ** 2.4;
      noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
      const grit = (noise / 2 ** 31 - 1) * (tone.noise ?? 0) * (1 - i / length);
      const signal = Math.sin(position * Math.PI * 2) + tone.bright * Math.sin(position * Math.PI * 4.8) + grit;
      bytes.writeInt16LE(Math.round(signal * envelope * 7800 * (tone.volume ?? 1)), 44 + (start + i) * 2);
    }
    start += length + gap;
  }
  await mkdir(outputDir, { recursive: true });
  await writeFile(path.join(outputDir, 'tap.wav'), bytes);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildAtlas(path.join(root, 'build/v4b-atlas'));
}
