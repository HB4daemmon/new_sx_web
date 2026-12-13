import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';

const root = new URL('../../', import.meta.url);
const json = async file => JSON.parse(await readFile(new URL(file, root), 'utf8'));

async function frames(folder) {
  const { pages } = await json(folder + '/index.json');
  const result = new Map();
  for (const file of pages) {
    const sheet = await json(folder + '/' + file);
    for (const [id, { frame }] of Object.entries(sheet.frames)) {
      assert.ok(!result.has(id), 'duplicate sprite ' + id);
      result.set(id, frame);
    }
  }
  return result;
}

test('only clay is packaged, without the old event illustrations or extra atlas', async () => {
  const clay = await frames('dist-v4b/atlas');
  await assert.rejects(stat(new URL('dist-v4b/atlas-clay', root)), { code: 'ENOENT' });
  await assert.rejects(stat(new URL('dist-v4b/assets/v4b/scenes', root)), { code: 'ENOENT' });
  assert.ok(![...clay.keys()].some(id => id.startsWith('story-')));
  assert.ok(clay.has('ui-clay-wheel'));
  const manifest = await json('assets/v4b/clay/manifest.json');
  const assets = manifest.assets.filter(row => !row.id.startsWith('story-'));
  assert.deepEqual(assets.map(row => row.id).sort(), [...clay.keys()].sort());
  for (const { id, file, w, h, bytes } of assets) {
    assert.equal(file, 'assets/v4b/clay/' + id + '.webp');
    assert.equal((await stat(new URL(file, root))).size, bytes, id);
    assert.deepEqual([clay.get(id).w, clay.get(id).h], [w, h], id);
    if (id.startsWith('ic-')) assert.deepEqual([w, h], [256, 256], id);
    if (!/^(ic-|en-|rl-|hero$|prize$|ui-|fx-)/.test(id)) continue;
    const alpha = await sharp(new URL(file, root).pathname).extractChannel('alpha').stats();
    const channel = alpha.channels[alpha.channels.length - 1];
    assert.equal(channel.min, 0, id + ' has transparency');
    assert.ok(channel.max > 220, id + ' has visible artwork');
  }
});
