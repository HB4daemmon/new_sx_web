// Trims the five passive clay icons rendered by passive.py into 256×256 transparent WebP
// tiles next to the other clay icons, and records them in assets/v4b/clay/manifest.json.
//   node tools/v4b-art/export_passive.mjs
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const root = new URL('../../', import.meta.url);
const raw = new URL('output/imagegen/v4b-clay/', root);
const index = new URL('assets/v4b/clay/manifest.json', root);
const ids = ['ic-swordStele', 'ic-thunderBanner', 'ic-riverVase', 'ic-sealStele', 'ic-turtleShell'];
const SIDE = 256;
const manifest = JSON.parse(await readFile(index, 'utf8'));
for (const id of ids) {
  const source = await readFile(new URL(`${id}.png`, raw));
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // Drop faint haze like export_clay.py (alpha ≤ 25), then crop to the silhouette.
  let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const a = (y * info.width + x) * 4 + 3;
    if (data[a] <= 25) data[a] = 0;
    else if (data[a] >= 55) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  const pad = 4;
  const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
  const width = Math.min(info.width, x1 + pad + 1) - left, height = Math.min(info.height, y1 + pad + 1) - top;
  const cut = await sharp(data, { raw: info }).extract({ left, top, width, height })
    .resize(SIDE, SIDE, { fit: 'inside', kernel: 'lanczos3' }).png().toBuffer();
  const meta = await sharp(cut).metadata();
  const file = `assets/v4b/clay/${id}.webp`;
  await sharp({ create: { width: SIDE, height: SIDE, channels: 4, background: '#00000000' } })
    .composite([{ input: cut, left: (SIDE - meta.width) >> 1, top: (SIDE - meta.height) >> 1 }])
    .webp({ quality: 94, alphaQuality: 100, effort: 6 }).toFile(new URL(file, root).pathname);
  const row = { id, file, w: SIDE, h: SIDE, bytes: (await stat(new URL(file, root))).size, src: id,
    sourceSha256: createHash('sha256').update(source).digest('hex') };
  manifest.assets = manifest.assets.filter(asset => asset.id !== id).concat(row);
}
manifest.assets.sort((a, b) => a.id.localeCompare(b.id));
manifest.provenance.passivePrompts = 'tools/v4b-art/passive.py';
manifest.provenance.passiveProcessing = 'tools/v4b-art/export_passive.mjs';
await writeFile(index, JSON.stringify(manifest, null, 2) + '\n');
console.log(ids.length, 'passive clay icons exported');
