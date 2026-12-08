// Canvas2D renderer for the 聚灵玉轮 demo (logical 360×640). Reads Game state, never mutates it.
import { ARTIFACTS, ARTS, ENEMIES, MODS, REALMS, WAVES, type ArtifactId } from '../core/data.js';
import type { Enemy, Fx, Game, Offer } from '../core/game.js';
import {
  BREAK_LIFT, H, HERO, LINE_Y, PATH_TOP, SLOT_COUNT, STEP, W, WHEEL,
  depthScale, depthY, laneX, slotAngle, slotPos,
} from '../core/layout.js';
import type { Palette, Sprites } from './theme.js';

export interface View {
  time: number;
  lift: number;               // 0..1 波间上移进度
  tray: boolean;              // 底托
  drag: { offer?: Offer; slot?: number; x: number; y: number; drop: number | 'dantian' | null } | null;
  info: { title: string; lines: string[]; tag?: string } | null;
  speed: number;
  shake: number;
  extra: number;              // 高屏额外的逻辑高度（顶部延伸）
}

export const TRAY = { y: 566, cell: 62, gap: 6, x: 10, button: { x: 222, y: 578, w: 128, h: 50 } };
export const HUD = { settings: { x: 24, y: 614, r: 17 }, speed: { x: 336, y: 614, r: 17 }, debug: { x: 10, y: 58, w: 70, h: 20 } };

type Ctx = CanvasRenderingContext2D;
const FONT = "'PingFang SC','Hiragino Sans GB','Noto Sans CJK SC','Source Han Sans SC','Microsoft YaHei',sans-serif";

export function enemyPos(e: Pick<Enemy, 'lane' | 'd'>): { x: number; y: number; s: number } {
  return { x: laneX(e.lane, e.d), y: depthY(e.d), s: depthScale(e.d) };
}

export function enemyBox(e: Enemy): { x: number; y: number; w: number; h: number } {
  const p = enemyPos(e);
  const size = ENEMIES[e.kind].size * p.s;
  const w = Math.max(40, size), h = Math.max(40, size);
  return { x: p.x - w / 2, y: p.y - size - (h - size) / 2, w, h };
}

export function liftPx(view: View): number { return BREAK_LIFT * ease(view.lift); }
function ease(t: number): number { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

export function trayCell(k: number): { x: number; y: number; w: number; h: number } {
  return { x: TRAY.x + k * (TRAY.cell + TRAY.gap), y: TRAY.y + 6, w: TRAY.cell, h: 66 };
}

export class Renderer {
  constructor(private ctx: Ctx, public pal: Palette, public img: Sprites) {}

  draw(g: Game, v: View): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(0, v.extra);
    if (v.shake > 0) ctx.translate((Math.random() - 0.5) * v.shake * 8, (Math.random() - 0.5) * v.shake * 8);
    this.background(v);
    this.zones(g, v);
    this.enemies(g, v);
    this.hero(g, v);
    this.fxWorld(g, v);
    this.qiStreams(g, v);
    if (v.lift > 0) this.trayPanel(g, v);
    this.wheel(g, v);
    this.beads(g, v);
    this.fxWheel(g, v);
    this.hud(g, v);
    this.banners(g, v);
    if (v.lift > 0) this.breakOverlay(g, v);
    ctx.restore();
  }

  // ───────────────────────── scene ─────────────────────────
  private background(v: View): void {
    const { ctx, pal } = this;
    ctx.fillStyle = pal.paper;
    ctx.fillRect(-20, -20 - v.extra, W + 40, H + 40 + v.extra);
    const bg = this.img['bg-path'];
    if (bg) {
      const h = H + v.extra;
      const w = bg.width * (h / bg.height);
      ctx.drawImage(bg, (W - w) / 2, -v.extra, w, h);
    } else {
      ctx.fillStyle = pal.stone;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 40, PATH_TOP - 20); ctx.lineTo(W / 2 + 40, PATH_TOP - 20);
      ctx.lineTo(W + 10, H); ctx.lineTo(-10, H); ctx.closePath(); ctx.fill();
    }
    // 防线：一行朱砂短符
    ctx.save();
    ctx.globalAlpha = 0.55 * (1 - v.lift);
    ctx.strokeStyle = pal.cinnabar;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath(); ctx.moveTo(laneX(-0.6, 1), LINE_Y + 4); ctx.lineTo(laneX(2.6, 1), LINE_Y + 4); ctx.stroke();
    ctx.restore();
  }

  private zones(g: Game, v: View): void {
    const { ctx, pal } = this;
    for (const z of g.zones) {
      const left = z.until - g.time;
      const alpha = Math.min(1, left / 0.4, (2.2 - left) / 0.15);
      ctx.save();
      ctx.globalAlpha = alpha * 0.14; ctx.fillStyle = pal.cinnabar;
      ctx.beginPath();
      ctx.moveTo(laneX(z.lane - 0.45, 0.45), depthY(0.45)); ctx.lineTo(laneX(z.lane + 0.45, 0.45), depthY(0.45));
      ctx.lineTo(laneX(z.lane + 0.45, 1.02), depthY(1.02)); ctx.lineTo(laneX(z.lane - 0.45, 1.02), depthY(1.02)); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = alpha;
      [0.5, 0.62, 0.74, 0.86, 0.98].forEach((d, k) => {
        const off = k % 2 ? 0.2 : -0.2;
        const x = laneX(z.lane + off, d), y = depthY(d) + 2, s = depthScale(d);
        const flick = 1 + Math.sin(v.time * 16 + d * 31 + z.lane) * 0.14;
        this.flame(x, y, 26 * s * flick);
      });
      ctx.restore();
    }
  }

  private enemies(g: Game, v: View): void {
    const { ctx, pal } = this;
    const list = [...g.enemies].sort((a, b) => a.d - b.d);
    for (const e of list) {
      const def = ENEMIES[e.kind];
      const p = enemyPos(e);
      const size = def.size * p.s;
      let bob = 0, squash = 1;
      if (e.kind === 'crow' || e.kind === 'bat') bob = Math.sin(e.age * 9 + e.phase) * 3 * p.s;
      else if (e.kind === 'golem' || e.kind === 'boss') squash = 1 + (Math.floor(e.age * 3 + e.phase) % 2 ? 0.03 : -0.02);
      else bob = Math.sin(e.age * 3 + e.phase) * 2;
      if (e.frozen > 0 || e.stun > 0) { bob = 0; squash = 1; }
      // 影子
      ctx.fillStyle = 'rgba(62,50,40,0.18)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, size * 0.32, size * 0.09, 0, 0, Math.PI * 2); ctx.fill();
      const img = this.img[`en-${e.kind}`];
      const fly = e.kind === 'crow' || e.kind === 'bat' ? size * 0.25 : 0;
      ctx.save();
      ctx.translate(p.x, p.y - fly + bob);
      ctx.scale(1 / squash, squash);
      if (e.flash > 0) ctx.filter = 'brightness(1.9)';
      else if (e.frozen > 0) ctx.filter = 'saturate(0.4) hue-rotate(150deg) brightness(1.15)';
      if (img) this.sprite(img, 0, 0, size);
      else this.blob(e.kind, size);
      ctx.restore();
      ctx.filter = 'none';
      if (e.frozen > 0) this.ice(p.x, p.y - fly - size * 0.45, size);
      if (e.stun > 0) this.stars(p.x, p.y - fly - size, v.time);
      if (def.armor > 0 || e.kind === 'banner') this.hpBar(p.x, p.y - fly - size - 4, Math.max(24, size * 0.6), e.hp / e.maxHp, def.armor);
      if (e.id === g.lockId) this.lockMark(p.x, p.y - fly - size / 2, size, v.time);
    }
    void pal;
  }

  private hero(g: Game, v: View): void {
    const img = this.img.hero;
    const y = HERO.y - liftPx(v);
    const recent = g.fx.some(f => f.kind === 'sword' && f.t < 0.08);
    const x = HERO.x + (recent ? 2 : 0);
    const bob = Math.sin(v.time * 2.2) * 1.2;
    this.ctx.fillStyle = 'rgba(62,50,40,0.2)';
    this.ctx.beginPath(); this.ctx.ellipse(x, y, 22, 5, 0, 0, Math.PI * 2); this.ctx.fill();
    if (img) this.sprite(img, x, y + bob, 86);
    else this.blob('hero', 70, x, y);
  }

  private handPos(v: View): { x: number; y: number } { return { x: HERO.x + 24, y: HERO.y - 66 - liftPx(v) }; }

  private qiStreams(g: Game, v: View): void {
    const { ctx, pal } = this;
    const lift = liftPx(v);
    const fy = WHEEL.y - WHEEL.orbit - lift - WHEEL.slot - 18;
    const fx = WHEEL.x;
    const river = g.realm >= 2;
    const thick = g.thickTimer > 0 || (g.arts.has('stillness') && g.stillTime >= 3);
    const routes: [number, number, number, number, number, number][] = river
      ? [[-10, 300, 60, 290, 120, fy - 50], [W + 10, 300, 300, 290, 240, fy - 50]]
      : [[-10, 318, 40, 300, 130, fy - 70], [-10, 474, 50, 470, 120, fy + 10], [W + 10, 300, 320, 300, 230, fy - 70], [W + 10, 470, 310, 466, 240, fy + 10]];
    const width = (river ? 14 : 5.5) * (thick ? 1.5 : 1);
    const alpha = (g.phase === 'battle' ? 0.85 : 0.35) * (1 - 0.5 * v.lift);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    for (const [sx, sy, c1x, c1y, c2x, c2y] of routes) {
      const path = () => { ctx.beginPath(); ctx.moveTo(sx, sy - lift * 0.5); ctx.bezierCurveTo(c1x, c1y - lift * 0.5, c2x, c2y, fx, fy); };
      path(); ctx.strokeStyle = pal.ink; ctx.lineWidth = width + pal.line * 1.2; ctx.globalAlpha = alpha * 0.3; ctx.stroke();
      ctx.globalAlpha = alpha;
      path(); ctx.strokeStyle = pal.qi; ctx.lineWidth = width; ctx.stroke();
      path(); ctx.strokeStyle = pal.qiLight; ctx.lineWidth = Math.max(1.5, width * 0.3);
      ctx.setLineDash([10, 14]); ctx.lineDashOffset = -v.time * (river ? 90 : 46); ctx.stroke(); ctx.setLineDash([]);
    }
    // 金框上方的聚灵旋涡
    ctx.translate(fx, fy);
    ctx.fillStyle = pal.jadeLight; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line * 0.8;
    ctx.beginPath(); ctx.ellipse(0, 0, river ? 20 : 15, river ? 7 : 5.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = pal.jadeDark; ctx.lineWidth = 1.4;
    for (let k = 0; k < 3; k += 1) {
      const a = v.time * 5 + (k * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.ellipse(0, 0, 9 - k * 2.5, 3.2 - k * 0.8, 0, a, a + 2.2); ctx.stroke();
    }
    ctx.restore();
  }

  // ───────────────────────── wheel ─────────────────────────
  private wheel(g: Game, v: View): void {
    const { ctx, pal } = this;
    const lift = liftPx(v);
    const cx = WHEEL.x, cy = WHEEL.y - lift;
    if (v.tray && v.lift < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - v.lift;
      ctx.fillStyle = pal.jadeLight; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line * 0.7;
      ctx.beginPath(); ctx.ellipse(cx, H - 18, 150, 30, 0, Math.PI, 0); ctx.lineTo(cx + 150, H + 10); ctx.lineTo(cx - 150, H + 10); ctx.closePath();
      ctx.globalAlpha = 0.65 * (1 - v.lift); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    // 粗齿外环（随转角转动）
    const teeth = 20, R = WHEEL.r, T = WHEEL.teeth;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(62,50,40,0.18)';
    ctx.beginPath(); ctx.arc(3, 5, R + T, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(g.rot);
    ctx.beginPath();
    for (let k = 0; k < teeth; k += 1) {
      const a0 = (k / teeth) * Math.PI * 2, a1 = ((k + 0.5) / teeth) * Math.PI * 2;
      const w = (Math.PI * 2) / teeth * 0.16;
      ctx.arc(0, 0, R + T, a0 + w, a1 - w);
      ctx.arc(0, 0, R, a1 + w, ((k + 1) / teeth) * Math.PI * 2 - w);
    }
    ctx.closePath();
    ctx.fillStyle = pal.jade; ctx.fill();
    ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line; ctx.lineJoin = 'round'; ctx.stroke();
    // 内盘纹样
    ctx.strokeStyle = pal.jadeDark; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, R - 8, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < SLOT_COUNT; k += 1) {
      const a = -Math.PI / 2 + (k + 0.5) * STEP;
      ctx.save(); ctx.rotate(a); ctx.translate(R - 22, 0);
      ctx.beginPath(); ctx.arc(-3, 0, 5, Math.PI * 0.2, Math.PI * 1.6); ctx.arc(4, 0, 4, Math.PI, Math.PI * 2.6); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    const dragSlot = v.drag?.slot;
    for (let i = 0; i < SLOT_COUNT; i += 1) {
      if (i === dragSlot) continue;
      const p = slotPos(i, g.rot, lift);
      this.medal(g, i, p.x, p.y, v);
    }
    this.dantian(g, cx, cy, v);
    this.goldFrame(cx, cy - WHEEL.orbit, v);
    if (v.drag && v.drag.drop !== null) {
      const p = v.drag.drop === 'dantian' ? { x: cx, y: cy } : slotPos(v.drag.drop, g.rot, lift);
      ctx.save(); ctx.strokeStyle = pal.tiers[0]; ctx.lineWidth = 3; ctx.setLineDash([6, 5]); ctx.lineDashOffset = -v.time * 20;
      ctx.beginPath(); ctx.arc(p.x, p.y, WHEEL.slot + 10, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  }

  private goldFrame(x: number, y: number, v: View): void {
    const { ctx, pal } = this;
    const r = WHEEL.slot + 8;
    ctx.save();
    ctx.lineWidth = 8; ctx.strokeStyle = pal.ink;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 4.6; ctx.strokeStyle = pal.gold;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.2; ctx.strokeStyle = pal.goldDark;
    ctx.beginPath(); ctx.arc(x, y, r - 1, 0, Math.PI * 2); ctx.stroke();
    for (const side of [-1, 1]) {
      ctx.fillStyle = pal.gold; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line * 0.7;
      ctx.beginPath(); ctx.arc(x + side * (r + 4), y + 6, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + side * (r + 1), y - 9, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    void v;
    ctx.restore();
  }

  private ring(x: number, y: number, r: number, tier: number, frac: number, width = 5): void {
    const { ctx, pal } = this;
    const gap = 0.16;
    for (let k = 0; k < 3; k += 1) {
      const a0 = -Math.PI / 2 - Math.PI / 3 + k * (Math.PI * 2 / 3) + gap / 2;
      const a1 = a0 + Math.PI * 2 / 3 - gap;
      ctx.lineCap = 'butt';
      ctx.strokeStyle = pal.ink; ctx.lineWidth = width + 2.6;
      ctx.beginPath(); ctx.arc(x, y, r, a0 - 0.03, a1 + 0.03); ctx.stroke();
      ctx.strokeStyle = pal.empty; ctx.lineWidth = width;
      ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke();
      if (k < tier) {
        ctx.strokeStyle = pal.tiers[tier - 1];
        ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke();
      } else if (k === tier && frac > 0.01) {
        ctx.strokeStyle = pal.tiers[Math.min(2, tier)];
        ctx.globalAlpha = 0.45;
        ctx.beginPath(); ctx.arc(x, y, r, a0, a0 + (a1 - a0) * frac); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  private medal(g: Game, i: number, x: number, y: number, v: View, ghost = false): void {
    const { ctx, pal } = this;
    const s = g.slots[i];
    const r = WHEEL.slot;
    const pop = s.pulse > 0 ? 1 + s.pulse * 0.25 : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(pop, pop);
    ctx.fillStyle = pal.medal; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line * 0.8;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (!s.art) {
      ctx.fillStyle = pal.empty; ctx.font = `bold 11px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('空窍', 0, 0);
      ctx.restore();
      return;
    }
    const def = ARTIFACTS[s.art];
    const ts = g.tierSize(i);
    const tier = g.tier(i);
    const frac = tier >= 3 ? 0 : (s.charge - tier * ts) / ts;
    if (def.mode !== 'support') this.ring(0, 0, r + 1, tier, frac);
    else { ctx.strokeStyle = pal.jadeDark; ctx.lineWidth = 3; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.arc(0, 0, r + 1, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
    const icon = this.img[def.icon];
    if (icon) this.sprite(icon, 0, 4, 26);
    ctx.font = `bold 10.5px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = pal.medal; ctx.strokeText(def.short, 0, 11);
    ctx.fillStyle = pal.ink; ctx.fillText(def.short, 0, 11);
    if (g.isManual(i)) {
      const ready = g.ready(i) && g.phase === 'battle';
      ctx.save();
      ctx.translate(-r * 0.72, -r * 0.72);
      ctx.rotate(-0.25 + (ready ? Math.sin(v.time * 22) * 0.18 - 0.2 : 0));
      if (ready) ctx.translate(0, -2);
      ctx.fillStyle = pal.cinnabar; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.6;
      roundRect(ctx, -8, -8, 16, 16, 3); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `bold 11px ${FONT}`; ctx.fillText('封', 0, 0.5);
      ctx.restore();
      if (ready && !ghost) {
        ctx.strokeStyle = pal.cinnabar; ctx.lineWidth = 1.6;
        for (const k of [0, 1, 2]) {
          const a = -2.3 + k * 0.35;
          ctx.beginPath(); ctx.moveTo(Math.cos(a) * (r + 9), Math.sin(a) * (r + 9)); ctx.lineTo(Math.cos(a) * (r + 14), Math.sin(a) * (r + 14)); ctx.stroke();
        }
      }
    }
    if (s.mod) {
      ctx.translate(r * 0.74, r * 0.7);
      ctx.fillStyle = pal.gold; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.ink; ctx.font = `bold 9px ${FONT}`; ctx.fillText(MODS[s.mod].glyph, 0, 0.5);
    }
    ctx.restore();
  }

  private dantian(g: Game, x: number, y: number, v: View): void {
    const { ctx, pal } = this;
    const r = WHEEL.core;
    const ready = g.dantianReady && g.phase === 'battle';
    const s = ready ? 1 + Math.sin(v.time * 8) * 0.05 : 1;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = ready ? pal.plaque : pal.medal; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line * 0.8;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const t = g.dantianTier;
    this.ring(0, 0, r + 1, t, t >= 3 ? 0 : g.dantianFrac * 3 - t, 5.5);
    const icon = this.img['ic-dantian'];
    if (icon) this.sprite(icon, 0, 1, 24);
    ctx.font = `bold 11px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = pal.medal; ctx.strokeText('丹田', 0, 13);
    ctx.fillStyle = pal.ink; ctx.fillText('丹田', 0, 13);
    if (g.realm > 0) {
      ctx.fillStyle = g.realm >= 2 ? pal.gold : pal.jade; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.4;
      roundRect(ctx, -13, -r - 6, 26, 12, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.ink; ctx.font = `bold 8.5px ${FONT}`; ctx.fillText(REALMS[g.realm], 0, -r);
    }
    ctx.restore();
  }

  private beads(g: Game, v: View): void {
    const { ctx, pal } = this;
    const lift = liftPx(v);
    for (const b of g.beads) {
      const k = b.t / b.dur;
      const a = slotAngle(b.from, g.rot) + b.dir * STEP * k;
      const rr = WHEEL.orbit + Math.sin(k * Math.PI) * 10;
      const x = WHEEL.x + Math.cos(a) * rr, y = WHEEL.y - lift + Math.sin(a) * rr;
      ctx.fillStyle = pal.gold; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(x, y, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.cinnabar;
      ctx.beginPath(); ctx.arc(x - 1, y - 1, 1.6, 0, Math.PI * 2); ctx.fill();
    }
  }

  // ───────────────────────── fx ─────────────────────────
  private fxWorld(g: Game, v: View): void {
    const { ctx, pal } = this;
    for (const f of g.fx) {
      const k = f.t / f.dur;
      const at = this.fxPos(g, f);
      switch (f.kind) {
        case 'sword': {
          const from = this.handPos(v);
          const x = from.x + (at.x - from.x) * k, y = from.y + (at.y - from.y) * k - Math.sin(k * Math.PI) * 26;
          const ang = Math.atan2(at.y - from.y - Math.cos(k * Math.PI) * 26 * Math.PI * 0.5, at.x - from.x);
          this.flyingSword(x, y, ang, f.tier === 3 ? 1.15 : 1);
          break;
        }
        case 'thunder': {
          ctx.save(); ctx.globalAlpha = 1 - k;
          const pts: [number, number][] = [];
          let x = at.x + 20, y = at.y - 150;
          pts.push([x, y]);
          for (let s = 1; s <= 5; s += 1) { x = at.x + (s % 2 ? -10 : 10) * (1 - s / 6); y = at.y - 150 + s * 28; pts.push([x, y]); }
          for (const [w, c] of [[8, pal.ink], [4.5, pal.gold]] as const) {
            ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineJoin = 'miter';
            ctx.beginPath(); pts.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.stroke();
          }
          ctx.restore();
          break;
        }
        case 'slash': {
          const icon = this.img['ic-greatsword'];
          const drop = Math.min(1, k / 0.35);
          const size = 46 + (f.tier as number) * 14;
          ctx.save(); ctx.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
          if (icon) this.sprite(icon, at.x, at.y - 160 * (1 - drop) + 6, size);
          if (drop >= 1) {
            ctx.strokeStyle = pal.ink; ctx.lineWidth = 2;
            for (let j = 0; j < 5; j += 1) { const a = j * 1.26 + 0.3; ctx.beginPath(); ctx.moveTo(at.x, at.y); ctx.lineTo(at.x + Math.cos(a) * size * 0.6, at.y + Math.sin(a) * size * 0.2); ctx.stroke(); }
          }
          ctx.restore();
          break;
        }
        case 'bell': {
          ctx.save(); ctx.globalAlpha = 1 - k; ctx.strokeStyle = pal.jadeDark; ctx.lineWidth = 4;
          for (const off of [0, 0.25]) {
            const r = 40 + (k + off) * 240;
            ctx.beginPath(); ctx.ellipse(W / 2, LINE_Y, r, r * 0.38, 0, Math.PI, Math.PI * 2); ctx.stroke();
          }
          ctx.restore();
          break;
        }
        case 'freeze': {
          ctx.save(); ctx.globalAlpha = (1 - k) * 0.25; ctx.fillStyle = '#9FD4F0';
          ctx.fillRect(0, PATH_TOP - 30, W, LINE_Y - PATH_TOP + 40); ctx.restore();
          break;
        }
        case 'kill': {
          ctx.save(); ctx.globalAlpha = 1 - k; ctx.strokeStyle = pal.ink; ctx.fillStyle = pal.paper; ctx.lineWidth = 1.6;
          for (let j = 0; j < 5; j += 1) {
            const a = j * 1.25 + (at.x % 3);
            const r = 6 + k * 18;
            ctx.beginPath(); ctx.arc(at.x + Math.cos(a) * r, at.y - 14 + Math.sin(a) * r * 0.7, 4 * (1 - k) + 1.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          }
          ctx.restore();
          break;
        }
        case 'deflect': {
          ctx.save(); ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
          for (let j = 0; j < 4; j += 1) { const a = j * Math.PI / 2 + 0.6; ctx.beginPath(); ctx.moveTo(at.x + Math.cos(a) * 5, at.y - 20 + Math.sin(a) * 5); ctx.lineTo(at.x + Math.cos(a) * (10 + k * 8), at.y - 20 + Math.sin(a) * (10 + k * 8)); ctx.stroke(); }
          ctx.restore();
          break;
        }
        case 'gate': {
          ctx.save(); ctx.globalAlpha = (1 - k) * 0.5; ctx.fillStyle = pal.cinnabar;
          ctx.fillRect(0, LINE_Y - 12, W, 24); ctx.restore();
          break;
        }
        case 'summon': {
          ctx.save(); ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#7d5a9e'; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(at.x, at.y - 20, 10 + k * 24, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
          break;
        }
        case 'lockback': {
          const to = { x: WHEEL.x, y: WHEEL.y - WHEEL.orbit - liftPx(v) };
          ctx.save(); ctx.fillStyle = pal.qi; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.5;
          const x = at.x + (to.x - at.x) * k, y = at.y + (to.y - at.y) * k;
          ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
          break;
        }
        case 'ult': {
          const gold = (f.realm as number) >= 2;
          if (k < 0.15) { ctx.save(); ctx.globalAlpha = 0.55 * (1 - k / 0.15); ctx.fillStyle = '#fffdf5'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
          for (let j = 0; j < (gold ? 22 : 14); j += 1) {
            const lk = (k * 1.6 - (j % 7) * 0.08);
            if (lk < 0 || lk > 1) continue;
            const x = 40 + ((j * 53) % 290);
            const y = PATH_TOP - 40 + lk * (LINE_Y - PATH_TOP + 40);
            this.flyingSword(x, y, Math.PI / 2 + 0.15, gold ? 1.6 : 1.3, gold);
          }
          break;
        }
        case 'flash': {
          ctx.save(); ctx.globalAlpha = 0.4 * (1 - k); ctx.fillStyle = '#fff8e0'; ctx.fillRect(0, 0, W, H); ctx.restore();
          break;
        }
      }
    }
  }

  private fxWheel(g: Game, v: View): void {
    const { ctx, pal } = this;
    const lift = liftPx(v);
    for (const f of g.fx) {
      const k = f.t / f.dur;
      if (f.kind === 'release') {
        const p = slotPos(f.slot as number, g.rot, lift);
        ctx.save(); ctx.globalAlpha = 1 - k; ctx.strokeStyle = pal.tiers[(f.tier as number) - 1]; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(p.x, p.y, WHEEL.slot + 6 + k * 26, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
      } else if (f.kind === 'splash') {
        const a = slotPos(f.from as number, g.rot, lift), b = slotPos(f.to as number, g.rot, lift);
        ctx.save(); ctx.fillStyle = pal.qi; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * 18, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
      }
    }
  }

  private fxPos(g: Game, f: Fx): { x: number; y: number } {
    if (typeof f.id === 'number') {
      const e = g.enemies.find(x => x.id === f.id);
      if (e) { const p = enemyPos(e); return { x: p.x, y: p.y - ENEMIES[e.kind].size * p.s * 0.45 }; }
    }
    if (typeof f.lane === 'number' && typeof f.d === 'number') return { x: laneX(f.lane, f.d), y: depthY(f.d) - 16 * depthScale(f.d) };
    if (typeof f.lane === 'number') return { x: laneX(f.lane, 1), y: LINE_Y };
    return { x: W / 2, y: 240 };
  }

  // ───────────────────────── HUD ─────────────────────────
  private hud(g: Game, v: View): void {
    const { ctx, pal } = this;
    ctx.save();
    ctx.translate(0, -v.extra);
    ctx.globalAlpha = 1 - v.lift;
    const wave = `第 ${g.wave + 1} 波`;
    this.plaque(10, 12, 82, 30, wave, 15);
    // 山门气血：12 枚小玉
    for (let k = 0; k < g.gateMax; k += 1) {
      const x = 14 + (k % 12) * 7.2, y = 50;
      ctx.fillStyle = k < g.gateHp ? pal.jade : pal.empty; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(x, y, 2.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    for (let k = 0; k < g.shield; k += 1) {
      ctx.fillStyle = pal.gold; ctx.strokeStyle = pal.ink;
      ctx.beginPath(); ctx.arc(14 + (12 + k) * 7.2 + 4, 50, 3.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // 境界 + 心法印记
    this.chip(98, 16, REALMS[g.realm], g.realm >= 2 ? pal.gold : g.realm === 1 ? pal.jade : pal.plaque);
    let x = 136;
    for (const a of g.arts) { this.chip(x, 16, ARTS[a].name.slice(0, 2), pal.plaque, g.tricolor && a === 'tricolor'); x += 34; }
    // 调试：一键金丹
    const d = HUD.debug;
    ctx.save(); ctx.globalAlpha = 0.8;
    ctx.fillStyle = g.realm >= 2 ? pal.gold : pal.plaque; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.2; ctx.setLineDash([3, 2]);
    roundRect(ctx, d.x, d.y, d.w, d.h, 6); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = pal.ink; ctx.font = `bold 10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(g.realm >= 2 ? '调试·回练气' : '调试·金丹', d.x + d.w / 2, d.y + d.h / 2 + 0.5);
    ctx.restore();
    ctx.restore();
    if (g.phase === 'battle') {
      this.roundButton(HUD.settings.x, HUD.settings.y, HUD.settings.r, '☰');
      this.roundButton(HUD.speed.x, HUD.speed.y, HUD.speed.r, v.speed > 1 ? '×2' : '×1');
    }
  }

  private banners(g: Game, v: View): void {
    const { ctx, pal } = this;
    for (const f of g.fx) {
      const k = f.t / f.dur;
      const alpha = k < 0.1 ? k / 0.1 : k > 0.8 ? (1 - k) / 0.2 : 1;
      if (f.kind === 'wave') {
        const w = WAVES[f.wave as number];
        ctx.save(); ctx.globalAlpha = alpha;
        this.plaque(W / 2 - 92, 92, 184, 40, `第 ${(f.wave as number) + 1} 波 · ${w.name}`, 17);
        ctx.font = `bold 11.5px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.strokeStyle = pal.paper; ctx.strokeText(w.hint, W / 2, 146);
        ctx.fillStyle = pal.ink; ctx.fillText(w.hint, W / 2, 146);
        ctx.restore();
      } else if (f.kind === 'realm') {
        ctx.save(); ctx.globalAlpha = alpha;
        const name = REALMS[f.realm as number];
        this.plaque(W / 2 - 70, 190, 140, 56, `破境 · ${name}`, 22, f.realm === 2 ? pal.gold : pal.jadeLight);
        ctx.font = `bold 11px ${FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = pal.ink;
        ctx.fillText(f.realm === 2 ? '双股灵河灌注 · 全盘威力 ×1.3' : '满阶溢渡可连锁传递', W / 2, 262);
        ctx.restore();
      } else if (f.kind === 'roar') {
        ctx.save(); ctx.globalAlpha = alpha * 0.18; ctx.fillStyle = pal.cinnabar; ctx.fillRect(0, 0, W, H); ctx.restore();
      }
    }
    if (g.tricolor) {
      ctx.save(); ctx.globalAlpha = 0.9;
      this.chip(W / 2 - 30, 452 - liftPx(v), '三色同鸣 ×2', pal.cinnabar);
      ctx.restore();
    }
  }

  // ───────────────────────── wave break ─────────────────────────
  private trayPanel(g: Game, v: View): void {
    const { ctx, pal } = this;
    const off = (1 - ease(v.lift)) * 90;
    ctx.save(); ctx.translate(0, off);
    ctx.fillStyle = pal.plaque; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line;
    roundRect(ctx, 4, TRAY.y, W - 8, H - TRAY.y + 20, 14); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = pal.jade; ctx.lineWidth = 2;
    roundRect(ctx, 9, TRAY.y + 4, W - 18, H - TRAY.y + 10, 10); ctx.stroke();
    for (let k = 0; k < 3; k += 1) {
      const c = trayCell(k);
      const o = g.bag[k];
      const dragged = v.drag?.offer && v.drag.offer === o;
      ctx.fillStyle = pal.medal; ctx.strokeStyle = pal.ink; ctx.lineWidth = 2;
      roundRect(ctx, c.x, c.y, c.w, c.h, 9); ctx.fill(); ctx.stroke();
      if (!o || dragged) continue;
      const usable = g.canApply(k, 0) || g.canApply(k, 1) || (o.kind === 'art' && !g.taken);
      ctx.save(); if (!usable) ctx.globalAlpha = 0.35;
      this.offerIcon(o, c.x + c.w / 2, c.y + 26, 34);
      ctx.fillStyle = pal.ink; ctx.font = `bold 10.5px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(offerName(o), c.x + c.w / 2, c.y + 54);
      if (o.kind === 'artifact' && o.stash) { ctx.fillStyle = pal.jadeDark; ctx.font = `9px ${FONT}`; ctx.fillText('换下', c.x + 12, c.y + 8); }
      ctx.restore();
    }
    const b = TRAY.button;
    ctx.fillStyle = pal.gold; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line;
    roundRect(ctx, b.x, b.y, b.w, b.h, 12); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = pal.goldDark; ctx.lineWidth = 1.5; roundRect(ctx, b.x + 4, b.y + 4, b.w - 8, b.h - 8, 9); ctx.stroke();
    ctx.fillStyle = pal.ink; ctx.font = `bold 19px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('迎下一波', b.x + b.w / 2, b.y + b.h / 2 + 1);
    ctx.restore();
  }

  private breakOverlay(g: Game, v: View): void {
    const { ctx, pal } = this;
    ctx.save(); ctx.translate(0, -v.extra); ctx.globalAlpha = ease(v.lift);
    this.plaque(W / 2 - 104, 12, 208, 34, `第 ${g.wave + 1} 波已清 · 拖拽换阵`, 15);
    const info = v.info ?? {
      title: g.taken ? '已取一件，可继续调换玉印位置' : '三选一：拖一件到玉印上',
      lines: ['法宝拖到玉印上替换；拓窍拖到玉印上改造；心法拖到任意处生效', '拖动玉印到另一枚玉印可互换位置；拨外齿可选开局顶位'],
    };
    const top = 58, h = 30 + info.lines.length * 17;
    ctx.fillStyle = pal.plaque; ctx.strokeStyle = pal.ink; ctx.lineWidth = 2;
    ctx.globalAlpha = 0.94 * ease(v.lift);
    roundRect(ctx, 16, top, W - 32, h, 10); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = ease(v.lift);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = pal.ink;
    ctx.font = `bold 13.5px ${FONT}`; ctx.fillText(info.title, 28, top + 9);
    if (info.tag) { ctx.fillStyle = pal.cinnabar; ctx.font = `bold 11px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText(info.tag, W - 28, top + 10); ctx.textAlign = 'left'; }
    ctx.font = `11.5px ${FONT}`; ctx.fillStyle = pal.ink;
    info.lines.forEach((line, k) => ctx.fillText(line, 28, top + 30 + k * 17, W - 56));
    ctx.restore();
    if (v.drag) {
      ctx.save(); ctx.globalAlpha = 0.92;
      if (v.drag.offer) {
        ctx.fillStyle = pal.medal; ctx.strokeStyle = pal.ink; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(v.drag.x, v.drag.y, 24, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        this.offerIcon(v.drag.offer, v.drag.x, v.drag.y, 32);
      } else if (v.drag.slot !== undefined) {
        this.medal(g, v.drag.slot, v.drag.x, v.drag.y, v, true);
      }
      ctx.restore();
    }
  }

  private offerIcon(o: Offer, x: number, y: number, size: number): void {
    const { ctx, pal } = this;
    if (o.kind === 'artifact') {
      const icon = this.img[ARTIFACTS[o.id].icon];
      if (icon) this.sprite(icon, x, y + size / 2, size);
      return;
    }
    const glyph = o.kind === 'mod' ? MODS[o.id].glyph : '诀';
    ctx.fillStyle = o.kind === 'mod' ? pal.gold : pal.jadeLight; ctx.strokeStyle = pal.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, size * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.ink; ctx.font = `bold ${Math.round(size * 0.42)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(glyph, x, y + 1);
  }

  // ───────────────────────── primitives ─────────────────────────
  /** 以底边中点为锚绘制精灵，size 为最长边。 */
  private sprite(img: HTMLImageElement, x: number, y: number, size: number): void {
    const s = size / Math.max(img.width, img.height);
    const w = img.width * s, h = img.height * s;
    this.ctx.drawImage(img, x - w / 2, y - h, w, h);
  }

  private flyingSword(x: number, y: number, ang: number, scale: number, gold = false): void {
    const { ctx, pal } = this;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(scale, scale);
    ctx.strokeStyle = pal.qi; ctx.globalAlpha = 0.6; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(-10, 0); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = gold ? pal.gold : pal.jadeLight; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-6, -2.2); ctx.lineTo(12, 0); ctx.lineTo(-6, 2.2); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.gold;
    ctx.fillRect(-8, -4, 2.5, 8); ctx.strokeRect(-8, -4, 2.5, 8);
    ctx.strokeStyle = pal.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(-13, 0); ctx.stroke();
    ctx.restore();
  }

  private flame(x: number, y: number, size: number): void {
    const { ctx, pal } = this;
    const shape = (k: number) => {
      ctx.beginPath(); ctx.moveTo(x - size * 0.3 * k, y);
      ctx.quadraticCurveTo(x - size * 0.42 * k, y - size * 0.55 * k, x - size * 0.02, y - size * k);
      ctx.quadraticCurveTo(x + size * 0.12 * k, y - size * 0.62 * k, x + size * 0.3 * k, y - size * 0.45 * k);
      ctx.quadraticCurveTo(x + size * 0.36 * k, y - size * 0.1 * k, x + size * 0.26 * k, y); ctx.closePath();
    };
    ctx.fillStyle = '#EE7A2B'; ctx.strokeStyle = pal.ink; ctx.lineWidth = Math.max(1, size * 0.06);
    shape(1); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#F7C948'; shape(0.55); ctx.fill();
  }

  private blob(kind: string, size: number, x = 0, y = 0): void {
    const { ctx, pal } = this;
    const color: Record<string, string> = { crow: '#2f2b33', bat: '#7c6c95', golem: '#8d8a80', banner: '#e9e3f0', boss: '#c4532f', hero: '#f4f1e8' };
    ctx.fillStyle = color[kind] ?? '#888'; ctx.strokeStyle = pal.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y - size / 2, size * 0.38, size * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  private ice(x: number, y: number, size: number): void {
    const { ctx } = this;
    ctx.save(); ctx.strokeStyle = '#5BA7D1'; ctx.lineWidth = 2; ctx.globalAlpha = 0.85;
    for (let k = 0; k < 3; k += 1) { const a = k * Math.PI / 3; ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * size * 0.18, y - Math.sin(a) * size * 0.18); ctx.lineTo(x + Math.cos(a) * size * 0.18, y + Math.sin(a) * size * 0.18); ctx.stroke(); }
    ctx.restore();
  }

  private stars(x: number, y: number, t: number): void {
    const { ctx, pal } = this;
    ctx.fillStyle = pal.gold; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1;
    for (let k = 0; k < 3; k += 1) { const a = t * 4 + k * 2.1; ctx.beginPath(); ctx.arc(x + Math.cos(a) * 12, y + Math.sin(a) * 4, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }

  private hpBar(x: number, y: number, w: number, frac: number, armor: number): void {
    const { ctx, pal } = this;
    ctx.fillStyle = pal.paper; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.2;
    roundRect(ctx, x - w / 2, y - 3, w, 5, 2.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = armor >= 2 ? pal.cinnabar : armor === 1 ? '#7e8a8f' : '#8d6aa8';
    roundRect(ctx, x - w / 2 + 1, y - 2, Math.max(0, (w - 2) * frac), 3, 1.5); ctx.fill();
  }

  private lockMark(x: number, y: number, size: number, t: number): void {
    const { ctx, pal } = this;
    const r = size * 0.55 + 4 + Math.sin(t * 6) * 1.5, l = 8;
    ctx.save(); ctx.strokeStyle = pal.cinnabar; ctx.lineWidth = 3; ctx.lineCap = 'square';
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ctx.beginPath(); ctx.moveTo(x + sx * r, y + sy * (r - l)); ctx.lineTo(x + sx * r, y + sy * r); ctx.lineTo(x + sx * (r - l), y + sy * r); ctx.stroke();
    }
    ctx.restore();
  }

  plaque(x: number, y: number, w: number, h: number, text: string, size: number, fill?: string): void {
    const { ctx, pal } = this;
    ctx.save();
    ctx.fillStyle = fill ?? pal.plaque; ctx.strokeStyle = pal.ink; ctx.lineWidth = pal.line * 0.8;
    roundRect(ctx, x, y, w, h, h / 2.6); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = pal.gold; ctx.lineWidth = 1.4; roundRect(ctx, x + 3, y + 3, w - 6, h - 6, h / 3.2); ctx.stroke();
    ctx.fillStyle = pal.ink; ctx.font = `bold ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }

  private chip(x: number, y: number, text: string, fill: string, hot = false): void {
    const { ctx, pal } = this;
    ctx.save();
    ctx.font = `bold 10px ${FONT}`;
    const w = ctx.measureText(text).width + 12;
    ctx.fillStyle = fill; ctx.strokeStyle = hot ? pal.cinnabar : pal.ink; ctx.lineWidth = hot ? 2 : 1.3;
    roundRect(ctx, x, y, w, 20, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = fill === pal.cinnabar ? '#fff' : pal.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, y + 10.5);
    ctx.restore();
  }

  private roundButton(x: number, y: number, r: number, text: string): void {
    const { ctx, pal } = this;
    ctx.fillStyle = pal.plaque; ctx.strokeStyle = pal.ink; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.ink; ctx.font = `bold 13px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1);
  }
}

export function offerName(o: Offer): string {
  return o.kind === 'artifact' ? ARTIFACTS[o.id].name : o.kind === 'mod' ? MODS[o.id].name : ARTS[o.id].name;
}

export function artifactInfo(id: ArtifactId): { title: string; lines: string[]; tag: string } {
  const def = ARTIFACTS[id];
  const tag = def.mode === 'auto' ? '自动 · 有灵即放' : def.mode === 'manual' ? '手动 · 红封蓄满点放' : '辅助 · 导灵';
  const lines = def.mode === 'support' || id === 'ladle' ? [def.tiers[0]] : def.tiers.map((t, k) => `${['青瓷', '哑金', '朱砂'][k]}：${t}`);
  return { title: def.name, lines, tag };
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
