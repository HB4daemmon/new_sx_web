// Hand-drawn at 96 units. Keep the same texture IDs for Pixi and the Canvas demo.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const assets = new URL('../../assets/v4b/', import.meta.url);
const index = new URL('manifest.json', assets);
const manifest = JSON.parse(await readFile(index, 'utf8'));
for (const entry of manifest.assets.filter(asset => asset.id.startsWith('ic-'))) {
  const svg = await readFile(new URL(`icons/${entry.id}.svg`, import.meta.url));
  const data = await sharp(svg, { density: 384 }).resize(256, 256).webp({ lossless: true }).toBuffer();
  await writeFile(new URL(`${entry.id}.webp`, assets), data);
  Object.assign(entry, { w: 256, h: 256, sourceSha256: createHash('sha256').update(svg).digest('hex'),
    bytes: data.length, source: `tools/v4b-art/icons/${entry.id}.svg` });
}
await writeFile(index, JSON.stringify(manifest, null, 1));
