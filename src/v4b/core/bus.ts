// Design ledger 2 starts at the post-warm-up snapshot, after the pulse gate is live.
// Design ledger 4 supplies a manual initial state. Run checkpoints carry only full seals.
import { ART, BODY, RELIC } from './content.js';
import type { ArtId, BodyId, RealmId, RelicId, UltId } from './ids.js';
import {
  createSlots, isSlot, neighbours, redLine, SLOT_INDICES, slotCap, splitMilli, tierOf, tierStep,
  WHEEL_PHYSICS, wrapSlot, type BonusEchoSource, type SlotIndex, type SlotSetup, type Tier,
} from './slots.js';

const P = WHEEL_PHYSICS;
export type CastKind = 'auto_base' | 'player_manual' | 'free_cast' | 'projection';
export type ProjectileKind = 'main' | 'echo' | 'projection';
export type RotationSource = 'player_drag' | 'system';

export type WheelCommand =
  | { op: 'drag'; dir: 1 | -1; teethPassed: number; targetSlotIdx: SlotIndex; reversed?: boolean; settled?: boolean }
  | { op: 'tap_slot'; slotIdx: SlotIndex }
  | { op: 'tap_dantian' };

export type EffectId =
  | 'wenPill' | 'wuPill' | 'lightning' | 'thunderArc' | 'chimeJade' | 'arcRing' | 'twinChannel'
  | 'bridge' | 'triBell' | 'quakeDrum' | 'swordManual' | 'ladle' | 'abacus' | UltId;

interface Causal {
  originCausalId: number;
  chainDepth: number;
}

type BusPayload =
  | { type: 'onNaturalPulse'; amountMilli: number; requestedMilli: number; slotIdx: SlotIndex }
  | { type: 'onGather'; source: 'inflow' | 'kill'; slotIdx: SlotIndex; amountMilli: number }
  | { type: 'onTierUp'; slotIdx: SlotIndex; tier: Tier }
  | { type: 'onOverflowPulse'; slotIdx: SlotIndex; amountMilli: number; receipts: readonly Receipt[]; fast: boolean }
  | ({ type: 'onOverflowHop' } & OverflowHop)
  | { type: 'onCast'; castKind: CastKind; slotIdx: SlotIndex; tier: Tier; art: ArtId;
      spentMilli: number; echoSource?: BonusEchoSource }
  | { type: 'onProjectileFire'; effect: EffectId; slotIdx: SlotIndex; count: number; amountMilli?: number }
  | { type: 'onProjectileFire'; projectileUid: number; targetUid: number | null; projectileKind: ProjectileKind;
      castKind?: CastKind; slotIdx?: SlotIndex }
  | { type: 'onEnemyHit' | 'onEnemyKill'; enemyUid: number; amount?: number; slotIdx?: SlotIndex; castKind?: CastKind }
  | { type: 'onEconomyOrHp'; amount: number; resource: 'stones' | 'gateHp' };

export type BusEvent = Causal & BusPayload;

export interface Receipt {
  slotIdx: SlotIndex | 'dantian' | 'pipe' | 'abacus';
  amountMilli: number;
}

export interface OverflowHop {
  tick: number;
  from: SlotIndex;
  to: SlotIndex | 'pipe' | 'dantian';
  receivedMilli: number;
  voidedMilli: number;
  hop: number;
  relay: boolean;
}

export type EmberAudit = Causal & (
  | { kind: 'kill_income'; enemyUid: number; requestedMilli: number; receivedMilli: number; truncatedMilli: number }
  | { kind: 'detonation'; castKind: 'player_manual'; slotIdx: SlotIndex; spentMilli: number }
);

export interface Transfer {
  source: 'natural' | 'inflow' | 'kill' | 'drag' | 'abacus' | 'dantian' | 'pipe' | SlotIndex;
  sourceDecrease: number;
  received: number;
  voided: number;
  receipts: Receipt[];
}

export interface CastAudit {
  slotIdx: SlotIndex;
  castKind: CastKind;
  spentMilli: number;
  charges: number[];
  emberPoolMilli: number;
}

export interface TickLedger {
  tick: number;
  opening: number;
  closing: number;
  requested: number;
  issued: number;
  redLineTruncated: number;
  sourceDecrease: number;
  received: number;
  voided: number;
  spent: number;
  decayed: number;
  transfers: Transfer[];
  casts: CastAudit[];
  overflowHops: OverflowHop[];
  embers: { openingMilli: number; closingMilli: number; lines: EmberAudit[] };
}

export function assertLedger(ledger: TickLedger) {
  if (ledger.sourceDecrease !== ledger.received + ledger.voided ||
      ledger.opening + ledger.issued !== ledger.closing + ledger.voided + ledger.spent + ledger.decayed ||
      ledger.requested !== ledger.issued + ledger.redLineTruncated ||
      ledger.transfers.some(entry => entry.sourceDecrease !== entry.received + entry.voided ||
        entry.receipts.reduce((sum, receipt) => sum + receipt.amountMilli, 0) !== entry.received ||
        entry.receipts.some(receipt => !Number.isSafeInteger(receipt.amountMilli) || receipt.amountMilli <= 0))) {
    throw new Error('Spirit ledger does not balance');
  }
  const { openingMilli, closingMilli, lines } = ledger.embers;
  const expected = lines.reduce((balance, line) => balance +
    (line.kind === 'kill_income' ? line.receivedMilli : -line.spentMilli), openingMilli);
  if (closingMilli !== expected || closingMilli < 0 || closingMilli > P.EMBER_CAP ||
      lines.some(line => line.kind === 'kill_income' &&
        line.requestedMilli !== line.receivedMilli + line.truncatedMilli)) {
    throw new Error('Ember ledger does not balance');
  }
}

export type RelicStacks = Partial<Record<RelicId, number>>;

export interface WheelSetup {
  slots?: readonly SlotSetup[];
  bodyId?: BodyId;
  realm?: RealmId;
  top?: SlotIndex;
  lastPlayerDir?: 0 | 1 | -1;
  relics?: RelicStacks;
  bridgeTarget?: SlotIndex;
  redSealOverflowBias?: boolean;
  dantianMilli?: number;
  pipeMilli?: number;
  emberPoolMilli?: number;
  abacusMilli?: number;
  mainProjectiles?: number;
}

interface CastSnapshot {
  slotIdx: SlotIndex;
  art: ArtId;
  tier: Tier;
}
interface ScheduledCast extends CastSnapshot { tick: number; cause: Causal }

export class Wheel {
  slots;
  readonly bodyId: BodyId;
  readonly realm: RealmId;
  readonly relics: RelicStacks;
  readonly bridgeTarget?: SlotIndex;
  readonly redSealOverflowBias: boolean;
  top: SlotIndex;
  lastPlayerDir: 0 | 1 | -1;
  dantianMilli: number;
  pipeMilli: number;
  pipePending: boolean;
  abacusMilli: number;
  emberPoolMilli: number;
  mainProjectiles: number;
  tick = 0;
  breakWindow = false;
  puzzleLockActive = false;
  leiguMomentum = 0;
  private lastDragPulse = 0;
  private lastLeiguDir: 0 | 1 | -1 = 0;
  private lastLeiguPulse = 0;
  private lastLeiguInputMs = -Infinity;
  private stagedTeeth = 0;
  private awaitingSpill = false;
  private triActive = false;
  private pendingInflow = 0;
  private issuedThisSecond = 0;
  private issuanceWindow = 0;
  private nextCausalId = 1;
  private readonly delayed: ScheduledCast[] = [];
  events: BusEvent[] = [];
  ledger: TickLedger;

  constructor(setup: WheelSetup = {}) {
    this.slots = createSlots(setup.slots);
    this.bodyId = setup.bodyId ?? 'sanxiu';
    this.realm = setup.realm ?? 'lianqi';
    this.top = setup.top ?? 0;
    this.lastPlayerDir = setup.lastPlayerDir ?? 0;
    this.relics = { ...setup.relics };
    this.bridgeTarget = setup.bridgeTarget;
    this.redSealOverflowBias = setup.redSealOverflowBias ?? false;
    this.dantianMilli = setup.dantianMilli ?? 0;
    this.pipeMilli = setup.pipeMilli ?? 0;
    this.pipePending = this.pipeMilli > 0;
    this.abacusMilli = setup.abacusMilli ?? 0;
    this.emberPoolMilli = setup.emberPoolMilli ?? 0;
    this.mainProjectiles = setup.mainProjectiles ?? 0;
    this.triActive = this.hasThreeColors();
    this.ledger = this.newLedger();
  }

  stacks(id: RelicId) {
    return Math.min(this.relics[id] ?? 0, RELIC[id].max ?? Infinity);
  }

  kindOf(index: SlotIndex) {
    const { art, mod } = this.slots[index];
    return art ? (mod === 'lock' ? 'manual' : ART[art].kind) : null;
  }

  canRelease(index: SlotIndex) {
    const slot = this.slots[index];
    const minimumTier = slot.mod === 'hover' ? 2 : 3;
    return this.kindOf(index) === 'manual' && tierOf(slot) >= minimumTier &&
      (slot.mod !== 'burst' || this.breakWindow);
  }

  get dantianTotalMilli() { return this.dantianMilli + this.pipeMilli; }
  get ultId() { return BODY[this.bodyId]; }

  get canUseUltimate() {
    if (this.puzzleLockActive) return false;
    return this.ultId === 'zixiao' ? this.leiguMomentum > 0 : this.dantianTotalMilli >= P.DANTIAN_CAP;
  }

  private totalSpirit() {
    return this.slots.reduce((total, slot) => total + slot.chargeMilli, this.dantianTotalMilli + this.abacusMilli);
  }

  private newLedger(pulse = false): TickLedger {
    // Pulse four closes the first second, including any kills caused by that
    // pulse. Only the next independent action can start a fresh allowance.
    const window = Math.floor((this.tick - Number(pulse)) / 4);
    if (window !== this.issuanceWindow) {
      this.issuanceWindow = window;
      this.issuedThisSecond = 0;
    }
    const opening = this.totalSpirit();
    return {
      tick: this.tick, opening, closing: opening, requested: 0, issued: 0, redLineTruncated: 0,
      sourceDecrease: 0, received: 0, voided: 0, spent: 0, decayed: 0, transfers: [], casts: [], overflowHops: [],
      embers: { openingMilli: this.emberPoolMilli, closingMilli: this.emberPoolMilli, lines: [] },
    };
  }

  private begin(pulse = false) {
    this.ledger = this.newLedger(pulse);
    this.events = [];
    return this.cause();
  }

  private end() {
    this.ledger.closing = this.totalSpirit();
    this.ledger.embers.closingMilli = this.emberPoolMilli;
    assertLedger(this.ledger);
    if (!this.breakWindow && SLOT_INDICES.some(index => this.isBurstReady(index))) {
      throw new Error('Unresolved burst outside a break window');
    }
    return this.ledger;
  }

  cause(): Causal { return { originCausalId: this.nextCausalId++, chainDepth: 0 }; }

  private emit(payload: BusPayload, cause: Causal) {
    if (cause.chainDepth <= P.MAX_CHAIN_DEPTH) this.events.push({ ...cause, ...payload });
  }

  private effect(effect: EffectId, slotIdx: SlotIndex, count: number, cause: Causal, amountMilli?: number) {
    this.emit({ type: 'onProjectileFire', effect, slotIdx, count, amountMilli }, cause);
  }

  private transfer(source: Transfer['source'], amount: number) {
    const record: Transfer = { source, sourceDecrease: amount, received: 0, voided: amount, receipts: [] };
    this.ledger.transfers.push(record);
    this.ledger.sourceDecrease += amount;
    this.ledger.voided += amount;
    return record;
  }

  private receipt(record: Transfer, slotIdx: Receipt['slotIdx'], amountMilli: number) {
    if (amountMilli <= 0) return;
    record.received += amountMilli;
    record.voided -= amountMilli;
    record.receipts.push({ slotIdx, amountMilli });
    this.ledger.received += amountMilli;
    this.ledger.voided -= amountMilli;
  }

  private deposit(index: SlotIndex, amount: number, record: Transfer, cap = slotCap(this.slots[index])) {
    const slot = this.slots[index];
    const actual = Math.min(amount, Math.max(0, cap - slot.chargeMilli));
    slot.chargeMilli += actual;
    this.receipt(record, index, actual);
    return actual;
  }

  private issue(amount: number) {
    const actual = Math.min(amount, redLine(this.realm) - this.issuedThisSecond);
    this.issuedThisSecond += actual;
    this.ledger.requested += amount;
    this.ledger.issued += actual;
    this.ledger.redLineTruncated += amount - actual;
    return actual;
  }

  private tiers() { return this.slots.map(tierOf); }

  private settleRises(before: readonly Tier[], cause: Causal, nativePulse = false) {
    for (const index of SLOT_INDICES) {
      const slot = this.slots[index];
      const after = tierOf(slot);
      for (let tier = before[index] + 1; tier <= after; tier++) {
        this.emit({ type: 'onTierUp', slotIdx: index, tier: tier as Tier }, cause);
        if (slot.art === 'censer' && this.top === index) slot.incense = Math.min(3, slot.incense + (slot.honed ? 2 : 1));
        if (nativePulse && tier === 3 && this.bodyId === 'yaotong' && slot.wuPills) {
          this.effect('wuPill', index, slot.wuPills, cause);
          slot.wuPills = 0;
        }
      }
    }
    const tri = this.hasThreeColors();
    if (tri && !this.triActive && this.stacks('triBell')) {
      this.effect('triBell', this.top, this.stacks('triBell'), cause);
    }
    this.triActive = tri;
  }

  private hasThreeColors() {
    const tiers = this.tiers();
    return tiers.includes(1) && tiers.includes(2) && tiers.includes(3);
  }

  private condense(milli: readonly number[]) {
    if (this.bodyId !== 'yaotong' || !this.lastPlayerDir) return;
    for (const index of [...neighbours(this.top)].sort((a, b) => a - b)) {
      const slot = this.slots[index];
      const room = 3 - slot.wenPills - slot.wuPills;
      const total = slot.pillProgressMilli + milli[index];
      const pills = Math.min(room, Math.floor(total / 12_000));
      if (this.lastPlayerDir === 1) slot.wenPills += pills;
      else slot.wuPills += pills;
      slot.pillProgressMilli = pills === room ? 0 : total % 12_000;
    }
  }

  private overflowHop(from: SlotIndex, to: OverflowHop['to'], receivedMilli: number, hop = 0): OverflowHop {
    return { tick: this.tick, from, to, receivedMilli, voidedMilli: 0, hop, relay: hop > 0 };
  }

  private publishHops(paths: OverflowHop[], cause: Causal) {
    this.ledger.overflowHops.push(...paths);
    for (const path of paths) this.emit({ type: 'onOverflowHop', ...path }, cause);
  }

  private distribute(record: Transfer, shares: readonly (readonly [SlotIndex, number])[], amount: number,
    origin: SlotIndex, pillCredit?: number[], lastBurstPass = false) {
    const paths: OverflowHop[] = [];
    if (!amount) return paths;
    const maxHops = this.realm === 'lianqi' ? 0 : this.stacks('chainClasp');
    const cap = (index: SlotIndex) => {
      const slot = this.slots[index];
      // At the pass limit, a relay can keep flowing but cannot re-seal a burst slot whose turn passed.
      const cannotReseal = lastBurstPass && index < origin && slot.mod === 'burst' && this.kindOf(index) === 'manual';
      return slotCap(slot) - Number(cannotReseal);
    };
    const receive = (from: SlotIndex, to: SlotIndex, remaining: number, hop: number) => {
      const actual = this.deposit(to, remaining, record, cap(to));
      if (pillCredit) pillCredit[to] += actual;
      const path = this.overflowHop(from, to, actual, hop);
      paths.push(path);
      return path;
    };
    const direct = splitMilli(amount, shares).filter(share => share.amount > 0).map(share => ({
      ...share, path: receive(origin, share.index, share.amount, 0),
    }));
    for (const share of direct) {
      let path = share.path;
      let index = share.index;
      let remainder = share.amount - path.receivedMilli;
      const seen = new Set([origin, index]);
      for (let hop = 1; remainder > 0 && hop <= maxHops; hop++) {
        let next: SlotIndex | undefined;
        for (let distance = 1; distance < 5; distance++) {
          const candidate = wrapSlot(index + distance);
          const target = this.slots[candidate];
          if (!seen.has(candidate) && target.chargeMilli < cap(candidate) &&
              tierOf(target) !== tierOf(this.slots[index])) {
            next = candidate;
            break;
          }
        }
        if (next === undefined) break;
        path = receive(index, next, remainder, hop);
        remainder -= path.receivedMilli;
        index = next;
        seen.add(index);
      }
      path.voidedMilli = remainder;
    }
    return paths;
  }

  // The pearl draws from the same red-line allowance as the sockets. Keep their
  // tier cadence intact and never issue a point for which the pearl has no room.
  private gather(source: 'inflow' | 'kill', requested: number, cause: Causal) {
    if (this.ultId !== 'guiyuan' || this.puzzleLockActive) return;
    const room = P.DANTIAN_CAP - this.dantianTotalMilli;
    if (!room) return;
    const amountMilli = this.issue(Math.min(requested, room));
    if (!amountMilli) return;
    this.dantianMilli += amountMilli;
    this.receipt(this.transfer(source, amountMilli), 'dantian', amountMilli);
    return { ...cause, type: 'onGather' as const, source, slotIdx: this.top, amountMilli };
  }

  /** Projectiles can land between pulses. Never amend an already drained ledger. */
  recordKill(enemyUid: number, cause: Causal, thunder: boolean, duringCast: boolean) {
    if (!duringCast) this.ledger = this.newLedger();
    if (thunder) this.recordThunderKill(enemyUid, cause);
    const event = this.gather('kill', P.DANTIAN_KILL_MILLI, cause);
    this.ledger.closing = this.totalSpirit();
    return event;
  }

  private naturalPulse(bonus: number, cause: Causal) {
    const requested = P.BASE_INFLOW_PER_PULSE[this.realm] + this.pendingInflow + bonus;
    this.pendingInflow = 0;
    const actual = this.issue(requested);
    this.emit({ type: 'onNaturalPulse', slotIdx: this.top, requestedMilli: requested, amountMilli: actual }, cause);
    if (!actual) return [0, 0, 0, 0, 0];

    const top = this.slots[this.top];
    const [left, right] = neighbours(this.top);
    const record = this.transfer('natural', actual);
    const gathered = this.gather('inflow', Math.floor(actual * P.DANTIAN_INFLOW_PERCENT / 100), cause);
    if (gathered) this.events.push(gathered);
    let topShare = actual;
    const splitTarget = top.inflowSplitSlotIdx;
    if (splitTarget !== undefined) {
      const shares = [[this.top, 70], [splitTarget, 30]] as const;
      const parts = splitMilli(actual, shares);
      const [topPart, splitPart] = this.top <= splitTarget ? parts : [parts[1], parts[0]];
      topShare = topPart.amount;
      this.deposit(splitTarget, splitPart.amount, record);
    }
    const pipe = top.art === 'pipe' && this.kindOf(this.top) === 'auto';
    if (pipe) {
      const bound = top.boundTargetSlotIdx;
      const shares = top.honed ? splitMilli(topShare, [[bound, 70], [left, 15], [right, 15]]) :
        [{ index: bound, amount: topShare }];
      const boundBefore = this.slots[bound].chargeMilli;
      for (const share of shares) this.deposit(share.index, share.amount, record);
      if (this.slots[bound].chargeMilli > boundBefore) top.siphonPulseCount++;
      return [0, 0, 0, 0, 0];
    }

    const excess = topShare - this.deposit(this.top, topShare, record);
    const pillCredit = [0, 0, 0, 0, 0];
    if (excess) {
      const receiptStart = record.receipts.length;
      const bound = this.bridgeTarget ?? wrapSlot(this.top + 2);
      const bridge = this.stacks('bridge');
      const side = bridge ? 35 : 50;
      const bias = this.redSealOverflowBias ?
        (Number(this.kindOf(left) === 'manual') - Number(this.kindOf(right) === 'manual')) * 10 : 0;
      const shares = bridge ? [[left, side + bias], [right, side - bias], [bound, 30]] as const :
        [[left, side + bias], [right, side - bias]] as const;
      const firstSip = this.awaitingSpill && !this.puzzleLockActive ?
        Math.min(excess, P.DANTIAN_CAP - this.dantianTotalMilli) : 0;
      if (firstSip) {
        this.awaitingSpill = false;
        this.pipeMilli += firstSip;
        this.pipePending = true;
        this.receipt(record, 'pipe', firstSip);
      }
      const voidBefore = record.voided - (excess - firstSip);
      const paths = this.distribute(record, shares, excess - firstSip, this.top, pillCredit);
      if (firstSip) paths.unshift(this.overflowHop(this.top, 'pipe', firstSip));
      if (this.bodyId === 'sanxiu' && this.realm !== 'lianqi' && !this.puzzleLockActive) {
        const microflow = Math.min(Math.floor(excess * P.SANXIU_OVERFLOW_RECLAIM_PERCENT / 100), record.voided - voidBefore,
          P.DANTIAN_CAP - this.dantianTotalMilli);
        this.dantianMilli += microflow;
        this.receipt(record, 'dantian', microflow);
        let reclaimed = microflow;
        for (const path of paths) {
          const amount = Math.min(reclaimed, path.voidedMilli);
          path.voidedMilli -= amount;
          reclaimed -= amount;
        }
        if (microflow) paths.push(this.overflowHop(this.top, 'dantian', microflow));
      }
      this.publishHops(paths, cause);
      this.emit({
        type: 'onOverflowPulse', slotIdx: this.top, amountMilli: excess,
        receipts: record.receipts.slice(receiptStart), fast: top.mod === 'twin',
      }, cause);
      if (this.stacks('twinChannel')) this.effect('twinChannel', this.top, this.stacks('twinChannel'), cause);
      if (bridge > 1) this.effect('bridge', bound, bridge - 1, cause);
    }
    return pillCredit;
  }

  /** Full native pulse. The optional bonus represents any other red-line-limited natural inflow. */
  pulse(extraNaturalMilli = 0): TickLedger {
    if (!Number.isSafeInteger(extraNaturalMilli) || extraNaturalMilli < 0) throw new RangeError('Invalid inflow');
    this.tick++;
    const cause = this.begin(true);
    const before = this.tiers();
    const top = this.slots[this.top];
    const pumpCount = top.siphonPulseCount;
    const pillCredit = this.naturalPulse(extraNaturalMilli, cause);
    this.settleRises(before, cause, true);
    this.condense(pillCredit);
    if (this.tick - this.lastLeiguPulse >= 4 && this.leiguMomentum > 0) this.leiguMomentum--;

    for (const index of SLOT_INDICES) {
      const slot = this.slots[index];
      if (this.kindOf(index) === 'auto' && index !== this.top) {
        const loss = Math.min(slot.chargeMilli, slot.mod === 'gourd' ? P.GOURD_DECAY_PER_PULSE : P.AUTO_DECAY_PER_PULSE);
        slot.chargeMilli -= loss;
        if (!slot.chargeMilli) slot.autoPulses = 0;
        this.ledger.decayed += loss;
      }
    }
    this.settleCasts(cause, pumpCount);
    this.triActive &&= this.hasThreeColors();
    return this.end();
  }

  /** Replicas preserve the original slot and its freshly accumulated charge. */
  scheduleReplica(cast: CastSnapshot, ancestor?: Causal) {
    const root = ancestor ?? this.cause();
    this.delayed.push({ ...cast, tick: this.tick + 2,
      cause: { ...root, chainDepth: root.chainDepth + 1 } });
  }

  apply(command: WheelCommand, elapsedMs = this.tick * P.PULSE_INTERVAL_MS): TickLedger {
    const cause = this.begin();
    switch (command.op) {
      case 'drag':
        this.rotate(command, cause, elapsedMs);
        break;
      case 'tap_dantian':
        this.tapDantian(cause);
        break;
      case 'tap_slot': {
        if (!isSlot(command.slotIdx)) break;
        const slot = this.slots[command.slotIdx];
        const hasRoom = slot.chargeMilli < slotCap(slot);
        if (this.canRelease(command.slotIdx) && (this.canUseUltimate || !hasRoom)) {
          this.cast(command.slotIdx, 'player_manual', cause, tierOf(slot));
        } else if (this.bodyId === 'sanxiu' && this.pipePending && !this.puzzleLockActive && hasRoom) {
          this.deliverPipe(command.slotIdx, cause);
        } else if (this.canRelease(command.slotIdx)) {
          this.cast(command.slotIdx, 'player_manual', cause, tierOf(slot));
        }
        break;
      }
    }
    this.settleCasts(cause);
    return this.end();
  }

  private settleCasts(cause: Causal, pumpCount?: number) {
    for (let pass = 0; pass < SLOT_INDICES.length; pass++) {
      for (const index of SLOT_INDICES) {
        if (pass === 0 && pumpCount !== undefined) this.castOnPulse(index, cause, pumpCount);
        if (!this.breakWindow && this.isBurstReady(index)) {
          this.cast(index, 'free_cast', cause, 3, undefined, pass === SLOT_INDICES.length - 1);
        }
      }
      if (this.breakWindow || !SLOT_INDICES.some(index => this.isBurstReady(index))) return;
    }
  }

  private castOnPulse(index: SlotIndex, cause: Causal, pumpCount: number) {
    const slot = this.slots[index];
    // Keep the cadence of a spinning Auto until it drains. Overflow alone must never
    // start a parked slot, and conduits still require the top inflow.
    const sustaining = slot.autoPulses > 0 && slot.chargeMilli > 0 && slot.art && !ART[slot.art].conduit;
    if ((index === this.top || sustaining) && this.kindOf(index) === 'auto') {
      slot.autoPulses++;
      const pipe = slot.art === 'pipe';
      const canPump = slot.siphonPulseCount > pumpCount && slot.siphonPulseCount >= 12 && slot.siphonPulseCount % 4 === 0;
      if (pipe ? canPump : slot.autoPulses % P.AUTO_FIRE_INTERVAL_PULSES === 0) {
        this.cast(index, 'auto_base', cause, pipe ? 3 : tierOf(slot));
      }
    }
    for (let i = 0; i < this.delayed.length; ) {
      const scheduled = this.delayed[i];
      if (scheduled.slotIdx !== index || scheduled.tick > this.tick) { i++; continue; }
      this.delayed.splice(i, 1);
      this.cast(index, 'free_cast', scheduled.cause, scheduled.tier, scheduled.art);
    }
  }

  private isBurstReady(index: SlotIndex) {
    return this.slots[index].mod === 'burst' && this.kindOf(index) === 'manual' && tierOf(this.slots[index]) === 3;
  }

  resolveExpiredBursts() {
    if (this.breakWindow || !SLOT_INDICES.some(index => this.isBurstReady(index))) return null;
    this.settleCasts(this.begin());
    return this.end();
  }

  rotateSystem(index: SlotIndex) {
    if (!isSlot(index) || index === this.top) return;
    const old = this.slots[this.top];
    if (old.autoPulses < P.AUTO_FIRE_INTERVAL_PULSES || !old.chargeMilli || (old.art && ART[old.art].conduit)) {
      old.autoPulses = 0;
    }
    this.top = index;
  }

  private rotate(command: Extract<WheelCommand, { op: 'drag' }>, cause: Causal, elapsedMs: number) {
    const { dir, teethPassed, targetSlotIdx } = command;
    if ((dir !== 1 && dir !== -1) || !isSlot(targetSlotIdx) || !Number.isSafeInteger(teethPassed) ||
        teethPassed < 1 || wrapSlot(this.top + dir * teethPassed) !== targetSlotIdx) return;
    if (this.bodyId === 'leigu') this.windThunder(command, elapsedMs);
    if (command.settled === false) return;

    const oldTop = this.top;
    const before = this.tiers();
    if (oldTop !== targetSlotIdx) {
      const oldSlot = this.slots[oldTop];
      const newSlot = this.slots[targetSlotIdx];
      this.rotateSystem(targetSlotIdx);
      if (oldSlot.art === 'censer' && oldSlot.incense) {
        for (let i = 0; i < oldSlot.incense && newSlot.bonusEchoQueue.length < 3; i++) {
          newSlot.bonusEchoQueue.push('incense');
        }
        oldSlot.incense = 0;
      }
      if (this.abacusMilli && !this.puzzleLockActive && this.stacks('abacus')) {
        const charge = this.abacusMilli;
        this.abacusMilli = 0;
        this.deposit(targetSlotIdx, charge, this.transfer('abacus', charge));
        if (this.stacks('abacus') > 1) {
          this.effect('abacus', targetSlotIdx, 3 * (this.stacks('abacus') - 1), cause);
        }
      }
    }
    this.lastPlayerDir = dir;
    if (this.bodyId === 'leigu' && !command.reversed) {
      const bolts = teethPassed > 1 ? Math.min(this.leiguMomentum, teethPassed) : 0;
      for (let i = 1; i <= bolts; i++) this.effect('lightning', wrapSlot(oldTop + i * dir), 1, cause);
      const unused = this.leiguMomentum - bolts;
      if (unused) {
        const issued = this.issue(unused * P.LEIGU_RESIDUAL_MILLI_PER_LAYER);
        this.deposit(targetSlotIdx, issued, this.transfer('drag', issued));
      }
      this.leiguMomentum = 0;
      this.stagedTeeth = 0;
    }
    if (!command.reversed && this.lastDragPulse < this.tick) {
      this.lastDragPulse = this.tick;
      if (this.stacks('thunderBell')) this.effect('lightning', wrapSlot(oldTop + dir), this.stacks('thunderBell'), cause);
      if (teethPassed >= 3 && this.stacks('chimeJade')) {
        this.pendingInflow += Math.floor(P.BASE_INFLOW_PER_PULSE[this.realm] / 2);
        this.effect('chimeJade', targetSlotIdx, this.stacks('chimeJade'), cause);
      }
    }
    this.settleRises(before, cause);
  }

  private windThunder(command: Extract<WheelCommand, { op: 'drag' }>, elapsedMs: number) {
    const { dir, teethPassed, reversed } = command;
    if (reversed || (this.lastLeiguDir && dir !== this.lastLeiguDir && elapsedMs - this.lastLeiguInputMs <= 200)) {
      this.leiguMomentum = Math.max(0, this.leiguMomentum - 2);
    }
    if (dir !== this.lastLeiguDir || reversed) this.stagedTeeth = 0;
    this.lastLeiguDir = dir;
    this.lastLeiguInputMs = elapsedMs;
    if (reversed || this.lastLeiguPulse >= this.tick || teethPassed <= this.stagedTeeth) return;
    this.lastLeiguPulse = this.tick;
    this.leiguMomentum = Math.min(15, this.leiguMomentum + teethPassed - this.stagedTeeth);
    this.stagedTeeth = teethPassed;
  }

  private deliverPipe(index: SlotIndex, cause: Causal) {
    const before = this.tiers();
    const slot = this.slots[index];
    const actual = Math.min(this.pipeMilli, slotCap(slot) - slot.chargeMilli);
    this.pipeMilli -= actual;
    this.pipePending = this.pipeMilli > 0;
    this.deposit(index, actual, this.transfer('pipe', actual));
    this.settleRises(before, cause);
  }

  private tapDantian(cause: Causal) {
    if (this.puzzleLockActive) return;
    if (!this.canUseUltimate) {
      if (this.bodyId !== 'sanxiu') return;
      const slot = this.slots[this.top];
      const amount = Math.min(Math.floor(slot.chargeMilli / 2), P.DANTIAN_CAP - this.dantianTotalMilli);
      slot.chargeMilli -= amount;
      this.pipeMilli += amount;
      this.awaitingSpill = !amount && !this.pipeMilli;
      this.pipePending = this.pipeMilli > 0;
      this.receipt(this.transfer(this.top, amount), 'pipe', amount);
      this.triActive &&= this.hasThreeColors();
      return;
    }
    if (this.ultId === 'zixiao') {
      this.effect('zixiao', this.top, this.leiguMomentum, cause);
      this.leiguMomentum = 0;
      return;
    }
    if (this.ultId === 'guiyuan') {
      this.ledger.spent += this.dantianTotalMilli;
      this.dantianMilli = this.pipeMilli = 0;
      this.awaitingSpill = false;
      this.pipePending = false;
      const litTiers = this.tiers().reduce<number>((total, tier) => total + tier, 0);
      this.effect('guiyuan', this.top, Math.max(1, litTiers), cause);
      return;
    }
    const before = this.tiers();
    const recipients = SLOT_INDICES.filter(index => before[index] === 0);
    for (const index of SLOT_INDICES) {
      const slot = this.slots[index];
      if (slot.wenPills) this.effect('wenPill', index, slot.wenPills, cause);
      if (slot.wuPills) this.effect('wuPill', index, slot.wuPills, cause);
      slot.wenPills = slot.wuPills = 0;
    }
    if (recipients.length) {
      const share = Math.floor(P.DANTIAN_CAP / recipients.length);
      const after = recipients.map(index => Math.min(share, slotCap(this.slots[index]) - this.slots[index].chargeMilli));
      const amount = after.reduce((sum, value) => sum + value, 0);
      this.dantianMilli -= amount;
      const transfer = this.transfer('dantian', amount);
      recipients.forEach((index, i) => this.deposit(index, after[i], transfer));
      this.settleRises(before, cause);
    }
    this.effect('jiuzhuan', this.top, 1, cause);
  }

  private cast(index: SlotIndex, castKind: CastKind, cause: Causal, tier: Tier, replicaArt?: ArtId, lastBurstPass = false) {
    if (cause.chainDepth > P.MAX_CHAIN_DEPTH) return;
    const slot = this.slots[index];
    const art = replicaArt ?? slot.art;
    if (!art) return;
    const manual = castKind === 'player_manual';
    const volley = manual && tier === 3 && this.stacks('volley') ?
      SLOT_INDICES.flatMap(slotIdx => {
        const other = this.slots[slotIdx];
        const tier = tierOf(other);
        return slotIdx !== index && this.kindOf(slotIdx) === 'manual' && tier === 3 ? [{ slotIdx, tier }] : [];
      }) : [];
    const consuming = manual || (castKind === 'free_cast' && replicaArt === undefined);
    const before = this.tiers();
    let paid = 0;
    if (consuming) {
      const retained = manual && slot.mod === 'backflow' ? tierStep(slot) : 0;
      paid = manual && tier === 2 ? tierStep(slot) : slot.chargeMilli - retained;
      slot.chargeMilli -= paid;
    }

    this.emit({ type: 'onCast', castKind, slotIdx: index, art, tier, spentMilli: paid }, cause);
    if (consuming && art === 'ladle') {
      const [left, right] = neighbours(index);
      const record = this.transfer(index, paid);
      this.publishHops(this.distribute(record, [[left, 50], [right, 50]], paid, index, undefined, lastBurstPass), cause);
      this.settleRises(before, cause);
      if (slot.honed) {
        for (const recipient of SLOT_INDICES) {
          if (before[recipient] < 3 && tierOf(this.slots[recipient]) === 3) this.effect('ladle', recipient, 1, cause);
        }
      }
    } else {
      this.ledger.spent += paid;
    }

    if (manual && slot.wenPills) {
      this.effect('wenPill', index, slot.wenPills, cause);
      slot.wenPills = 0;
    }
    if (manual && this.emberPoolMilli) {
      this.ledger.embers.lines.push({
        ...cause, kind: 'detonation', castKind: 'player_manual', slotIdx: index, spentMilli: this.emberPoolMilli,
      });
      this.effect('arcRing', index, 1, cause, this.emberPoolMilli);
      this.emberPoolMilli = 0;
    }
    if ((manual || castKind === 'free_cast') && this.stacks('quakeDrum')) {
      this.effect('quakeDrum', index, tier, cause, this.stacks('quakeDrum') * 1000);
    }

    let projected = false;
    if ((manual || castKind === 'auto_base') && (ART[art].power > 0 || (manual && slot.honed))) {
      const echoSource = slot.bonusEchoQueue.shift();
      if (echoSource) {
        projected = true;
        this.emit({
          type: 'onCast', castKind: 'projection', slotIdx: index, art, tier, spentMilli: 0, echoSource,
        }, { ...cause, chainDepth: cause.chainDepth + 1 });
      }
    }

    this.triActive &&= this.hasThreeColors();
    this.ledger.casts.push({
      slotIdx: index, castKind, spentMilli: paid, charges: this.slots.map(item => item.chargeMilli),
      emberPoolMilli: this.emberPoolMilli,
    });
    // Projections cost nothing but are still one of the four audited cast sources.
    if (projected) this.ledger.casts.push({
      slotIdx: index, castKind: 'projection', spentMilli: 0, charges: this.slots.map(item => item.chargeMilli),
      emberPoolMilli: this.emberPoolMilli,
    });
    for (const other of volley) {
      this.cast(other.slotIdx, 'free_cast', { ...cause, chainDepth: cause.chainDepth + 1 }, other.tier);
    }
  }

  recordMainProjectile(slotIdx: SlotIndex, cause: Causal): Extract<BusEvent, { effect: EffectId }> | null {
    this.mainProjectiles++;
    const stacks = this.stacks('swordManual');
    return stacks && this.mainProjectiles % 25 === 0 ?
      { originCausalId: cause.originCausalId, chainDepth: cause.chainDepth,
        type: 'onProjectileFire', effect: 'swordManual', slotIdx, count: 6 + 3 * (stacks - 1) } : null;
  }

  recordThunderKill(enemyUid: number, cause: Causal) {
    const stacks = this.stacks('arcRing');
    if (!stacks) return;
    const requestedMilli = (4 + 2 * (stacks - 1)) * P.MILLI_PER_POINT;
    const receivedMilli = Math.min(requestedMilli, P.EMBER_CAP - this.emberPoolMilli);
    this.emberPoolMilli += receivedMilli;
    this.ledger.embers.closingMilli = this.emberPoolMilli;
    this.ledger.embers.lines.push({
      ...cause, kind: 'kill_income', enemyUid, requestedMilli, receivedMilli, truncatedMilli: requestedMilli - receivedMilli,
    });
  }
}

export interface WheelGesture {
  maxDistancePx: number;
  cancelled?: boolean;
  target: SlotIndex | 'dantian' | null;
  /** Signed net teeth at release, measured after 72-degree snapping. */
  netTeeth: number;
  reversed?: boolean;
}

export function resolveWheelGesture(gesture: WheelGesture, top: SlotIndex): WheelCommand | null {
  if (gesture.cancelled) return null;
  if (gesture.maxDistancePx > P.DRAG_TAKEOVER_PX) {
    if (!Number.isSafeInteger(gesture.netTeeth) || !gesture.netTeeth) return null;
    return {
      op: 'drag', dir: gesture.netTeeth > 0 ? 1 : -1, teethPassed: Math.abs(gesture.netTeeth),
      targetSlotIdx: wrapSlot(top + gesture.netTeeth), reversed: gesture.reversed,
    };
  }
  if (gesture.target === 'dantian') return { op: 'tap_dantian' };
  return gesture.target === null ? null : { op: 'tap_slot', slotIdx: gesture.target };
}
