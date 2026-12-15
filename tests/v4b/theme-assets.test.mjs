import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import { CLAY_IMPACT_FRAMES } from '../../build/v4b/render/clay-impact.js';
import {
  CLAY_ACTIVE_MONSTER_FRAMES, CLAY_MONSTER_POSES, CLAY_PHASE_BOSSES, CLAY_POSES, CLAY_PREVIEW_ONLY_FRAMES, CLAY_ROSTER,
  clayBaseFrame, clayPoseFrame, clayTextureId,
} from '../../build/v4b/game/clay-motion.js';
import { MONSTER_FRAMES, packedSources } from '../../scripts/atlas-v4b.mjs';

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
  assert.equal(Object.keys(CLAY_ROSTER).length, 11);
  // Every behaviour pose of every monster and form resolves to a packed 384 px pose canvas.
  const sets = [...Object.keys(CLAY_ROSTER).map(kind => [kind, false]), ...CLAY_PHASE_BOSSES.map(kind => [kind, true])];
  assert.equal(sets.length, 14);
  for (const [kind, rage] of sets) for (const pose of CLAY_POSES) {
    const id = clayTextureId(kind, pose, rage);
    assert.deepEqual([clay.get(id)?.w, clay.get(id)?.h], [384, 384], id + ' has a shared pose canvas');
  }
  const monsters = [...clay.keys()].filter(id => id.startsWith('en-')).sort();
  assert.deepEqual(monsters, [...CLAY_ACTIVE_MONSTER_FRAMES, ...CLAY_PREVIEW_ONLY_FRAMES].sort());
  assert.equal(monsters.length, 27);
  for (const id of ['en-boss', 'en-boss-w1', 'en-boss-c0', 'en-boss-i0', 'en-boss-p2', 'en-furnace', 'en-furnace-r1',
    'en-furnace-h0', 'en-fox', 'en-crow', clayPoseFrame('fox', 'charge'), clayPoseFrame('golem', 'hurt'),
    clayPoseFrame('caveKing', 'charge'), clayPoseFrame('heartDemon', 'hurt', true)]) {
    assert.ok(!clay.has(id), id + ' is no longer packed');
  }
  assert.equal(clayBaseFrame('bat'), 'en-bat');
  assert.equal(clayBaseFrame('fox'), clayPoseFrame('fox', 'walk'));
  for (const id of CLAY_IMPACT_FRAMES) {
    assert.deepEqual([clay.get(id)?.w, clay.get(id)?.h], [256, 256], id + ' is packaged in the scene atlas');
  }
  const manifest = await json('assets/v4b/clay/manifest.json');
  // Pruning is non-destructive: excluded monster sources stay listed and on disk, only the atlas skips them.
  const packed = new Set(packedSources(manifest.assets.map(row => row.id + '.webp')).map(name => name.slice(0, -5)));
  const assets = manifest.assets.filter(row => packed.has(row.id));
  assert.deepEqual(assets.map(row => row.id).sort(), [...clay.keys()].sort());
  for (const row of manifest.assets.filter(row => !packed.has(row.id))) {
    assert.ok((await stat(new URL(row.file, root))).size > 0, row.id + ' source kept');
  }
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

test('the explicit atlas allowlist mirrors the live and preview-only pose manifest (22 WeChat / 27 web monster frames)', async () => {
  assert.deepEqual([...MONSTER_FRAMES.live].sort(), [...CLAY_ACTIVE_MONSTER_FRAMES].sort());
  assert.deepEqual([...MONSTER_FRAMES.previewOnly].sort(), [...CLAY_PREVIEW_ONLY_FRAMES].sort());
  assert.equal(CLAY_ACTIVE_MONSTER_FRAMES.length, 22);
  assert.equal(CLAY_PREVIEW_ONLY_FRAMES.length, 5);
  for (const kind of ['crow', 'fox', 'banner', 'golem', 'furnace', 'spiritboy']) assert.deepEqual(CLAY_MONSTER_POSES[kind], ['walk']);
  assert.deepEqual(CLAY_MONSTER_POSES.boss, CLAY_POSES);
  for (const kind of ['caveKing', 'heartDemon', 'lanternGhost', 'burrower']) assert.deepEqual(CLAY_MONSTER_POSES[kind], ['walk', 'smash']);
  const names = (await readdir(new URL('assets/v4b/clay/', root))).filter(name => name.endsWith('.webp'));
  const web = packedSources(names, 'webp').filter(name => name.startsWith('en-'));
  const wx = packedSources(names, 'png').filter(name => name.startsWith('en-'));
  assert.equal(web.length, 27);
  assert.equal(wx.length, 22);
  assert.ok(names.includes('en-boss-w1.webp') && names.includes('en-furnace-r1.webp'), 'sources are never deleted');
});
