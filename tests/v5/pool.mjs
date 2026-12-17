// 简单 worker 池：把 playRun/firstShot 任务分发到多核。
import { Worker } from 'node:worker_threads';
import os from 'node:os';
const WORKER = new URL('./worker.mjs', import.meta.url);

export async function runAll(tasks, threads = Math.max(1, Math.min(os.cpus().length - 1, 15))) {
  const out = new Array(tasks.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(threads, tasks.length) }, () => new Promise((resolve, reject) => {
    const w = new Worker(WORKER);
    const feed = () => { if (next >= tasks.length) { w.postMessage({ done: true }); return; } const i = next++; w.postMessage({ i, task: tasks[i] }); };
    w.on('message', ({ i, res, err }) => { if (err) { w.postMessage({ done: true }); reject(new Error(err)); return; } out[i] = res; feed(); });
    w.on('error', reject);
    w.on('exit', () => resolve());
    feed();
  })));
  return out;
}
