// Player-facing copy schema for V4 方案 B. Written by the orchestrator; copy.ts (Neon) implements `Copy`.
// Templates use {name} placeholders filled by the UI. Keep every string short enough for a 393-logical-px portrait screen:
// titles ≤ 8 字, card names ≤ 6 字, one-line descriptions ≤ 28 字, bubbles ≤ 18 字.
import type { SetId } from '../core/sets.js';
import type {
  AffixId, ArtId, BodyId, BossSkillId, ChoiceId, DiagId, EnemyId, FactionId, LotId, ModId, NodeId, RealmId, RelicId, ResonanceId, UltId,
} from '../core/ids.js';

export interface NamedDesc {
  name: string;
  /** Default simplified one-line description shown on cards (≤ 18 字, instant clarity). */
  desc: string;
  /** Optional expanded mechanics shown when clicking the 「详情」 button. */
  detail?: string;
}

export type TagTone = 'dmg' | 'ctrl' | 'guard' | 'buff';

export interface ArtCopy {
  name: string;
  /** Two characters beneath the wheel icon. */
  short: string;
  /** Two-character functional keyword shown on the wheel & loadout: 单伤 / 群伤 / 减益 / 打断 / 控制 / 盾疗 / 追击 ... */
  tag: string;
  /** Visual color tone for the keyword badge. */
  tagTone: TagTone;
  /** Short role badge, e.g. '自动·单点' / '主动·控制' / '被动·追击'. */
  role: string;
  /** One-character verb shown as the big seal on cast: 斩 / 落 / 罩 / 镇 / 定 / 缚 / 吸 ... */
  verb: string;
  /** Tier lines 青瓷 / 哑金 / 朱砂 (Conduit: only [0] is used). */
  tiers: [string, string, string];
  /** Default simplified card summary (ultra-short, instant scan). */
  flavor: string;
  /** Full detailed explanation shown inside 「详情」 modal. */
  detail: string;
  /** 被动蓄势法宝：每阶增益、3 / 5 / 8 阶质变、开锋。 */
  passive?: {
    /** template {value}: the current linear gain, e.g. '剑系伤害 +{value}%' */
    perTier: string;
    milestones: [string, string, string];
    /** Short names of the three milestones for the banner, e.g. 随手分剑. */
    names: [string, string, string];
    honed: string;
  };
}

export interface NodeCopy {
  /** Map label, ≤ 6 字. */
  title: string;
  /** Map tooltip / node intro, ≤ 40 字. */
  intro: string;
  /** Big banner on entering the battle/event, ≤ 6 字. */
  banner?: string;
  /** Sub line under the banner, ≤ 18 字. */
  bannerSub?: string;
}

export interface Copy {
  ui: {
    gameTitle: string; subtitle: string;
    start: string; continueRun: string; again: string; toTitle: string; resume: string; restart: string; pause: string;
    skip: string; /** template {stones} */ skipHint: string;
    /** Title notice when the saved profile comes from a newer build (this run is not saved). */
    readOnlyProfile: string;
    /** Shown while the latest progress is only in memory because a storage write failed (retried automatically). */
    savePending: string;
    /** Shown when another session saved newer progress, so this run stopped saving and plays on in memory. */
    saveDetached: string;
    nextWave: string; enterNode: string; confirm: string;
    stones: string; hp: string; clouds: string; unresolved: string; realm: string; act: string;
    pickOne: string; drawLot: string; lotTitle: string; lotHint: string; mapHint: string; offerHint: string; equipHint: string; equipFullHint: string; relicHint: string; swapLot: string; carryOn: string;
    starterTitle: string; starterHint: string; bodyRow: string; bodyNew: string; bodyNewHint: string; detailBtn: string; upgradeTag: string; dantianTag: string; maxTierLabel: string; lockedTier: string;
    tiers: [string, string, string]; emptySlot: string; emptySlotDesc: string; singleTier: string;
    seal: string; charging: string; nextTier: string; topEffect: string; slotNumber: string; openingSlot: string; noMod: string;
    tuneHint: string; restore: string; bag: string; bagHint: string;
    equipTitle: string; unequipArt: string; unequipMod: string; bagEmpty: string; runeLabel: string;
    passiveTag: string; passiveKind: string; passiveRow: string;
    /** template {art} {tier} {next} {points} */ passiveNext: string;
    /** template {art} {tier} */ passiveTop: string;
    /** template {art} {tier} */ passiveWarn: string;
    /** template {art} {tier} {name} */ passiveBanner: string;
    /** template {tier} {share} */ passiveShare: string;
    passiveMilestonesTitle: string; passiveHoned: string; passiveModForbidden: string; passiveLimit: string; passiveGrace: string;
    artBook: string; wheelSection: string; dantianSection: string; bodySection: string;
    manualsSection: string; relicsSection: string; none: string; back: string; resonanceTitle: string;
    previous: string; next: string;
    effects: string; effectsStandard: string; effectsSimple: string; settings: string;
    wave: string; combo: string;
    resonance: Record<ResonanceId, string>; // templates, e.g. withArt: '共鸣·{art}'
    actNames: [string, string, string];
    settlementWin: string; settlementLose: string; /** template {n} */ runNo: string;
    unlockTitle: string; /** template {items} */ unlockNext: string; /** template {n} */ unlockMore: string;
    /** Heading of the single settlement suggestion, and the fallback lines when the run raised none. */
    diagnosisTitle: string; adviceWon: string; adviceLost: string;
    /** Defeat progress, templates {act} {step} {left}. */
    stoppedAt: string; stoppedAtBoss: string;
    stats: { kills: string; maxCombo: string; time: string };
    /** Caption of the lot strip on the starter picker (run two onwards). */
    lotDrawn: string;
  };
  /** In-place tutorial bubbles (no modal tutorials). */
  hints: { rotate: string; manual: string; dantian: string; leiguStrike: string; lock: string; sanxiuDraw: string; sanxiuPour: string; breakWindow: string; breakTap: string; skip: string; bagFull: string };
  /** Seal stamps shown on big moments. */
  stamps: { clear: string; defeat: string; combo10: string; combo50: string; breakThrough: string; realmUp: string;
    ascend: string; broken: string; furnaceBlast: string; furnaceGate: string };
  realms: Record<RealmId, string>;
  /** short: 择器页两字名；tagline: 一句话特点；hint: 该道体首战的操作提示；unlock: 未解锁时的条件。 */
  bodies: Record<BodyId, { name: string; short: string; tagline: string; desc: string; hint: string; unlock: string }>;
  ults: Record<UltId, NamedDesc & { verb: string; role: string }>;
  arts: Record<ArtId, ArtCopy>;
  mods: Record<ModId, NamedDesc>;
  relics: Record<RelicId, NamedDesc & { stack: string }>;
  lots: Record<LotId, NamedDesc & { grade: string }>;
  enemies: Record<EnemyId, { name: string; line?: string }>;
  bossSkills: Record<BossSkillId, { name: string; short: string }>;
  affixes: Record<AffixId, { name: string; line: string }>;
  /** 首领转二阶段时的题字；tribulation 为终局天劫妖王。 */
  bossPhases: Record<'boss' | 'caveKing' | 'heartDemon' | 'tribulation', string>;
  statuses: {
    erode: string; sealPulse: string; fury: string; bossFrenzy: string; breakReward: string;
    invincible: string; timeStop: string; omniCharge: string; swordDomain: string;
    siphon: string; spiritReturn: string;
  };
  /** Copy for the redesigned 5 universal Spirit Runes (灵纹). */
  runes: Record<'swift' | 'breaker' | 'retain' | 'wellspring' | 'ward', NamedDesc>;
  nodes: Record<NodeId, NodeCopy>;
  choices: Record<ChoiceId, NamedDesc>;
  factions: Record<FactionId, { name: string; bond: string; feud: string }>;
  /** Templates; params documented in core/ids.ts DIAG_IDS comments. */
  diagnostics: Record<DiagId, string>;
  /** 套路：名字与 2 件 / 3 件成套效果（name ≤ 2 字，desc ≤ 12 字）。 */
  sets: Record<SetId, { name: string; two: NamedDesc; three: NamedDesc }>;
  build: {
    /** 奖励卡标签，templates {set} {n}：未成套 / 恰好凑成 2、3 件 / 第 4 件起。 */
    tag: string; tagDone: string; tagMore: string;
    /** 详情里的成套说明，template {set} {n} {desc}. */
    line: string;
    /** 战斗内成套亮相，template {set} {name}. */
    proc: string;
    /** 结算称号，templates {set} {n} / {set} / {a} {b}. */
    titleFull: string; titleHalf: string; titleDual: string; titleNone: string;
    /** 没成套时的温和提示。 */
    hintNone: string;
    shareBattle: string; shareRun: string;
    /** 不属于任何法宝、奇珍的伤害来源名。 */
    misc: Record<string, string>; miscOther: string;
    stones: NamedDesc;
  };
  /** Settlement reveal of next-run unlocks, template {items}. */
  unlockReveal: string;
  /** 3–5 short lines rotated on loading / between acts. */
  loadingTips: string[];
}
