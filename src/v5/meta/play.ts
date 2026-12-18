// 把外层选择（带哪几件法宝、各几阶、心法、山门血、补怪速率）编译成内核 GameConfig。
import { ITEM_IDS, XINFA, type GameConfig, type ItemId, type LevelDef, type XinfaId } from '../core/index.js';
import { coreItemOf, compileMods } from './catalog.js';

/** 内核 GameConfig 加给界面的 meta（内核不读 meta）。 */
export type PlayConfig = GameConfig & {
  /** 给界面：本局带的法宝 id 与阶数、山门血上限。 */
  meta: { artifacts: string[]; tiers: Record<string, number>; gateMax: number };
};

export interface PlayOptions {
  seed: number;
  artifacts: string[];
  tiers: Record<string, number>;
  /** 心法（只在试炼里给）。 */
  xinfa?: string[];
  /** 起始山门血（试炼跨关继承）；缺省用关卡的 gate。 */
  gate?: number;
  /** 山门血上限；缺省同起始。 */
  gateMax?: number;
  rate?: number;
  /** 用于测试：替换内核法宝表。 */
  coreIds?: readonly string[];
}

export const isXinfa = (x: unknown): x is XinfaId => typeof x === 'string' && Object.prototype.hasOwnProperty.call(XINFA, x);

export function buildPlayConfig(level: LevelDef, o: PlayOptions): PlayConfig {
  const coreIds = o.coreIds || ITEM_IDS;
  const items: ItemId[] = [];
  for (const id of o.artifacts) { const c = coreItemOf(id, coreIds); if (c && !items.includes(c)) items.push(c); }
  if (!items.length) items.push(...((level.items || ['gourd']) as ItemId[]).slice(0, 2));
  const mods = compileMods(o.tiers, o.artifacts, coreIds);
  const gate = o.gate != null ? Math.max(1, Math.round(o.gate)) : level.gate;
  const gateMax = Math.max(gate, o.gateMax ?? gate);
  const cfg: PlayConfig = {
    level, seed: o.seed >>> 0, items, gate, gateMax,
    meta: { artifacts: items.slice(), tiers: Object.fromEntries(items.map(id => [id, o.tiers[id] || 0])), gateMax },
  };
  const xinfa = [...new Set((o.xinfa || []).filter(isXinfa))];
  if (xinfa.length) cfg.xinfa = xinfa;
  if (Object.keys(mods.tune).length) cfg.tune = mods.tune as GameConfig['tune'];
  if (Object.keys(mods.itemMods).length) cfg.itemMods = mods.itemMods;
  if (mods.flags.length) cfg.flags = mods.flags;
  if (o.rate != null) cfg.rate = o.rate;
  return cfg;
}
