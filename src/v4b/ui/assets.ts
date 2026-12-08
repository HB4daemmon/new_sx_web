// Loads the generated WebP art and pre-bakes flat silhouettes (white hit-flash, ice tint) per sprite.
export const ART_IDS = ['bg-dusk', 'hero', 'hero-cut', 'en-crow', 'en-bat', 'en-fox', 'en-golem', 'en-banner', 'en-boss',
  'ic-sword', 'ic-fire', 'ic-bell', 'ic-greatsword', 'ic-thunder', 'ic-pearl', 'ic-pipe', 'ic-ladle', 'ic-dantian'] as const;
export type ArtKey = typeof ART_IDS[number];

export interface Sprite { img: HTMLImageElement; white: HTMLCanvasElement; ice: HTMLCanvasElement; w: number; h: number }

function tint(img: HTMLImageElement, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}

export async function loadArt(base: string, onProgress: (done: number, total: number) => void): Promise<Record<ArtKey, Sprite>> {
  let done = 0;
  const out = {} as Record<ArtKey, Sprite>;
  await Promise.all(ART_IDS.map(id => new Promise<void>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      out[id] = { img, white: tint(img, '#fffdf4'), ice: tint(img, '#8fe6ff'), w: img.naturalWidth, h: img.naturalHeight };
      done += 1; onProgress(done, ART_IDS.length); resolve();
    };
    img.onerror = () => { done += 1; onProgress(done, ART_IDS.length); resolve(); };
    img.src = `${base}/${id}.webp`;
  })));
  return out;
}
