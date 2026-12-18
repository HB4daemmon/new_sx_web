// V5 在 v4b 平台契约（types.ts，逐字同步 v4b，不在那里改）之上的扩展。
// 界面层只通过 PlatformV5 使用音频、震动、存储、安全区、触摸、生命周期、资源读取和后台线程，
// 不直接调用 wx.* 或 DOM 全局对象。
import type { PlatformAdapter } from './types.js';

/** 后台线程：网页是模块 Worker，微信是 wx.createWorker。消息体需可结构化克隆。 */
export interface WorkerLike {
  postMessage(data: unknown): void;
  onMessage(listener: (data: any) => void): void;
  terminate(): void;
}

/** 已打包的后台线程。网页产物 `<name>.js`；微信产物 `workers/<name>.js`（game.json 的 workers 根）。 */
export type WorkerName = 'preview';

export interface PlatformV5 extends PlatformAdapter {
  /** 'web' 为浏览器（含开发页），'wechat' 为微信小游戏。 */
  readonly kind: 'web' | 'wechat';
  /** 图集目录（相对游戏根）：网页 `atlas`（WebP），微信 `atlas`（PNG）。用 render/atlas.ts 的 loadAtlas 读取。 */
  readonly atlasDir: string;
  /**
   * 复用的 v4b 黏土材质/特效/背景图集目录（scripts/atlas-clay-v5.mjs）：帧名 mat-teal、mat-red、mat-honey、mat-jade、
   * mat-ivory、mat-gilt、fx-clay-ring、fx-clay-slash、fx-clay-fire-puff、fx-clay-bell、fx-clay-thunder-cloud、
   * fx-light、bg-cover、bg-map、title-ink、end-victory、end-defeat。网页原尺寸，微信按显示尺寸缩小。
   * 网页另有原图 `assets/v4b/clay/<帧名>.webp` 可直接引用（仅网页）。
   */
  readonly clayAtlasDir: string;
  /**
   * 仅网页：覆盖在主画布上的透明 2D 画布（CSS 尺寸、位置随主画布，pointer-events:none），
   * 供拖动墨线等逐帧 2D 绘制，避免每帧重传 WebGL 纹理。像素尺寸由使用方按 devicePixelRatio 设置。
   * 微信只有一块屏幕画布，为 undefined，需在 Pixi 内绘制。
   */
  readonly ink?: HTMLCanvasElement;
  /** 读取随包发布的 JSON（如 `chapter.json`）。网页走 fetch，微信走文件系统同步读。 */
  readJson<T>(path: string): Promise<T>;
  /** 创建后台线程；平台不支持时返回 null，调用方应在主线程降级计算。 */
  createWorker(name: WorkerName): WorkerLike | null;
  /**
   * 加载随包字体，返回可用于 Canvas/Pixi Text 的 fontFamily；不支持或失败时返回 null（用系统字体兜底）。
   * 网页用 FontFace（woff2），微信用 wx.loadFont（仅 ttf/otf，当前未打包，返回 null）。
   */
  loadFont(family: string, path: string): Promise<string | null>;
}

/** 游戏层调试句柄：e2e 与 wx-shim 通过全局 `__v5` 读取（同 v4b 的 `__v4b`）。 */
export interface V5Debug {
  readonly scene: string;
  readonly paused?: boolean;
  /** 场景切换后的短暂防误触窗口内为 false。 */
  readonly inputReady?: boolean;
  /**
   * 可点区域。坐标系宽高为 layout.width × layout.height，e2e 按「画布 CSS 尺寸 / layout 尺寸」换算触点，
   * 所以用视口坐标（layout 尺寸 = 画布 CSS 尺寸）或逻辑坐标均可。
   */
  readonly layout?: {
    width: number;
    height: number;
    safe: { x: number; y: number; w: number; h: number };
    buttons: readonly { id: string; x: number; y: number; w: number; h: number; disabled?: boolean; pressed?: boolean }[];
  };
  /** 与旧 main.ts 的 main[data-status] 同格式：scene/关序/busy|ready/掷数/坠崖/结果/墨线结局/破甲。 */
  readonly status?: string;
  readonly [key: string]: unknown;
}

export interface GameHandle {
  /** 资源加载与首屏完成。失败时由入口打印。 */
  readonly init: Promise<void>;
  readonly debug: V5Debug;
}

/**
 * 给 U 组的入口约定：src/v5/game/game.ts 导出
 *   export function startGame(platform: PlatformV5): GameHandle
 * web-entry.ts / wx-entry.ts 只负责创建平台并调用它，不碰界面。
 */
export type StartGame = (platform: PlatformV5) => GameHandle;
