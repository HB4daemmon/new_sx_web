// 微信后台线程入口（构建为 dist-wxgame-v5/workers/preview.js）。
// 小游戏 Worker 只有全局 `worker`（onMessage/postMessage），没有 self.onmessage；
// 这里把它包成网页 Worker 的形状，再原样执行游戏层的 preview.worker.ts。
import './wx-worker-shim.js';
import '../game/preview.worker.js';
