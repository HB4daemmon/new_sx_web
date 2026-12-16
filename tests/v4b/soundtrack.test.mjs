import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withSoundtrack } from '../../build/v4b/platform/soundtrack.js';

const flush = () => new Promise(resolve => setImmediate(resolve));
function fixture(load) {
  const calls = [];
  const player = {
    play() { calls.push(this.src); },
    pause() { calls.push('paused'); },
  };
  const audio = withSoundtrack({
    unlock() {}, resume() {}, suspend() {},
    async preloadSfx() {},
    playSfx(path) { calls.push(path); },
  }, () => player, load);
  return { audio, calls, player };
}

test('music follows gesture, scene, mute and visibility without replaying the same track', async () => {
  const { audio, calls, player } = fixture();
  audio.music('roam');
  assert.deepEqual(calls, []);
  audio.unlock();
  audio.music('roam');
  audio.unlock();
  assert.equal(player.loop, true);
  assert.deepEqual(calls, ['music/roam.mp3']);
  audio.suspend();
  audio.music('battle');
  audio.resume();
  audio.music(null);
  audio.suspend();
  audio.resume();
  audio.music('rest');
  assert.deepEqual(calls, ['music/roam.mp3', 'paused', 'music/battle.mp3', 'paused', 'music/rest.mp3']);
  await flush();
  assert.equal(audio.playSample('tooth'), false);
  for (const sound of ['sword', 'fire', 'greatsword', 'bell', 'thunder', 'ultimate']) {
    assert.ok(audio.playSample(sound));
    assert.equal(calls.at(-1), 'music/' + sound + '.wav');
    const wav = await readFile('dist-v4b/' + calls.at(-1));
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.ok(wav.length > 10000);
  }
  for (const track of ['roam', 'battle', 'rest']) {
    assert.ok((await readFile('dist-v4b/music/' + track + '.mp3')).length > 100000);
  }
});

test('late WeChat package observes mute and the latest scene, failed loads keep old cues', async () => {
  let loaded, attempts = 0;
  const { audio, calls } = fixture(() => {
    if (++attempts === 1) throw Error('unavailable');
    return new Promise(resolve => { loaded = resolve; });
  });
  audio.music('roam');
  audio.unlock();
  await flush();
  assert.equal(audio.playSample('fire'), false);
  audio.music('battle');
  await flush();
  audio.music(null);
  loaded();
  await flush();
  assert.deepEqual(calls, []);
  audio.music('rest');
  await flush();
  assert.ok(audio.playSample('fire'));
  assert.deepEqual(calls, ['music/rest.mp3', 'music/fire.wav']);
});

test('WeChat playback errors retry on the next gesture, and ordinary hits cannot steal skill voices', async () => {
  const { createWxPlatform } = await import('../../build/v4b/platform/wxgame.js');
  const players = [];
  const noop = () => {};
  const { audio } = createWxPlatform({
    setInnerAudioOption: noop, createCanvas: noop, getFileSystemManager: noop,
    getLaunchOptionsSync: () => ({}), getWindowInfo: () => ({ windowHeight: 844, windowWidth: 390, pixelRatio: 1 }),
    getMenuButtonBoundingClientRect: () => ({ left: 290, top: 30, right: 380, bottom: 60 }),
    onShow: noop, onHide: noop, loadSubpackage: ({ success }) => success(),
    createInnerAudioContext() {
      const player = {
        plays: 0, stops: 0, play() { this.plays++; }, stop() { this.stops++; },
        pause: noop, onError(fn) { this.fail = fn; },
      };
      players.push(player);
      return player;
    },
  });
  audio.music('battle');
  audio.unlock();
  await flush();
  assert.equal(players[0].src, 'music/battle.mp3');
  players[0].fail();
  audio.unlock();
  assert.equal(players[0].plays, 2);
  assert.ok(audio.playSample('ultimate'));
  for (let i = 0; i < 8; i++) audio.playSfx('assets/tap.wav');
  assert.equal(players[1].src, 'music/ultimate.wav');
  assert.equal(players[1].stops, 0);
  assert.equal(players.length, 6);
});

test('an ultimate ducks the music and steps it back up, and cues pass their pitch through', async () => {
  const { audio, calls, player } = fixture();
  audio.duck(20);
  assert.equal(player.volume, undefined, 'nothing to duck before music plays');
  audio.unlock();
  audio.music('battle');
  assert.equal(player.volume, .48);
  audio.duck(20);
  assert.equal(player.volume, .22);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.ok(player.volume > .22 && player.volume < .48);
  await new Promise(resolve => setTimeout(resolve, 160));
  assert.equal(player.volume, .48);
  audio.duck(1000);
  audio.music('rest');
  assert.equal(player.volume, .48, 'a new track starts at full volume');
  await flush();
  const rates = [];
  const pitched = withSoundtrack({ unlock() {}, resume() {}, suspend() {}, async preloadSfx() {},
    playSfx(path, rate) { rates.push([path, rate]); } }, () => player);
  pitched.unlock();
  pitched.music('battle');
  await flush();
  assert.ok(pitched.playSample('sword', 1.2));
  assert.deepEqual(rates, [['music/sword.wav', 1.2]]);
  void calls;
});
