// 把外层选择（带哪几件法宝、各几阶、心法、山门血、补怪速率）编译成内核 GameConfig。
import { ITEM_IDS, XINFA, type GameConfig, type LevelDef } from '../core/index.js';
import { coreItemOf, compileMods, type CompiledMods } from './catalog.js';

/** 内核 GameConfig 加外层扩展字段（内核目前忽略 itemMods/flags，见汇报「对内核的需求」）。 */
export type PlayConfig = GameConfig & {
  /** 外层法宝 id → 内核参数修改（以及退用的内核 id → 同一修改）。 */
  itemMods?: CompiledMods['itemMods'];
  /** 升阶打开的命名规则。 */
  flags?: string[];
  /** 给界面：本局带的外层法宝 id 与阶数。 */
  meta: { artifacts: string[]; tiers: Record<string, number>; gateMax: number };
};

export interface PlayOptions {
  seed: number;
  artifacts: string[];
  tiers: Record<string, number>;
  xinfa?: string[];
  /** 起始山门血（试炼跨关继承）；缺省用关卡的 gate。 */
  gate?: number;
  /** 山门血上限（界面显示用）；缺省同 gate。 */
  gateMax?: number;
  rate?: number;
  /** 用于测试：替换内核法宝表。 */
  coreIds?: readonly string[];
}

export function buildPlayConfig(level: LevelDef, o: PlayOptions): PlayConfig {
  const coreIds = o.coreIds || ITEM_IDS;
  const items: string[] = [];
  for (const id of o.artifacts) { const c = coreItemOf(id, coreIds); if (c && !items.includes(c)) items.push(c); }
  if (!items.length) items.push(coreIds.includes('stone') ? 'stone' : coreIds[0]);
  const mods = compileMods(o.tiers, o.artifacts, coreIds);
  // 内核目前用 level.gate 作为起始与上限；跨关继承时复制关卡改 gate（内核支持 GameConfig.gate 后可去掉）
  const gate = o.gate != null ? Math.max(1, Math.round(o.gate)) : level.gate;
  const lv: LevelDef = gate === level.gate ? level : { ...level, gate };
  const xinfa = (o.xinfa || []).filter(x => Object.prototype.hasOwnProperty.call(XINFA, x));
  const cfg: PlayConfig = {
    level: lv, seed: o.seed >>> 0, items: items as GameConfig['items'],
    xinfa: xinfa as GameConfig['xinfa'],
    meta: { artifacts: o.artifacts.slice(), tiers: Object.fromEntries(o.artifacts.map(id => [id, o.tiers[id] || 0])), gateMax: o.gateMax ?? gate },
  };
  if (Object.keys(mods.tune).length) cfg.tune = mods.tune as GameConfig['tune'];
  if (Object.keys(mods.itemMods).length) cfg.itemMods = mods.itemMods;
  if (mods.flags.length) cfg.flags = mods.flags;
  if (o.rate != null) cfg.rate = o.rate;
  return cfg;
}
