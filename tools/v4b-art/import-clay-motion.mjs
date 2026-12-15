// Runtime export: keep transparent originals and make small, deterministic atlas inputs.
// node tools/v4b-art/import-clay-motion.mjs [--sheet] <frame-id or monster-id> <source> [...]
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../../', import.meta.url));
const manifestPath = resolve(root, 'assets/v4b/clay/manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const [,, ...args] = process.argv;
const sheet = args[0] === '--sheet';
const pairs = sheet ? args.slice(1) : args;
if (!pairs.length || pairs.length % 2 !== 0) throw new Error('Supply alternating frame IDs and sources');
const files = [];
const poses = ['walk', 'charge', 'smash', 'hurt'];

async function sliceSheet(input) {
  const { data, info: { width, height } } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // An illustrator can place the empty gutter slightly off centre. Recover that gutter
  // independently for the two rows, rather than shaving off a wing/lantern/weapon.
  function seam(horizontal, start, end) {
    const size = horizontal ? height : width;
    const mid = Math.floor(size / 2);
    let best = Infinity, position = mid, opaque = Infinity;
    for (let lane = Math.round(mid - size * .11); lane <= Math.round(mid + size * .11); lane++) {
      let hits = 0;
      for (let d = -3; d <= 3; d++) for (let cross = start; cross < end; cross++) {
        const [x, y] = horizontal ? [cross, lane + d] : [lane + d, cross];
        if (data[(y * width + x) * 4 + 3] >= 32) hits++;
      }
      const score = hits + Math.abs(lane - mid) / size;
      if (score < best) { best = score; position = lane; opaque = hits; }
    }
    if (opaque) throw new Error('Pose quadrants overlap along the sheet gutter');
    return position;
  }
  const ySplit = seam(true, 0, width);
  const topSplit = seam(false, 0, ySplit);
  const bottomSplit = seam(false, ySplit, height);
  const out = [];
  for (const [left, top, right, bottom] of [[0, 0, topSplit, ySplit], [topSplit, 0, width, ySplit],
    [0, ySplit, bottomSplit, height], [bottomSplit, ySplit, width, height]]) {
    let minX = right, minY = bottom, maxX = left - 1, maxY = top - 1, count = 0;
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha < 32) continue;
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      count++;
    }
    if (count < .03 * (right - left) * (bottom - top)) throw new Error('Blank or undersized pose in sheet');
    const [x0, y0, x1, y1] = [Math.max(left, minX - 4), Math.max(top, minY - 4),
      Math.min(right - 1, maxX + 4), Math.min(bottom - 1, maxY + 4)];
    out.push({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 });
  }
  // One scale per source form. Individual pose silhouettes don't grow and shrink between keys.
  const scale = 348 / Math.max(...out.flatMap(({ width, height }) => [width, height]));
  return Promise.all(out.map(async box => {
    const w = Math.round(box.width * scale), h = Math.round(box.height * scale);
    const sprite = await sharp(input).extract(box).resize(w, h).png().toBuffer();
    return sharp({ create: { width: 384, height: 384, channels: 4, background: '#00000000' } })
      .composite([{ input: sprite, left: Math.floor((384 - w) / 2), top: 368 - h }])
      .webp({ quality: 89, alphaQuality: 100 }).toBuffer();
  }));
}

function add(id, buffer, dim, src, sourceSha256) {
  if (files.some(row => row.id === id)) throw new Error('Duplicate frame: ' + id);
  const file = `assets/v4b/clay/${id}.webp`;
  files.push({ id, buffer, file, w: dim, h: dim, bytes: buffer.length, src, sourceSha256 });
}

for (let index = 0; index < pairs.length; index += 2) {
  const [id, source] = pairs.slice(index, index + 2);
  const input = await readFile(source);
  const meta = await sharp(input).metadata();
  if (!meta.hasAlpha || meta.pages > 1) throw new Error('Still image with transparency required: ' + source);
  const alpha = (await sharp(input).extractChannel('alpha').stats()).channels[0];
  if (alpha.min !== 0 || alpha.max <= 220) throw new Error('Actual transparency and an opaque subject required: ' + source);
  const sha = createHash('sha256').update(input).digest('hex');
  if (sheet) {
    if (!/^[a-z]+(-rage)?$/.test(id)) throw new Error('Invalid sheet ID: ' + id);
    const [kind, rage] = id.split('-');
    const frames = await sliceSheet(input);
    for (const [i, buffer] of frames.entries()) {
      add(`en-${kind}-pose-${rage ? 'rage-' : ''}${poses[i]}`, buffer, 384, 'original-sheet/' + id + '.png', sha);
    }
    continue;
  }
  const pose = /^en-[a-z]+-pose-(?:rage-)?(walk|charge|smash|hurt)$/.test(id);
  if (!pose && !/^fx-clay-[a-z]+(?:-[a-z]+)*$/.test(id)) throw new Error('Invalid clay motion ID: ' + id);
  const dim = pose ? 384 : 256;
  const buffer = await sharp(input)
    .resize(dim, dim, { fit: 'contain', position: pose ? 'south' : 'centre', background: '#00000000' })
    .webp({ quality: pose ? 90 : 87, alphaQuality: 100 }).toBuffer();
  const local = relative(root, resolve(source));
  const src = local.startsWith('tools/v4b-art/') ? local : 'builtin-imagegen/' + id;
  add(id, buffer, dim, src, sha);
}
const updates = new Set(files.map(row => row.id));
manifest.assets = manifest.assets.filter(row => !updates.has(row.id));
for (const { buffer, ...row } of files) {
  await writeFile(resolve(root, row.file), buffer);
  manifest.assets.push(row);
}
manifest.assets.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`Exported ${files.length} motion assets.`);
