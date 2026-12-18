// 一关的成绩与三星：阈值从关卡数据的 stars 字段读，缺省按目标类型给默认规则。
import type { LevelDef } from '../core/index.js';

/** 一关打完后交给外层的成绩（可由 outcomeFromState 从内核状态取出）。 */
export interface StageOutcome {
  result: 'win' | 'lose';
  /** 内核回合数（过关那一掷若当场达成目标，回合不再 +1，可能比 throws 少 1）。剩余掷数按 throws 算。 */
  turn: number;
  throws: number;
  gate: number; gateMax: number;
  kills: number; falls: number;
  turnLimit: number;
}

export type StarMetric = 'spare' | 'gate' | 'gatePct' | 'kills' | 'falls' | 'throws';
/** 二星/三星阈值：值 ≥ 阈值即得（throws 为 ≤）。 */
export interface StarRule { by: StarMetric; two: number; three: number }
const METRICS: StarMetric[] = ['spare', 'gate', 'gatePct', 'kills', 'falls', 'throws'];

const num = (v: unknown, d = 0) => typeof v === 'number' && Number.isFinite(v) ? v : d;
const rec = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};

/**
 * 读关卡的星级规则。接受两种写法：
 *   stars: { by: 'spare', two: 2, three: 4 }
 *   stars: { spare: [2, 4] }
 *   stars: { by: 'throwsLeft', two, three }（content/v5 关卡工具写法，等同 spare）
 * 缺省：守关按山门血比例（半血 2 星、满血 3 星）；坠落/击杀/清场/首领按剩余掷数（turnLimit 的 15% / 30%）。
 * spare = turnLimit − throws。
 */
export function starRule(level: LevelDef): StarRule {
  const raw = { ...rec((level as unknown as Record<string, unknown>).stars) };
  if (raw.by === 'throwsLeft') raw.by = 'spare'; // 关卡工具（content/v5）的写法：剩余掷数
  if (METRICS.includes(raw.by as StarMetric) && typeof raw.two === 'number' && typeof raw.three === 'number')
    return { by: raw.by as StarMetric, two: raw.two, three: raw.three };
  for (const m of METRICS) {
    const v = raw[m];
    if (Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'number' && Number.isFinite(x))) return { by: m, two: v[0], three: v[1] };
  }
  if (level.objective?.type === 'protect') return { by: 'gatePct', two: 0.5, three: 1 };
  const T = num(level.turnLimit, 10);
  return { by: 'spare', two: Math.max(1, Math.round(T * 0.15)), three: Math.max(2, Math.round(T * 0.3)) };
}

export function metricValue(o: StageOutcome, by: StarMetric) {
  switch (by) {
    case 'spare': return Math.max(0, o.turnLimit - o.throws);
    case 'gate': return o.gate;
    case 'gatePct': return o.gateMax > 0 ? o.gate / o.gateMax : 0;
    case 'kills': return o.kills;
    case 'falls': return o.falls;
    case 'throws': return o.throws;
  }
}

/** 0 = 没过；过关至少 1 星。 */
export function starsFor(level: LevelDef, o: StageOutcome): 0 | 1 | 2 | 3 {
  if (o.result !== 'win') return 0;
  const r = starRule(level), v = metricValue(o, r.by);
  const meet = (t: number) => r.by === 'throws' ? v <= t + 1e-9 : v >= t - 1e-9;
  return meet(r.three) ? 3 : meet(r.two) ? 2 : 1;
}

/** 从内核 GameState（或任何带这些字段的对象）取成绩；缺字段按 0 容错。result 为 'play' 时视为未完成，返回 null。 */
export function outcomeFromState(state: unknown): StageOutcome | null {
  const s = rec(state);
  if (s.result !== 'win' && s.result !== 'lose') return null;
  const L = rec(s.level);
  return {
    result: s.result, turn: num(s.turn), throws: num(s.throws, num(s.turn)),
    gate: Math.max(0, num(s.gate)), gateMax: num(s.gateMax, num(L.gate)),
    kills: num(s.kills), falls: num(s.falls), turnLimit: num(L.turnLimit),
  };
}

/** 校验外部传入的成绩对象。 */
export function parseOutcome(raw: unknown): StageOutcome | null {
  const o = rec(raw);
  if (o.result !== 'win' && o.result !== 'lose') return null;
  const keys = ['turn', 'throws', 'gate', 'gateMax', 'kills', 'falls', 'turnLimit'] as const;
  if (!keys.every(k => typeof o[k] === 'number' && Number.isFinite(o[k] as number) && (o[k] as number) >= 0)) return null;
  return { result: o.result, turn: o.turn as number, throws: o.throws as number, gate: o.gate as number, gateMax: o.gateMax as number,
    kills: o.kills as number, falls: o.falls as number, turnLimit: o.turnLimit as number };
}
