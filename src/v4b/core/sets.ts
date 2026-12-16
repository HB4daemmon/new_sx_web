import { ART } from './content.js';
import { ART_IDS, RELIC_IDS, ULT_IDS, type ArtId, type ModId, type RelicId } from './ids.js';

/** 套路：盘上法宝、奇珍、灵纹都算件，凑 2 件 / 3 件各开一档成套效果（效果在 battle.ts 的 set* 钩子里）。 */
export const SET_IDS = ['sword', 'thunder', 'flow', 'seal', 'guard'] as const;
export type SetId = typeof SET_IDS[number];
export type SetTier = 0 | 2 | 3;
export type SetSource = `set${Capitalize<SetId>}`;

export interface SetDef {
  arts: readonly ArtId[];
  relics: readonly RelicId[];
  mods: readonly ModId[];
  /** 成套效果造成的伤害记在这个来源名下。 */
  src: SetSource;
}

export const SETS: Record<SetId, SetDef> = {
  // 万剑流：2 件 剑系击杀追出一剑；3 件 每 12 次剑系命中落三柄剑雨。
  sword: { src: 'setSword', arts: ['sword', 'swordStele'],
    relics: ['splitSword', 'prism', 'pierceFeather', 'whirlTassel', 'swordManual', 'triBell'], mods: [] },
  // 连雷流：2 件 雷击令敌感电（受伤 +20%）；3 件 每道雷再跳一个目标。
  thunder: { src: 'setThunder', arts: ['thunder', 'thunderBanner'],
    relics: ['thunderBell', 'chimeJade', 'thunderCore', 'arcRing'], mods: [] },
  // 流转流：2 件 溢渡不漏；3 件 每 6 次溢渡掀一道灵潮。
  flow: { src: 'setFlow', arts: ['fire', 'pipe', 'ladle', 'censer', 'riverVase'],
    relics: ['twinChannel', 'chainClasp', 'bridge', 'triBell', 'abacus'], mods: ['wellspring'] },
  // 重击流：2 件 红封命中令敌易伤 3 秒；3 件 红封击杀震出余波。
  seal: { src: 'setSeal', arts: ['greatsword', 'stamp', 'pearl', 'sealStele'],
    relics: ['volley', 'quakeDrum', 'arcRing'], mods: [] },
  // 守御流：2 件 护盾碎时反震该路；3 件 每挡 3 次回 3 点门血。
  guard: { src: 'setGuard', arts: ['bell', 'turtleShell', 'stamp'], relics: ['stoneLion'], mods: ['ward'] },
};

export const SET_RULES = {
  swordPursuit: 26, swordRainEvery: 12, swordRain: 34,
  shockMs: 2000, thunderJump: .6,
  flowTideEvery: 6, flowTide: 40,
  sealVulnerableMs: 3000, sealWave: 60,
  guardRecoil: 45, guardMendEvery: 3, guardMend: 3,
} as const;

export interface Loadout {
  arts: readonly ArtId[];
  relics: readonly RelicId[];
  mods: readonly ModId[];
}

/** 只算盘上的：行囊里的法宝和灵纹不计件。 */
export function loadoutOf(
  slots: readonly { art: ArtId | null; mod?: ModId | null }[], relics: Partial<Record<RelicId, number>>,
): Loadout {
  return {
    arts: slots.flatMap(slot => slot.art ? [slot.art] : []),
    mods: slots.flatMap(slot => slot.art && slot.mod ? [slot.mod] : []),
    relics: RELIC_IDS.filter(id => (relics[id] ?? 0) > 0),
  };
}

export function setCount(id: SetId, loadout: Loadout) {
  const set = SETS[id];
  return set.arts.filter(art => loadout.arts.includes(art)).length +
    set.relics.filter(relic => loadout.relics.includes(relic)).length +
    set.mods.filter(mod => loadout.mods.includes(mod)).length;
}

export const setTier = (count: number): SetTier => count >= 3 ? 3 : count >= 2 ? 2 : 0;

export function setTiers(loadout: Loadout) {
  return Object.fromEntries(SET_IDS.map(id => [id, setTier(setCount(id, loadout))])) as Record<SetId, SetTier>;
}

/** 件数最多的套路（并列取靠前的）；一件都没有时为 null。 */
export function mainSet(loadout: Loadout): { id: SetId; count: number } | null {
  let best: { id: SetId; count: number } | null = null;
  for (const id of SET_IDS) {
    const count = setCount(id, loadout);
    if (count > (best?.count ?? 0)) best = { id, count };
  }
  return best;
}

export type Piece = { kind: 'art'; id: ArtId } | { kind: 'relic'; id: RelicId } | { kind: 'mod'; id: ModId };

const has = (set: SetDef, piece: Piece) =>
  (piece.kind === 'art' ? set.arts : piece.kind === 'relic' ? set.relics : set.mods as readonly string[]).includes(piece.id);
const owned = (loadout: Loadout, piece: Piece) =>
  (piece.kind === 'art' ? loadout.arts : piece.kind === 'relic' ? loadout.relics : loadout.mods as readonly string[]).includes(piece.id);

/** 拿下这件后会多凑一件的套路（多套都沾时取凑得最多的），以及拿下后的件数。已有的件不重复计。 */
export function pieceGain(piece: Piece, loadout: Loadout, only?: SetId): { id: SetId; count: number } | null {
  if (owned(loadout, piece)) return null;
  let best: { id: SetId; count: number } | null = null;
  for (const id of SET_IDS) {
    if ((only && id !== only) || !has(SETS[id], piece)) continue;
    const count = setCount(id, loadout) + 1;
    if (count > (best?.count ?? 0)) best = { id, count };
  }
  return best;
}

// ---------- 出力统计 ----------

export type SourceKey = `${'art' | 'relic' | 'ult' | 'set' | 'misc'}:${string}`;

const PROC_ART = new Map<string, ArtId>(ART_IDS.flatMap(art =>
  (ART[art].passive?.milestones ?? []).map(proc => [proc, art] as const)));
const SET_OF_SRC = new Map<string, SetId>(SET_IDS.map(id => [SETS[id].src, id]));

/** 把战斗里的伤害来源归到玩家认得的东西上：法宝、奇珍、绝技、套路。 */
export function sourceKey(src: string): SourceKey {
  const set = SET_OF_SRC.get(src);
  if (set) return `set:${set}`;
  const art = PROC_ART.get(src) ?? (ART_IDS as readonly string[]).find(id => id === src);
  if (art) return `art:${art}`;
  if ((RELIC_IDS as readonly string[]).includes(src)) return `relic:${src}`;
  if ((ULT_IDS as readonly string[]).includes(src)) return `ult:${src}`;
  return `misc:${src}`;
}

export interface DamageShare { key: SourceKey; damage: number; share: number }

/** 合并若干场的伤害账，按来源归并后取前几名；share 为占总伤害的比例。 */
export function damageShares(reports: readonly { damage?: Record<string, number> }[], top = 3): DamageShare[] {
  const totals = new Map<SourceKey, number>();
  for (const report of reports) {
    for (const [src, damage] of Object.entries(report.damage ?? {})) {
      const key = sourceKey(src);
      totals.set(key, (totals.get(key) ?? 0) + damage);
    }
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  if (sum <= 0) return [];
  return [...totals].filter(([, damage]) => damage > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, top)
    .map(([key, damage]) => ({ key, damage, share: damage / sum }));
}

/** 套路名下的伤害占比：该套路的法宝、奇珍与成套效果合计。 */
export function setShare(id: SetId, reports: readonly { damage?: Record<string, number> }[]) {
  const set = SETS[id];
  let mine = 0, sum = 0;
  for (const report of reports) {
    for (const [src, damage] of Object.entries(report.damage ?? {})) {
      const [kind, name] = sourceKey(src).split(':');
      sum += damage;
      if ((kind === 'set' && name === id) || (kind === 'art' && (set.arts as readonly string[]).includes(name)) ||
          (kind === 'relic' && (set.relics as readonly string[]).includes(name))) mine += damage;
    }
  }
  return sum > 0 ? mine / sum : 0;
}
