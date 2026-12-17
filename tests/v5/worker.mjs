import { parentPort } from 'node:worker_threads';
import * as lib from './lib.mjs';
parentPort.on('message', ({ i, task, done }) => {
  if (done) { parentPort.close(); return; }
  try { const { fn, ...opts } = task; parentPort.postMessage({ i, res: lib[fn || 'playRun'](opts) }); }
  catch (e) { parentPort.postMessage({ i, err: String(e && e.stack || e) }); }
});
