import { DOMAdapter, CanvasSource, Texture } from 'pixi.js';

import { loadAtlas, type SceneAtlas } from './atlas.js';

export const canvas2d = (width: number, height: number) => DOMAdapter.get().createCanvas(width, height) as HTMLCanvasElement;
export type Pen = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
export const ink = '#203e42', cream = '#fff0c6';

export function paper(w: number, h: number, draw: (g: Pen) => void, scale = 2) {
  const c = canvas2d(w * scale, h * scale);
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.lineJoin = g.lineCap = 'round';
  draw(g);
  return new Texture({ source: new CanvasSource({ resource: c }) });
}

// 微信原生 2D 画布没有 Path2D、roundRect。桥面只用绝对坐标的 M/L/H/V/Q/Z。
export function trace(g: Pen, d: string) {
  g.beginPath();
  let x = 0, y = 0;
  const parts = d.match(/[MLHVQZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)!;
  let i = 0;
  const n = () => Number(parts[i++]);
  while (i < parts.length) {
    switch (parts[i++]) {
      case 'M': g.moveTo(x = n(), y = n()); break;
      case 'L': g.lineTo(x = n(), y = n()); break;
      case 'H': g.lineTo(x = n(), y); break;
      case 'V': g.lineTo(x, y = n()); break;
      case 'Q': g.quadraticCurveTo(n(), n(), x = n(), y = n()); break;
      case 'Z': g.closePath(); break;
    }
  }
}
export function path(g: Pen, d: string, fill: Paint | null, stroke?: string, width = 1) {
  trace(g, d);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
}
export function oval(g: Pen, x: number, y: number, rx: number, ry: number, color: Paint) {
  g.fillStyle = color; g.beginPath(); g.save(); g.translate(x, y); g.scale(rx, ry);
  g.arc(0, 0, 1, 0, Math.PI * 2); g.restore(); g.fill();
}
export function box(g: Pen, x: number, y: number, w: number, h: number, r: number, color: Paint) {
  g.fillStyle = color;
  if (!r) { g.fillRect(x, y, w, h); return; }
  r = Math.min(w / 2, h / 2, r);
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.fill();
}
export function wash(g: Pen, y: number, bottom: number, ...colors: string[]) {
  const p = g.createLinearGradient(0, y, 0, bottom);
  colors.forEach((v, i) => p.addColorStop(i / (colors.length - 1), v));
  return p;
}
const palette: Record<string, string[]> = {
  crow: ['#8192a5', '#414969', '#202439'], fox: ['#ffc779', '#ec7539', '#953828'],
  bat: ['#c692db', '#754375', '#3b2754'], golem: ['#aac9c2', '#527779', '#283944'],
  boss: ['#888fa3', '#464060', '#282334'], mole: ['#e3b07e', '#996349', '#562f29'],
  banner: ['#f4987f', '#ae4141', '#582536'],
};

// 图集纹理与九宫格材质共用帧名。临时碎屑和阴影只生成一次。
export class Atlas {
  private scene!: SceneAtlas;
  private textures = new Map<string, Texture>();

  async load(dir: string, clayDir: string) {
    const [scene, clay] = await Promise.all([loadAtlas(dir), loadAtlas(clayDir)]);
    this.scene = scene;
    this.textures = new Map([...scene.textures, ...clay.textures]);
  }

  info(name: string) { return this.scene.info(name); }
  has(name: string) { return this.textures.has(name); }
  optional = { get: (id: string) => this.textures.get(id) };

  draw(g: Pen, name: string, x: number, y: number, width: number, height: number, top = 0, bottom = 1) {
    const tex = this.textures.get(name);
    if (!tex) return false;
    const r = tex.frame;
    g.drawImage(tex.source.resource as CanvasImageSource, r.x, r.y + top * r.height, r.width, (bottom - top) * r.height, x, y, width, height);
    return true;
  }

  get(name: string) {
    const found = this.textures.get(name);
    if (found) return found;
    const [type, id] = name.split('/');
    const frame = paper(96, 96, g => {
      if (type === 'shadow') {
        for (let i = 12; i > 0; i--) {
          oval(g, 48, 48, 27 + i * 1.6, 9 + i * .85, i > 6 ? '#4a231009' : '#3b1c101a');
        }
      } else if (type === 'trail') {
        const tail = g.createLinearGradient(0, 0, 96, 0);
        tail.addColorStop(0, '#ff9e2700'); tail.addColorStop(.7, '#ffb639c9'); tail.addColorStop(1, '#fff7d8');
        path(g, 'M0 48L96 28V68Z', tail);
        for (const y of [36, 48, 60]) path(g, `M3 ${y}L96 ${y - 2}V${y + 2}Z`, tail);
        path(g, 'M27 48L94 45V51Z', '#fff2bbd9');
      } else if (type === 'rubble') {
        const cut = ['M8 44L38 7L89 17L85 66L44 87L14 74Z', 'M12 13L73 6L92 55L46 89L12 75Z', 'M5 27L62 4L90 28L76 84L20 80Z'];
        trace(g, cut[Number(id)]); g.clip();
        this.draw(g, 'wall/broken', -12, 0, 117, 96, 0, .35);
      } else if (type === 'earth') {
        for (const [x, y, r] of [[47,47,32], [19,56,12], [74,58,14], [33,63,12]]) {
          oval(g, x, y, r, r * 0.65, '#b4733d');
        }
      } else if (type === 'leaf') path(g, 'M5 50Q36 4 90 33Q67 77 5 50', '#c95124');
      else if (name === 'chip/shield') path(g, 'M8 19L51 4L39 43L68 39L36 91L15 61Z', '#ffffff', '#e4b265', 6);
      else if (type === 'chip') path(g, 'M14 50L40 6L77 20L88 65L48 78Z', palette[id]?.[1] ?? (id === 'fire' ? '#e9691c' : id === 'thorn' ? '#5d8835' : '#947758'));
    });
    this.textures.set(name, frame);
    return frame;
  }
}
