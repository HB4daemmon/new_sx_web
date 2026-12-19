import { mulberry, type GameState } from '../core/index.js';
import { depth, project } from '../game/battle.js';
import { type Atlas, box, trace, ink, oval, paper, path, wash, type Pen } from './art.js';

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
    path(g, 'M-17 6Q-11 -12 1 0Q13 12 18 -5M-16 -6Q-7 12 17 1', null, '#3e6744', 5);
    path(g, 'M-14 -2L-14 -13L-6 -4M4 4L8 -9L12 4M-2 6L2 15L5 7', '#7f302a');
  }
}

export function intactHp(s: GameState) {
  const walls = 'walls' in s.level ? s.level.walls : undefined;
  return walls && typeof walls === 'object' && 'hp' in walls && typeof walls.hp === 'number' ? walls.hp : s.tune.wallHp;
}

// 栏板、柱头分绘，沿桥边连续铺设；断口只保留桥面外缘的碎石。
function rail(g: Pen, atlas: Atlas, x: number, y: number, end: number, dir: number, name: string, post: boolean) {
  const a = project(x, y), b = project(x, end), h = b.y - a.y;
  const z = depth((y + end) / 2);
  g.save();
  g.transform(-dir * z, 0, (b.x - a.x) / h, 1, a.x, a.y);
  if (name === 'broken') {
    path(g, `M1 0L-4 4L-2 9L-5 ${h * .65}L-2 ${h}H1Z`, '#775240');
    atlas.draw(g, 'wall/broken', -6, 0, 9, h);
    atlas.draw(g, 'wall/broken', -10, 2, 13, 11 * z, .36, .7);
  } else {
    const cracked = name === 'cracked';
    box(g, -5, 0, 13, h + 1, 1, '#61352229');
    box(g, -16, -5, 18, h + 6, 1, '#bf9477');
    box(g, -9, -6, 10, h + 5, 1, '#88b9ae');
    atlas.draw(g, 'wall/' + name, -25, -6 * z, 29, h + 7 * z, .67);
    // 栏面内侧嵌青玉云纹。
    for (let j = 0; j < 2; j++) {
      const cy = h * (.23 + .48 * j);
      oval(g, -2, cy, 2.7, 6 * z, '#986547');
      oval(g, -2.5, cy - .8, 2.6, 6 * z, '#ffedcd');
      oval(g, -2.5, cy, 1.6, 4 * z, '#91bba9');
    }
    if (post) {
      box(g, -21, -13 * z, 23, 22 * z, 2, '#b98c6e');
      box(g, -19, -13 * z, 19, 21 * z, 1, '#efd2b5');
      atlas.draw(g, 'wall/' + name, -26, -35 * z, 32, 38 * z, 0, cracked ? .39 : .45);
    }
    if (cracked) {
      const crack = `M-21 0L-12 6L-15 10L-6 ${h * .55}L-8 ${h * .77}L1 ${h}M-12 6L-6 2L-4 -5`;
      path(g, crack, null, '#f5c5a3', 3.4);
      path(g, crack, null, '#522e23', 2.5);
      path(g, 'M-16 9L-10 5L-12 12Z', '#542f21');
    }
  }
  g.restore();
}

function blossom(g: Pen, x: number, y: number, z: number, leaf: boolean) {
  g.save(); g.translate(x, y); g.scale(z, z * .72);
  oval(g, 1, 2, 6, 4, '#6e372555');
  for (let j = 0; j < 5; j++) {
    g.rotate(Math.PI * .4);
    if (leaf) path(g, 'M0 0L-2 4L0 9L2 4Z', j % 2 ? '#e65423' : '#ff8135');
    else oval(g, 0, 3.4, 2.5, 3.5, j % 2 ? '#ff9188' : '#ffd0c9');
  }
  oval(g, 0, 0, 1.8, 1.8, '#ffbd44'); g.restore();
}

export function bridge(s: GameState, atlas: Atlas) {
  const { grid, walls } = s;
  const { x0, x1, y0, y1 } = s.bridge;
  const h = grid.ch;
  const pt = (x: number, y: number) => { const p = project(x, y); return p.x + ' ' + p.y; };
  return paper(393, 659, g => {
    if (atlas.has('bg/sky')) {
      const sky = atlas.get('bg/sky'), scale = Math.max(393 / sky.width, 659 / sky.height);
      const sw = sky.width * scale, sh = sky.height * scale;
      atlas.draw(g, 'bg/sky', (393 - sw) / 2, (659 - sh) / 2, sw, sh);
    } else hills(g, true);
    const dice = mulberry(45);
    const far = project(x0, y0).y, line = project(x0, y1).y;
    const surface = `M${pt(x0, y0)}L${pt(x1, y0)}L${pt(x1, y1 + 65)}L${pt(x0, y1 + 65)}Z`;
    // 远端石阶和近端门台延续桥面。
    for (let i = 5; i > 0; i--) {
      const dx = 104 - i * 1.4;
      box(g, 196.5 - dx, far - i * 7, dx * 2, 9, 1, wash(g, far - i * 7, far - i * 7 + 7, '#f1ddc6', '#ad9580', '#876f5e'));
    }
    // 砖缝独立于玩法格子。相邻排错开半砖，保留粉砂岩本身的凹凸和色差。
    path(g, surface, '#d9b29f');
    g.save(); trace(g, surface); g.clip();
    const brick = (x1 - x0) / 9;
    for (let r = 0; r < grid.rows + 3; r++) {
      const y = y0 + r * h;
      for (let c = -1; c < 10; c += 2) {
        const x = x0 + (c + (r % 2) * .5) * brick;
        const a = project(x, y), b = project(x, y + h);
        const width = 2 * brick * depth(y + h / 2);
        g.save();
        g.transform(1, 0, (b.x - a.x) / (b.y - a.y), 1, a.x, a.y);
        const top = dice() < .5 ? 0 : .5;
        atlas.draw(g, 'tile/floor', -.2, -.2, width + .6, b.y - a.y + .5, top, top + .5);
        box(g, 0, 0, width, b.y - a.y, 0, ['#fff1df29', '#ffecd51a', '#76443808'][Math.floor(dice() * 3)]);
        path(g, `M0 ${b.y - a.y}V0H${width}`, null, '#80412d3a', .7);
        g.restore();
      }
    }
    path(g, surface, wash(g, far, line, '#ffead754', '#ffe7d325', '#99503b0a'));
    g.restore();
    for (const side of ['L', 'R'] as const) {
      const dir = side === 'L' ? -1 : 1, x = dir === 1 ? x1 : x0;
      for (let i = 0; i < grid.rows; i++) {
        const y = y0 + i * h, value = walls[side][i];
        const name = value <= 0 ? 'broken' : value < intactHp(s) ? 'cracked' : 'intact';
        rail(g, atlas, x, y, y + h, dir, name, i % 3 === 0 || walls[side][i - 1] <= 0);
        if (dice() < (side === 'L' ? .47 : .39)) {
          const p = project(x - dir * (9 + dice() * 11), y + h * .55);
          blossom(g, p.x, p.y, depth(y) * (1 + dice() * .32), dice() < .28);
          oval(g, p.x - dir * 10, p.y + 4, 2, 1.3, '#ffcec5');
        }
      }
      rail(g, atlas, x, y1, y1 + 52, dir, 'intact', true);
    }
    oval(g, 197, 558, 107, 15, '#562d243d');
    atlas.draw(g, 'gate', 97, 450, 199, 124);
    // 御旗和山门同为静态布景，烘进桥面纹理。
    oval(g, 67, 536, 30, 11, '#61301d3a');
    atlas.draw(g, 'hero', 24, 424, 91, 122);
    g.save(); g.translate(97, 451); g.rotate(-.26);
    g.fillStyle = '#ffe28c'; g.textAlign = 'center'; g.font = 'bold 16px sans-serif'; g.fillText('御', 0, 6);
    g.restore();
    oval(g, 320, 542, 33, 11, '#67351f50');
    oval(g, 320, 539, 29, 11, '#ae632b');
    oval(g, 320, 537, 29, 11, '#ffcf72');
    oval(g, 320, 535, 29, 11, '#477d6d');
    oval(g, 320, 531, 29, 11, '#b2dfc5');
    oval(g, 320, 531, 26, 9, '#71b29a');
  });
}
