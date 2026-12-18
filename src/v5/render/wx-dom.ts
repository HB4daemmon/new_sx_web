import { DOMAdapter, type Adapter } from 'pixi.js';
import type { WxGameApi } from '../platform/wxgame.js';

function createCanvas(api: WxGameApi, width = 1, height = 1) {
  const canvas = api.createCanvas();
  canvas.width = width;
  canvas.height = height;
  const getContext = canvas.getContext.bind(canvas);
  const prepared = new WeakSet<CanvasRenderingContext2D>();
  canvas.getContext = ((kind: string, options?: unknown) => {
    const context = getContext(kind, options);
    if (!context || kind !== '2d') return context;
    const twoD = context as CanvasRenderingContext2D;
    if (!prepared.has(twoD)) {
      prepared.add(twoD);
      const measure = twoD.measureText.bind(twoD);
      if (!Number.isFinite(measure('M').actualBoundingBoxAscent)) {
        // Older WeChat canvas implementations provide only TextMetrics.width.
        twoD.measureText = text => {
          const { width } = measure(text);
          const size = Number(twoD.font?.match(/([\d.]+)px/)?.[1]) || 10;
          return {
            width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width,
            actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.2,
          } as TextMetrics;
        };
      }
    }
    return context;
  }) as typeof canvas.getContext;
  return canvas;
}

export function installWxDOMAdapter(api: WxGameApi, canvas: HTMLCanvasElement) {
  // Pixi registers WebGL context events on the view. Older native canvases lack EventTarget.
  canvas.addEventListener ??= () => {};
  canvas.removeEventListener ??= () => {};

  if (!globalThis.performance?.now) {
    const start = Date.now();
    globalThis.performance = { now: () => Date.now() - start } as Performance;
  }
  if (!globalThis.requestAnimationFrame || !globalThis.cancelAnimationFrame) {
    globalThis.requestAnimationFrame = callback =>
      setTimeout(() => callback(performance.now()), 16) as unknown as number;
    globalThis.cancelAnimationFrame = id => clearTimeout(id);
  }

  // WeChat WebGL contexts can lack a global WebGLRenderingContext constructor.
  // Pixi uses this test to select its WebGL 1 extension paths.
  class WxWebGL1 {
    static [Symbol.hasInstance](value: WebGL2RenderingContext) {
      return typeof value.texStorage2D !== 'function';
    }
  }

  const fs = api.getFileSystemManager();
  const adapter: Adapter = {
    createCanvas: (width, height) => createCanvas(api, width, height),
    createImage: () => api.createImage(),
    getCanvasRenderingContext2D: () => ({ prototype: {} as CanvasRenderingContext2D }),
    getWebGLRenderingContext: () => WxWebGL1 as unknown as typeof WebGLRenderingContext,
    getNavigator: () => ({ userAgent: 'WeChat Mini Game', gpu: null }),
    getBaseUrl: () => '',
    getFontFaceSet: () => null,
    async fetch(url) {
      try {
        const body = fs.readFileSync(String(url), 'utf8');
        return { ok: true, text: async () => body, json: async () => JSON.parse(body) } as Response;
      } catch {
        return { ok: false, status: 404 } as Response;
      }
    },
    parseXML() { throw new Error('XML assets are unavailable in this demo'); },
  };
  DOMAdapter.set(adapter);
}
