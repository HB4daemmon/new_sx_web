import { COPY } from '../content/copy.js';
import type { Stage } from '../game/layout.js';
import { currentItem, H, LAUNCH, W, type GameState } from '../core/index.js';
import type { Line } from '../game/aim.js';
import { project } from '../game/battle.js';
import { box, cream, ink, type Atlas } from './art.js';

// 指针移动时复用已合成的 WebGL 棋盘，透明层只更新轨迹和手持法器。
export class Ink {
  private ctx: CanvasRenderingContext2D;
  private previous?: Line;
  constructor(canvas: HTMLCanvasElement, resolution: number, stage?: Stage) {
    canvas.width = (stage?.width ?? W) * resolution; canvas.height = (stage?.height ?? H) * resolution;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.scale(resolution, resolution);
    if (stage) {
      this.ctx.translate(stage.safe.x, stage.safe.y);
      this.ctx.scale(stage.scale, stage.scale);
    }
    this.ctx.lineCap = this.ctx.lineJoin = 'round';
  }

  draw(line: Line | undefined, atlas: Atlas, state: GameState) {
    if (line === this.previous) return false;
    this.previous = line;
    const g = this.ctx;
    g.clearRect(0, 0, W, H);
    if (!line) return true;
    function stroke(points: number[], dash: boolean) {
      g.beginPath();
      for (let i = 0; i < points.length; i += 2) {
        const p = project(points[i], points[i + 1]);
        if (i === 0) g.moveTo(p.x, p.y);
        else g.lineTo(p.x, p.y);
      }
      if (dash) g.setLineDash?.([0.1, 10]);
      g.strokeStyle = '#fff4cdcd'; g.lineWidth = dash ? 7 : 5; g.stroke();
      g.strokeStyle = dash ? ink : '#b43219'; g.lineWidth = dash ? 4.5 : 2.5; g.stroke();
      g.setLineDash?.([]);
    }
    stroke(line.ball, true);
    if (line.hit.length >= 4) stroke(line.hit, false);
    const end = (points: number[]) => project(points[points.length - 2], points[points.length - 1]);
    const aim = end(line.ball);
    g.beginPath(); g.arc(aim.x, aim.y, 5.5, 0, Math.PI * 2);
    g.fillStyle = cream; g.fill(); g.lineWidth = 2.5; g.strokeStyle = ink; g.stroke();
    function stamp(text: string, x: number, y: number) {
      const w = text.length * 16 + 10;
      x = Math.max(w / 2, Math.min(W - w / 2, x)); y = Math.max(80, y);
      box(g, x - w / 2, y - 12, w, 24, 6, text === COPY.marks.fall ? ink : '#a83415');
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 15px sans-serif';
      g.fillStyle = cream; g.fillText(text, x, y + 1);
    }
    const dest = line.hit.length ? end(line.hit) : aim;
    if (line.brokenShields?.length) {
      for (const m of state.mons) {
        if (!line.brokenShields.includes(m.id)) continue;
        const p = project(m.x, m.y);
        g.beginPath(); g.save(); g.translate(p.x, p.y); g.scale(2, 1); g.arc(0, 0, 10, 0, 2 * Math.PI); g.restore();
        g.strokeStyle = '#ad3c14'; g.lineWidth = 4; g.stroke();
        g.strokeStyle = '#fff09a'; g.lineWidth = 2; g.stroke();
      }
      stamp(COPY.marks.armor, aim.x + (aim.x > W / 2 ? -33 : 33), aim.y);
    }
    if (line.fate !== 'stay') stamp(line.fate === 'fall' ? COPY.marks.fall : COPY.marks.smash, dest.x + (dest.x < W / 2 ? -23 : 23), dest.y + 3);
    const key = 'item/' + currentItem(state), tex = atlas.get(key), scale = 53 / Math.max(tex.width, tex.height);
    const from = project(LAUNCH.x, LAUNCH.y), toward = project(line.ball[2], line.ball[3]);
    g.save(); g.translate(from.x, from.y);
    g.rotate(Math.atan2(toward.x - from.x, from.y - toward.y) - (atlas.info(key)?.facing === 'right' ? Math.PI / 2 : 0));
    const w = tex.width * scale, h = tex.height * scale;
    atlas.draw(g, key, -w / 2, -h / 2, w, h);
    g.restore();
    return true;
  }
}
