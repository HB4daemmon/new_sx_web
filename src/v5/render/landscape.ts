import { mulberry, type GameState } from '../core/index.js';
import { depth, project } from '../game/battle.js';
import { type Atlas, box, ink, oval, paper, path, wash, type Pen } from './art.js';

function pine(g: Pen, x: number, y: number, scale: number) {
  g.save(); g.translate(x, y); g.scale(scale, Math.abs(scale));
  path(g, 'M-6 0Q21 -23 9 -51Q30 -76 28 -101Q31 -81 18 -51L40 -64L42 -61L20 -45Q29 -21 5 0Z', '#553e31');
  path(g, 'M13 -38L-8 -62L-28 -63M20 -52L49 -85M22 -69L3 -84', null, '#553e31', 4);
  for (const [u, v, r] of [[43, -67, 21], [-18, -65, 25], [7, -86, 22], [53, -86, 19], [30, -102, 31]]) {
    oval(g, u, v, r, 9, '#154044'); oval(g, u - 2, v - 4, r * 0.95, 8, '#286052');
    oval(g, u - 6, v - 8, r * 0.6, 6, '#50815c'); oval(g, u + 6, v - 7, r * 0.5, 4, '#719052');
  }
  g.restore();
}

function tower(g: Pen, x: number, y: number, z: number) {
  g.save(); g.translate(x, y); g.scale(z, z);
  for (let k = 0; k < 3; k++) {
    box(g, -19, -24, 38, 24, 1, '#953b26');
    for (let i = -1; i <= 1; i++) box(g, i * 11 - 3, -17, 6, 14, 1, '#f5b85f');
    path(g, 'M-37 -28Q-27 -21 0 -42Q27 -21 37 -28Q33 -13 0 -18Q-33 -13 -37 -28', ink, '#d79749', 2);
    g.translate(0, -26); g.scale(0.82, 0.91);
  }
  box(g, -2, -43, 4, 32, 1, '#743322'); oval(g, 0, -42, 4, 5, '#de7f2c'); g.restore();
}

function hills(g: Pen, field: boolean) {
  const dice = mulberry(820);
  box(g, 0, 0, 393, 659, 0, wash(g, 0, 600, '#9bd1c8', '#ffebbb', '#65a8a2', '#194952'));
  oval(g, field ? 191 : 294, field ? 95 : 133, 62, 62, '#f7aa68');
  for (let k = 0; k < 3; k++) {
    const y = (field ? 70 : 209) + 76 * k;
    for (let x = -40; x < 475; x += 54 + dice() * 70) {
      const h = y + dice() * 115, w = 44 + dice() * 44;
      g.save(); g.translate(x, h); g.scale(w / 70, Math.max(1, (660 - h) / 220));
      path(g, 'M-94 220Q-50 168 -39 70L-24 53Q-7 -25 8 5L23 22L39 100Q67 185 110 220Z',
        wash(g, 0, 220, ['#82b4a5', '#478c84', '#246167'][k], '#c2dfc9'));
      path(g, 'M8 5L23 22L39 100Q67 185 110 220L29 182L14 79L22 94Z', '#22575d40');
      for (let i = 0; i < 11; i++) {
        const u = dice() * 42 - 20, v = 25 + Math.abs(u) * 2 + dice() * 56;
        box(g, u, v, 0.7 + dice() * 2, dice() * 70, 1, '#15474b1f');
      }
      g.restore();
    }
    for (let i = 0; i < 10; i++) oval(g, dice() * 393, y + 120 + dice() * 85, 24 + dice() * 100, 2 + dice() * 8, '#fff8d662');
  }
  for (const [x, y] of [[51, 104], [78, 86], [322, 212], [349, 232]]) {
    g.save(); g.translate(x, y);
    path(g, 'M-12 -4Q-3 -4 0 0Q5 -6 13 -6Q4 -3 0 3Z', '#345357'); g.restore();
  }
  if (!field) {
    path(g, 'M15 399L28 336L38 311L82 311L115 420Z', wash(g, 311, 420, '#376b61', '#72a79500'));
    tower(g, 62, 314, 0.85); pine(g, -6, 365, 0.83); pine(g, 399, 405, -1.27);
    pine(g, -24, 618, 1.65); pine(g, 398, 671, -1.4);
  } else {
    pine(g, -14, 248, 0.91); pine(g, 408, 178, -0.95); pine(g, 413, 501, -1.05); pine(g, -26, 529, 1.09);
  }
  for (let i = 0; i < 5200; i++) box(g, dice() * 393, dice() * 659, 1, 1, 0, '#41443311');
}

// 每排三站，沿山路折返。第十二站是章末试炼。
export const nodes = Array.from({ length: 12 }, (_, i) => {
  const row = Math.floor(i / 3), col = row % 2 ? 2 - i % 3 : i % 3;
  return [76 + col * 120, 506 - row * 113 - (col === 1 ? 13 : 0)];
});
export function vista(map: boolean, atlas: Atlas) {
  return paper(393, 659, g => {
    const sky = atlas.draw(g, 'bg/sky', 0, 0, 393, 659);
    if (!sky) hills(g, false);
    if (map) {
      const road = 'M-8 557Q27 498 76 506Q196 479 316 506C394 511 394 388 316 393Q196 367 76 393C-5 397 -5 275 76 280Q196 254 316 280C394 285 394 162 316 167Q196 141 76 167';
      path(g, road, null, '#19424b66', 24);
      path(g, road, null, '#ae8049', 18);
      path(g, road, null, '#ffe2a4', 14);
      g.setLineDash([2, 8]); path(g, road, null, '#bd7c3e', 3); g.setLineDash([]);
      for (const [x, y] of nodes) {
        oval(g, x, y + 9, 41, 19, '#415a4b'); oval(g, x, y + 4, 42, 19, '#809451');
        oval(g, x, y + 1, 38, 17, '#d5c67d');
      }
      if (!sky) {
        pine(g, -9, 244, 0.65); pine(g, 404, 362, -0.72);
        pine(g, -5, 467, 0.58); tower(g, 338, 96, 0.68);
      }
    } else {
      const surface = 'M120 329L274 329L443 684H-50Z';
      path(g, surface, wash(g, 329, 660, '#e8d7ad', '#b28860', '#445053'));
      if (atlas.has('tile/floor')) {
        g.save(); g.clip(new Path2D(surface));
        for (let i = 0; i < 4; i++) {
          const y = 329 + 48 * i + 6 * i * i, width = 66 + i * 21;
          for (let c = -3; c < 3; c++) atlas.draw(g, 'tile/floor', 196 + c * width, y, width + 1, 55 + 12 * i);
        }
        g.restore();
      }
      for (let i = 0; i < 9; i++) {
        const y = 329 + i * i * 5, dx = 77 + (y - 329) * 0.48;
        box(g, 196 - dx, y, dx * 2, 3, 1, '#5c544335');
        for (const x of [196 - dx, 196 + dx]) {
          if (!atlas.draw(g, 'wall/intact', x - 13, y - 18, 26, 35 + 4 * i)) {
            box(g, x - 11, y - 12, 22, 30, 4, '#735d48'); box(g, x - 12, y - 16, 24, 11, 3, '#e5c486');
          }
        }
      }
      box(g, 0, 480, 393, 179, 0, wash(g, 480, 659, '#12393c00', '#183d40ad', '#173638'));
    }
  });
}

export const tileNames = ['floor', 'ice', 'hole', 'fire', 'thorn'];
export function tile(g: Pen, t: number) {
  g.translate(18, 18);
  if (t === 1) {
    box(g, -16, -14, 32, 28, 4, '#99e0e6'); path(g, 'M-12 3L-2 -10M-12 11L4 -9', null, '#fffdeb', 2);
  } else if (t === 2) {
    path(g, 'M-16 -9L-6 -15L13 -13L17 -4L12 10L0 14L-15 11Z', '#533831');
    oval(g, 0, 2, 14, 10, '#1e2d32'); path(g, 'M-13 11L-20 15M12 -8L20 -16', null, '#533831', 2);
  } else if (t === 3) {
    oval(g, 0, 5, 18, 11, '#c6431d99');
    path(g, 'M-12 -10Q-7 -9 -7 -3Q0 -11 -2 -19Q10 -12 8 -2L14 -9Q17 12 1 12Q-17 12 -12 -10', '#de431d');
    path(g, 'M-6 -2L-2 2L2 -9Q14 7 1 10Q-9 10 -6 -2', '#ffcc54');
  } else if (t === 4) {
    path(g, 'M-17 6Q-11 -12 1 0T18 -5M-16 -6Q-7 12 17 1', null, '#3e6744', 5);
    path(g, 'M-14 -2L-14 -13L-6 -4M4 4L8 -9L12 4M-2 6L2 15L5 7', '#7f302a');
  }
}

export function intactHp(s: GameState) {
  const walls = 'walls' in s.level ? s.level.walls : undefined;
  return walls && typeof walls === 'object' && 'hp' in walls && typeof walls.hp === 'number' ? walls.hp : s.tune.wallHp;
}

// 原图是四块粉色砖。只取石纹，以亮度保留凹凸，接缝由投影后的格边统一绘制。
function stone(atlas: Atlas) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  if (!atlas.draw(g, 'tile/floor', 0, 0, 128, 128)) return;
  const image = g.getImageData(0, 0, 128, 128), pixels = image.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = pixels[i + 1] * 0.85 + 36;
    pixels[i] = grey + 16; pixels[i + 1] = grey; pixels[i + 2] = grey - 16;
  }
  g.putImageData(image, 0, 0);
  return canvas;
}

function rail(g: Pen, atlas: Atlas, x: number, y: number, end: number, dir: number, name: string) {
  const a = project(x, y), b = project(x, end), h = b.y - a.y;
  const z = depth((y + end) / 2);
  g.save();
  // 以右栏为局部坐标，内侧立面贴着格边，栏顶沿消失点方向倾斜。
  g.transform(dir * z, 0, (b.x - a.x) / h, 1, a.x, a.y);
  if (name === 'broken') {
    path(g, 'M-2 0L4 3L1 8L6 12L2 ' + h + 'H-2Z', '#685448');
    atlas.draw(g, 'wall/broken', -5, 0, 12, h);
    g.translate(20, h / 2);
    path(g, 'M-6 -4L0 0L-6 4M1 -4L7 0L1 4', null, '#593620a3', 4);
    path(g, 'M-6 -4L0 0L-6 4M1 -4L7 0L1 4', null, '#fff5cb', 2);
  } else {
    // 侧壁、金色压线、投影和柱头分别分层，缺口处不画栏板。
    box(g, 0, -3, 18, h + 7, 1, wash(g, 0, h, '#897260', '#ba9d80', '#645349'));
    box(g, -5, -1, 8, h + 3, 2, '#58412749');
    box(g, 0, -11 * z, 15, h + 9 * z, 2, '#a58769');
    box(g, 1, -12 * z, 10, h + 4, 2, '#f1dab2');
    g.save(); g.scale(-1, 1);
    const painted = atlas.draw(g, 'wall/' + name, -23, -18 * z, 26, h + 21 * z);
    g.restore();
    if (!painted) box(g, -1, -15 * z, 19, 13, 3, '#f3dec3');
    if (name === 'cracked') {
      const crack = 'M0 -3L10 3L6 9L17 15M10 3L18 0';
      path(g, crack, null, '#552e20', 3.2);
      path(g, crack, null, '#ffb33f', 1.25);
    }
  }
  g.restore();
}

export function bridge(s: GameState, atlas: Atlas) {
  const { grid, walls } = s;
  const { x0, x1, y0, y1 } = s.bridge;
  const w = grid.cw, h = grid.ch;
  const pt = (x: number, y: number) => { const p = project(x, y); return p.x + ' ' + p.y; };
  return paper(393, 659, g => {
    if (atlas.has('bg/sky')) {
      const sky = atlas.get('bg/sky'), scale = Math.max(393 / sky.width, 659 / sky.height);
      const sw = sky.width * scale, sh = sky.height * scale;
      atlas.draw(g, 'bg/sky', (393 - sw) / 2, (659 - sh) / 2, sw, sh);
    } else hills(g, true);
    const dice = mulberry(45), floor = stone(atlas);
    const far = project(x0, y0).y, line = project(x0, y1).y;
    const surface = `M${pt(x0, y0)}L${pt(x1, y0)}L${pt(x1, y1 + 65)}L${pt(x0, y1 + 65)}Z`;
    // 远端石阶和近端门台延续桥面。
    for (let i = 5; i > 0; i--) {
      const dx = 104 - i * 1.4;
      box(g, 196.5 - dx, far - i * 7, dx * 2, 9, 1, wash(g, far - i * 7, far - i * 7 + 7, '#f1ddc6', '#ad9580', '#876f5e'));
    }
    path(g, surface, '#bda894');
    for (let r = 0; r < grid.rows + 2; r++) for (let c = 0; c < grid.cols; c++) {
      const x = x0 + c * w, y = y0 + r * h;
      const a = project(x, y), b = project(x + w, y + h), bottom = project(x, y + h);
      const cell = `M${pt(x, y)}L${pt(x + w, y)}L${pt(x + w, y + h)}L${pt(x, y + h)}Z`;
      g.save();
      g.clip(new Path2D(cell));
      if (floor) g.drawImage(floor, dice() < 0.5 ? 3 : 67, dice() < 0.5 ? 3 : 67, 58, 58,
        Math.min(a.x, bottom.x) - 1, a.y - 1, b.x - bottom.x + Math.abs(a.x - bottom.x) + 2, b.y - a.y + 2);
      path(g, cell, ['#fff1cf12', '#fff3d519', '#71431906', '#68411b09'][Math.floor(dice() * 4)]);
      path(g, `M${pt(x, y + 1)}L${pt(x + w, y + 1)}`, null, '#fff5de86', 1);
      g.restore();
      path(g, cell, null, '#7456392c', 0.55);
    }
    path(g, surface, wash(g, far, line, '#ffedd733', '#ffe3c000', '#643c1e0c'));
    for (const side of ['L', 'R'] as const) {
      const dir = side === 'L' ? -1 : 1, x = dir === 1 ? x1 : x0;
      for (let i = 0; i < grid.rows; i++) {
        const y = y0 + i * h, value = walls[side][i];
        const name = value <= 0 ? 'broken' : value < intactHp(s) ? 'cracked' : 'intact';
        rail(g, atlas, x, y, y + h, dir, name);
        if (value > 0 && dice() < 0.38) {
          const p = project(x - dir * 9, y + h * 0.55);
          g.save(); g.translate(p.x, p.y); g.scale(depth(y), depth(y) * 0.72);
          oval(g, 1, 2, 6, 4, '#6e372555');
          for (let j = 0; j < 5; j++) {
            g.rotate(Math.PI * 0.4);
            oval(g, 0, 3, 2.3, 3.3, j % 2 ? '#ffb5ad' : '#ffe2cd');
          }
          oval(g, 0, 0, 1.8, 1.8, '#f1a32d'); g.restore();
        }
      }
    }
    const foot = project(196.5, 548).y;
    box(g, 39, line, 315, 3, 1, '#916c4b');
    box(g, 39, line + 3, 315, 2, 1, '#ffe1a7');
    oval(g, 290, 563, 60, 10, '#50392a5b');
    if (!atlas.draw(g, 'gate', 232, line + 2, 114, 74)) tower(g, 291, 570, 0.73);
    oval(g, 196.5, foot + 6, 37, 22, '#65472d');
    oval(g, 196.5, foot + 2, 37, 22, '#f5c270');
    oval(g, 196.5, foot, 33, 19, '#a43f23');
    box(g, 0, 573, 393, 86, 0, wash(g, 573, 659, '#254e4c', '#102d32'));
    box(g, 0, 573, 393, 3, 0, '#cd9149');
  });
}
