// Battle renderer: dusk mountain path, enemies in perspective, hero, projectiles, fire arrays, the jade gear wheel and HUD.
import { ARTS, REALM_NAMES, WAVES, type ArtId } from '../core/data.js';
import { DANTIAN_MAX, SLOTS, WALL_MAX, type Enemy, type Game } from '../core/sim.js';
import type { ArtKey, Sprite } from './assets.js';
import { INK, type Fx } from './fx.js';
import { W, project, slotAngle, type Layout } from './layout.js';

export const TIER_COL = ['#5d5866', '#4fc7a0', '#f0b429', '#e8382e'];
export const TIER_DARK = ['#3a3542', '#1f7a5e', '#a8740a', '#9c1a14'];
export const KAI = '"STKaiti","KaiTi","Kaiti SC","Noto Serif SC",serif';
export const SANS = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';

export interface EnemyVis { flash: number; squash: number; shake: number }
export interface WheelUi { rot: number; lift: number; pressSlot: number; dragging: boolean; hoverSlot: number; tierPulse: number[]; readyPulse: number[]; danPulse: number }
export interface Bead { from: number; to: number; t: number }

export class Renderer {
  vis = new Map<number, EnemyVis>();
  heroKick = 0;
  frameKick = 0;
  constructor(public L: Layout, public art: Record<ArtKey, Sprite>) {}

  visOf(id: number): EnemyVis {
    let v = this.vis.get(id);
    if (!v) { v = { flash: 0, squash: 0, shake: 0 }; this.vis.set(id, v); }
    return v;
  }

  tick(dt: number, game: Game) {
    for (const [id, v] of this.vis) {
      v.flash = Math.max(0, v.flash - dt); v.squash = Math.max(0, v.squash - dt * 5); v.shake = Math.max(0, v.shake - dt * 4);
      if (!game.enemies.some(e => e.id === id)) this.vis.delete(id);
    }
    this.heroKick = Math.max(0, this.heroKick - dt * 4);
    this.frameKick = Math.max(0, this.frameKick - dt * 4);
  }

  enemyScreen(game: Game, e: Enemy) {
    const p = project(this.L, game.laneOf(e), e.z);
    const fly = e.def.flying ? (34 + Math.sin(game.t * 7 + e.born) * 5) * p.s : 0;
    const sp = this.art[`en-${e.kind}` as ArtKey];
    const w = e.def.size * p.s, h = sp ? (sp.h / sp.w) * w : w;
    return { x: p.x, y: p.y - fly, foot: p.y, s: p.s, w, h, cy: p.y - fly - h * 0.5 };
  }

  // ---------------- scene ----------------
  drawBackground(g: CanvasRenderingContext2D, t: number) {
    const { bg, H } = this.L;
    g.fillStyle = '#1b1530'; g.fillRect(0, 0, W, H);
    const im = this.art['bg-dusk'];
    if (im) g.drawImage(im.img, bg.x, bg.y, bg.w, bg.h);
    // drifting dusk petals for life
    g.save(); g.globalAlpha = 0.5; g.fillStyle = '#e8786a';
    for (let k = 0; k < 7; k += 1) {
      const x = ((k * 97 + t * (14 + k * 3)) % (W + 40)) - 20, y = 60 + ((k * 151 + t * 22) % (this.L.lineY - 40));
      g.beginPath(); g.ellipse(x, y, 3, 1.4, t + k, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  drawLanes(g: CanvasRenderingContext2D, game: Game) {
    // faint ink lane seams so the three roads read without UI clutter
    g.save(); g.strokeStyle = 'rgba(10,8,20,0.28)'; g.lineWidth = 1.5; g.setLineDash([6, 8]);
    for (const l of [0.5, 1.5]) {
      const a = project(this.L, l, 0.02), b = project(this.L, l, 1);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
    g.restore();
    // fire arrays
    for (const zn of game.zones) {
      const life = Math.min(1, zn.t / 0.15) * (zn.dur - zn.t < 0.3 ? (zn.dur - zn.t) / 0.3 : 1);
      const a = project(this.L, zn.lane - 0.46, zn.z0), b = project(this.L, zn.lane + 0.46, zn.z0);
      const c = project(this.L, zn.lane + 0.46, Math.min(1, zn.z1)), d = project(this.L, zn.lane - 0.46, Math.min(1, zn.z1));
      g.save(); g.globalAlpha = 0.16 * life; g.fillStyle = zn.tier >= 3 ? '#ff5a2a' : '#ff8a2a';
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(d.x, d.y); g.closePath(); g.fill();
      g.restore();
      const rows = Math.max(2, Math.round((zn.z1 - zn.z0) * 14));
      for (let r = 0; r <= rows; r += 1) for (const off of [-0.3, 0, 0.3]) {
        const zz = zn.z0 + (Math.min(1, zn.z1) - zn.z0) * (r / rows), sp = project(this.L, zn.lane + off, zz);
        g.fillStyle = 'rgba(20,8,6,0.35)'; g.beginPath(); g.ellipse(sp.x, sp.y, 9 * sp.s, 3 * sp.s, 0, 0, Math.PI * 2); g.fill();
        const z = zn.z0 + (Math.min(1, zn.z1) - zn.z0) * (r / rows);
        const p = project(this.L, zn.lane + off + Math.sin(r * 3.1 + off * 9) * 0.06, z);
        const fl = 0.75 + 0.35 * Math.sin(game.t * 18 + r * 2.3 + off * 13);
        this.flame(g, p.x, p.y, 20 * p.s * fl * life * (zn.tier >= 3 ? 1.3 : 1));
      }
    }
  }

  flame(g: CanvasRenderingContext2D, x: number, y: number, h: number) {
    if (h < 2) return;
    const w = h * 0.55;
    const shape = (s: number, dy: number) => {
      g.beginPath(); g.moveTo(x, y - h * s + dy);
      g.bezierCurveTo(x + w * s, y - h * 0.45 * s + dy, x + w * 0.9 * s, y + dy, x, y + dy);
      g.bezierCurveTo(x - w * 0.9 * s, y + dy, x - w * s, y - h * 0.45 * s + dy, x, y - h * s + dy);
    };
    g.fillStyle = INK; shape(1.12, 1.5); g.fill();
    g.fillStyle = '#ef4a23'; shape(1, 0); g.fill();
    g.fillStyle = '#ffb627'; shape(0.66, 0); g.fill();
    g.fillStyle = '#fff3b0'; shape(0.32, 0); g.fill();
  }

  drawLine(g: CanvasRenderingContext2D, game: Game) {
    const a = project(this.L, -0.75, 1), b = project(this.L, 2.75, 1);
    const y = a.y;
    const hurt = 1 - game.wall / WALL_MAX;
    // talisman rope barrier
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = INK; g.lineWidth = 7; g.beginPath(); g.moveTo(a.x, y); g.quadraticCurveTo(W / 2, y + 10, b.x, y); g.stroke();
    g.strokeStyle = hurt > 0.6 ? '#e8382e' : '#d9a52b'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(a.x, y); g.quadraticCurveTo(W / 2, y + 10, b.x, y); g.stroke();
    for (let k = 0; k < 9; k += 1) {
      const t = (k + 0.5) / 9, x = a.x + (b.x - a.x) * t, yy = y + Math.sin(t * Math.PI) * 5 + 2;
      const sw = Math.sin(game.t * 3 + k) * 0.12;
      g.save(); g.translate(x, yy); g.rotate(sw);
      g.fillStyle = INK; g.fillRect(-5.5, -1, 11, 19);
      g.fillStyle = k % 2 ? '#f4e2a1' : '#e9d38a'; g.fillRect(-4, 0, 8, 16);
      g.fillStyle = '#c0281f'; g.fillRect(-2.5, 3, 5, 2); g.fillRect(-1, 6, 2, 8);
      g.restore();
    }
    if (game.shield > 0) {
      g.globalAlpha = 0.35 + 0.25 * Math.min(1, game.shield / 20);
      g.fillStyle = '#7fe8d0';
      g.beginPath(); g.moveTo(a.x, y - 26); g.quadraticCurveTo(W / 2, y - 14, b.x, y - 26); g.lineTo(b.x, y); g.quadraticCurveTo(W / 2, y + 10, a.x, y); g.closePath(); g.fill();
      g.globalAlpha = 0.9; g.strokeStyle = '#c8fff2'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(a.x, y - 26); g.quadraticCurveTo(W / 2, y - 14, b.x, y - 26); g.stroke();
    }
    g.restore();
  }

  drawEnemies(g: CanvasRenderingContext2D, game: Game) {
    const list = [...game.enemies].sort((p, q) => p.z - q.z);
    for (const e of list) {
      const sc = this.enemyScreen(game, e);
      const sp = this.art[`en-${e.kind}` as ArtKey];
      const v = this.visOf(e.id);
      // ground shadow
      g.fillStyle = 'rgba(5,4,12,0.45)';
      g.beginPath(); g.ellipse(sc.x, sc.foot, sc.w * 0.36, sc.w * 0.09, 0, 0, Math.PI * 2); g.fill();
      const sq = v.squash;
      const sx = 1 + sq * 0.28, sy = 1 - sq * 0.22;
      let w = sc.w * sx, h = sc.h * sy;
      let dx = v.shake > 0 ? Math.sin(game.t * 90) * 4 * v.shake : 0;
      let dy = 0;
      if (!e.def.flying && e.freezeT <= 0 && e.stunT <= 0) dy = -Math.abs(Math.sin(game.t * (e.kind === 'golem' || e.kind === 'boss' ? 4 : 9) + e.born)) * 4 * sc.s;
      if (e.atWall) dx += Math.sin(game.t * 14 + e.born) * 3;
      const x = sc.x - w / 2 + dx, y = sc.y - h + dy;
      if (sp) {
        g.drawImage(sp.img, x, y, w, h);
        if (e.freezeT > 0) { g.save(); g.globalAlpha = 0.55; g.drawImage(sp.ice, x, y, w, h); g.restore(); this.iceBlock(g, x, y, w, h); }
        else if (e.slowT > 0) { g.save(); g.globalAlpha = 0.25; g.drawImage(sp.ice, x, y, w, h); g.restore(); }
        if (v.flash > 0) { g.save(); g.globalAlpha = Math.min(1, v.flash / 0.06); g.drawImage(sp.white, x, y, w, h); g.restore(); }
        if (e.vulnT > 0) { g.save(); g.globalAlpha = 0.3 + 0.2 * Math.sin(game.t * 12); g.drawImage(sp.white, x, y, w, h); g.restore(); }
      } else {
        g.fillStyle = '#333'; g.fillRect(x, y, w, h);
      }
      if (e.stunT > 0 && e.freezeT <= 0) this.stars(g, sc.x, y - 4, sc.s, game.t);
      // armor plate hint
      if (e.armor > 0) {
        const bx = sc.x + w * 0.32, by = y + h * 0.18, r = Math.max(5, 9 * sc.s);
        g.fillStyle = INK; g.beginPath(); g.moveTo(bx, by - r - 1.5); g.lineTo(bx + r + 1.5, by - r * 0.4); g.lineTo(bx, by + r + 2); g.lineTo(bx - r - 1.5, by - r * 0.4); g.closePath(); g.fill();
        g.fillStyle = e.armor >= 2 ? '#f0b429' : '#9aa3b5'; g.beginPath(); g.moveTo(bx, by - r); g.lineTo(bx + r, by - r * 0.4); g.lineTo(bx, by + r); g.lineTo(bx - r, by - r * 0.4); g.closePath(); g.fill();
        if (e.armor >= 2) { g.fillStyle = INK; g.fillRect(bx - 1, by - r * 0.5, 2, r); }
      }
      // HP bar for elites / damaged sturdy foes
      if ((e.def.elite || e.hp < e.maxHp) && e.maxHp >= 60) {
        const bw = Math.max(24, (e.kind === 'boss' ? 110 : 54) * Math.max(0.5, sc.s)), bh = e.kind === 'boss' ? 7 : 5;
        const bx = sc.x - bw / 2, by = y - bh - 4;
        g.fillStyle = INK; g.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
        g.fillStyle = '#3a2430'; g.fillRect(bx, by, bw, bh);
        g.fillStyle = e.kind === 'boss' ? '#e8382e' : '#f06b3c'; g.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), bh);
        if (e.kind === 'boss') for (const th of [0.25, 0.5, 0.75]) { g.fillStyle = INK; g.fillRect(bx + bw * th - 1, by, 2, bh); }
      }
      if (game.lockId === e.id) this.lockMark(g, x, y, w, h, game.t);
    }
  }

  iceBlock(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    g.save(); g.strokeStyle = '#d8fbff'; g.lineWidth = 2; g.globalAlpha = 0.9;
    g.beginPath(); g.moveTo(x + w * 0.1, y + h * 0.2); g.lineTo(x + w * 0.3, y + h * 0.05); g.lineTo(x + w * 0.75, y + h * 0.1); g.lineTo(x + w * 0.92, y + h * 0.4);
    g.lineTo(x + w * 0.85, y + h * 0.95); g.lineTo(x + w * 0.15, y + h * 0.95); g.closePath(); g.stroke();
    g.beginPath(); g.moveTo(x + w * 0.3, y + h * 0.3); g.lineTo(x + w * 0.42, y + h * 0.5); g.stroke();
    g.restore();
  }

  stars(g: CanvasRenderingContext2D, x: number, y: number, s: number, t: number) {
    for (let k = 0; k < 3; k += 1) {
      const a = t * 6 + k * 2.1, px = x + Math.cos(a) * 16 * s, py = y + Math.sin(a) * 5 * s;
      g.fillStyle = INK; g.beginPath(); g.arc(px, py, 4 * s + 1.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffe14a'; g.beginPath(); g.arc(px, py, 4 * s, 0, Math.PI * 2); g.fill();
    }
  }

  lockMark(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: number) {
    const pad = 6 + Math.sin(t * 8) * 2, L = Math.max(8, Math.min(w, h) * 0.22);
    const x0 = x - pad, y0 = y - pad, x1 = x + w + pad, y1 = y + h + pad;
    g.save(); g.lineCap = 'square';
    for (const [lw, col] of [[6, INK], [3, '#ff3b2f']] as const) {
      g.lineWidth = lw; g.strokeStyle = col; g.beginPath();
      g.moveTo(x0, y0 + L); g.lineTo(x0, y0); g.lineTo(x0 + L, y0);
      g.moveTo(x1 - L, y0); g.lineTo(x1, y0); g.lineTo(x1, y0 + L);
      g.moveTo(x1, y1 - L); g.lineTo(x1, y1); g.lineTo(x1 - L, y1);
      g.moveTo(x0 + L, y1); g.lineTo(x0, y1); g.lineTo(x0, y1 - L);
      g.stroke();
    }
    g.restore();
  }

  heroHand(lift: number) { return { x: this.L.heroX + 34, y: this.L.heroY - 62 - lift }; }

  drawHero(g: CanvasRenderingContext2D, t: number, lift: number) {
    const sp = this.art.hero; if (!sp) return;
    const w = 96 + this.heroKick * 10, h = sp.h / sp.w * w;
    const x = this.L.heroX - w / 2, y = this.L.heroY - h - lift + Math.sin(t * 2.2) * 1.5 + this.heroKick * 4;
    g.fillStyle = 'rgba(5,4,12,0.5)'; g.beginPath(); g.ellipse(this.L.heroX, this.L.heroY - lift - 2, 34, 7, 0, 0, Math.PI * 2); g.fill();
    g.drawImage(sp.img, x, y, w, h);
    if (this.heroKick > 0.5) { g.save(); g.globalAlpha = (this.heroKick - 0.5) * 2; g.drawImage(sp.white, x, y, w, h); g.restore(); }
  }

  drawProjectiles(g: CanvasRenderingContext2D, game: Game, lift: number) {
    const hand = this.heroHand(lift);
    for (const p of game.projs) {
      if (p.t < 0) continue;
      const e = game.enemies.find(o => o.id === p.targetId);
      const tp = e ? this.enemyScreen(game, e) : null;
      const pp = project(this.L, p.lane, p.z);
      const tx = tp ? tp.x : pp.x, ty = tp ? tp.cy : pp.y - 20;
      const k = Math.min(1, p.t / p.dur);
      const ease = k * k * (3 - 2 * k) * 0.3 + k * 0.7;
      const arc = Math.sin(k * Math.PI) * -40;
      const x = hand.x + (tx - hand.x) * ease, y = hand.y + (ty - hand.y) * ease + arc;
      const k2 = Math.max(0, k - 0.08), e2 = k2 * k2 * (3 - 2 * k2) * 0.3 + k2 * 0.7;
      const px = hand.x + (tx - hand.x) * e2, py = hand.y + (ty - hand.y) * e2 + Math.sin(k2 * Math.PI) * -40;
      const ang = Math.atan2(y - py, x - px);
      this.flySword(g, x, y, ang, p.tier, p.tier >= 3);
    }
  }

  flySword(g: CanvasRenderingContext2D, x: number, y: number, ang: number, tier: number, gold: boolean) {
    const len = 22 + tier * 4;
    g.save(); g.translate(x, y); g.rotate(ang);
    // trail
    g.fillStyle = gold ? 'rgba(255,214,90,0.55)' : 'rgba(150,255,215,0.55)';
    g.beginPath(); g.moveTo(-len * 0.4, -3); g.lineTo(-len * 2.6, 0); g.lineTo(-len * 0.4, 3); g.closePath(); g.fill();
    g.fillStyle = INK;
    g.beginPath(); g.moveTo(len * 0.62 + 3, 0); g.lineTo(-len * 0.1, -5.5); g.lineTo(-len * 0.1, 5.5); g.closePath(); g.fill();
    g.fillRect(-len * 0.5 - 2, -2.8, len * 0.42 + 2, 5.6); g.fillRect(-len * 0.14 - 2, -7.5, 5, 15);
    g.fillStyle = gold ? '#ffe27a' : '#a9f5d6';
    g.beginPath(); g.moveTo(len * 0.62, 0); g.lineTo(-len * 0.1, -3.6); g.lineTo(-len * 0.1, 3.6); g.closePath(); g.fill();
    g.fillStyle = gold ? '#d18a14' : '#2c9a76'; g.fillRect(-len * 0.1, 0, len * 0.6, 1.4);
    g.fillStyle = '#c9302a'; g.fillRect(-len * 0.5, -1.6, len * 0.36, 3.2);
    g.fillStyle = '#e0b03a'; g.fillRect(-len * 0.14, -6, 2.5, 12);
    g.restore();
  }

  // ---------------- qi streams + wheel ----------------
  framePos(lift: number) { return { x: this.L.cx, y: this.L.wheelY - this.L.ringR - lift }; }

  drawStreams(g: CanvasRenderingContext2D, game: Game, t: number, lift: number) {
    const f = this.framePos(lift);
    const tx = f.x, ty = f.y - 34;
    const rate = game.qiRate() / 34;
    const gold = game.realm >= 2;
    const ly = this.L.lineY - lift;
    const col = gold ? '#f6d36a' : '#58d6a8';
    const vis = Math.max(0, 1 - lift / 40);
    if (vis <= 0) return;
    type C = [number, number, number, number, number, number, number, number, number];
    const curves: C[] = [
      [-24, ly - 66, 50, ly - 78, 116, ty - 50, tx - 8, ty - 2, 1],
      [W + 24, ly - 66, W - 50, ly - 78, W - 116, ty - 50, tx + 8, ty - 2, 1],
      [W + 24, ly - 4, W - 46, ly - 22, W - 104, ty - 6, tx + 5, ty + 2, 0.6],
      [-24, ly - 120, 30, ly - 132, 104, ty - 80, tx - 4, ty - 4, 0.55],
    ];
    const pt = (c: C, u: number) => {
      const v = 1 - u;
      return { x: v * v * v * c[0] + 3 * v * v * u * c[2] + 3 * v * u * u * c[4] + u * u * u * c[6], y: v * v * v * c[1] + 3 * v * v * u * c[3] + 3 * v * u * u * c[5] + u * u * u * c[7] };
    };
    g.save();
    for (const c of curves) {
      const N = 26, left: { x: number; y: number }[] = [], right: { x: number; y: number }[] = [];
      for (let k = 0; k <= N; k += 1) {
        const u = k / N, p = pt(c, u), q = pt(c, Math.min(1, u + 0.01)), r0 = pt(c, Math.max(0, u - 0.01));
        const dx = q.x - r0.x, dy = q.y - r0.y, len = Math.hypot(dx, dy) || 1;
        const w = (0.8 + u * 4.2 + Math.sin(u * 14 - t * 5) * 0.6) * c[8] * (0.8 + Math.min(1.4, rate * 0.3));
        left.push({ x: p.x - dy / len * w, y: p.y + dx / len * w });
        right.push({ x: p.x + dy / len * w, y: p.y - dx / len * w });
      }
      const poly = () => { g.beginPath(); left.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); for (let i = right.length - 1; i >= 0; i -= 1) g.lineTo(right[i].x, right[i].y); g.closePath(); };
      g.globalAlpha = 0.92 * vis; g.lineJoin = 'round';
      const gi = g.createLinearGradient(c[0], c[1], c[6], c[7]);
      gi.addColorStop(0, 'rgba(23,18,31,0)'); gi.addColorStop(0.35, INK); gi.addColorStop(1, INK);
      const gc = g.createLinearGradient(c[0], c[1], c[6], c[7]);
      gc.addColorStop(0, gold ? 'rgba(246,211,106,0)' : 'rgba(88,214,168,0)'); gc.addColorStop(0.35, col); gc.addColorStop(1, col);
      g.strokeStyle = gi; g.lineWidth = 2.5; poly(); g.stroke();
      g.fillStyle = gc; poly(); g.fill();
      // flowing motes
      const n = Math.round(5 + rate * 2);
      for (let k = 0; k < n; k += 1) {
        const u = (k / n + t * (0.35 + rate * 0.12)) % 1, p = pt(c, u), r = (1.2 + u * 2.2) * c[8] + 0.6;
        g.globalAlpha = vis * Math.min(1, u * 3); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill();
      }
    }
    g.globalAlpha = vis;
    void ly;
    // vortex above the frame
    g.globalAlpha = vis;
    g.translate(tx, ty);
    g.fillStyle = INK; g.beginPath(); g.ellipse(0, 0, 18, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = game.realm >= 2 ? '#f6d36a' : '#58d6a8'; g.beginPath(); g.ellipse(0, 0, 15.5, 6, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 1.6;
    for (let k = 0; k < 3; k += 1) { const a = t * 7 + k * 2.1; g.beginPath(); g.ellipse(0, 0, 11, 4, 0, a, a + 1.4); g.stroke(); }
    g.restore();
  }

  drawWheel(g: CanvasRenderingContext2D, game: Game, ui: WheelUi, beads: Bead[], t: number, fx: Fx) {
    const L = this.L, cx = L.cx, cy = L.wheelY - ui.lift;
    // gear body
    g.save(); g.translate(cx, cy); g.rotate(ui.rot);
    const teeth = 15;
    g.beginPath();
    for (let k = 0; k < teeth; k += 1) {
      const a0 = (k / teeth) * Math.PI * 2, a1 = a0 + (Math.PI * 2) / teeth;
      const am = (a0 + a1) / 2;
      g.lineTo(Math.cos(a0) * L.gearR, Math.sin(a0) * L.gearR);
      g.lineTo(Math.cos(am - 0.1) * L.toothR, Math.sin(am - 0.1) * L.toothR);
      g.lineTo(Math.cos(am + 0.1) * L.toothR, Math.sin(am + 0.1) * L.toothR);
      g.lineTo(Math.cos(a1) * L.gearR, Math.sin(a1) * L.gearR);
    }
    g.closePath();
    g.fillStyle = INK; g.save(); g.translate(0, 4); g.fill(); g.restore();
    g.fillStyle = '#2f8a6c'; g.fill(); g.lineWidth = 3.5; g.strokeStyle = INK; g.stroke();
    g.fillStyle = '#3aa580'; g.beginPath(); g.arc(0, 0, L.gearR - 7, 0, Math.PI * 2); g.fill();
    g.lineWidth = 2; g.strokeStyle = '#1e5e49'; g.stroke();
    g.fillStyle = '#2b7d62'; g.beginPath(); g.arc(0, 0, L.ringR + L.slotR + 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#8fe0c0'; g.lineWidth = 1.5; g.setLineDash([3, 6]); g.beginPath(); g.arc(0, 0, L.ringR, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    // cloud scroll motifs between slots
    g.strokeStyle = '#7fd4b4'; g.lineWidth = 2;
    for (let i = 0; i < SLOTS; i += 1) {
      const a = i * (Math.PI * 2 / 5) + Math.PI * 2 / 10 - Math.PI / 2;
      const r = L.ringR + 2;
      g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, 5, a, a + 4); g.stroke();
    }
    g.restore();

    // gold frame (fixed, 12 o'clock)
    const f = this.framePos(ui.lift);
    const fk = this.frameKick;
    g.save(); g.translate(f.x, f.y); g.scale(1 + fk * 0.12, 1 + fk * 0.12);
    const fr = L.slotR + 10;
    g.fillStyle = INK; this.frameShape(g, fr + 3.5); g.fill();
    g.fillStyle = '#e9b23c'; this.frameShape(g, fr); g.fill();
    g.fillStyle = '#b7811c'; this.frameShape(g, fr - 4); g.fill();
    g.fillStyle = '#2b7d62'; g.beginPath(); g.arc(0, 0, fr - 6, 0, Math.PI * 2); g.fill();
    g.restore();

    // overflow beads along the rim
    for (const b of beads) {
      const a0 = slotAngle(ui.rot, b.from), a1n = slotAngle(ui.rot, b.to);
      let d = a1n - a0; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      const a = a0 + d * b.t, r = L.ringR + 4;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffcf3d'; g.beginPath(); g.arc(x, y, 4.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e8382e'; g.beginPath(); g.arc(x + 1, y + 1, 2, 0, Math.PI * 2); g.fill();
    }

    // slots
    for (let i = 0; i < SLOTS; i += 1) {
      const a = slotAngle(ui.rot, i);
      const x = cx + Math.cos(a) * L.ringR, y = cy + Math.sin(a) * L.ringR;
      this.drawSlot(g, game, i, x, y, ui, t);
    }
    // dantian
    this.drawDantian(g, game, cx, cy, ui, t);
    void fx;
  }

  frameShape(g: CanvasRenderingContext2D, r: number) {
    g.beginPath();
    const n = 8;
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * Math.PI * 2 - Math.PI / 2;
      const a2 = a + Math.PI / n;
      g.lineTo(Math.cos(a) * r * 1.08, Math.sin(a) * r * 1.08);
      g.lineTo(Math.cos(a2) * r * 0.93, Math.sin(a2) * r * 0.93);
    }
    g.closePath();
  }

  segRing(g: CanvasRenderingContext2D, x: number, y: number, r: number, w: number, tier: number, part: number) {
    const gap = 0.16, seg = (Math.PI * 2) / 3;
    for (let k = 0; k < 3; k += 1) {
      const a0 = -Math.PI / 2 + k * seg + gap / 2, a1 = a0 + seg - gap;
      g.lineCap = 'butt';
      g.lineWidth = w + 3; g.strokeStyle = INK; g.beginPath(); g.arc(x, y, r, a0 - 0.03, a1 + 0.03); g.stroke();
      g.lineWidth = w; g.strokeStyle = '#4a4352'; g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke();
      if (k < tier) { g.strokeStyle = TIER_COL[tier]; g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke(); }
      else if (k === tier && part > 0) {
        g.strokeStyle = TIER_COL[Math.min(3, tier + 1)]; g.globalAlpha = 0.75;
        g.beginPath(); g.arc(x, y, r, a0, a0 + (a1 - a0) * part); g.stroke(); g.globalAlpha = 1;
      }
    }
  }

  drawSlot(g: CanvasRenderingContext2D, game: Game, i: number, x: number, y: number, ui: WheelUi, t: number) {
    const s = game.slots[i], r = this.L.slotR;
    const tier = s.art ? game.tierOf(i) : 0;
    const cap = game.capOf(i);
    const part = s.art ? Math.min(1, (s.charge - tier * cap) / cap) : 0;
    const pressed = ui.pressSlot === i ? 0.9 : 1;
    const pulse = ui.tierPulse[i] ?? 0;
    const sc = pressed * (1 + pulse * 0.18) * (ui.hoverSlot === i ? 1.12 : 1);
    g.save(); g.translate(x, y); g.scale(sc, sc);
    if (pulse > 0) { g.fillStyle = TIER_COL[tier]; g.globalAlpha = pulse * 0.8; g.beginPath(); g.arc(0, 0, r + 9 + (1 - pulse) * 10, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; }
    g.fillStyle = INK; g.beginPath(); g.arc(0, 2.5, r + 1.8, 0, Math.PI * 2); g.fill();
    g.fillStyle = s.art ? '#f3ecdc' : '#4a4352'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = s.art ? '#ddd2bb' : '#3a3542'; g.beginPath(); g.arc(0, 2, r - 4, 0, Math.PI); g.fill();
    g.lineWidth = 2.5; g.strokeStyle = INK; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
    if (s.art) {
      const ic = this.art[`ic-${s.art}` as ArtKey];
      if (ic) { const m = r * 1.32, k = Math.min(m / ic.w, m / ic.h); g.drawImage(ic.img, -ic.w * k / 2, -ic.h * k / 2 - 3, ic.w * k, ic.h * k); }
      // name plate
      g.font = `800 9.5px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const name = ARTS[s.art].short;
      g.fillStyle = INK; g.fillRect(-15, r - 10, 30, 13);
      g.fillStyle = '#fff6e2'; g.fillText(name, 0, r - 3.2);
    } else {
      g.fillStyle = '#7d7488'; g.font = `700 10px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('空窍', 0, 0);
    }
    this.segRing(g, 0, 0, r + 5.5, 5, tier, part);
    // mod badge
    if (s.mod) {
      const MOD_CH: Record<string, string> = { shallow: '浅', abyss: '渊', twin: '溢', lock: '锁', burst: '破', backflow: '回' };
      g.fillStyle = INK; g.beginPath(); g.arc(r - 2, r - 4, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#7b5cd6'; g.beginPath(); g.arc(r - 2, r - 4, 6.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = `800 8.5px ${SANS}`; g.fillText(MOD_CH[s.mod], r - 2, r - 3.6);
    }
    // red seal for manual
    if (game.kindOf(i) === 'manual') {
      const ready = game.canRelease(i);
      const rp = ui.readyPulse[i] ?? 0;
      const wob = ready ? Math.sin(t * 16) * 0.22 : 0;
      const lift = ready ? 5 + Math.sin(t * 8) * 1.5 : 0;
      g.save(); g.translate(-r + 2, -r + 2 - lift); g.rotate(-0.35 + wob); g.scale(1 + rp * 0.5, 1 + rp * 0.5);
      g.fillStyle = INK; g.fillRect(-9, -11, 18, 22);
      g.fillStyle = ready ? '#e8261c' : '#9c3530'; g.fillRect(-7.5, -9.5, 15, 19);
      g.fillStyle = '#fff3dc'; g.font = `900 12px ${KAI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('封', 0, 0.5);
      g.restore();
      if (ready) {
        const k = (t * 1.6) % 1;
        g.strokeStyle = TIER_COL[tier]; g.globalAlpha = 1 - k; g.lineWidth = 3;
        g.beginPath(); g.arc(0, 0, r + 9 + k * 12, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
      }
    }
    g.restore();
  }

  drawDantian(g: CanvasRenderingContext2D, game: Game, x: number, y: number, ui: WheelUi, t: number) {
    const r = this.L.danR;
    const full = game.dantian >= DANTIAN_MAX;
    const sc = (ui.pressSlot === 99 ? 0.9 : 1) * (1 + ui.danPulse * 0.2) * (full ? 1 + Math.sin(t * 9) * 0.05 : 1);
    g.save(); g.translate(x, y); g.scale(sc, sc);
    g.fillStyle = INK; g.beginPath(); g.arc(0, 2.5, r + 2, 0, Math.PI * 2); g.fill();
    g.fillStyle = full ? '#ffe7a3' : '#f3ecdc'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.lineWidth = 2.5; g.strokeStyle = INK; g.stroke();
    const ic = this.art['ic-dantian'];
    if (ic) { const m = r * 1.3, k = Math.min(m / ic.w, m / ic.h); g.drawImage(ic.img, -ic.w * k / 2, -ic.h * k / 2 - 3, ic.w * k, ic.h * k); }
    g.font = `800 9px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = INK; g.fillRect(-14, r - 9, 28, 12); g.fillStyle = '#fff6e2'; g.fillText(full ? '掀底牌' : '丹田', 0, r - 2.8);
    const tier = Math.floor(game.dantian / 100 + 1e-9);
    this.segRing(g, 0, 0, r + 5, 4.5, Math.min(3, tier), tier >= 3 ? 0 : (game.dantian % 100) / 100);
    if (full) {
      const k = (t * 1.4) % 1;
      g.strokeStyle = '#ffd23e'; g.globalAlpha = 1 - k; g.lineWidth = 4;
      g.beginPath(); g.arc(0, 0, r + 8 + k * 16, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
    }
    g.restore();
  }

  // ---------------- HUD ----------------
  drawHud(g: CanvasRenderingContext2D, game: Game, combo: { n: number; punch: number }, t: number) {
    const wave = WAVES[game.waveIdx];
    // wave plate
    g.save();
    g.fillStyle = INK; this.plate(g, 8, 10, 132, 34);
    g.fillStyle = '#b81f22'; this.plate(g, 10, 12, 128, 30);
    g.font = `900 17px ${KAI}`; g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = '#ffe9b8'; g.fillText(`第${game.waveIdx + 1}波`, 18, 27.5);
    g.font = `700 11px ${SANS}`; g.fillStyle = '#ffd7c0'; g.fillText(`/${WAVES.length} ${wave.name}`, 66, 28);
    // gate hp
    const hx = 12, hy = 48, hw = 124, hh = 9;
    g.fillStyle = INK; g.fillRect(hx - 2, hy - 2, hw + 4, hh + 4);
    g.fillStyle = '#3a2430'; g.fillRect(hx, hy, hw, hh);
    const k = Math.max(0, game.wall / WALL_MAX);
    g.fillStyle = k > 0.5 ? '#4fc7a0' : k > 0.25 ? '#f0b429' : '#e8382e'; g.fillRect(hx, hy, hw * k, hh);
    if (game.shield > 0) { g.fillStyle = '#9ff5e2'; g.fillRect(hx, hy, Math.min(hw, hw * game.shield / WALL_MAX), 3); }
    g.font = `800 9px ${SANS}`; g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText('山门', hx + 3, hy + 5);
    // realm tag
    g.fillStyle = INK; g.fillRect(144, 14, 40, 24);
    g.fillStyle = game.realm >= 2 ? '#e9b23c' : game.realm >= 1 ? '#4fc7a0' : '#cfc6b4'; g.fillRect(146, 16, 36, 20);
    g.font = `900 12px ${KAI}`; g.fillStyle = INK; g.textAlign = 'center'; g.fillText(REALM_NAMES[game.realm], 164, 26.5);
    // mantras
    let mx = 12;
    for (const m of game.mantras) {
      const ch = { volley: '齐', tricolor: '鸣', lockback: '灌', thick: '粗', surge: '涌', still: '静' }[m];
      const on = (m === 'tricolor' && game.tricolorOn()) || (m === 'thick' && game.thickT > 0) || (m === 'still' && game.t - game.lastRotT > 3);
      g.fillStyle = INK; g.beginPath(); g.arc(mx + 8, 72, 9.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = on ? '#ffd23e' : '#7b5cd6'; g.beginPath(); g.arc(mx + 8, 72, 8, 0, Math.PI * 2); g.fill();
      g.fillStyle = on ? INK : '#fff'; g.font = `800 9.5px ${SANS}`; g.textAlign = 'center'; g.fillText(ch, mx + 8, 72.5);
      mx += 22;
    }
    g.restore();
    // combo
    if (combo.n >= 3) {
      const sc = 1 + combo.punch * 0.45;
      g.save(); g.translate(W - 58, 150); g.rotate(-0.08); g.scale(sc, sc);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      g.font = `900 30px ${KAI}`;
      g.lineWidth = 7; g.strokeStyle = INK; g.strokeText(String(combo.n), 0, 0);
      g.fillStyle = combo.n >= 50 ? '#ff4a3a' : combo.n >= 20 ? '#ffc13a' : '#fff3dc'; g.fillText(String(combo.n), 0, 0);
      g.font = `900 13px ${KAI}`; g.lineWidth = 4; g.strokeText('连斩', 0, 22); g.fillStyle = '#ffe9b8'; g.fillText('连斩', 0, 22);
      g.restore();
    }
    void t;
  }

  plate(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    const c = 6;
    g.beginPath(); g.moveTo(x + c, y); g.lineTo(x + w - c, y); g.lineTo(x + w, y + h / 2); g.lineTo(x + w - c, y + h); g.lineTo(x + c, y + h); g.lineTo(x, y + h / 2); g.closePath(); g.fill();
  }

  button(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string, opt: { fill?: string; color?: string; size?: number; pressed?: boolean } = {}) {
    const p = opt.pressed ? 2 : 0;
    g.fillStyle = INK; this.round(g, x, y + 3, w, h, 9); g.fill();
    g.fillStyle = opt.fill ?? '#e9b23c'; this.round(g, x, y + p, w, h - 1, 9); g.fill();
    g.lineWidth = 2.5; g.strokeStyle = INK; g.stroke();
    g.font = `900 ${opt.size ?? 16}px ${KAI}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = opt.color ?? INK; g.fillText(label, x + w / 2, y + h / 2 + p + 1);
  }

  round(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  iconOf(id: ArtId | 'dantian') { return this.art[`ic-${id}` as ArtKey]; }
}
