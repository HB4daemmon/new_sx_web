// 章末试炼：一段 N 关（缺省 5）随机关序列，关间三选一（法宝/心法/升阶，缺项补回血），山门血跨关继承，结算回写主线。
// 纯逻辑、确定性：TrialRun 是普通 JSON；同 init + 同命令序列 → 同状态（replayTrial）。
import { XINFA, replay, type Command, type LevelDef } from '../core/index.js';
import { TRIAL_TIERS, toCoreLevel, trialLevel } from '../tools/index.js';
import { ARTIFACTS, ARTIFACT_IDS, MAX_TIER, isArtifact } from './catalog.js';
import type { ChapterDef, LevelBook, Reward, TrialDef } from './chapters.js';
import { buildPlayConfig, type PlayConfig } from './play.js';
import { grantReward, type Profile } from './profile.js';
import { next, pickWeighted, seedOf, type Counter } from './rng.js';
import { outcomeFromState, parseOutcome, type StageOutcome } from './stars.js';

export interface TrialInit {
  id: string; chapter: string; seed: number;
  def: Required<Pick<TrialDef, 'stages' | 'gate' | 'rateBase' | 'rateStep' | 'pouchMax'>> & TrialDef;
  /** 起手法宝（关前选带）与各自阶数（来自收藏）。 */
  artifacts: string[]; tiers: Record<string, number>;
  /** 本次试炼用到的关卡本体（复制进来，回放不依赖外部关卡书）。 */
  levels: Record<string, LevelDef>;
}

export type TrialOffer =
  | { kind: 'artifact'; id: string }
  | { kind: 'xinfa'; id: string }
  | { kind: 'upgrade'; id: string; tier: number }
  | { kind: 'heal'; amount: number };

export interface TrialStage { level: string; seed: number; rate?: number }

export type TrialPhase = 'stage' | 'draft' | 'won' | 'lost' | 'abandoned';

export interface TrialRun {
  v: 1;
  init: TrialInit;
  phase: TrialPhase;
  /** 当前（或刚打完的）关序号，0 起。 */
  stage: number;
  stages: TrialStage[];
  gate: number; gateMax: number;
  items: string[]; tiers: Record<string, number>; xinfa: string[];
  offers: TrialOffer[];
  picks: (TrialOffer | null)[];
  results: StageOutcome[];
  rng: Counter;
  log: TrialCommand[];
}

/**
 * 命令：
 *  stage + outcome：前端跑完一关后上报成绩（stars.outcomeFromState 取）。
 *  stage + cmds：上报本关内核命令序列，外层自己用内核 replay 得成绩（可校验、可完整回放）。
 *  pick：三选一选第 i 项；skip：放弃本次三选一；abandon：中途放弃（按已过关数结算）。
 */
export type TrialCommand =
  | { t: 'stage'; outcome: StageOutcome }
  | { t: 'stage'; cmds: Command[] }
  | { t: 'pick'; i: number }
  | { t: 'skip' }
  | { t: 'abandon' };

export type TrialEvent =
  | { ok: false; error: string }
  | { ok: true; t: 'stage'; outcome: StageOutcome; phase: TrialPhase; offers: TrialOffer[] }
  | { ok: true; t: 'pick'; offer: TrialOffer | null; stage: number }
  | { ok: true; t: 'abandon' };

const DEF_DEFAULTS = { stages: 5, gate: 10, rateBase: 1, rateStep: 0.08, pouchMax: 4 };

/** 由章节 + 存档 + 起手选带建 init（不改存档）。seed 由调用方给（如 Date.now()），id 含本章试炼次数以防重复结算。 */
export function trialInit(p: Profile, chapter: ChapterDef, book: LevelBook, o: { seed: number; loadout: string[] }): TrialInit {
  if (!chapter.trial) throw new Error('章节 ' + chapter.id + ' 没有试炼');
  const def = { ...DEF_DEFAULTS, ...chapter.trial, pool: chapter.trial.pool.slice() };
  const seed = o.seed >>> 0;
  const levels: Record<string, LevelDef> = {};
  if (def.gen) {
    // 生成器出关：每关一档（缺省第 i 关第 i+1 档），种子由试炼种子派生；生成的关只在第 i 关出现
    const n = def.final ? def.stages - 1 : def.stages;
    for (let i = 0; i < n; i++) {
      const tier = Math.max(1, Math.min(TRIAL_TIERS.length, def.gen.tiers?.[i] ?? i + 1));
      const lf = trialLevel(seedOf(seed, 'gen', i) % 1_000_000, tier);
      const id = 'trial-' + (i + 1);
      levels[id] = { ...toCoreLevel(lf), id };
      def.pool.push({ level: id, from: i, to: i });
    }
  }
  const ids = [...new Set([...def.pool.map(e => e.level), ...(def.final ? [def.final] : [])])].filter(id => !levels[id]);
  for (const id of ids) { if (!book[id]) throw new Error('试炼关卡不存在: ' + id); levels[id] = JSON.parse(JSON.stringify(book[id])); }
  const artifacts = [...new Set(o.loadout.filter(id => isArtifact(id) && id in p.artifacts))].slice(0, def.pouchMax);
  if (!artifacts.length) throw new Error('试炼须至少带 1 件已收藏的法宝');
  const runs = p.trials[chapter.id]?.runs || 0;
  return { id: chapter.id + ':' + runs + ':' + seed.toString(16), chapter: chapter.id, seed, def, artifacts,
    tiers: Object.fromEntries(artifacts.map(id => [id, p.artifacts[id] || 0])), levels };
}

function rollStages(init: TrialInit, c: Counter): TrialStage[] {
  const d = init.def, out: TrialStage[] = [], used = new Set<string>();
  for (let i = 0; i < d.stages; i++) {
    let level: string | undefined;
    if (i === d.stages - 1 && d.final) level = d.final;
    else {
      const ok = d.pool.filter(e => (e.from ?? 0) <= i && i <= (e.to ?? 99));
      const fresh = ok.filter(e => !used.has(e.level));
      level = pickWeighted(c, fresh.length ? fresh : ok.length ? ok : d.pool, e => e.w ?? 1)?.level;
    }
    level ??= d.pool[0].level;
    used.add(level);
    const L = init.levels[level], base = L.spawn?.gen?.rate;
    const stage: TrialStage = { level, seed: seedOf(init.seed, 'stage', i) };
    if (base != null) stage.rate = Math.round(base * (d.rateBase + d.rateStep * i) * 1000) / 1000;
    out.push(stage);
  }
  return out;
}

export function startTrial(init: TrialInit): TrialRun {
  const rng: Counter = { seed: seedOf(init.seed, 'trial'), n: 0 };
  const stages = rollStages(init, rng);
  return {
    v: 1, init, phase: 'stage', stage: 0, stages, gate: init.def.gate, gateMax: init.def.gate,
    items: init.artifacts.slice(), tiers: { ...init.tiers }, xinfa: [], offers: [], picks: [], results: [], rng, log: [],
  };
}

export const createTrial = (p: Profile, chapter: ChapterDef, book: LevelBook, o: { seed: number; loadout: string[] }) => startTrial(trialInit(p, chapter, book, o));

/** 当前关的内核配置（phase 为 stage 时有效）。 */
export function stageConfig(run: TrialRun): PlayConfig | null {
  if (run.phase !== 'stage') return null;
  const st = run.stages[run.stage], level = run.init.levels[st.level];
  return buildPlayConfig(level, { seed: st.seed, artifacts: run.items, tiers: run.tiers, xinfa: run.xinfa, gate: run.gate, gateMax: run.gateMax, rate: st.rate });
}

function rollOffers(run: TrialRun): TrialOffer[] {
  const c = run.rng, pick = <T>(list: T[]) => list.length ? list[Math.floor(next(c) * list.length)] : undefined;
  const pools: TrialOffer[][] = [
    run.items.length < run.init.def.pouchMax ? ARTIFACT_IDS.filter(id => !run.items.includes(id)).map(id => ({ kind: 'artifact', id })) : [],
    Object.keys(XINFA).filter(id => !run.xinfa.includes(id)).map(id => ({ kind: 'xinfa', id })),
    run.items.filter(id => (run.tiers[id] || 0) < MAX_TIER).map(id => ({ kind: 'upgrade', id, tier: (run.tiers[id] || 0) + 1 })),
  ];
  const out: TrialOffer[] = [];
  for (const pool of pools) { const o = pick(pool); if (o) { out.push(o); pool.splice(pool.indexOf(o), 1); } }
  if (out.length < 3 && run.gate < run.gateMax) out.push({ kind: 'heal', amount: Math.max(2, Math.round(run.gateMax * 0.3)) });
  for (const pool of pools) while (out.length < 3 && pool.length) { const o = pick(pool)!; out.push(o); pool.splice(pool.indexOf(o), 1); }
  return out;
}

function applyOffer(run: TrialRun, o: TrialOffer) {
  if (o.kind === 'artifact') { run.items.push(o.id); run.tiers[o.id] = 0; }
  else if (o.kind === 'xinfa') run.xinfa.push(o.id);
  else if (o.kind === 'upgrade') run.tiers[o.id] = Math.min(MAX_TIER, o.tier);
  else run.gate = Math.min(run.gateMax, run.gate + o.amount);
}

const err = (error: string): TrialEvent => ({ ok: false, error });

/** 执行一条命令（就地修改 run）；非法命令不改状态、不记日志。 */
export function trialApply(run: TrialRun, cmd: TrialCommand): TrialEvent {
  if (!cmd || typeof cmd !== 'object') return err('命令格式错');
  if (cmd.t === 'abandon') {
    if (run.phase !== 'stage' && run.phase !== 'draft') return err('试炼已结束');
    run.phase = 'abandoned'; run.offers = []; run.log.push({ t: 'abandon' });
    return { ok: true, t: 'abandon' };
  }
  if (cmd.t === 'pick' || cmd.t === 'skip') {
    if (run.phase !== 'draft') return err('现在不是三选一');
    let offer: TrialOffer | null = null;
    if (cmd.t === 'pick') {
      if (!Number.isInteger(cmd.i) || cmd.i < 0 || cmd.i >= run.offers.length) return err('没有这一项');
      offer = run.offers[cmd.i]; applyOffer(run, offer);
    }
    run.picks.push(offer); run.offers = []; run.stage++; run.phase = 'stage';
    run.log.push(cmd.t === 'pick' ? { t: 'pick', i: cmd.i } : { t: 'skip' });
    return { ok: true, t: 'pick', offer, stage: run.stage };
  }
  if (cmd.t === 'stage') {
    if (run.phase !== 'stage') return err('现在不是闯关');
    let outcome: StageOutcome | null;
    if ('cmds' in cmd) {
      if (!Array.isArray(cmd.cmds)) return err('cmds 须为数组');
      outcome = outcomeFromState(replay(stageConfig(run)!, cmd.cmds));
      if (!outcome) return err('本关尚未结束');
    } else {
      outcome = parseOutcome(cmd.outcome);
      if (!outcome) return err('成绩格式错');
    }
    // 山门血只减不增（防止上报超出本关起始的值）
    const gate = Math.max(0, Math.min(run.gate, Math.round(outcome.gate)));
    outcome = { ...outcome, gate };
    run.results.push(outcome);
    run.gate = gate;
    if (outcome.result !== 'win' || gate <= 0) run.phase = 'lost';
    else if (run.stage >= run.stages.length - 1) run.phase = 'won';
    else { run.phase = 'draft'; run.offers = rollOffers(run); }
    run.log.push(JSON.parse(JSON.stringify(cmd)));
    return { ok: true, t: 'stage', outcome, phase: run.phase, offers: run.offers.slice() };
  }
  return err('未知命令');
}

/** 回放：同 init + 同命令 → 同状态。遇到非法命令抛错（日志里不会有）。 */
export function replayTrial(init: TrialInit, cmds: TrialCommand[]): TrialRun {
  const run = startTrial(init);
  for (const c of cmds) { const e = trialApply(run, c); if (!e.ok) throw new Error('回放失败: ' + e.error); }
  return run;
}

export const trialDepth = (run: TrialRun) => run.results.filter(r => r.result === 'win' && r.gate > 0).length;
export const trialOver = (run: TrialRun) => run.phase === 'won' || run.phase === 'lost' || run.phase === 'abandoned';

export function offerText(o: TrialOffer): { title: string; desc: string } {
  if (o.kind === 'artifact') return { title: '法宝·' + ARTIFACTS[o.id].name, desc: ARTIFACTS[o.id].desc };
  if (o.kind === 'xinfa') { const x = (XINFA as Record<string, { name: string; desc: string }>)[o.id]; return { title: '心法·' + (x?.name ?? o.id), desc: x?.desc ?? '' }; }
  if (o.kind === 'upgrade') { const t = ARTIFACTS[o.id].tiers[o.tier - 1]; return { title: '升阶·' + ARTIFACTS[o.id].name + ' ' + o.tier + ' 阶', desc: t ? t.name + '：' + t.desc : '' }; }
  return { title: '回山门', desc: '山门血 +' + o.amount };
}

/** 界面快照。 */
export function trialView(run: TrialRun) {
  const st = run.stages[Math.min(run.stage, run.stages.length - 1)];
  return {
    id: run.init.id, chapter: run.init.chapter, phase: run.phase, stage: run.stage, stages: run.stages.length, depth: trialDepth(run),
    gate: run.gate, gateMax: run.gateMax,
    level: { id: st.level, name: run.init.levels[st.level]?.name ?? st.level, final: run.stage === run.stages.length - 1 },
    items: run.items.map(id => ({ id, name: ARTIFACTS[id]?.name ?? id, tier: run.tiers[id] || 0 })),
    xinfa: run.xinfa.map(id => ({ id, name: (XINFA as Record<string, { name: string }>)[id]?.name ?? id })),
    offers: run.offers.map(o => ({ ...o, ...offerText(o) })),
    results: run.results.map(r => ({ result: r.result, gate: r.gate, kills: r.kills, falls: r.falls })),
  };
}

export interface TrialSettlement {
  ok: boolean; already?: boolean;
  depth: number; won: boolean; firstClear: boolean;
  reward: { jade: number; artifacts: string[]; shards: Record<string, number> };
}

/** 结算回写主线（试炼结束后调用一次；同一试炼重复结算无效）。 */
export function settleTrial(p: Profile, run: TrialRun): TrialSettlement {
  const depth = trialDepth(run), won = run.phase === 'won';
  const empty = { jade: 0, artifacts: [], shards: {} };
  if (!trialOver(run)) return { ok: false, depth, won, firstClear: false, reward: empty };
  if (p.settledTrials.includes(run.init.id)) return { ok: false, already: true, depth, won, firstClear: false, reward: empty };
  const d = run.init.def, rec = (p.trials[run.init.chapter] ||= { runs: 0, wins: 0, bestDepth: 0, cleared: false });
  const firstClear = won && !rec.cleared;
  rec.runs++; if (won) { rec.wins++; rec.cleared = true; } rec.bestDepth = Math.max(rec.bestDepth, depth);
  p.settledTrials = [...p.settledTrials, run.init.id].slice(-20);
  const reward = { jade: 0, artifacts: [] as string[], shards: {} as Record<string, number> };
  const add = (r: Reward | undefined) => { const g = grantReward(p, r); reward.jade += g.jade; reward.artifacts.push(...g.artifacts); for (const [k, n] of Object.entries(g.shards)) reward.shards[k] = (reward.shards[k] || 0) + n; };
  add({ jade: (d.reward?.perStage ?? 10) * depth });
  // 碎片：过 3 关起，随身的已收藏法宝各 +1；全通再各 +1
  const shardN = (depth >= 3 ? 1 : 0) + (won ? 1 : 0);
  if (shardN) add({ shards: Object.fromEntries(run.items.filter(id => id in p.artifacts).map(id => [id, shardN])) });
  if (won) add(d.reward?.clear);
  if (firstClear) add(d.reward?.firstClear);
  return { ok: true, depth, won, firstClear, reward };
}
