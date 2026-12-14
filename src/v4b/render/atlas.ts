import { DOMAdapter, ImageSource, Spritesheet, Texture, type ImageLike, type SpritesheetData } from 'pixi.js';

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

export interface SceneAtlas {
  readonly textures: ReadonlyMap<string, Texture>;
  /** Detach scene sprites first, then release frames and their shared page sources. */
  unload(): void;
}

export async function loadAtlas(directory: string, wanted?: ReadonlySet<string>, optional?: ReadonlySet<string>): Promise<SceneAtlas> {
  const include = (id: string) => !wanted || wanted.has(id) || optional?.has(id);
  const { pages } = await json<{ pages: string[] }>(`${directory}/index.json`);
  const textures = new Map<string, Texture>();
  const sheets: Spritesheet[] = [];
  function unload() {
    for (const sheet of sheets) sheet.destroy(true);
    sheets.length = 0;
    textures.clear();
  }

  try {
    const metadata = await Promise.all(pages.map(page => json<SpritesheetData>(`${directory}/${page}`)));
    for (const data of metadata) {
      if (wanted && !Object.keys(data.frames).some(include)) continue;
      const image = await loadPageImage(`${directory}/${data.meta.image}`);
      // An explicit ImageSource also accepts native wx.Image without DOM instanceof checks.
      const source = new ImageSource({
        resource: image as HTMLImageElement, alphaMode: 'premultiply-alpha-on-upload',
        width: image.width, height: image.height, autoGenerateMipmaps: true, scaleMode: 'linear',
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
    return { textures, unload };
  } catch (error) {
    unload();
    throw error;
  }
}
