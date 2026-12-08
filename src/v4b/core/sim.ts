// V4-B「墨焰聚灵」pure battle simulation. No DOM: the UI feeds pointer intents and reads `events` each frame.
import {
  ARTS, ENEMIES, EVOS, MANTRAS, MODS, REALM_AFTER, WAVES,
  type ArtId, type EnemyDef, type EnemyKind, type EvoId, type MantraId, type ModId,
} from './data.js';

export const SLOTS = 5;
export const CAP = 100;
export const BASE_QI = 34;
export const DANTIAN_MAX = 300;
export const WALL_MAX = 100;
/** Auto 法宝 only fire at foes past this depth (0 = horizon, 1 = gate); locks and manual skills reach anywhere. */
export const AUTO_RANGE = 0.5;

export interface Slot { art: ArtId | null; mod: ModId | null; charge: number; cd: number; ready: boolean }

export interface Enemy {
  id: number; kind: EnemyKind; def: EnemyDef; lane: number; jx: number; z: number;
  hp: number; maxHp: number; armor: number;
  slowT: number; freezeT: number; stunT: number; vulnT: number;
  atWall: boolean; summonT: number; roars: number; pauseT: number; dead: boolean; born: number;
}

export interface Projectile {
  id: number; art: ArtId | 'dantian'; tier: number; targetId: number; lane: number; z: number;
  t: number; dur: number; dmg: number; pierce: number; knock: number; passLane: boolean; slot: number;
}

export interface Zone { id: number; lane: number; z0: number; z1: number; t: number; dur: number; dps: number; pierce: number; tick: number; tier: number }

export type Src = ArtId | 'dantian' | 'zone';
export type Ev =
  | { type: 'shot'; art: ArtId; tier: number; slot: number; projId: number; targetId: number }
  | { type: 'hit'; id: number; lane: number; z: number; dmg: number; blocked: boolean; heavy: number; src: Src }
  | { type: 'kill'; id: number; kind: EnemyKind; lane: number; z: number; byLock: boolean; src: Src }
  | { type: 'cast'; art: ArtId; tier: number; slot: number; free: boolean; targets: { id: number; lane: number; z: number }[] }
  | { type: 'strike'; art: ArtId | 'dantian'; tier: number; lane: number; z: number; id: number }
  | { type: 'tier'; slot: number; tier: number; up: boolean }
  | { type: 'ready'; slot: number }
  | { type: 'overflow'; from: number; to: number }
  | { type: 'wall'; dmg: number; lane: number; kamikaze: boolean }
  | { type: 'spawn'; id: number; kind: EnemyKind }
  | { type: 'zone'; zoneId: number; tier: number }
  | { type: 'dantian'; phase: 'start' | 'end' }
  | { type: 'dantianReady' }
  | { type: 'roar'; id: number }
  | { type: 'summon'; id: number; lane: number; z: number }
  | { type: 'shield'; amount: number }
  | { type: 'waveClear'; wave: number }
  | { type: 'realm'; realm: number }
  | { type: 'won' } | { type: 'lost' };

export type Offer =
  | { kind: 'art'; id: ArtId } | { kind: 'mod'; id: ModId } | { kind: 'mantra'; id: MantraId } | { kind: 'evo'; id: EvoId };

export interface Settings { manualGate: 'any' | 'full'; overflowMode: 'full' | 'each' }

interface Delayed { at: number; run: () => void }

export function rand(state: { seed: number }): number {
  state.seed = (state.seed + 0x6d2b79f5) >>> 0;
  let t = state.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const wrap = (i: number) => ((i % SLOTS) + SLOTS) % SLOTS;
const TIER_DMG = [0, 1, 1, 1];

export class Game {
  rng: { seed: number };
  settings: Settings;
  t = 0; waveIdx = 0; waveT = 0;
  phase: 'fight' | 'break' | 'won' | 'lost' = 'fight';
  slots: Slot[];
  top = 0;
  dantian = 0;
  dantianBusy = 0;
  realm = 0;
  evo: EvoId | null = null;
  mantras: MantraId[] = [];
  wall = WALL_MAX; shield = 0;
  enemies: Enemy[] = [];
  projs: Projectile[] = [];
  zones: Zone[] = [];
  lockId: number | null = null;
  nextId = 1;
  spawnQ: { at: number; kind: EnemyKind; lane: number }[] = [];
  delayed: Delayed[] = [];
  killTimes: number[] = [];
  thickT = 0; lastRotT = 0; echoT = 0;
  combo = 0; comboT = 0;
  overflowAcc: [number, number] = [0, 0];
  offers: Offer[] = [];
  picked = false;
  events: Ev[] = [];
  stats = { kills: 0, casts: 0, maxCombo: 0, dantian: 0, wallLost: 0 };

  constructor(seed = 1, settings: Settings = { manualGate: 'any', overflowMode: 'full' }) {
    this.rng = { seed: seed >>> 0 || 1 };
    this.settings = settings;
    const s = (art: ArtId | null): Slot => ({ art, mod: null, charge: 0, cd: 0, ready: false });
    this.slots = [s('sword'), s('fire'), s('thunder'), s('bell'), s('greatsword')];
    this.startWave(0);
  }

  // ---------- slot helpers ----------
  capOf(i: number) { const m = this.slots[i].mod; return CAP * (m === 'shallow' ? 0.5 : m === 'abyss' ? 2 : 1); }
  tierOf(i: number) { return Math.min(3, Math.floor(this.slots[i].charge / this.capOf(i) + 1e-9)); }
  frac(i: number) { return this.slots[i].charge / (3 * this.capOf(i)); }
  kindOf(i: number): 'auto' | 'manual' | null {
    const s = this.slots[i]; if (!s.art) return null;
    const d = ARTS[s.art];
    if (d.kind === 'auto' && !d.support && s.mod === 'lock') return 'manual';
    return d.kind;
  }
  gateOf(i: number) { const s = this.slots[i]; if (s.art && ARTS[s.art].support) return 1; return this.settings.manualGate === 'full' ? 3 : 1; }
  canRelease(i: number) { return this.phase === 'fight' && this.kindOf(i) === 'manual' && this.tierOf(i) >= this.gateOf(i); }
  tricolorOn() {
    if (!this.mantras.includes('tricolor')) return false;
    const seen = new Set<number>();
    for (let i = 0; i < SLOTS; i += 1) if (this.slots[i].art) seen.add(this.tierOf(i));
    return seen.has(1) && seen.has(2) && seen.has(3);
  }
  mult(i: number) {
    const m = this.slots[i].mod;
    return (m === 'shallow' ? 0.85 : m === 'abyss' ? 1.7 : 1) * (this.realm >= 2 ? 1.3 : 1) * (this.tricolorOn() ? 1.5 : 1);
  }
  qiRate() {
    let r = BASE_QI * (this.realm >= 2 ? 2 : 1);
    if (this.thickT > 0) r *= 2;
    if (this.mantras.includes('still') && this.t - this.lastRotT > 3) r *= 2;
    return r;
  }

  // ---------- player intents ----------
  setTop(i: number) {
    i = wrap(i);
    if (i === this.top) return;
    this.top = i; this.lastRotT = this.t;
    if (this.mantras.includes('surge') && this.phase === 'fight') this.addCharge(i, 14, true);
  }

  lock(id: number | null) { this.lockId = id; }

  release(i: number): boolean {
    if (!this.canRelease(i)) return false;
    this.castManual(i, this.tierOf(i), false);
    return true;
  }

  releaseDantian(): boolean {
    if (this.phase !== 'fight' || this.dantian < DANTIAN_MAX || this.dantianBusy > 0) return false;
    this.dantian = 0; this.dantianBusy = 1.9; this.stats.dantian += 1;
    this.events.push({ type: 'dantian', phase: 'start' });
    const power = 110 * (this.realm >= 2 ? 1.6 : this.realm >= 1 ? 1.25 : 1);
    for (let k = 0; k < 16; k += 1) {
      this.later(0.55 + k * 0.065, () => {
        const alive = this.enemies.filter(e => !e.dead && e.z > 0.02);
        const e = alive.length ? alive[Math.floor(rand(this.rng) * alive.length)] : null;
        const lane = e ? this.laneOf(e) : Math.floor(rand(this.rng) * 3);
        const z = e ? e.z : 0.3 + rand(this.rng) * 0.6;
        this.events.push({ type: 'strike', art: 'dantian', tier: 3, lane, z, id: e?.id ?? 0 });
        for (const o of this.enemies) if (!o.dead && Math.abs(this.laneOf(o) - lane) < 0.7 && Math.abs(o.z - z) < 0.12) this.hit(o, power, 3, 'dantian', 0.03, 0.4, 2);
      });
    }
    this.later(1.65, () => {
      for (const o of [...this.enemies]) if (!o.dead) this.hit(o, power * 1.4, 3, 'dantian', 0.1, 1, 3);
      if (this.evo === 'raise') for (let i = 0; i < SLOTS; i += 1) if (this.slots[i].art) this.addCharge(i, this.capOf(i), false);
      this.events.push({ type: 'dantian', phase: 'end' });
    });
    return true;
  }

  // ---------- break phase ----------
  applyOffer(idx: number, slot: number | null): boolean {
    if (this.phase !== 'break' || this.picked) return false;
    const o = this.offers[idx]; if (!o) return false;
    if (o.kind === 'art' || o.kind === 'mod') {
      if (slot === null || slot < 0 || slot >= SLOTS) return false;
      const s = this.slots[slot];
      if (o.kind === 'art') { s.art = o.id; s.charge = 0; s.cd = 0; s.ready = false; }
      else s.mod = o.id;
      if (s.charge > 3 * this.capOf(slot)) s.charge = 3 * this.capOf(slot);
    } else if (o.kind === 'mantra') this.mantras.push(o.id);
    else this.evo = o.id;
    this.picked = true;
    return true;
  }

  swapSlots(a: number, b: number) {
    if (this.phase !== 'break' || a === b) return;
    [this.slots[a], this.slots[b]] = [this.slots[b], this.slots[a]];
  }

  nextWave() {
    if (this.phase !== 'break') return;
    if (!this.picked && this.offers[0]?.kind === 'evo') this.evo = this.offers[0].id; // evolution is mandatory
    this.startWave(this.waveIdx + 1);
  }

  debugJindan() {
    if (this.realm < 2) { this.realm = 2; this.evo = this.evo ?? 'raise'; this.events.push({ type: 'realm', realm: 2 }); }
    this.dantian = DANTIAN_MAX;
  }

  // ---------- simulation ----------
  step(dt: number) {
    if (this.phase !== 'fight') return;
    this.t += dt; this.waveT += dt;
    if (this.dantianBusy > 0) this.dantianBusy -= dt;
    if (this.thickT > 0) this.thickT -= dt;
    if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; }

    for (let k = this.delayed.length - 1; k >= 0; k -= 1) {
      const d = this.delayed[k];
      if (d.at <= this.t) { this.delayed.splice(k, 1); d.run(); }
    }

    while (this.spawnQ.length && this.spawnQ[0].at <= this.waveT) {
      const s = this.spawnQ.shift()!;
      this.spawn(s.kind, s.lane, 0);
    }

    // 天地灵丝 → 12 点金框
    const rate = this.qiRate();
    const top = this.slots[this.top];
    if (top.art === 'pipe') {
      this.addCharge(this.top + 2, rate * dt * 0.75, false);
      this.addCharge(this.top + 3, rate * dt * 0.75, false);
    } else this.addCharge(this.top, rate * dt, true);
    if (this.evo === 'spring') { this.addCharge(this.top + 2, rate * dt * 0.3, false); this.addCharge(this.top + 3, rate * dt * 0.3, false); }
    this.addDantian(dt * 2);

    // 法宝
    for (let i = 0; i < SLOTS; i += 1) {
      const s = this.slots[i];
      if (!s.art) continue;
      const kind = this.kindOf(i);
      if (kind === 'auto' && !ARTS[s.art].support) {
        const tier = this.tierOf(i);
        if (tier < 1) continue;
        s.cd -= dt;
        if (s.cd <= 0) {
          const fired = this.fireAuto(i, tier, 1);
          if (fired) {
            s.cd = AUTO[s.art as AutoArt].interval[tier - 1];
            if (i !== this.top) this.drain(i, AUTO[s.art as AutoArt].cost);
          } else s.cd = 0.05;
        }
      } else if (kind === 'manual') {
        const r = this.canRelease(i);
        if (r && !s.ready) this.events.push({ type: 'ready', slot: i });
        s.ready = r;
      }
    }
    if (this.evo === 'echo') {
      this.echoT += dt;
      if (this.echoT >= 12) {
        let best = -1, bt = 0;
        for (let i = 0; i < SLOTS; i += 1) {
          const s = this.slots[i];
          if (this.kindOf(i) === 'manual' && s.art && !ARTS[s.art].support && this.tierOf(i) > bt) { bt = this.tierOf(i); best = i; }
        }
        if (best >= 0 && this.enemies.length) { this.castManual(best, bt, true); this.echoT = 0; }
      }
    }

    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.enemies = this.enemies.filter(e => !e.dead);
    if (this.lockId !== null && !this.enemies.some(e => e.id === this.lockId)) this.lockId = null;

    if (this.wall <= 0) {
      this.wall = 0; this.phase = 'lost'; this.events.push({ type: 'lost' });
      return;
    }
    if (!this.spawnQ.length && !this.enemies.length && !this.projs.length && !this.delayed.length && this.dantianBusy <= 0) this.clearWave();
  }

  private later(dt: number, run: () => void) { this.delayed.push({ at: this.t + dt, run }); }

  private startWave(idx: number) {
    this.waveIdx = idx; this.waveT = 0; this.phase = 'fight';
    this.offers = []; this.picked = false; this.shield = 0;
    if (idx > 0) this.wall = Math.min(WALL_MAX, this.wall + 30);
    this.spawnQ = [];
    for (const g of WAVES[idx].groups) for (let k = 0; k < g.count; k += 1) {
      const lane = g.lane ?? Math.floor(rand(this.rng) * 3);
      this.spawnQ.push({ at: g.at + k * g.gap, kind: g.kind, lane });
    }
    this.spawnQ.sort((a, b) => a.at - b.at);
  }

  private clearWave() {
    this.events.push({ type: 'waveClear', wave: this.waveIdx });
    this.zones = [];
    if (this.waveIdx >= WAVES.length - 1) { this.phase = 'won'; this.events.push({ type: 'won' }); return; }
    const up = REALM_AFTER[this.waveIdx];
    if (up && up > this.realm) { this.realm = up; this.events.push({ type: 'realm', realm: up }); }
    this.phase = 'break';
    for (const s of this.slots) { s.cd = 0; s.ready = false; }
    this.offers = this.makeOffers();
  }

  makeOffers(): Offer[] {
    if (this.waveIdx === 1 && !this.evo) return (Object.keys(EVOS) as EvoId[]).map(id => ({ kind: 'evo', id }));
    const pickOne = <T>(list: T[]): T | undefined => list.length ? list[Math.floor(rand(this.rng) * list.length)] : undefined;
    const onWheel = new Set(this.slots.map(s => s.art));
    const arts = (Object.keys(ARTS) as ArtId[]).filter(a => !onWheel.has(a));
    const mods = Object.keys(MODS) as ModId[];
    const mantras = (Object.keys(MANTRAS) as MantraId[]).filter(m => !this.mantras.includes(m));
    const out: Offer[] = [];
    const a = pickOne(arts); if (a) out.push({ kind: 'art', id: a });
    const m = pickOne(mods); if (m) out.push({ kind: 'mod', id: m });
    const n = pickOne(mantras); if (n) out.push({ kind: 'mantra', id: n });
    while (out.length < 3) {
      const extra = pickOne(mods.filter(x => !out.some(o => o.kind === 'mod' && o.id === x)))!;
      out.push({ kind: 'mod', id: extra });
    }
    return out;
  }

  hpMult() { return 1 + this.waveIdx * 0.28; }

  laneOf(e: Enemy) {
    const zig = e.kind === 'bat' ? Math.sin(e.born * 1.7 + this.t * 3.2) * 0.32 : 0;
    return Math.max(-0.3, Math.min(2.3, e.lane + e.jx + zig));
  }

  spawn(kind: EnemyKind, lane: number, z: number): Enemy {
    const def = ENEMIES[kind];
    const e: Enemy = {
      id: this.nextId++, kind, def, lane, jx: kind === 'boss' ? 0 : (rand(this.rng) - 0.5) * 0.36, z,
      hp: def.hp * (kind === 'boss' ? 1 : this.hpMult()), maxHp: def.hp * (kind === 'boss' ? 1 : this.hpMult()), armor: def.armor, slowT: 0, freezeT: 0, stunT: 0, vulnT: 0,
      atWall: false, summonT: 3.5, roars: 0, pauseT: 0, dead: false, born: rand(this.rng) * 10,
    };
    this.enemies.push(e);
    this.events.push({ type: 'spawn', id: e.id, kind });
    return e;
  }

  private updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.slowT = Math.max(0, e.slowT - dt); e.vulnT = Math.max(0, e.vulnT - dt);
      const frozen = e.freezeT > 0 || e.stunT > 0;
      e.freezeT = Math.max(0, e.freezeT - dt); e.stunT = Math.max(0, e.stunT - dt);
      if (e.kind === 'banner' && !frozen && e.z >= 0.3) {
        e.summonT -= dt;
        if (e.summonT <= 0) {
          e.summonT = 5;
          for (let k = 0; k < 2; k += 1) {
            const c = this.spawn('crow', Math.max(0, Math.min(2, Math.round(e.lane) + (k ? 1 : -1))), Math.max(0, e.z - 0.04));
            this.events.push({ type: 'summon', id: c.id, lane: this.laneOf(c), z: c.z });
          }
        }
        continue; // 幡主停在后排摇幡
      }
      if (e.kind === 'boss') {
        const th = [0.75, 0.5, 0.25];
        if (e.roars < 3 && e.hp / e.maxHp <= th[e.roars]) {
          e.roars += 1; e.pauseT = 2.2;
          this.events.push({ type: 'roar', id: e.id });
          for (let k = 0; k < 4; k += 1) this.spawn(k === 0 ? 'golem' : 'crow', k === 0 ? (e.roars % 2 ? 0 : 2) : k - 1, Math.max(0, e.z - 0.15));
        }
        if (e.pauseT > 0) { e.pauseT -= dt; continue; }
      }
      if (frozen) continue;
      if (e.atWall) { this.damageWall(e.def.dmg * dt, this.laneOf(e), false); continue; }
      e.z += e.def.speed * (e.slowT > 0 ? 0.45 : 1) * dt;
      if (e.z >= 1) {
        e.z = 1;
        if (e.def.stays) e.atWall = true;
        else { e.dead = true; this.damageWall(e.def.dmg, this.laneOf(e), true); }
      }
    }
  }

  private damageWall(dmg: number, lane: number, kamikaze: boolean) {
    const absorbed = Math.min(this.shield, dmg);
    this.shield -= absorbed; dmg -= absorbed;
    this.wall -= dmg; this.stats.wallLost += dmg;
    if (kamikaze || dmg > 0) this.events.push({ type: 'wall', dmg, lane, kamikaze });
  }

  private updateProjectiles(dt: number) {
    for (let k = this.projs.length - 1; k >= 0; k -= 1) {
      const p = this.projs[k];
      p.t += dt;
      const tgt = this.enemies.find(e => e.id === p.targetId && !e.dead);
      if (tgt) { p.lane = this.laneOf(tgt); p.z = tgt.z; }
      if (p.t < p.dur) continue;
      this.projs.splice(k, 1);
      let e = tgt ?? this.nearestTo(p.lane, p.z, 0.25);
      if (!e) continue;
      const src = p.art as Src;
      this.hit(e, p.dmg, p.pierce, src, p.knock, 0, p.tier >= 3 ? 1 : 0);
      if (p.passLane) {
        const behind = this.enemies.filter(o => !o.dead && o !== e && Math.abs(this.laneOf(o) - p.lane) < 0.55 && o.z < p.z && p.z - o.z < 0.45)
          .sort((a, b) => b.z - a.z).slice(0, 2);
        for (const o of behind) this.hit(o, p.dmg * 0.8, p.pierce, src, p.knock, 0, 0);
      }
    }
  }

  private updateZones(dt: number) {
    for (let k = this.zones.length - 1; k >= 0; k -= 1) {
      const zn = this.zones[k];
      zn.t += dt; zn.tick -= dt;
      if (zn.tick <= 0) {
        zn.tick += 0.25;
        for (const e of this.enemies) if (!e.dead && Math.abs(this.laneOf(e) - zn.lane) < 0.6 && e.z >= zn.z0 && e.z <= zn.z1) this.hit(e, zn.dps * 0.25, zn.pierce, 'zone', 0, 0, 0);
      }
      if (zn.t >= zn.dur) this.zones.splice(k, 1);
    }
  }

  // ---------- charge flow ----------
  addCharge(i: number, amt: number, overflow: boolean) {
    i = wrap(i);
    const s = this.slots[i];
    if (!s.art || amt <= 0) return;
    const cap = this.capOf(i), max = 3 * cap;
    const before = this.tierOf(i);
    s.charge += amt;
    let excess = 0;
    if (s.charge > max) { excess = s.charge - max; s.charge = max; }
    const after = this.tierOf(i);
    if (after > before) {
      this.events.push({ type: 'tier', slot: i, tier: after, up: true });
      if (overflow && this.settings.overflowMode === 'each') for (let t = before; t < after; t += 1) this.splash(i, cap * 0.05);
      if (after === 3 && s.mod === 'burst' && this.kindOf(i) === 'manual' && this.phase === 'fight') this.later(0.05, () => { if (this.tierOf(i) === 3) this.castManual(i, 3, false); });
    }
    if (excess > 0 && overflow) this.overflow(i, excess);
  }

  private splash(i: number, amt: number) {
    for (const dir of [-1, 1] as const) { this.flowDir(i, dir, amt, 0); this.events.push({ type: 'overflow', from: i, to: wrap(i + dir) }); }
  }

  private overflow(i: number, excess: number) {
    const mult = this.slots[i].mod === 'twin' ? 2 : 1;
    this.addDantian(excess * 0.3 * mult);
    const per = excess * mult * 0.5 * (this.settings.overflowMode === 'each' ? 0.4 : 0.6);
    for (const dir of [-1, 1] as const) {
      this.flowDir(i, dir, per, 0);
      const k = dir < 0 ? 0 : 1;
      this.overflowAcc[k] += per;
      if (this.overflowAcc[k] >= 7) { this.overflowAcc[k] = 0; this.events.push({ type: 'overflow', from: i, to: wrap(i + dir) }); }
    }
  }

  private flowDir(from: number, dir: -1 | 1, amt: number, depth: number) {
    const to = wrap(from + dir);
    const s = this.slots[to];
    const full = !s.art || s.charge >= 3 * this.capOf(to) - 1e-6;
    if (full && this.realm >= 1 && depth < 3) { this.flowDir(to, dir, amt * 0.85, depth + 1); return; }
    this.addCharge(to, amt, false);
  }

  private drain(i: number, amt: number) {
    const s = this.slots[i];
    const before = this.tierOf(i);
    s.charge = Math.max(0, s.charge - amt);
    const after = this.tierOf(i);
    if (after < before) this.events.push({ type: 'tier', slot: i, tier: after, up: false });
  }

  private addDantian(v: number) {
    const before = this.dantian;
    this.dantian = Math.min(DANTIAN_MAX, this.dantian + v);
    if (before < DANTIAN_MAX && this.dantian >= DANTIAN_MAX) this.events.push({ type: 'dantianReady' });
  }

  // ---------- combat ----------
  /** Locked target, else the foe nearest the gate within `range` (autos only engage once foes reach mid-path). */
  primary(range = AUTO_RANGE): Enemy | null {
    if (this.lockId !== null) { const l = this.enemies.find(e => e.id === this.lockId && !e.dead); if (l) return l; }
    let best: Enemy | null = null;
    for (const e of this.enemies) if (!e.dead && e.z > range && (!best || e.z > best.z)) best = e;
    return best;
  }

  private front(n: number, exclude?: Enemy | null, range = AUTO_RANGE): Enemy[] {
    return this.enemies.filter(e => !e.dead && e !== exclude && e.z > range).sort((a, b) => b.z - a.z).slice(0, n);
  }

  nearestTo(lane: number, z: number, radius: number): Enemy | null {
    let best: Enemy | null = null, bd = radius;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot((this.laneOf(e) - lane) * 0.3, e.z - z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  hit(e: Enemy, dmg: number, pierce: number, src: Src, knock = 0, stun = 0, heavy = 0) {
    if (e.dead) return;
    const blocked = pierce < e.armor;
    const d = dmg * (blocked ? 0.15 : 1) * (e.vulnT > 0 ? 1.5 : 1);
    e.hp -= d;
    if (!blocked || heavy >= 2) {
      const res = e.kind === 'boss' ? 0.12 : e.def.stays ? 0.45 : 1;
      if (knock) e.z = Math.max(0, e.z - knock * res);
      if (knock && e.atWall && knock * res > 0.02) e.atWall = false;
      if (stun) e.stunT = Math.max(e.stunT, stun * (e.kind === 'boss' ? 0.35 : 1));
    }
    this.events.push({ type: 'hit', id: e.id, lane: this.laneOf(e), z: e.z, dmg: d, blocked, heavy, src });
    if (e.hp <= 0) this.kill(e, src);
  }

  private kill(e: Enemy, src: Src) {
    e.dead = true;
    this.stats.kills += 1;
    this.combo += 1; this.comboT = 2.4;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
    this.killTimes.push(this.t);
    this.killTimes = this.killTimes.filter(t => this.t - t < 3);
    if (this.mantras.includes('thick') && this.killTimes.length >= 6) { this.thickT = 4; this.killTimes = []; }
    this.addDantian(e.def.elite ? 12 : 2.5);
    const byLock = this.lockId === e.id;
    if (e.def.qi) this.addCharge(this.top, e.def.qi, true);
    if (byLock) { if (this.mantras.includes('lockback')) this.addCharge(this.top, 60, true); this.lockId = null; }
    this.events.push({ type: 'kill', id: e.id, kind: e.kind, lane: this.laneOf(e), z: e.z, byLock, src });
  }

  private proj(art: ArtId, tier: number, slot: number, tgt: Enemy, dmg: number, pierce: number, knock: number, passLane: boolean, delay = 0) {
    const p: Projectile = { id: this.nextId++, art, tier, targetId: tgt.id, lane: this.laneOf(tgt), z: tgt.z, t: -delay, dur: 0.2 + (1 - tgt.z) * 0.08, dmg, pierce, knock, passLane, slot };
    this.projs.push(p);
    this.events.push({ type: 'shot', art, tier, slot, projId: p.id, targetId: tgt.id });
  }

  /** Fires one automatic volley; returns false when there was nothing to shoot at. */
  fireAuto(i: number, tier: number, power: number): boolean {
    const art = this.slots[i].art as AutoArt;
    const m = this.mult(i) * power;
    const tgt = this.primary();
    if (art === 'sword') {
      if (!tgt) return false;
      if (tier === 1) this.proj('sword', 1, i, tgt, 9 * m, 0, 0, false);
      else if (tier === 2) this.proj('sword', 2, i, tgt, 12 * m, 1, 0.006, true);
      else {
        this.proj('sword', 3, i, tgt, 14 * m, 1, 0.012, true);
        this.front(2, tgt).forEach((e, k) => this.proj('sword', 3, i, e, 10 * m, 0, 0.008, false, 0.04 + k * 0.04));
      }
      return true;
    }
    if (art === 'fire') {
      if (!tgt) return false;
      const lane = Math.max(0, Math.min(2, Math.round(this.laneOf(tgt))));
      if (tier === 1) this.zone(lane, tgt.z - 0.14, tgt.z + 0.1, 2.2, 16 * m, 0, 1);
      else if (tier === 2) {
        const counts = [0, 1, 2].map(l => l === lane ? -1 : this.enemies.filter(e => !e.dead && Math.round(this.laneOf(e)) === l).length);
        const other = counts.indexOf(Math.max(...counts));
        this.zone(lane, tgt.z - 0.18, tgt.z + 0.12, 2.6, 20 * m, 1, 2);
        this.zone(other, tgt.z - 0.18, tgt.z + 0.12, 2.6, 20 * m, 1, 2);
      } else for (let l = 0; l < 3; l += 1) this.zone(l, 0.62, 1.01, 3, 18 * m, 1, 3);
      return true;
    }
    if (art === 'bell') {
      const th = [0.76, 0.64, 0.45][tier - 1];
      const hitList = this.enemies.filter(e => !e.dead && e.z > th && e.z > 0.015);
      if (!hitList.length) return false;
      const dmg = [6, 9, 14][tier - 1] * m, knock = [0.05, 0.07, 0.1][tier - 1];
      this.events.push({ type: 'cast', art: 'bell', tier, slot: i, free: false, targets: hitList.map(e => ({ id: e.id, lane: this.laneOf(e), z: e.z })) });
      for (const e of hitList) this.hit(e, dmg, tier >= 3 ? 1 : 0, 'bell', knock, tier >= 3 ? 0.5 : 0, tier - 1);
      if (tier >= 2) { const add = tier === 2 ? 6 : 10; this.shield = Math.min(30, this.shield + add); this.events.push({ type: 'shield', amount: add }); }
      return true;
    }
    return false;
  }

  private zone(lane: number, z0: number, z1: number, dur: number, dps: number, pierce: number, tier: number) {
    const zn: Zone = { id: this.nextId++, lane, z0: Math.max(0.02, z0), z1: Math.min(1.01, z1), t: 0, dur, dps, pierce, tick: 0, tier };
    this.zones.push(zn);
    this.events.push({ type: 'zone', zoneId: zn.id, tier });
  }

  castManual(i: number, tier: number, free: boolean) {
    const s = this.slots[i];
    if (!s.art || tier < 1) return;
    const art = s.art;
    const m = this.mult(i);
    const targets: { id: number; lane: number; z: number }[] = [];
    const note = (e: Enemy) => targets.push({ id: e.id, lane: this.laneOf(e), z: e.z });
    this.stats.casts += 1;

    if (ARTS[art].kind === 'auto' && !ARTS[art].support) {
      // 锁灵封：憋住的自动法宝一口气倾泻
      const volleys = art === 'sword' ? 6 : 1;
      for (let k = 0; k < volleys; k += 1) this.later(k * 0.09, () => this.fireAuto(i, tier, 1.6));
    } else if (art === 'greatsword') {
      const tgt = this.primary(0.015);
      if (tgt) {
        note(tgt);
        this.later(0.26, () => {
          const e = this.enemies.find(o => o.id === tgt.id && !o.dead) ?? this.nearestTo(targets[0].lane, targets[0].z, 0.3);
          const lane = e ? this.laneOf(e) : targets[0].lane, z = e ? e.z : targets[0].z;
          this.events.push({ type: 'strike', art: 'greatsword', tier, lane, z, id: e?.id ?? 0 });
          const main = [100, 260, 800][tier - 1] * m;
          if (e) this.hit(e, main, tier >= 2 ? 2 : 1, 'greatsword', [0.05, 0.08, 0.12][tier - 1], tier >= 3 ? 1.2 : 0.3, tier + 1);
          if (tier >= 2) {
            const r = tier === 2 ? 0.12 : 0.2, splash = (tier === 2 ? 70 : 240) * m;
            for (const o of this.enemies) if (!o.dead && o !== e && Math.abs(o.z - z) < r && Math.abs(this.laneOf(o) - lane) < (tier === 2 ? 1.2 : 3)) this.hit(o, splash, tier, 'greatsword', 0.08, tier >= 3 ? 0.8 : 0, 1);
          }
        });
      }
    } else if (art === 'thunder') {
      let list: Enemy[];
      if (tier === 3) list = this.enemies.filter(e => !e.dead && e.z > 0.015);
      else {
        const n = tier === 1 ? 3 : 7;
        const first = this.primary(0.015);
        list = first ? [first] : [];
        while (first && list.length < n) {
          const last = list[list.length - 1];
          let best: Enemy | null = null, bd = 9;
          for (const e of this.enemies) {
            if (e.dead || list.includes(e) || e.z <= 0.015) continue;
            const d = Math.hypot((this.laneOf(e) - this.laneOf(last)) * 0.25, e.z - last.z);
            if (d < bd) { bd = d; best = e; }
          }
          if (!best) break;
          list.push(best);
        }
      }
      const dmg = [55, 85, 150][tier - 1] * m, stun = [0.3, 0.6, 1.2][tier - 1];
      list.forEach((e, k) => {
        note(e);
        this.later(0.05 + k * (tier === 3 ? 0.035 : 0.07), () => {
          if (e.dead) return;
          this.events.push({ type: 'strike', art: 'thunder', tier, lane: this.laneOf(e), z: e.z, id: e.id });
          this.hit(e, dmg, tier >= 2 ? 2 : 1, 'thunder', 0.02, stun, tier);
        });
      });
    } else if (art === 'pearl') {
      for (const e of this.enemies) {
        if (e.dead) continue;
        note(e);
        if (tier === 1) e.slowT = Math.max(e.slowT, 4);
        else e.freezeT = Math.max(e.freezeT, (tier === 2 ? 3 : 5) * (e.kind === 'boss' ? 0.5 : 1));
        if (tier === 3) e.vulnT = 6;
        this.hit(e, 5 * m, 0, 'pearl', 0, 0, 0);
      }
    } else if (art === 'ladle') {
      const f = s.charge / this.capOf(i);
      for (const dir of [-1, 1]) {
        const j = wrap(i + dir), t = this.slots[j];
        if (!t.art || j === i) continue;
        const want = Math.min(3, f) * this.capOf(j);
        if (want > t.charge) this.addCharge(j, want - t.charge, false);
        this.events.push({ type: 'overflow', from: i, to: j });
      }
    }

    this.events.push({ type: 'cast', art, tier, slot: i, free, targets });
    if (!free) {
      const keep = s.mod === 'backflow' ? 0.4 : 0;
      const before = this.tierOf(i);
      s.charge *= keep; s.ready = false;
      const after = this.tierOf(i);
      if (after < before) this.events.push({ type: 'tier', slot: i, tier: after, up: false });
      if (tier === 3 && this.mantras.includes('volley')) {
        for (let j = 0; j < SLOTS; j += 1) {
          const o = this.slots[j];
          if (j !== i && o.art && !ARTS[o.art].support && this.kindOf(j) === 'manual' && this.tierOf(j) === 3) this.later(0.15, () => this.castManual(j, 3, true));
        }
      }
    }
  }
}

type AutoArt = 'sword' | 'fire' | 'bell';
const AUTO: Record<AutoArt, { interval: [number, number, number]; cost: number }> = {
  sword: { interval: [0.62, 0.55, 0.5], cost: 5 },
  fire: { interval: [1.8, 1.7, 1.6], cost: 9 },
  bell: { interval: [3.4, 3.2, 3.0], cost: 10 },
};
void TIER_DMG;
