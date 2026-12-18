import { Rectangle, Texture } from 'pixi.js';

export type Pen = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
export const ink = '#203e42', cream = '#fff0c6';

export function paper(w: number, h: number, draw: (g: Pen) => void, scale = 2) {
  const c = document.createElement('canvas');
  c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale); g.lineJoin = g.lineCap = 'round';
  draw(g);
  return Texture.from(c);
}

export function path(g: Pen, d: string, fill: Paint | null, stroke?: string, width = 1) {
  const p = new Path2D(d);
  if (fill) { g.fillStyle = fill; g.fill(p); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(p); }
}
export function oval(g: Pen, x: number, y: number, rx: number, ry: number, color: Paint) {
  g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
}
export function box(g: Pen, x: number, y: number, w: number, h: number, r: number, color: Paint) {
  g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
}
export function wash(g: Pen, y: number, bottom: number, ...colors: string[]) {
  const p = g.createLinearGradient(0, y, 0, bottom);
  colors.forEach((v, i) => p.addColorStop(i / (colors.length - 1), v));
  return p;
}
function clay(g: Pen, x: number, y: number, w: number, h: number, colors: string[]) {
  const p = g.createRadialGradient(x - w * 0.36, y - h * 0.58, 0, x, y, Math.max(w, h) * 1.05);
  colors.forEach((v, i) => p.addColorStop(i / (colors.length - 1), v));
  oval(g, x, y, w, h, p);
}
function mirror(g: Pen, paint: () => void) {
  for (const i of [1, -1]) { g.save(); g.scale(i, 1); paint(); g.restore(); }
}

const palette: Record<string, string[]> = {
  crow: ['#8192a5', '#414969', '#202439'], fox: ['#ffc779', '#ec7539', '#953828'],
  bat: ['#c692db', '#754375', '#3b2754'], golem: ['#aac9c2', '#527779', '#283944'],
  boss: ['#888fa3', '#464060', '#282334'], mole: ['#e3b07e', '#996349', '#562f29'],
  banner: ['#f4987f', '#ae4141', '#582536'],
};

function pawn(g: Pen, id: string) {
  // 底座中心是碰撞中心，棋身向上延伸。
  g.translate(48, 64);
  const c = palette[id] ?? palette.golem;
  oval(g, 0, 4, 28, 17, '#86541c');
  oval(g, 0, 2, 28, 17, wash(g, 0, 19, '#fff6d0', '#daa039', '#a55a17'));
  oval(g, 0, -1, 28, 17, '#e4b263');
  oval(g, 0, -3, 28, 17, wash(g, -19, 12, '#fffaff', '#d4e0c9', '#fff7e6'));
  oval(g, 0, -4, 24, 14, '#cc9837');
  oval(g, 0, -3, 23, 13, '#fffbe0');
  oval(g, 1, 1, 19, 7, '#1e1b286b');
  if (id === 'banner') {
    box(g, 16, -58, 3, 59, 1, '#8a492b');
    path(g, 'M18 -55 L40 -49 L32 -42 L40 -33 L18 -36Z', '#d64524', '#ffcb65', 2);
  }
  if (id === 'bat') mirror(g, () => path(g, 'M9 -22Q30 -46 40 -32Q29 -28 34 -15Q24 -20 19 -5Z', c[1], c[2], 2));
  clay(g, 0, -14, 17, 19, c);
  clay(g, 0, -9, 11, 10, [cream, '#d6ab71', '#96532e']);
  mirror(g, () => clay(g, 15, -12, 6.5, 11, c));
  path(g, 'M-15 -14Q2 -7 15 -14L15 -21L-15 -20Z', '#cf4326');
  if (id === 'fox' || id === 'bat') {
    mirror(g, () => {
      path(g, 'M4 -38Q13 -56 22 -56Q25 -39 18 -27Z', c[1], c[2], 2);
      path(g, 'M11 -38L20 -50L18 -35Z', '#ffdbc3');
    });
  }
  if (id === 'crow') path(g, 'M-13 -38Q-23 -50 -22 -54Q-12 -54 -5 -48L-7 -57Q9 -55 11 -38Z', c[1], c[2], 1.8);
  const stone = id === 'golem' || id === 'boss';
  if (stone) {
    box(g, -22, -45, 44, 33, 10, c[2]);
    box(g, -22, -48, 42, 31, 10, wash(g, -48, -16, ...c));
    path(g, 'M-7 -47L-1 -40L-4 -36L4 -32', null, c[2], 2);
    if (id === 'boss') path(g, 'M-18 -39L-24 -57L-9 -50L0 -62L11 -50L24 -57L18 -39Z', '#f8be51', '#844520', 2);
  } else {
    clay(g, 0, -30, 21, 18, c);
    if (id === 'fox') path(g, 'M-21 -32Q-10 -30 0 -22Q10 -30 21 -32Q19 -12 0 -12Q-19 -12 -21 -32Z', cream);
  }
  mirror(g, () => {
    oval(g, 9, -28, 7, 7, stone ? '#ffd269' : '#fff5d3');
    oval(g, 7.4, -27.5, 3.6, 5, '#a32314');
    oval(g, 6.2, -29.4, 1.4, 1.6, '#fff');
    path(g, 'M2 -32L16 -38L16 -35L3 -29Z', c[2]);
  });
  path(g, 'M0 -44L3 -40L0 -36L-3 -40Z', '#be2819');
  if (id === 'crow') {
    path(g, 'M-9 -21Q0 -30 9 -21L0 -13Z', '#ffbf44', '#803d25', 1.4);
    path(g, 'M-8 -20L7 -21L0 -14Z', '#e58433');
  } else if (!stone) oval(g, 0, -20, 4, 3, '#342536');
}

function relic(g: Pen, id: string) {
  g.translate(48, 48);
  const gold = wash(g, -30, 27, '#ffe088', '#dc8630', '#854124');
  const metal = wash(g, -38, 14, '#f4ffed', '#8fd3c4', '#317480');
  const edge = '#653321';
  switch (id) {
    case 'gourd':
      path(g, 'M0 -19Q-20 -38 -37 -19Q-26 -19 -27 -13Q-14 -10 0 -19Z', '#417451');
      path(g, 'M-2 -23Q17 -45 34 -37Q25 -18 0 -21', '#679d4a', '#386544', 2);
      box(g, -6, -40, 12, 21, 4, '#854021');
      box(g, -8, -39, 16, 6, 2, '#edb856');
      clay(g, 0, 13, 26, 25, ['#ffda63', '#f68b22', '#cb461c', '#862711']);
      clay(g, 0, -16, 17, 16, ['#ffeb93', '#f89b2a', '#c43c1b']);
      path(g, 'M-15 -10Q1 -5 16 -10L18 -3Q0 3 -17 -3Z', '#ae2617', '#742318', 1.5);
      path(g, 'M13 -7Q27 -14 42 0Q33 -2 30 3Q24 -5 16 -2Q37 4 34 21L27 15Q29 6 13 -4Z', '#e0381f', '#a02a16', 1.6);
      oval(g, 12, -6, 5, 5, '#ffcb48');
      path(g, 'M-9 13Q-7 5 4 8Q13 10 7 18Q3 22 -1 18Q-6 12 2 13M-12 19Q-2 32 12 18', null, '#fff0a1', 3.3);
      break;
    case 'sword':
      path(g, 'M0 -46L8 -30L6 16L-6 16L-8 -30Z', metal, '#285158', 2);
      path(g, 'M0 -42L0 15L6 13L7 -30Z', '#55989f');
      box(g, -4, 12, 8, 27, 2, '#8b3221');
      path(g, 'M-19 9L0 15L19 9L15 20L-15 20Z', gold, edge, 2);
      oval(g, 0, 38, 6, 5, gold); break;
    case 'axe':
      box(g, -5, -39, 10, 80, 4, '#874524');
      path(g, 'M-27 -40Q0 -19 19 -30L32 -16L21 -6Q-7 -11 -37 6Q-41 -17 -27 -40', metal, '#254955', 3);
      path(g, 'M-28 -38Q-33 -20 -29 1L-37 6Q-41 -17 -28 -38', cream);
      box(g, -7, -30, 14, 23, 4, gold); break;
    case 'seal':
    case 'rock':
      box(g, -32, -19, 64, 52, 8, id === 'seal' ? '#963c26' : '#495255');
      box(g, -32, -27, 64, 47, 8, id === 'seal' ? gold : metal);
      if (id === 'seal') {
        box(g, -26, -21, 52, 35, 6, '#a6321f');
        path(g, 'M-15 -8V6H15V-8M0 6V-15', null, cream, 5);
        oval(g, 0, -28, 12, 8, gold);
      } else path(g, 'M-18 -26L1 -9L-6 -4L9 11', null, '#496b70', 4);
      break;
    case 'cone':
      path(g, 'M0 -43L20 13L0 26L-20 13Z', metal, '#254955', 2);
      for (let i = 0; i < 3; i++) path(g, `M${-7 - i * 5} ${-17 + i * 14}l${14 + i * 10} -9`, null, '#407d85', 4);
      box(g, -17, 17, 34, 14, 4, gold); break;
    case 'bell':
      oval(g, 0, -27, 11, 13, '#824725'); oval(g, 0, -27, 5, 7, cream);
      path(g, 'M-33 22C-20 0 -33 -26 0 -26C33 -26 20 0 33 22Z', gold, edge, 3);
      for (const y of [-9, 9]) box(g, -26, y, 52, 4, 2, '#ffdb72');
      oval(g, 0, 23, 34, 10, '#efb04a'); oval(g, 0, 24, 31, 7, edge); oval(g, 0, 28, 7, 7, gold); break;
    case 'flag':
      box(g, -22, -37, 6, 78, 2, '#833f26');
      path(g, 'M-16 -33Q8 -18 35 -28L26 -7L35 14Q5 23 -16 9Z', '#643e80', '#efbd50', 3);
      path(g, 'M10 -20L-4 -3H6L1 11L20 -8H9Z', '#ffe970'); break;
    case 'thorn':
      path(g, 'M4 36C-34 22 -37 -3 -14 -15S31 6 11 17S-17 1 -2 -3M19 9Q31 -16 1 -36', null, '#286543', 9);
      for (const [x, y] of [[-27, 3], [20, -9], [5, -26], [-10, 28]]) {
        g.save(); g.translate(x, y); g.scale(Math.sign(x), 1);
        path(g, 'M0 0Q12 -23 16 -17Q18 -3 0 0', '#90b344', '#286543', 2); g.restore();
      }
      break;
  }
}

function hero(g: Pen) {
  g.translate(48, 51);
  path(g, 'M-4 -8Q-18 -8 -43 25L-30 21L-37 31Q-16 20 3 5Z', '#be3d23');
  clay(g, 0, 15, 21, 20, ['#fff7dc', '#99c8af', '#386c61']);
  clay(g, 0, -10, 24, 22, ['#866148', '#4b3532', '#241c25']);
  clay(g, 0, -31, 11, 10, ['#795340', '#563533', '#241c25']);
  path(g, 'M-20 -21Q0 -29 20 -21M-17 6Q0 14 17 6', null, '#ca3520', 6);
  path(g, 'M-19 17Q0 28 19 17', null, '#d38d32', 4);
}

type Rect = { x: number; y: number; w: number; h: number };
type Frame = {
  image: string; rect?: Rect; anchor?: { x: number; y: number }; base?: number; facing?: string;
};

// Pixi 精灵、桥面与菜单共用帧名和图片。整张图集只需解码、上传一次。
export class Atlas {
  private frames = new Map<string, Frame>();
  private textures = new Map<string, Texture>();
  private icons = new Map<string, string>();

  async load() {
    const manifest: Record<string, Frame> = await (await fetch('./art.json')).json();
    const files = new Set(Object.values(manifest).map(f => f.image));
    await Promise.all(Array.from(files, async file => {
      const img = new Image();
      img.src = './art/' + file;
      try { await img.decode(); } catch { return; }
      const source = Texture.from(img).source;
      source.autoGenerateMipmaps = true;
      for (const [name, entry] of Object.entries(manifest)) {
        if (entry.image !== file) continue;
        const { x, y, w, h } = entry.rect ?? { x: 0, y: 0, w: img.width, h: img.height };
        if (!(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= img.width && y + h <= img.height)) continue;
        this.frames.set(name, entry);
        this.textures.set(name, new Texture({ source, frame: new Rectangle(x, y, w, h) }));
      }
    }));
  }

  info(name: string) { return this.frames.get(name); }
  has(name: string) { return this.frames.has(name); }

  draw(g: Pen, name: string, x: number, y: number, width: number, height: number) {
    const tex = this.textures.get(name);
    if (!tex) return false;
    const r = tex.frame;
    g.drawImage(tex.source.resource as CanvasImageSource, r.x, r.y, r.width, r.height, x, y, width, height);
    return true;
  }

  icon(name: string) {
    let url = this.icons.get(name);
    if (!url) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const img = this.get(name);
      const scale = 128 / Math.max(img.width, img.height);
      const w = img.width * scale, h = img.height * scale;
      this.draw(canvas.getContext('2d')!, name, (128 - w) / 2, (128 - h) / 2, w, h);
      this.icons.set(name, url = canvas.toDataURL());
    }
    return url;
  }

  get(name: string) {
    const found = this.textures.get(name);
    if (found) return found;
    const [type, id] = name.split('/');
    const frame = paper(96, 96, g => {
      if (type === 'mon') pawn(g, id);
      else if (type === 'item' || type === 'prop') relic(g, id);
      else if (type === 'hero') hero(g);
      else if (type === 'shadow') {
        oval(g, 48, 48, 39, 15, '#3a211421');
        oval(g, 48, 48, 34, 13, '#3a211438');
        oval(g, 47, 47, 27, 11, '#32191165');
      }
      else if (type === 'earth') {
        for (const [x, y, r] of [[47,47,32], [19,56,12], [74,58,14], [33,63,12]]) {
          clay(g, x, y, r, r * 0.65, ['#edc580', '#b4733d', '#67352c']);
        }
      } else if (type === 'leaf') path(g, 'M5 50Q36 4 90 33Q67 77 5 50', '#c95124');
      else if (name === 'chip/shield') path(g, 'M8 19L51 4L39 43L68 39L36 91L15 61Z', '#ffffff', '#e4b265', 6);
      else if (type === 'chip') path(g, 'M14 50L40 6L77 20L88 65L48 78Z', palette[id]?.[1] ?? (id === 'fire' ? '#e9691c' : id === 'thorn' ? '#5d8835' : '#947758'));
    }, type === 'mon' || type === 'item' ? 3 : 2);
    this.textures.set(name, frame);
    return frame;
  }
}
