// 先于游戏 worker 代码执行：提供 self.onmessage / self.postMessage。
interface WxWorkerScope {
  onMessage(listener: (data: unknown) => void): void;
  postMessage(data: unknown): void;
}
declare const worker: WxWorkerScope;

const scope = globalThis as unknown as { self?: unknown };
let handler: ((event: { data: unknown }) => void) | null = null;
worker.onMessage(data => handler?.({ data }));
scope.self = {
  get onmessage() { return handler; },
  set onmessage(listener: ((event: { data: unknown }) => void) | null) { handler = listener; },
  postMessage: (data: unknown) => worker.postMessage(data),
};

export {};
