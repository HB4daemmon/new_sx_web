import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { musicFiles, prepareWxLocal, reportWxSize, wxDist, wxLocal } from './build-wxgame.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(new URL('../tools/wx-ci/package.json', import.meta.url));
const mode = process.argv[2];
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));

async function validateProject() {
  const config = await readJson(path.join(wxDist, 'project.config.json'));
  const game = await readJson(path.join(wxDist, 'game.json'));
  const validAppid = config.appid === 'touristappid' || /^wx[0-9a-f]{16}$/i.test(config.appid);
  if (config.compileType !== 'game' || !validAppid || game.deviceOrientation !== 'portrait') {
    throw new Error('Expected a portrait mini-game project with a valid appid.');
  }
  const { pages } = await readJson(path.join(wxDist, 'atlas/index.json'));
  if (!Array.isArray(pages) || !pages.length || new Set(pages).size !== pages.length) {
    throw new Error('The atlas index must list distinct spritesheets.');
  }
  const required = ['game.js', 'game.json', 'assets/tap.wav', 'atlas/index.json'];
  const frames = new Set();
  for (const name of pages) {
    if (!/^page-\d+\.json$/.test(name)) throw new Error('Invalid spritesheet filename.');
    const sheet = await readJson(path.join(wxDist, 'atlas', name));
    const { image, size: { w, h } } = sheet.meta;
    if (image !== name.replace(/\.json$/, '.png') ||
        ![w, h].every(value => Number.isInteger(value) && value > 0 && value <= 2048)) {
      throw new Error(`Invalid atlas page: ${name}`);
    }
    for (const [id, { frame }] of Object.entries(sheet.frames)) {
      const { x, y, w: width, h: height } = frame;
      if (frames.has(id) || ![x, y, width, height].every(Number.isInteger) || x < 0 || y < 0 ||
          width < 1 || height < 1 || x + width > w || y + height > h) {
        throw new Error(`Invalid or duplicate atlas frame: ${id}`);
      }
      frames.add(id);
    }
    required.push(`atlas/${name}`, `atlas/${image}`);
  }
  if (!frames.has('ui-clay-wheel') || !frames.has('bg-map') || [...frames].some(id => id.startsWith('story-'))) {
    throw new Error('Expected only the V4-B clay atlas without story illustrations.');
  }
  if (!game.subpackages?.some(pkg => pkg.name === 'music' && pkg.root === 'music')) {
    throw new Error('Missing music subpackage');
  }
  required.push(...musicFiles);
  const allowed = new Set([...required, 'project.config.json', '.gitignore']);
  async function inspectDirectory(relative = '') {
    for (const entry of await readdir(path.join(wxDist, relative), { withFileTypes: true })) {
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory() && (name === 'atlas' || name === 'assets' || name === 'music')) await inspectDirectory(name);
      else if (!entry.isFile() || !allowed.has(name)) throw new Error(`Unexpected file in the WeChat build: ${name}`);
    }
  }
  await inspectDirectory();
  const sizes = await Promise.all(required.map(async name => {
    const file = await lstat(path.join(wxDist, name));
    if (!file.isFile() || !file.size) throw new Error(`Invalid WeChat build file: ${name}`);
    return [name, file.size];
  }));
  reportWxSize('WeChat main package (validated)', Object.fromEntries(sizes));
  return { config, required };
}

async function check(ci, config, required) {
  // The pinned SDK otherwise fetches the remote asset list even during local
  // compilation. Use its bundled offline allowlists for the entire check.
  const extensions = require('miniprogram-ci/dist/utils/white_ext_list.js');
  extensions.getWhiteExtList = async () => ({
    GameWhiteList: new Set(extensions.GameWhiteList),
    MiniProgramWhiteList: new Set(extensions.MiniProgramWhiteList),
  });

  // The constructor requires a value even without signing or contacting WeChat.
  class OfflineProject extends ci.Project {
    async attr() { return ci.DefaultProjectAttr; }
  }
  const project = new OfflineProject({
    appid: config.appid, projectPath: wxDist, type: 'miniGame',
    privateKey: 'offline-check', ignores: ['.gitignore'],
  });
  const compiledDir = path.join(root, 'build/wx-ci');
  await mkdir(compiledDir, { recursive: true });
  const temporary = await mkdtemp(path.join(compiledDir, 'check-'));
  try {
    const candidate = path.join(temporary, 'compiled.zip');
    const result = await ci.getCompiledResult({
      project,
      setting: { useProjectConfig: true },
      onProgressUpdate() {},
    }, candidate);

    for (const name of required) {
      if (!result[name]?.length) throw new Error(`WeChat compiler omitted ${name}`);
    }
    const sizes = Object.fromEntries(Object.entries(result).map(([name, bytes]) => [
      name, Buffer.isBuffer(bytes) ? bytes.length : Buffer.byteLength(bytes),
    ]));
    reportWxSize('WeChat main package (CI compiled)', sizes);
    const archiveBytes = (await stat(candidate)).size;
    await rename(candidate, path.join(compiledDir, 'compiled.zip'));
    console.log(`Offline CI pack: build/wx-ci/compiled.zip (${archiveBytes} B)`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

function isGitIgnored(file) {
  return spawnSync('git', ['check-ignore', '-q', '--', file], { cwd: root, stdio: 'ignore' }).status === 0;
}

async function credentials() {
  let { WX_APPID: appid, WX_PRIVATE_KEY_PATH: key } = process.env;
  let base = root;
  if (!appid || !key) {
    const localFile = path.join(wxLocal, 'credentials.json');
    if (!isGitIgnored(localFile)) throw new Error('Local credentials must be Git-ignored.');
    const local = await readJson(localFile).catch(() => {
      throw new Error('Set WX_APPID and WX_PRIVATE_KEY_PATH or configure var/wx-ci/credentials.json.');
    });
    appid ||= local.WX_APPID;
    if (!key) {
      key = local.WX_PRIVATE_KEY_PATH;
      base = wxLocal;
    }
  }
  if (!/^wx[0-9a-f]{16}$/i.test(appid ?? '') || typeof key !== 'string' || !key) {
    throw new Error('A real WX_APPID and WX_PRIVATE_KEY_PATH are required.');
  }
  const keyPath = await realpath(path.resolve(base, key)).catch(() => {
    throw new Error('The configured WeChat private key could not be opened.');
  });
  const relative = path.relative(root, keyPath);
  if (!relative.startsWith('..' + path.sep) && relative !== '..' && !isGitIgnored(keyPath)) {
    throw new Error('Keep the private key outside the repo or in a Git-ignored path.');
  }
  if (keyPath.startsWith(wxDist + path.sep) || !(await stat(keyPath)).isFile()) {
    throw new Error('The WeChat private key must be a file outside the package directory.');
  }
  return { appid, keyPath };
}

async function release(ci, config) {
  await prepareWxLocal();
  const { appid, keyPath } = await credentials();
  if (config.appid !== 'touristappid' && config.appid !== appid) {
    throw new Error('Rebuild with the selected WX_APPID before publishing.');
  }
  const options = {
    version: process.env.WX_VERSION || '0.1.0',
    desc: process.env.WX_DESC || 'V4-B Pixi platform demo',
    setting: { useProjectConfig: true },
    onProgressUpdate() {},
  };
  try {
    const project = new ci.Project({
      appid, projectPath: wxDist, type: 'miniGame', privateKeyPath: keyPath, ignores: ['.gitignore'],
    });
    options.project = project;

    // The public upload and preview wrappers in the pinned SDK send telemetry.
    // The underlying CI functions perform the same release without that wrapper.
    if (mode === '--upload') {
      await require('miniprogram-ci/dist/ci/upload.js').upload(options);
      console.log(`WeChat upload complete (${options.version}).`);
    } else {
      const qr = path.join(wxLocal, 'preview.jpg');
      await require('miniprogram-ci/dist/ci/preview.js').preview({
        ...options, qrcodeFormat: 'image', qrcodeOutputDest: qr,
      });
      console.log('WeChat preview QR saved to var/wx-ci/preview.jpg.');
    }
  } catch (error) {
    // SDK errors can include signing details such as the private key path.
    const code = Number.isInteger(error?.code) ? ` (SDK code ${error.code})` : '';
    throw new Error(`WeChat ${mode.slice(2)} failed${code}. Check the appid, CI key and IP allowlist.`);
  }
}

try {
  if (process.argv.length !== 3 || !['--check', '--upload', '--preview'].includes(mode)) {
    throw new Error('Usage: node scripts/wx-upload.mjs --check | --upload | --preview');
  }
  try {
    require.resolve('miniprogram-ci');
  } catch {
    throw new Error('Install the WeChat CI tools with npm ci --prefix tools/wx-ci.');
  }
  const ci = require('miniprogram-ci');
  const { config, required } = await validateProject();
  if (mode === '--check') await check(ci, config, required);
  else await release(ci, config);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

// The SDK keeps a compiler child alive after the result. Terminate the CLI
// once its output is flushed so the child receives the IPC disconnect.
await Promise.all([process.stdout, process.stderr].map(stream => new Promise(resolve => stream.write('', resolve))));
process.exit(process.exitCode ?? 0);
