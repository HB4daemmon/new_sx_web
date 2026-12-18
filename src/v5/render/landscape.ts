import { mulberry, type GameState } from '../core/index.js';
import { project } from '../game/battle.js';
import { box, cream, ink, oval, paper, path, wash, type Pen } from './art.js';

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

export const nodes = [[113, 478], [270, 324], [133, 186]];
export function vista(map: boolean) {
  return paper(393, 659, g => {
    hills(g, false);
    if (map) {
      const road = 'M187 680Q241 589 150 551C-52 462 174 405 261 363C388 301 199 263 120 218Q17 147 211 79';
      path(g, road, null, '#19424b66', 24);
      path(g, road, null, '#b18a5b', 19);
      path(g, road, null, '#ffdfa0', 15);
      g.setLineDash([2, 9]); path(g, road, null, '#bd7c3e', 3); g.setLineDash([]);
      for (const [x, y] of nodes) {
        oval(g, x, y + 32, 71, 28, '#20545a'); oval(g, x, y + 23, 72, 28, '#746349');
        oval(g, x, y + 16, 74, 30, '#668657'); oval(g, x, y + 11, 69, 27, '#a6b762');
        oval(g, x, y + 9, 54, 23, '#ffdb90');
        pine(g, x + (x < 190 ? -51 : 54), y + 12, x < 190 ? -0.52 : 0.5);
      }
      path(g, 'M248 343L280 246L290 201L336 201L376 330Z', wash(g, 201, 340, '#376b61', '#72a79500'));
      tower(g, 314, 203, 0.75);
    } else {
      path(g, 'M120 329L274 329L443 684H-50Z', wash(g, 329, 660, '#e8d7ad', '#b28860', '#445053'));
      for (let i = 0; i < 9; i++) {
        const y = 329 + i * i * 5, dx = 77 + (y - 329) * 0.48;
        box(g, 196 - dx, y, dx * 2, 3, 1, '#5c544335');
        for (const x of [196 - dx, 196 + dx]) {
          box(g, x - 11, y - 12, 22, 30, 4, '#735d48'); box(g, x - 12, y - 16, 24, 11, 3, '#e5c486');
        }
      }
      box(g, 0, 480, 393, 179, 0, wash(g, 480, 659, '#12393c00', '#183d40ad', '#173638'));
    }
  });
}

type Side = 'L' | 'R';
interface Grid { cols: number; rows: number; t: number[]; ttl: number[] }
interface Prop { kind: string; x: number; y: number; r: number; ttl: number }
interface Terrain {
  grid: Grid;
  walls: Record<Side, number[]>;
  hp: number;
  props: Prop[];
  ice: { x: number; y: number; r: number }[];
  gaps?: Record<Side, number[][]>;
}
export function terrain(s: GameState): Terrain {
  if ('grid' in s && 'walls' in s && 'props' in s && s.grid && s.walls && Array.isArray(s.props)) {
    return {
      grid: s.grid as Grid, walls: s.walls as Terrain['walls'], props: s.props, ice: [],
      hp: 'wallHp' in s.tune && typeof s.tune.wallHp === 'number' ? s.tune.wallHp : 4
    };
  }
  const legacy = s as GameState & { rails?: Terrain['gaps']; pillars?: Omit<Prop, 'kind'>[]; ice?: Terrain['ice'] };
  return {
    grid: { cols: 8, rows: 14, t: [], ttl: [] }, walls: { L: [], R: [] }, hp: 1, gaps: legacy.rails,
    props: legacy.pillars?.map(p => ({ ...p, kind: 'rock' })) ?? [], ice: legacy.ice ?? []
  };
}

function tile(g: Pen, t: number, x: number, y: number, size: number) {
  g.save(); g.translate(x, y); g.scale(size / 32, size / 32);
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
  g.restore();
}

function wall(g: Pen, x: number, y: number, end: number, side: number, cracked: boolean) {
  const a = project(x, y), b = project(x, end);
  g.save(); g.translate(a.x, a.y); g.scale(side, 1);
  const h = b.y - a.y;
  box(g, -2, -3, 21, h + 5, 3, '#574b42'); box(g, 0, -7, 19, h + 4, 3, '#89775e');
  box(g, -1, -9, 19, h, 3, wash(g, -9, h, '#efe0b7', '#b3a182'));
  box(g, 2, -6, 12, Math.max(2, h - 7), 2, '#76685340');
  if (cracked) path(g, 'M0 -6L9 3L5 11L17 19M9 3L18 0', null, '#593935', 2.6);
  g.restore();
}

export function bridge(s: GameState, terrain: Terrain) {
  const { grid, gaps, walls, hp, ice } = terrain;
  const { x0, x1, y0, y1 } = s.bridge;
  const w = (x1 - x0) / grid.cols, h = (y1 - y0) / grid.rows;
  const pt = (x: number, y: number) => { const p = project(x, y); return p.x + ' ' + p.y; };
  return paper(393, 659, g => {
    hills(g, true);
    const dice = mulberry(45);
    path(g, `M${pt(x0 - 5, y0)}L${pt(x1 + 5, y0)}L${pt(x1 + 5, y1 + 80)}L${pt(x0 - 5, y1 + 80)}Z`, '#746657');
    for (let r = 0; r < grid.rows; r++) for (let c = 0; c < grid.cols; c++) {
      const x = x0 + c * w, y = y0 + r * h;
      const a = project(x + w / 2, y + h / 2);
      const d = `M${pt(x + 1, y)}L${pt(x + w - 1, y)}L${pt(x + w, y + h - 2)}L${pt(x + 0.5, y + h - 2)}Z`;
      path(g, d, ['#e4d6b6', '#e9dcbe', '#e5d9bd', '#dfd0b1'][Math.floor(dice() * 4)], '#c3b18e', 0.85);
      path(g, `M${pt(x + 1, y + 1)}L${pt(x + w - 2, y + 1)}`, null, '#fff6d777', 2);
      for (let n = 0; n < 5; n++) oval(g, a.x + dice() * 20 - 10, a.y + dice() * 20 - 10, 0.6 + dice() * 2, 0.7, '#77624017');
      const i = r * grid.cols + c;
      if (grid.t[i]) tile(g, grid.t[i], a.x, a.y, Math.min(w, h));
    }
    for (const z of ice) { const p = project(z.x, z.y); oval(g, p.x, p.y, z.r, z.r * 0.9, '#7ddbea88'); }
    for (const side of ['L', 'R'] as const) {
      const dir = side === 'L' ? -1 : 1, x = dir === 1 ? x1 : x0;
      // 旧版缺口是连续区间，切段时保留真实边界。
      const bounds = Array.from({ length: grid.rows + 1 }, (_, r) => y0 + r * h);
      if (gaps) bounds.push(...gaps[side].flat());
      bounds.sort((a, b) => a - b);
      for (let i = 1; i < bounds.length; i++) {
        const y = bounds[i - 1], end = bounds[i], mid = (y + end) / 2;
        const value = gaps ? (gaps[side].some(([a, b]) => mid >= a && mid <= b) ? 0 : 1) : walls[side][Math.floor((mid - y0) / h)];
        if (value > 0 && end - y > 1) wall(g, x, y, end, dir, value < hp);
        else if (value <= 0 && end - y >= 14) {
          const p = project(x, mid);
          g.save(); g.translate(p.x + dir * 12, p.y); g.scale(dir, 1);
          path(g, 'M-4 -5L2 0L-4 5M2 -5L8 0L2 5', null, '#fff2c8c9', 2); g.restore();
        }
      }
    }
    const line = project(x0, y1).y;
    box(g, 35, line, 323, 62, 4, wash(g, line, line + 62, '#a23822', '#e9b661', '#ac6133'));
    box(g, 35, line + 4, 323, 42, 0, '#e4c08b');
    for (const x of [55, 338]) {
      box(g, x - 12, line - 6, 24, 61, 4, '#8a291e'); box(g, x - 6, line, 6, 50, 3, '#c44725');
      box(g, x - 14, line + 32, 28, 8, 2, '#e9ab4a');
      g.save(); g.translate(x, line);
      path(g, 'M-32 -11Q-19 -7 0 -24Q19 -7 32 -11L24 1H-24Z', ink, '#ffce72', 2);
      oval(g, 0, -24, 4, 5, '#de9c38'); g.restore();
    }
    oval(g, 196.5, 552, 41, 23, '#69392b'); oval(g, 196.5, 548, 41, 23, '#ffdc87'); oval(g, 196.5, 547, 36, 20, '#b34827');
    box(g, 0, 573, 393, 86, 0, wash(g, 573, 659, '#254e4c', '#102d32'));
    box(g, 0, 573, 393, 3, 0, '#cd9149');
  });
}
