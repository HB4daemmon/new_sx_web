// V5 图集加载：读取 scripts/atlas-v5.mjs 产出的 index.json + Pixi spritesheet 页。
// 网页包为 WebP（assets/v5/atlas/web），微信包为索引色 PNG（assets/v5/atlas/wx）；两者帧名与锚点一致，
// 只有像素尺寸不同（微信约 3/4），所以显示尺寸一律按逻辑大小缩放，不依赖纹理像素。
// 读取都经 Pixi DOMAdapter：网页走 fetch/Image，微信走 wx-dom.ts 的文件系统与 wx.createImage。
import { DOMAdapter, ImageSource, Spritesheet, Texture, type ImageLike, type SpritesheetData } from 'pixi.js';

/** index.json 中每帧的附加信息。 */
export interface FrameInfo {
  page: number;
  /** 打包后的像素尺寸。 */
  w: number;
  h: number;
  anchor: { x: number; y: number };
  /** 底座宽度占帧宽的比例（棋子、主角）。 */
  base?: number;
  /** 原画朝向（法宝），'right' 表示需要旋转对齐飞行方向。 */
  facing?: string;
}

export interface AtlasIndex {
  format: 'webp' | 'png';
  pages: string[];
  frames: Record<string, FrameInfo>;
}

export interface SceneAtlas {
  readonly format: AtlasIndex['format'];
  readonly textures: ReadonlyMap<string, Texture>;
  info(id: string): FrameInfo | undefined;
  /** 先移除场景中的精灵，再释放帧与共享页的 GPU 纹理。可重复调用。 */
  unload(): void;
}

async function json<T>(path: string): Promise<T> {
  const response = await DOMAdapter.get().fetch(path);
  if (!response.ok) throw new Error(`Atlas could not load: ${path}`);
  return response.json();
}

function loadPageImage(path: string) {
  return new Promise<ImageLike>((resolve, reject) => {
    const image = DOMAdapter.get().createImage();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Atlas image could not load: ${path}`));
    image.src = path;
  });
}

/**
 * 加载图集。`wanted` 给出时只上传包含所需帧的页，缺帧即报错；`optional` 中的帧有则带上。
 * 背景页（bg/*）不生成 mipmap，以免非 2 的幂尺寸在 WebGL 1 上出错。
 */
export async function loadAtlas(directory: string, wanted?: ReadonlySet<string>, optional?: ReadonlySet<string>): Promise<SceneAtlas> {
  const include = (id: string) => !wanted || wanted.has(id) || !!optional?.has(id);
  const index = await json<AtlasIndex>(`${directory}/index.json`);
  const textures = new Map<string, Texture>();
  const sheets: Spritesheet[] = [];
  function unload() {
    for (const sheet of sheets) sheet.destroy(true);
    sheets.length = 0;
    textures.clear();
  }

  try {
    const metadata = await Promise.all(index.pages.map(page => json<SpritesheetData>(`${directory}/${page}`)));
    for (const data of metadata) {
      const ids = Object.keys(data.frames);
      if (wanted && !ids.some(include)) continue;
      const image = await loadPageImage(`${directory}/${data.meta.image}`);
      const { w, h } = data.meta.size ?? { w: image.width, h: image.height };
      const powerOfTwo = (n: number) => n > 0 && (n & (n - 1)) === 0;
      // 显式 ImageSource 也接受微信原生 Image，不依赖 DOM instanceof 判断。
      const source = new ImageSource({
        resource: image as HTMLImageElement, alphaMode: 'premultiply-alpha-on-upload',
        width: image.width, height: image.height, scaleMode: 'linear',
        autoGenerateMipmaps: powerOfTwo(w) && powerOfTwo(h),
      });
      const sheet = new Spritesheet({ texture: new Texture({ source }), data });
      sheets.push(sheet);
      for (const [id, texture] of Object.entries(await sheet.parse())) {
        if (include(id)) textures.set(id, texture);
      }
    }
    if (wanted) for (const id of wanted) {
      if (!textures.has(id)) throw new Error(`Missing atlas frame: ${directory}/${id}`);
    }
    return { format: index.format, textures, info: id => index.frames[id], unload };
  } catch (error) {
    unload();
    throw error;
  }
}
