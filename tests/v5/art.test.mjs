// V5 S2 clay art: manifest ↔ sources ↔ packed atlases stay complete, in budget and up to date.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FORMATS, buildAtlas } from '../../scripts/atlas-v5.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const manifest = JSON.parse(await readFile(path.join(root, 'assets/v5/manifest.json'), 'utf8'));
const atlasDir = path.join(root, 'assets/v5/atlas');
const readIndex = format => readFile(path.join(atlasDir, FORMATS[format].dir, 'index.json'), 'utf8').then(JSON.parse);

const EXPECTED = [
  ...['crow', 'fox', 'bat', 'golem', 'mole', 'mole-under', 'banner', 'boss'].map(n => `mon/${n}`),
  ...['sword', 'axe', 'seal', 'cone', 'gourd', 'thorn', 'bell', 'flag'].map(n => `item/${n}`),
  ...['bell', 'rock', 'flag'].map(n => `prop/${n}`),
  ...['floor', 'ice', 'hole', 'fire', 'thorn'].map(n => `tile/${n}`),
  ...['intact', 'cracked', 'broken'].map(n => `wall/${n}`),
  'hero', 'gate', 'bg/sky',
];
// WeChat main package is < 2.5 MiB including code; the art may use at most this much of it.
const WX_BUDGET = 1.25 * 1024 * 1024;

test('manifest lists every frame with an existing source of the recorded size', async () => {
  assert.deepEqual(manifest.frames.map(f => f.id).sort(), [...EXPECTED].sort());
  for (const f of manifest.frames) {
    const meta = await sharp(path.join(root, f.file)).metadata();
    assert.deepEqual([meta.width, meta.height], [f.w, f.h], f.id);
    for (const v of [f.anchor.x, f.anchor.y]) assert.ok(v >= 0 && v <= 1, `${f.id} anchor`);
    if (f.kind === 'pawn') {
      assert.ok(f.base > 0.3 && f.base <= 1, `${f.id} base width ${f.base}`);
      assert.ok(f.anchor.y > 0.6, `${f.id} anchors on its base, not its body`);
    }
    if (f.kind === 'tile') assert.equal(f.w, f.h, `${f.id} is square`);
  }
});

for (const format of Object.keys(FORMATS)) {
  test(`${format} atlas holds every frame inside power-of-two pages without overlap`, async () => {
    const index = await readIndex(format);
    assert.deepEqual(Object.keys(index.frames).sort(), [...EXPECTED].sort());
    let bytes = 0;
    for (const [n, name] of index.pages.entries()) {
      const sheet = JSON.parse(await readFile(path.join(atlasDir, FORMATS[format].dir, name), 'utf8'));
      const image = path.join(atlasDir, FORMATS[format].dir, sheet.meta.image);
      const meta = await sharp(image).metadata();
      bytes += (await stat(image)).size;
      const { w, h } = sheet.meta.size;
      assert.deepEqual([meta.width, meta.height], [w, h]);
      assert.ok(w <= FORMATS[format].maxPage && h <= FORMATS[format].maxPage, `${name} ${w}×${h}`);
      const rects = Object.entries(sheet.frames).map(([id, f]) => ({ id, ...f.frame }));
      if (!rects.some(r => r.id === 'bg/sky')) assert.ok(Number.isInteger(Math.log2(w)) && Number.isInteger(Math.log2(h)), `${name} pow2`);
      for (const r of rects) {
        assert.equal(index.frames[r.id].page, n);
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h, `${r.id} inside ${name}`);
        for (const o of rects) {
          if (o === r) continue;
          assert.ok(r.x + r.w <= o.x || o.x + o.w <= r.x || r.y + r.h <= o.y || o.y + o.h <= r.y, `${r.id} overlaps ${o.id}`);
        }
      }
    }
    if (format === 'png') assert.ok(bytes < WX_BUDGET, `WeChat atlas ${(bytes / 1024).toFixed(0)} KiB`);
  });
}

test('committed atlases match a fresh pack of the sources', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'v5-atlas-'));
  try {
    for (const format of Object.keys(FORMATS)) {
      assert.deepEqual(await buildAtlas(path.join(dir, format), format), await readIndex(format),
        `run node scripts/atlas-v5.mjs (${format})`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
