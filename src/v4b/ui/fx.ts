// Juice: particles, shockwaves, lightning, brush stamps, KO'd corpses, falling greatswords, hit-stop, shake, flashes.
// Everything is hard-edged flat shapes with dark ink outlines (no blur / glow) so impacts read crisply.
import type { Sprite } from './assets.js';

export const INK = '#17121f';

interface Part {
  kind: 'spark' | 'ink' | 'shard' | 'ember' | 'snow' | 'dust' | 'petal';
  x: number; y: number; vx: number; vy: number; g: number; drag: number;
  life: number; max: number; size: number; color: string; rot: number; vr: number;
}
interface Ring { x: number; y: number; r0: number; r1: number; life: number; max: number; color: string; w: number; squash: number }
interface Bolt { pts: { x: number; y: number }[]; life: number; max: number; w: number; color: string }
interface Stamp { text: string; x: number; y: number; life: number; max: number; size: number; color: string; rot: number }
interface Corpse { sp: Sprite; x: number; y: number; vx: number; vy: number; rot: number; vr: number; s: number; life: number; max: number; flip: boolean }
interface Drop { x: number; y: number; s: number; life: number; max: number; tier: number; gold: boolean }
interface Orb { x0: number; y0: number; cx: number; cy: number; t: number; dur: number; done?: () => void; color: string }
interface Slash { x: number; y: number; r: number; a: number; life: number; max: number; color: string; w: number }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Fx {
  parts: Part[] = []; rings: Ring[] = []; bolts: Bolt[] = []; stamps: Stamp[] = [];
  corpses: Corpse[] = []; drops: Drop[] = []; orbs: Orb[] = []; slashes: Slash[] = [];
  trauma = 0; freeze = 0; slowT = 0;
  flash = { a: 0, color: '#fff' };
  vignette = 0; darken = 0;
  cutin = { t: 0, max: 0 };
  ox = 0; oy = 0;

  /** Hit-stop: the sim pauses but the screen keeps shaking and flashing. */
  stop(sec: number) { this.freeze = Math.max(this.freeze, sec); }
  shake(amount: number) { this.trauma = Math.min(1, this.trauma + amount); }
  flashScreen(color: string, a: number) { this.flash = { color, a: Math.max(a, this.flash.a) }; }

  burst(x: number, y: number, n: number, color: string, speed: number, kind: Part['kind'] = 'spark', size = 3) {
    for (let k = 0; k < n; k += 1) {
      const a = Math.random() * Math.PI * 2, v = speed * rnd(0.4, 1.1);
      this.parts.push({
        kind, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (kind === 'ink' || kind === 'shard' ? speed * 0.5 : 0),
        g: kind === 'spark' ? 0 : kind === 'ember' ? -60 : kind === 'snow' ? 30 : 700, drag: kind === 'spark' ? 5 : 1.5,
        life: 0, max: kind === 'spark' ? rnd(0.12, 0.28) : kind === 'ink' ? rnd(0.35, 0.7) : rnd(0.4, 0.9),
        size: size * rnd(0.6, 1.4), color, rot: Math.random() * 6, vr: rnd(-12, 12),
      });
    }
  }

  ring(x: number, y: number, r0: number, r1: number, dur: number, color: string, w: number, squash = 1) {
    this.rings.push({ x, y, r0, r1, life: 0, max: dur, color, w, squash });
  }

  bolt(x0: number, y0: number, x1: number, y1: number, w: number, color = '#fff6b0') {
    const pts = [{ x: x0, y: y0 }];
    const n = 9;
    for (let k = 1; k < n; k += 1) {
      const t = k / n;
      pts.push({ x: x0 + (x1 - x0) * t + rnd(-16, 16) * (1 - t * 0.5), y: y0 + (y1 - y0) * t + rnd(-6, 6) });
    }
    pts.push({ x: x1, y: y1 });
    this.bolts.push({ pts, life: 0, max: 0.22, w, color });
  }

  stamp(text: string, x: number, y: number, size: number, color = '#d8322a') {
    this.stamps.push({ text, x, y, life: 0, max: 0.9, size, color, rot: rnd(-0.18, 0.12) });
  }

  slash(x: number, y: number, r: number, color = '#f4fff8', w = 10) {
    this.slashes.push({ x, y, r, a: rnd(-0.6, 0.6), life: 0, max: 0.2, color, w });
  }

  corpse(sp: Sprite, x: number, y: number, s: number, power: number, flip: boolean) {
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.corpses.push({
      sp, x, y, s, flip, vx: dir * rnd(60, 160) * power, vy: -rnd(260, 420) * power,
      rot: 0, vr: dir * rnd(8, 18) * power, life: 0, max: 0.75,
    });
  }

  drop(x: number, y: number, s: number, dur: number, tier: number, gold = false) { this.drops.push({ x, y, s, life: 0, max: dur, tier, gold }); }

  orb(x0: number, y0: number, x1: number, y1: number, color: string, done?: () => void) {
    this.orbs.push({ x0, y0, cx: x1, cy: y1, t: 0, dur: rnd(0.45, 0.65), done, color });
  }

  update(dt: number) {
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.trauma * this.trauma * 14;
    this.ox = (Math.random() * 2 - 1) * s; this.oy = (Math.random() * 2 - 1) * s;
    this.flash.a = Math.max(0, this.flash.a - dt * 5);
    this.vignette = Math.max(0, this.vignette - dt * 2.2);
    this.darken = Math.max(0, this.darken - dt * 1.2);
    if (this.cutin.t > 0) this.cutin.t = Math.max(0, this.cutin.t - dt);
    if (this.slowT > 0) this.slowT -= dt;
    for (const p of this.parts) {
      p.life += dt; p.vy += p.g * dt; p.vx *= Math.exp(-p.drag * dt); p.vy *= Math.exp(-p.drag * dt * 0.3);
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    }
    this.parts = this.parts.filter(p => p.life < p.max);
    for (const r of this.rings) r.life += dt;
    this.rings = this.rings.filter(r => r.life < r.max);
    for (const b of this.bolts) b.life += dt;
    this.bolts = this.bolts.filter(b => b.life < b.max);
    for (const st of this.stamps) st.life += dt;
    this.stamps = this.stamps.filter(st => st.life < st.max);
    for (const sl of this.slashes) sl.life += dt;
    this.slashes = this.slashes.filter(sl => sl.life < sl.max);
    for (const c of this.corpses) { c.life += dt; c.vy += 1100 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt; }
    this.corpses = this.corpses.filter(c => c.life < c.max);
    for (const d of this.drops) d.life += dt;
    this.drops = this.drops.filter(d => d.life < d.max + 0.25);
    for (const o of this.orbs) { o.t += dt; if (o.t >= o.dur && o.done) { o.done(); o.done = undefined; } }
    this.orbs = this.orbs.filter(o => o.t < o.dur);
  }

  /** World-layer effects (drawn above enemies, below the wheel). */
  drawWorld(g: CanvasRenderingContext2D) {
    for (const d of this.drops) this.drawDrop(g, d);
    for (const c of this.corpses) {
      const k = c.life / c.max;
      g.save(); g.globalAlpha = 1 - k * k; g.translate(c.x, c.y); g.rotate(c.rot);
      const w = c.sp.w * c.s, h = c.sp.h * c.s;
      if (c.flip) g.scale(-1, 1);
      g.drawImage(k < 0.12 ? c.sp.white : c.sp.img, -w / 2, -h / 2, w, h);
      g.restore();
    }
    for (const r of this.rings) {
      const k = r.life / r.max, e = 1 - (1 - k) * (1 - k);
      const rr = r.r0 + (r.r1 - r.r0) * e;
      g.save(); g.translate(r.x, r.y); g.scale(1, r.squash);
      g.lineWidth = r.w * (1 - k) + 1; g.strokeStyle = INK; g.globalAlpha = 1 - k;
      g.beginPath(); g.arc(0, 0, rr, 0, Math.PI * 2); g.stroke();
      g.lineWidth = Math.max(0.5, r.w * (1 - k) - 2); g.strokeStyle = r.color;
      g.beginPath(); g.arc(0, 0, rr, 0, Math.PI * 2); g.stroke();
      g.restore();
    }
    for (const sl of this.slashes) {
      const k = sl.life / sl.max;
      g.save(); g.translate(sl.x, sl.y); g.rotate(sl.a); g.globalAlpha = 1 - k;
      const a0 = -1.3 + k * 0.6, a1 = 1.3 - k * 0.2;
      g.fillStyle = INK; this.crescent(g, sl.r + 3, a0, a1, sl.w + 4);
      g.fillStyle = sl.color; this.crescent(g, sl.r, a0, a1, sl.w);
      g.restore();
    }
    for (const b of this.bolts) {
      const k = b.life / b.max;
      if (k > 0.35 && k < 0.5) continue; // flicker
      g.save(); g.lineJoin = 'miter'; g.lineCap = 'round';
      g.globalAlpha = 1 - k * 0.6;
      for (const [w, col] of [[b.w + 6, INK], [b.w + 2, '#ffd23e'], [Math.max(1.5, b.w - 2), b.color]] as const) {
        g.lineWidth = w; g.strokeStyle = col; g.beginPath();
        b.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.stroke();
      }
      g.restore();
    }
    for (const p of this.parts) {
      const k = p.life / p.max;
      g.save(); g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      if (p.kind === 'spark') {
        const len = Math.hypot(p.vx, p.vy) * 0.045 + 2;
        const a = Math.atan2(p.vy, p.vx);
        g.translate(p.x, p.y); g.rotate(a);
        g.fillStyle = INK; g.fillRect(-len - 1, -p.size / 2 - 1, len + 2, p.size + 2);
        g.fillStyle = p.color; g.fillRect(-len, -p.size / 2, len, p.size);
      } else if (p.kind === 'ink' || p.kind === 'dust') {
        const r = p.size * (1 - k * 0.5);
        g.fillStyle = p.kind === 'ink' ? INK : p.color;
        g.beginPath(); g.arc(p.x, p.y, r + (p.kind === 'ink' ? 1.5 : 0), 0, Math.PI * 2); g.fill();
        if (p.kind === 'ink') { g.fillStyle = p.color; g.beginPath(); g.arc(p.x - r * 0.2, p.y - r * 0.2, r * 0.55, 0, Math.PI * 2); g.fill(); }
      } else if (p.kind === 'shard') {
        g.translate(p.x, p.y); g.rotate(p.rot);
        g.fillStyle = p.color; g.strokeStyle = INK; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-p.size, -p.size * 0.6); g.lineTo(p.size, -p.size * 0.2); g.lineTo(-p.size * 0.2, p.size); g.closePath(); g.fill(); g.stroke();
      } else if (p.kind === 'ember') {
        g.fillStyle = p.color; g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      } else if (p.kind === 'snow') {
        g.translate(p.x, p.y); g.rotate(p.rot); g.strokeStyle = p.color; g.lineWidth = 1.6;
        for (let a = 0; a < 3; a += 1) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-p.size, 0); g.lineTo(p.size, 0); g.stroke(); }
      } else if (p.kind === 'petal') {
        g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.color;
        g.beginPath(); g.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
    for (const o of this.orbs) {
      const t = o.t / o.dur, e = t * t;
      const mx = (o.x0 + o.cx) / 2 + (o.x0 < o.cx ? -60 : 60), my = Math.min(o.y0, o.cy) - 40;
      const x = (1 - e) * (1 - e) * o.x0 + 2 * (1 - e) * e * mx + e * e * o.cx;
      const y = (1 - e) * (1 - e) * o.y0 + 2 * (1 - e) * e * my + e * e * o.cy;
      g.fillStyle = INK; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = o.color; g.beginPath(); g.arc(x, y, 3.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x - 1, y - 1, 1.2, 0, Math.PI * 2); g.fill();
    }
  }

  /** Screen-layer effects (stamps, flashes, cut-in) drawn last. */
  drawScreen(g: CanvasRenderingContext2D, W: number, H: number, cut: Sprite | undefined) {
    if (this.darken > 0) { g.fillStyle = `rgba(8,6,14,${Math.min(0.55, this.darken)})`; g.fillRect(-20, -20, W + 40, H + 40); }
    if (this.cutin.t > 0) this.drawCutin(g, W, H, cut);
    for (const st of this.stamps) {
      const k = st.life / st.max;
      const sc = k < 0.12 ? 2.2 - (k / 0.12) * 1.2 : 1 + (k - 0.12) * 0.08;
      g.save(); g.translate(st.x, st.y); g.rotate(st.rot); g.scale(sc, sc);
      g.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
      g.font = `900 ${st.size}px "STKaiti","KaiTi","Kaiti SC","Noto Serif SC",serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round'; g.lineWidth = st.size * 0.16; g.strokeStyle = INK; g.strokeText(st.text, 0, 0);
      g.fillStyle = st.color; g.fillText(st.text, 0, 0);
      g.lineWidth = 2; g.strokeStyle = '#fff3dc'; g.strokeText(st.text, 0, 0);
      g.restore();
    }
    if (this.vignette > 0) {
      g.save(); g.globalAlpha = Math.min(1, this.vignette);
      g.strokeStyle = '#c4161c'; g.lineWidth = 26; g.strokeRect(-8, -8, W + 16, H + 16);
      g.restore();
    }
    if (this.flash.a > 0) { g.save(); g.globalAlpha = Math.min(0.85, this.flash.a); g.fillStyle = this.flash.color; g.fillRect(-20, -20, W + 40, H + 40); g.restore(); }
  }

  private crescent(g: CanvasRenderingContext2D, r: number, a0: number, a1: number, w: number) {
    g.beginPath(); g.arc(0, 0, r, a0, a1); g.arc(r * 0.18, 0, r - w, a1 - 0.08, a0 + 0.08, true); g.closePath(); g.fill();
  }

  private drawDrop(g: CanvasRenderingContext2D, d: Drop) {
    const k = Math.min(1, d.life / d.max);
    const fall = 1 - k;
    const len = (70 + d.tier * 30) * d.s, wid = (14 + d.tier * 5) * d.s;
    const y = d.y - fall * fall * 420;
    g.save();
    g.globalAlpha = d.life > d.max ? Math.max(0, 1 - (d.life - d.max) / 0.25) : 1;
    g.translate(d.x, y);
    // blade pointing down
    g.fillStyle = INK;
    g.beginPath(); g.moveTo(-wid / 2 - 3, -len - 3); g.lineTo(wid / 2 + 3, -len - 3); g.lineTo(wid / 2 + 3, -wid * 0.6); g.lineTo(0, 4); g.lineTo(-wid / 2 - 3, -wid * 0.6); g.closePath(); g.fill();
    g.fillStyle = d.gold ? '#ffd65a' : '#cfe9e0';
    g.beginPath(); g.moveTo(-wid / 2, -len); g.lineTo(wid / 2, -len); g.lineTo(wid / 2, -wid * 0.6); g.lineTo(0, 0); g.lineTo(-wid / 2, -wid * 0.6); g.closePath(); g.fill();
    g.fillStyle = d.gold ? '#e89a1c' : '#7fb8a6'; g.fillRect(0, -len, wid / 2, len - wid * 0.6);
    // guard + hilt
    g.fillStyle = INK; g.fillRect(-wid * 1.1 - 2, -len - 9 * d.s - 2, wid * 2.2 + 4, 9 * d.s + 4);
    g.fillStyle = '#d9a52b'; g.fillRect(-wid * 1.1, -len - 9 * d.s, wid * 2.2, 9 * d.s);
    g.fillStyle = INK; g.fillRect(-wid * 0.25 - 2, -len - 30 * d.s - 2, wid * 0.5 + 4, 22 * d.s + 2);
    g.fillStyle = '#b8261e'; g.fillRect(-wid * 0.25, -len - 30 * d.s, wid * 0.5, 21 * d.s);
    if (fall > 0.05) { // speed lines
      g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2;
      for (const ox of [-wid, 0, wid]) { g.beginPath(); g.moveTo(ox, -len - 40); g.lineTo(ox, -len - 40 - 120 * fall); g.stroke(); }
    }
    g.restore();
  }

  private drawCutin(g: CanvasRenderingContext2D, W: number, H: number, cut: Sprite | undefined) {
    const t = 1 - this.cutin.t / this.cutin.max; // 0 → 1
    const inK = Math.min(1, t / 0.18), outK = t > 0.8 ? (t - 0.8) / 0.2 : 0;
    const y = H * 0.36, h = 132;
    g.save();
    g.globalAlpha = 1 - outK;
    g.fillStyle = 'rgba(10,8,16,0.55)'; g.fillRect(0, 0, W, H);
    g.translate((1 - inK) * -W + outK * W, 0);
    g.beginPath(); g.moveTo(0, y - h / 2 + 14); g.lineTo(W, y - h / 2 - 10); g.lineTo(W, y + h / 2 - 14); g.lineTo(0, y + h / 2 + 10); g.closePath();
    g.fillStyle = '#b81f22'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
    g.save(); g.clip();
    g.strokeStyle = 'rgba(255,220,160,0.35)'; g.lineWidth = 2;
    for (let k = 0; k < 18; k += 1) { const ly = y - h / 2 + ((k * 37 + t * 900) % h); g.beginPath(); g.moveTo(0, ly); g.lineTo(W, ly - 14); g.stroke(); }
    if (cut) { const ch = h * 1.25, cw = cut.w * ch / cut.h; g.drawImage(cut.img, -20 + t * 26, y - ch / 2 + 6, cw, ch); }
    g.restore();
    g.font = '900 40px "STKaiti","KaiTi","Kaiti SC","Noto Serif SC",serif';
    g.textAlign = 'right'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 7; g.strokeStyle = INK; g.strokeText('诛邪剑雨', W - 18, y + 4);
    g.fillStyle = '#ffe9a8'; g.fillText('诛邪剑雨', W - 18, y + 4);
    g.font = '700 13px "Noto Sans SC",sans-serif'; g.lineWidth = 4; g.strokeText('丹田 · 本命底牌', W - 22, y + 38); g.fillStyle = '#fff'; g.fillText('丹田 · 本命底牌', W - 22, y + 38);
    g.restore();
  }
}
