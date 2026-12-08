// 聚灵玉轮 battle simulation. Pure logic: no DOM, deterministic given a seed and an input
// sequence. The UI drives it through the public methods and reads its state to draw.
import {
  ARTIFACTS, ARTS, ENEMIES, EVOLUTIONS, MODS, START_LOADOUT, WAVES,
  type ArtId, type ArtifactId, type EnemyKind, type EvolutionId, type ModId, type Spawn,
} from './data.js';
import { SLOT_COUNT, STEP, topIndex } from './layout.js';
import { next, sample, seedFrom, type Rng } from './rng.js';

export interface Settings {
  /** 手动印释放门槛：任意阶（青瓷即可点放）或必须满三阶。 */
  manualGate: 'any' | 'full';
  /** 溢渡：满三阶后外溢，或每升一阶各溅一颗小灵珠。 */
  overflow: 'full' | 'perTier';
}
export const DEFAULT_SETTINGS: Settings = { manualGate: 'any', overflow: 'full' };

export interface Slot { art: ArtifactId | null; mod: ModId | null; charge: number; cd: number; pulse: number; dealt: number }
export interface Enemy {
  id: number; kind: EnemyKind; lane: number; baseLane: number; d: number; hp: number; maxHp: number;
  frozen: number; stun: number; flash: number; summonCd: number; phase: number; age: number;
}
export interface Bead { from: number; to: number; dir: 1 | -1; amount: number; t: number; dur: number; hops: number }
export interface Zone { lane: number; until: number; dps: number; pierce: number; slot: number }
export interface Fx { kind: string; t: number; dur: number; [key: string]: number | string | undefined }
export type Offer = { kind: 'artifact'; id: ArtifactId; stash?: boolean } | { kind: 'mod'; id: ModId } | { kind: 'art'; id: ArtId };
export type Phase = 'battle' | 'break' | 'evolve' | 'won' | 'lost';
interface PendingHit { at: number; target: number; dmg: number; pierce: number; slot: number }
interface Volley { slot: number; tier: number; left: number; next: number }

const DANTIAN_TIER = 4;
const DANTIAN_CAP = DANTIAN_TIER * 3;
const BASE_INFLOW = 1.25;
const EVOLVE_AFTER = 1;  // 第 2 波清场后筑基
const JINDAN_AFTER = 3;  // 第 4 波清场后金丹

export class Game {
  rng: Rng;
  settings: Settings;
  phase: Phase = 'battle';
  wave = 0;
  time = 0;
  waveTime = 0;
  realm = 0;
  evolution: EvolutionId | null = null;
  arts = new Set<ArtId>();
  slots: Slot[];
  dantian = 0;
  rot = 0;
  rotTarget = 0;
  dragging = false;
  stillTime = 0;
  gateHp = 12;
  gateMax = 12;
  shield = 0;
  lockId = 0;
  enemies: Enemy[] = [];
  beads: Bead[] = [];
  zones: Zone[] = [];
  fx: Fx[] = [];
  bag: (Offer | null)[] = [null, null, null];
  taken = false;
  evolveChoices: EvolutionId[] = [];
  kills = 0;
  thickTimer = 0;
  echoTimer = 12;
  private queue: Spawn[] = [];
  private hits: PendingHit[] = [];
  private volleys: Volley[] = [];
  private overflowAcc = [0, 0, 0, 0, 0];
  private nextId = 1;
  private bossMarks = 0;
  private lastTop = 0;

  constructor(seed = 'demo', settings: Partial<Settings> = {}) {
    this.rng = { state: seedFrom(seed) };
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.slots = START_LOADOUT.map(art => ({ art, mod: null, charge: ARTIFACTS[art].mode === 'auto' ? 4 : 0, cd: 0, pulse: 0, dealt: 0 }));
    this.startWave(0);
  }

  // ───────────────────────── queries ─────────────────────────
  get top(): number { return topIndex(this.rot); }
  get waveCount(): number { return WAVES.length; }
  tierSize(i: number): number { const m = this.slots[i].mod; return 4 * (m === 'shallow' ? 0.5 : m === 'abyss' ? 2 : 1); }
  cap(i: number): number { return this.tierSize(i) * 3; }
  tier(i: number): number { return Math.min(3, Math.floor(this.slots[i].charge / this.tierSize(i) + 1e-9)); }
  isManual(i: number): boolean {
    const s = this.slots[i];
    if (!s.art) return false;
    const mode = ARTIFACTS[s.art].mode;
    return mode === 'manual' || (mode === 'auto' && s.mod === 'seal');
  }
  /** 手动印是否已可点放。 */
  ready(i: number): boolean {
    if (!this.isManual(i)) return false;
    const need = this.slots[i].art === 'ladle' || this.settings.manualGate === 'any' ? 1 : 3;
    return this.tier(i) >= need;
  }
  get dantianTier(): number { return Math.min(3, Math.floor(this.dantian / DANTIAN_TIER + 1e-9)); }
  get dantianFrac(): number { return this.dantian / DANTIAN_CAP; }
  get dantianReady(): boolean { return this.dantian >= DANTIAN_CAP - 1e-9; }
  get tricolor(): boolean {
    if (!this.arts.has('tricolor')) return false;
    const tiers = new Set(this.slots.map((s, i) => (s.art ? this.tier(i) : 0)));
    return tiers.has(1) && tiers.has(2) && tiers.has(3);
  }
  inflowRate(): number {
    let q = BASE_INFLOW * (this.realm >= 2 ? 1.8 : 1);
    if (this.thickTimer > 0) q *= 2;
    if (this.arts.has('stillness') && this.stillTime >= 3) q *= 2;
    return q;
  }
  power(i: number): number {
    let m = this.slots[i]?.mod === 'abyss' ? 1.8 : 1;
    if (this.tricolor) m *= 2;
    if (this.realm >= 2) m *= 1.3;
    return m;
  }
  enemy(id: number): Enemy | undefined { return this.enemies.find(e => e.id === id && e.hp > 0); }
  get remaining(): number { return this.queue.length + this.enemies.length; }

  // ───────────────────────── input ─────────────────────────
  beginDrag(): void { this.dragging = true; }
  rotateBy(da: number): void { this.rot += da; this.rotTarget = this.rot; }
  endDrag(): void {
    this.dragging = false;
    this.rotTarget = Math.round(this.rot / STEP) * STEP;
  }
  /** 直接拨到让第 i 枚印位于 12 点（测试与机器人用）。 */
  spinTo(i: number): void {
    const want = -i * STEP;
    const k = Math.round((this.rot - want) / (Math.PI * 2));
    this.rot = this.rotTarget = want + k * Math.PI * 2;
    this.onTopChanged();
  }

  tapSlot(i: number): boolean {
    if (this.phase !== 'battle' || !this.ready(i)) return false;
    this.release(i, this.tier(i), false);
    return true;
  }
  tapDantian(): boolean {
    if (this.phase !== 'battle' || !this.dantianReady) return false;
    this.ultimate();
    return true;
  }
  tapEnemy(id: number): boolean {
    if (!this.enemy(id)) return false;
    this.lockId = id;
    this.fx.push({ kind: 'lock', t: 0, dur: 0.35, id });
    return true;
  }

  // ───────────────────────── wave break ─────────────────────────
  swapSlots(a: number, b: number): void {
    if (this.phase !== 'break' || a === b) return;
    [this.slots[a], this.slots[b]] = [this.slots[b], this.slots[a]];
  }
  canApply(k: number, target: number | 'dantian'): boolean {
    const offer = this.bag[k];
    if (this.phase !== 'break' || !offer) return false;
    const stash = offer.kind === 'artifact' && offer.stash;
    if (!stash && this.taken) return false;
    if (offer.kind === 'art') return true;
    if (target === 'dantian') return false;
    if (offer.kind === 'mod') return this.slots[target].art !== null;
    return true;
  }
  applyOffer(k: number, target: number | 'dantian'): boolean {
    if (!this.canApply(k, target)) return false;
    const offer = this.bag[k]!;
    if (offer.kind === 'art') {
      this.arts.add(offer.id);
      this.bag[k] = null;
      this.taken = true;
      return true;
    }
    const slot = this.slots[target as number];
    if (offer.kind === 'mod') {
      slot.mod = offer.id;
      slot.charge = Math.min(slot.charge, this.cap(target as number));
      this.bag[k] = null;
      this.taken = true;
      return true;
    }
    const old = slot.art;
    slot.art = offer.id;
    slot.charge = ARTIFACTS[offer.id].mode === 'auto' ? 4 : 0;
    slot.dealt = 0;
    if (!offer.stash) this.taken = true;
    this.bag[k] = old ? { kind: 'artifact', id: old, stash: true } : null;
    return true;
  }
  chooseEvolution(id: EvolutionId): void {
    if (this.phase !== 'evolve') return;
    this.evolution = id;
    this.phase = 'break';
    this.fx.push({ kind: 'realm', t: 0, dur: 2.2, realm: this.realm });
  }
  nextWave(): void {
    if (this.phase !== 'break') return;
    this.startWave(this.wave + 1);
  }
  /** 调试：直接切境界（2=金丹双灵河）。 */
  setRealm(r: number): void {
    this.realm = r;
    if (r >= 1 && !this.evolution) this.evolution = 'uplift';
    this.fx.push({ kind: 'realm', t: 0, dur: 2.2, realm: r });
  }

  // ───────────────────────── simulation ─────────────────────────
  step(dt: number): void {
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter(f => f.t < f.dur);
    for (const s of this.slots) s.pulse = Math.max(0, s.pulse - dt);
    if (!this.dragging) {
      const diff = this.rotTarget - this.rot;
      this.rot = Math.abs(diff) < 1e-3 ? this.rotTarget : this.rot + diff * Math.min(1, dt * 16);
    }
    if (this.top !== this.lastTop) this.onTopChanged();
    if (this.phase !== 'battle') return;

    this.time += dt;
    this.waveTime += dt;
    this.stillTime += dt;
    this.thickTimer = Math.max(0, this.thickTimer - dt);
    while (this.queue.length && this.queue[0].t <= this.waveTime) this.spawn(this.queue.shift()!);

    this.feed(this.top, this.inflowRate() * dt);
    this.updateSlots(dt);
    this.updateBeads(dt);
    this.updateHits();
    this.updateZones(dt);
    this.updateEnemies(dt);

    if (this.evolution === 'echo') {
      this.echoTimer -= dt;
      if (this.echoTimer <= 0) {
        this.echoTimer = 12;
        let best = -1;
        this.slots.forEach((_, i) => { if (this.isManual(i) && this.tier(i) >= 1 && (best < 0 || this.tier(i) > this.tier(best))) best = i; });
        if (best >= 0) this.release(best, this.tier(best), true);
      }
    }
    if (this.gateHp <= 0) { this.phase = 'lost'; return; }
    if (!this.queue.length && !this.enemies.length) this.clearWave();
  }

  private onTopChanged(): void {
    const top = this.top;
    if (top === this.lastTop) return;
    this.lastTop = top;
    this.stillTime = 0;
    if (this.phase === 'battle' && this.arts.has('surge')) this.feed(top, this.inflowRate() * 0.8);
  }

  private startWave(index: number): void {
    this.wave = index;
    this.phase = 'battle';
    this.waveTime = 0;
    this.queue = WAVES[index].spawns.map(s => ({ ...s })).sort((a, b) => a.t - b.t);
    this.bag = [null, null, null];
    this.taken = false;
    this.fx.push({ kind: 'wave', t: 0, dur: 3.2, wave: index });
  }

  private clearWave(): void {
    this.zones = [];
    this.beads = [];
    this.hits = [];
    this.volleys = [];
    this.lockId = 0;
    if (this.wave >= WAVES.length - 1) { this.phase = 'won'; return; }
    this.bag = this.rollOffers();
    this.taken = false;
    this.phase = 'break';
    if (this.wave === EVOLVE_AFTER && this.realm < 1) {
      this.realm = 1;
      this.evolveChoices = ['twinspring', 'uplift', 'echo'];
      this.phase = 'evolve';
    } else if (this.wave === JINDAN_AFTER && this.realm < 2) {
      this.realm = 2;
      this.fx.push({ kind: 'realm', t: 0, dur: 2.4, realm: 2 });
    }
  }

  private rollOffers(): Offer[] {
    const onWheel = new Set(this.slots.map(s => s.art));
    const arts = (Object.keys(ARTIFACTS) as ArtifactId[]).filter(a => !onWheel.has(a));
    const mods = Object.keys(MODS) as ModId[];
    const globals = (Object.keys(ARTS) as ArtId[]).filter(a => !this.arts.has(a));
    const out: Offer[] = [];
    const a = sample(this.rng, arts, 1)[0];
    if (a) out.push({ kind: 'artifact', id: a });
    const m = sample(this.rng, mods, 1)[0];
    if (m) out.push({ kind: 'mod', id: m });
    const g = sample(this.rng, globals, 1)[0];
    if (g) out.push({ kind: 'art', id: g });
    while (out.length < 3) out.push({ kind: 'mod', id: sample(this.rng, mods, 1)[0] });
    return out;
  }

  private spawn(s: Spawn): void {
    const def = ENEMIES[s.kind];
    const scale = 1 + 0.25 * this.wave;
    const hp = Math.round(def.hp * (s.kind === 'boss' ? 1 : scale));
    this.enemies.push({
      id: this.nextId++, kind: s.kind, lane: s.lane, baseLane: s.lane, d: -0.04, hp, maxHp: hp,
      frozen: 0, stun: 0, flash: 0, summonCd: 3.5, phase: next(this.rng) * 6, age: 0,
    });
  }

  /** 把灵气灌进第 i 枚印；满阶后的余量按设置溢渡给左右邻印。 */
  private feed(i: number, q: number): void {
    const s = this.slots[i];
    if (!s.art || q <= 0) return;
    if (s.art === 'pipe') {
      for (const j of [(i + 2) % SLOT_COUNT, (i + 3) % SLOT_COUNT]) this.addCharge(j, q * 0.75);
      return;
    }
    const before = this.tier(i);
    const room = Math.max(0, this.cap(i) - s.charge);
    s.charge += Math.min(room, q);
    const surplus = q - Math.min(room, q);
    const twin = s.mod === 'twinflow' ? 2 : 1;
    if (this.settings.overflow === 'full') {
      if (surplus > 0) this.overflowAcc[i] += surplus * twin;
      if (this.overflowAcc[i] >= 0.3) {
        const amount = this.overflowAcc[i] / 2;
        this.overflowAcc[i] = 0;
        this.emitBead(i, -1, amount);
        this.emitBead(i, 1, amount);
      }
    } else if (this.tier(i) > before) {
      const amount = 0.3 * this.tierSize(i) * twin;
      this.emitBead(i, -1, amount);
      this.emitBead(i, 1, amount);
    }
    if (this.tier(i) > before) s.pulse = 0.4;
  }

  private addCharge(i: number, q: number): void {
    const s = this.slots[i];
    if (!s.art || s.art === 'pipe') return;
    const before = this.tier(i);
    s.charge = Math.min(this.cap(i), s.charge + q);
    if (this.tier(i) > before) s.pulse = 0.4;
  }

  private emitBead(from: number, dir: 1 | -1, amount: number, hops = 0): void {
    const to = (from + dir + SLOT_COUNT) % SLOT_COUNT;
    this.beads.push({ from, to, dir, amount, t: 0, dur: 0.45, hops });
  }

  private updateBeads(dt: number): void {
    const arrived: Bead[] = [];
    for (const b of this.beads) { b.t += dt; if (b.t >= b.dur) arrived.push(b); }
    this.beads = this.beads.filter(b => b.t < b.dur);
    for (const b of arrived) {
      this.dantian = Math.min(DANTIAN_CAP, this.dantian + b.amount * 0.3);
      const full = this.slots[b.to].charge >= this.cap(b.to) - 1e-9;
      if (full && this.realm >= 1 && b.hops < 2 && (b.to + b.dir + SLOT_COUNT) % SLOT_COUNT !== this.top) {
        this.emitBead(b.to, b.dir, b.amount, b.hops + 1);
      } else {
        this.addCharge(b.to, b.amount);
      }
    }
  }

  private updateSlots(dt: number): void {
    this.slots.forEach((s, i) => {
      if (!s.art) return;
      const def = ARTIFACTS[s.art];
      if (def.mode === 'auto' && s.mod !== 'seal') {
        s.cd -= dt;
        if (s.cd <= 0 && this.tier(i) >= 1 && this.enemies.some(e => e.d > -0.02)) {
          this.fire(i, this.tier(i));
          s.cd = def.cd;
          s.charge = Math.max(0, s.charge - def.cost);
        }
      }
      if (this.isManual(i) && s.mod === 'breach' && this.tier(i) === 3) this.release(i, 3, false);
    });
    for (const v of this.volleys) {
      v.next -= dt;
      if (v.next <= 0 && v.left > 0) { this.fire(v.slot, v.tier); v.left -= 1; v.next = 0.22; }
    }
    this.volleys = this.volleys.filter(v => v.left > 0);
  }

  // ───────────────────────── combat ─────────────────────────
  private alive(): Enemy[] { return this.enemies.filter(e => e.hp > 0 && e.d > -0.03); }
  private front(n: number): Enemy[] { return this.alive().sort((a, b) => b.d - a.d).slice(0, n); }
  private locked(): Enemy | undefined { return this.lockId ? this.enemy(this.lockId) : undefined; }
  private primary(): Enemy | undefined { return this.locked() ?? this.front(1)[0]; }

  private queueHit(e: Enemy, dmg: number, pierce: number, slot: number, delay: number): void {
    this.hits.push({ at: this.time + delay, target: e.id, dmg, pierce, slot });
  }
  private updateHits(): void {
    const due = this.hits.filter(h => h.at <= this.time);
    this.hits = this.hits.filter(h => h.at > this.time);
    for (const h of due) { const e = this.enemy(h.target); if (e) this.damage(e, h.dmg, h.pierce, h.slot); }
  }

  damage(e: Enemy, dmg: number, pierce: number, slot: number): void {
    if (e.hp <= 0) return;
    const armor = ENEMIES[e.kind].armor;
    const mult = pierce >= armor ? 1 : armor - pierce === 1 ? 0.15 : 0.08;
    if (mult < 1) this.fx.push({ kind: 'deflect', t: 0, dur: 0.3, id: e.id, lane: e.lane, d: e.d });
    const dealt = Math.min(e.hp, dmg * mult);
    e.hp -= dealt;
    e.flash = 0.12;
    if (slot >= 0 && this.slots[slot]) this.slots[slot].dealt += dealt;
    if (e.kind === 'boss') this.bossCheck(e);
    if (e.hp <= 0) this.kill(e);
  }

  private kill(e: Enemy): void {
    e.hp = 0;
    this.kills += 1;
    this.dantian = Math.min(DANTIAN_CAP, this.dantian + (e.kind === 'boss' ? 6 : e.kind === 'crow' || e.kind === 'bat' ? 0.12 : 0.6));
    this.fx.push({ kind: 'kill', t: 0, dur: 0.45, lane: e.lane, d: e.d, enemy: e.kind });
    if (this.arts.has('thickqi') && this.kills % 5 === 0) this.thickTimer = 3;
    if (e.id === this.lockId) {
      this.lockId = 0;
      if (this.arts.has('lockback')) {
        this.addCharge(this.top, this.tierSize(this.top));
        this.fx.push({ kind: 'lockback', t: 0, dur: 0.6, lane: e.lane, d: e.d });
      }
    }
  }

  private bossCheck(e: Enemy): void {
    const frac = e.hp / e.maxHp;
    const marks = frac < 0.33 ? 2 : frac < 0.66 ? 1 : 0;
    while (this.bossMarks < marks) {
      this.bossMarks += 1;
      this.fx.push({ kind: 'roar', t: 0, dur: 1.2, id: e.id });
      this.queue.push({ t: this.waveTime + 0.4, kind: 'golem', lane: 0 }, { t: this.waveTime + 0.4, kind: 'golem', lane: 2 });
      for (let k = 0; k < 6; k += 1) this.queue.push({ t: this.waveTime + 0.8 + k * 0.4, kind: k % 2 ? 'bat' : 'crow', lane: k % 3 });
      this.queue.sort((a, b) => a.t - b.t);
    }
  }

  /** Auto 法宝出手（也用于锁灵封的倾泻与全盘拔高齐射）。 */
  private fire(i: number, tier: number): void {
    const s = this.slots[i];
    if (!s.art || tier < 1) return;
    const p = this.power(i);
    const lead = this.primary();
    if (!lead) return;
    switch (s.art) {
      case 'sword': {
        if (tier === 1) {
          this.shoot(i, lead, 5 * p, 0);
        } else if (tier === 2) {
          const targets = uniq([lead, ...this.front(3)]).slice(0, 2);
          for (const t of targets) for (const e of this.alive().filter(x => Math.abs(x.lane - t.lane) < 0.5)) this.shoot(i, e, 5 * p, 0, e === t);
        } else {
          const targets = uniq([lead, ...this.front(6)]).slice(0, 4);
          while (targets.length < 4) targets.push(targets[targets.length % Math.max(1, targets.length)]);
          for (const t of targets) this.shoot(i, t, 6 * p, 0);
        }
        break;
      }
      case 'fire': {
        const lanes = tier === 3 ? [0, 1, 2] : uniq(this.front(8).map(e => Math.round(e.lane))).slice(0, tier);
        for (const lane of lanes) this.zones.push({ lane, until: this.time + 2.2, dps: [5, 6, 9][tier - 1] * p, pierce: 0, slot: i });
        this.fx.push({ kind: 'fire', t: 0, dur: 2.2, lanes: lanes.join(','), slot: i });
        break;
      }
      case 'bell': {
        const targets = tier === 3 ? this.alive() : this.front(tier === 1 ? 3 : 5);
        const push = [0.07, 0.09, 0.1][tier - 1];
        for (const e of targets) {
          e.d -= e.kind === 'boss' ? push * 0.3 : push;
          if (tier === 3) this.damage(e, 4 * p, 1, i);
        }
        if (tier >= 2) this.shield = Math.min(3, this.shield + 1);
        this.fx.push({ kind: 'bell', t: 0, dur: 0.6, tier, slot: i });
        break;
      }
      default:
        this.release(i, tier, true, true);
    }
    s.pulse = Math.max(s.pulse, 0.15);
  }

  private shoot(i: number, e: Enemy, dmg: number, pierce: number, show = true): void {
    const delay = 0.16 + 0.12 * (1 - Math.max(0, e.d));
    this.queueHit(e, dmg, pierce, i, delay);
    if (show) this.fx.push({ kind: 'sword', t: 0, dur: delay, id: e.id, lane: e.lane, d: e.d, tier: this.tier(i) || 1 });
  }

  /** 手动印破封释放；free=true 时不耗灵气（同色齐射 / 周天复刻 / 锁灵封倾泻）。 */
  private release(i: number, tier: number, free: boolean, fromVolley = false): void {
    const s = this.slots[i];
    if (!s.art || tier < 1) return;
    const p = this.power(i);
    const lead = this.primary();
    switch (s.art) {
      case 'greatsword': {
        const target = this.locked() ?? this.alive().sort((a, b) => b.maxHp - a.maxHp || b.d - a.d)[0];
        if (target) {
          this.queueHit(target, [28, 70, 170][tier - 1] * p, tier === 1 ? 1 : 2, i, 0.25);
          if (tier === 3) target.stun = Math.max(target.stun, 1.2);
          this.fx.push({ kind: 'slash', t: 0, dur: 0.55, id: target.id, lane: target.lane, d: target.d, tier });
        }
        break;
      }
      case 'thunder': {
        let targets: Enemy[];
        if (tier === 1) targets = [0, 1, 2].map(l => this.alive().filter(e => Math.round(e.lane) === l).sort((a, b) => b.d - a.d)[0]).filter(Boolean) as Enemy[];
        else if (tier === 2) targets = uniq([...(lead ? [lead] : []), ...this.front(6)]).slice(0, 6);
        else targets = this.alive();
        for (const e of targets) {
          this.damage(e, [16, 22, 30][tier - 1] * p, tier === 3 ? 2 : 1, i);
          this.fx.push({ kind: 'thunder', t: 0, dur: 0.4, lane: e.lane, d: e.d });
        }
        if (tier === 3) this.fx.push({ kind: 'flash', t: 0, dur: 0.25 });
        break;
      }
      case 'pearl': {
        const targets = tier === 1 ? this.front(3) : tier === 2 ? this.alive().filter(e => e.d > 0.35) : this.alive();
        const dur = [2, 3, 4.5][tier - 1];
        for (const e of targets) {
          e.frozen = Math.max(e.frozen, dur);
          if (tier === 3) this.damage(e, 6 * p, 1, i);
        }
        this.fx.push({ kind: 'freeze', t: 0, dur: 0.7, tier });
        break;
      }
      case 'ladle': {
        for (const j of [(i + 4) % SLOT_COUNT, (i + 1) % SLOT_COUNT]) {
          const t = this.slots[j];
          if (t.art && t.art !== 'pipe') t.charge = Math.min(this.cap(j), Math.max(t.charge, s.charge / this.tierSize(i) * this.tierSize(j)));
          this.fx.push({ kind: 'splash', t: 0, dur: 0.5, from: i, to: j });
        }
        break;
      }
      default: // 锁灵封的自动法宝：一次倾泻六轮
        if (!fromVolley) this.volleys.push({ slot: i, tier, left: 6, next: 0 });
    }
    if (fromVolley) return;
    s.pulse = 0.5;
    this.fx.push({ kind: 'release', t: 0, dur: 0.6, slot: i, tier });
    if (!free) {
      s.charge = s.mod === 'backflow' ? s.charge * 0.4 : 0;
      this.dantian = Math.min(DANTIAN_CAP, this.dantian + 1.1 * tier);
      if (tier === 3 && this.arts.has('volley')) {
        this.slots.forEach((_, j) => { if (j !== i && this.isManual(j) && this.tier(j) === 3) this.release(j, 3, true); });
      }
    }
  }

  private ultimate(): void {
    const mult = (this.realm >= 2 ? 2.5 : 1) * (this.tricolor ? 2 : 1);
    for (const e of this.alive()) this.damage(e, 38 * mult, 2, -1);
    this.dantian = 0;
    this.fx.push({ kind: 'ult', t: 0, dur: 1.2, realm: this.realm });
    if (this.evolution === 'twinspring') this.slots.forEach((_, i) => this.addCharge(i, this.tierSize(i)));
    if (this.evolution === 'uplift') {
      this.slots.forEach((_, i) => this.addCharge(i, this.tierSize(i)));
      this.slots.forEach((s, i) => { if (s.art && ARTIFACTS[s.art].mode === 'auto') this.fire(i, Math.max(1, this.tier(i))); });
    }
  }

  private updateZones(dt: number): void {
    this.zones = this.zones.filter(z => z.until > this.time);
    for (const z of this.zones) {
      for (const e of this.alive()) {
        if (Math.abs(e.lane - z.lane) < 0.55 && e.d > 0.45) this.damage(e, z.dps * dt, z.pierce, z.slot);
      }
    }
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      e.age += dt;
      e.flash = Math.max(0, e.flash - dt);
      const held = e.frozen > 0 || e.stun > 0;
      e.frozen = Math.max(0, e.frozen - dt);
      e.stun = Math.max(0, e.stun - dt);
      const def = ENEMIES[e.kind];
      if (e.kind === 'banner' && e.d >= 0.2) {
        if (!held) {
          e.summonCd -= dt;
          if (e.summonCd <= 0) {
            e.summonCd = 5.5;
            this.fx.push({ kind: 'summon', t: 0, dur: 0.6, id: e.id });
            for (const dl of [-0.6, 0.6]) {
              const lane = Math.max(0, Math.min(2, e.baseLane + dl));
              this.enemies.push({ id: this.nextId++, kind: 'crow', lane, baseLane: lane, d: e.d + 0.02, hp: 10, maxHp: 10, frozen: 0, stun: 0, flash: 0, summonCd: 0, phase: next(this.rng) * 6, age: 0 });
            }
          }
        }
        continue;
      }
      if (!held) e.d += def.speed * dt;
      if (e.kind === 'crow' || e.kind === 'bat') e.lane = Math.max(-0.2, Math.min(2.2, e.baseLane + Math.sin(e.age * 2 + e.phase) * 0.18));
      if (e.d >= 1) {
        if (this.shield > 0 && e.kind !== 'boss') this.shield -= 1;
        else this.gateHp -= def.gate;
        e.hp = 0;
        if (e.id === this.lockId) this.lockId = 0;
        this.fx.push({ kind: 'gate', t: 0, dur: 0.5, lane: e.lane });
      }
    }
    this.enemies = this.enemies.filter(e => e.hp > 0);
  }
}

function uniq<T>(list: T[]): T[] { return [...new Set(list)]; }

export { ARTIFACTS, ARTS, MODS, EVOLUTIONS, ENEMIES, WAVES };
