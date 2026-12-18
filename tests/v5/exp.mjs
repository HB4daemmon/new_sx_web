// V5 第二阶段 A bot 实验（地形可破坏 + 8 件有形法宝 + 6 妖）。
// 用法：npm run build:v5 && node tests/v5/exp.mjs <g|c|d|e|f|all> [种子数]
// 环境变量：MODE（出手模式，缺省 A+2）、CLEVEL（配合实验关卡，缺省 melee）、PAIRS（只跑部分配合，如 cone>gourd）、CTUNE（JSON 调参）。
import { runAll } from './pool.mjs';
import { C, mean, pct } from './lib.mjs';

const which = process.argv[2] || 'all';
const NARG = +process.argv[3] || 0;
const MODE = process.env.MODE || 'A+2';
const MODES = ['A', 'A+2', 'B'];
const BOTS4 = ['random', 'nearest', 'line', 'oracle'];
const TUNE = process.env.CTUNE ? JSON.parse(process.env.CTUNE) : undefined;
const P = x => (x * 100).toFixed(0).padStart(3) + '%';
const f2 = x => x.toFixed(2);
const log = (...a) => console.log(...a);
const winOf = r => mean(r.map(x => +x.win)), kptOf = r => mean(r.map(x => x.kpt));
const name = it => C.ITEMS[it].name;

/** g. 每件法宝 × 四类关（+常规）：单件连掷的守住率与击杀/手；统计每件在几成关里最强。 */
async function expG() {
  const N = NARG || 24;
  const levels = (process.env.GLEVELS || 'mixed,golems,air,melee,std').split(',');
  log(`\n== g. 单件法宝 × 关卡（单件弹囊，模式 ${MODE}，${N} 种子；tune ${JSON.stringify(TUNE || {})}）==`);
  for (const bot of (process.env.GBOTS || 'oracle,nearest').split(',')) {
    const tasks = [];
    for (const level of levels) for (const it of C.ITEM_IDS) for (let i = 0; i < N; i++) tasks.push({ level, seed: 200 + i, items: [it], mode: MODE, bot, step: 3, tune: TUNE, it });
    const res = await runAll(tasks);
    log(`\n[${bot === 'oracle' ? '全知' : bot === 'nearest' ? '瞄最近' : bot}]  每格：守住率 击杀/手`);
    log('法宝      ' + levels.map(l => C.LEVELS[l].name.slice(0, 6).padEnd(14)).join(''));
    const best = {};
    const cell = {};
    for (const it of C.ITEM_IDS) {
      const row = [];
      for (const level of levels) {
        const r = res.filter((_, k) => tasks[k].level === level && tasks[k].it === it);
        const c = { win: winOf(r), kpt: kptOf(r), gate: mean(r.map(x => x.gate)) }; (cell[level] ??= {})[it] = c;
        row.push(`${P(c.win)} ${f2(c.kpt).padStart(5)}    `);
      }
      log(name(it).padEnd(6) + ' ' + row.join(''));
    }
    const score = c => c.win * 10 + c.kpt + c.gate * 0.05; // 守住优先，其次击杀/手，再次剩山门
    for (const level of levels) {
      const ranked = C.ITEM_IDS.slice().sort((a, b) => score(cell[level][b]) - score(cell[level][a]));
      best[ranked[0]] = (best[ranked[0]] || 0) + 1;
      log(`  ${C.LEVELS[level].name}：最强 ${name(ranked[0])}，次 ${name(ranked[1])}，最弱 ${name(ranked[ranked.length - 1])}`);
    }
    const worst = Math.max(...Object.values(best));
    log(`  各件「最强」关数：` + Object.entries(best).map(([it, n]) => `${name(it)} ${n}/${levels.length}`).join('，') +
      (worst / levels.length > 0.35 ? `  ✗ 有单件在 ${P(worst / levels.length).trim()} 的关中最强` : `  ✓ 无单件在 >35% 的关中最强`));
  }
}

const PAIRS = [
  { a: 'cone', b: 'gourd', tag: '落星锥开洞→葫芦炸进洞' },
  { a: 'axe', b: 'seal', tag: '开山斧破壁→镇岳印平推出缺口' },
  { a: 'thorn', b: 'flag', tag: '荆棘藤拦路→引雷旗持续劈' },
  { a: 'cone', b: 'axe', tag: '落星锥开洞→开山斧推进洞', extra: true },
  { a: 'axe', b: 'gourd', tag: '开山斧破壁→葫芦炸出缺口', extra: true },
  { a: 'bell', b: 'gourd', tag: '铜钟聚怪→葫芦', extra: true },
  { a: 'thorn', b: 'gourd', tag: '荆棘藤拦路→葫芦', extra: true },
  { a: 'thorn', b: 'cone', tag: '荆棘藤拦路→落星锥', extra: true },
  { a: 'flag', b: 'gourd', tag: '引雷旗→葫芦', extra: true },
  { a: 'sword', b: 'axe', tag: '飞剑裂壁→开山斧', extra: true },
];
/** c. 地形配合：两步前瞻 bot，两件交替（可换），与全部单件比。 */
async function expC() {
  const N = NARG || 12;
  const level = process.env.CLEVEL || 'trial';
  const rate = process.env.CRATE ? +process.env.CRATE : undefined;
  const only = process.env.PAIRS ? process.env.PAIRS.split(',') : null;
  log(`\n== c. 地形配合（关卡 ${C.LEVELS[level].name}，模式 ${MODE}，两步前瞻 bot，${N} 种子；补怪速率 ${rate ?? '关卡缺省'}；tune ${JSON.stringify(TUNE || {})}）==`);
  const pairs = PAIRS.filter(p => (!only || only.includes(p.a + '>' + p.b)) && (!p.extra || process.env.EXTRA !== '0'));
  const tasks = [];
  for (const it of C.ITEM_IDS) for (let i = 0; i < N; i++) tasks.push({ level, seed: 600 + i, items: [it], mode: MODE, bot: 'planner', tune: TUNE, rate, key: 'single:' + it });
  for (const p of pairs) for (let i = 0; i < N; i++) tasks.push({ level, seed: 600 + i, items: [p.a, p.b], pouchOrder: 'cycle', mode: MODE, bot: 'planner', tune: TUNE, rate, key: 'pair:' + p.tag });
  const res = await runAll(tasks);
  const agg = key => { const r = res.filter((_, k) => tasks[k].key === key); return { win: winOf(r), kpt: kptOf(r), gate: mean(r.map(x => x.gate)), use: r.flatMap(x => x.items) }; };
  const singles = C.ITEM_IDS.map(it => ({ it, ...agg('single:' + it) })).sort((a, b) => b.kpt - a.kpt);
  log('单件连掷（击杀/手 / 守住 / 剩山门）：' + singles.map(s => `${name(s.it)} ${f2(s.kpt)}/${P(s.win).trim()}/${s.gate.toFixed(1)}`).join('  '));
  const best = singles[0];
  let ok = 0, okCore = 0;
  for (const p of pairs) {
    const sa = agg('single:' + p.a), sb = agg('single:' + p.b), pr = agg('pair:' + p.tag);
    const top2 = sa.kpt >= sb.kpt ? { n: name(p.a), ...sa } : { n: name(p.b), ...sb };
    const gainPair = pr.kpt / top2.kpt - 1, gainAll = pr.kpt / best.kpt - 1;
    const shareA = pr.use.filter(x => x === p.a).length / (pr.use.length || 1);
    const good = gainAll >= 0.15 && pr.win >= best.win - 1e-9;
    if (good) { ok++; if (!p.extra) okCore++; }
    log(`${p.tag.padEnd(16)} 配合 击杀/手 ${f2(pr.kpt)} 守住 ${P(pr.win)} 剩山门 ${pr.gate.toFixed(1)} (前件占 ${P(shareA).trim()}) | 两件中较强 ${top2.n} ${f2(top2.kpt)} → ${gainPair >= 0 ? '+' : ''}${(gainPair * 100).toFixed(0)}% | 全场最强单件 ${name(best.it)} ${f2(best.kpt)} → ${gainAll >= 0 ? '+' : ''}${(gainAll * 100).toFixed(0)}%${good ? ' ✓' : ''}`);
  }
  log(`成立（击杀/手比全场最强单件 ≥+15% 且守住不低于它）：说明书 3 组中 ${okCore}/${pairs.filter(p => !p.extra).length}，全部 ${ok}/${pairs.length}`);
}

/** d. 难度档：常规石桥，随身四件，四种 bot。 */
async function expD() {
  const N = NARG || 32;
  const rates = (process.env.RATES || '1.0,1.4,1.8,2.2,2.6').split(',').map(Number);
  const items = (process.env.DITEMS || 'axe,gourd,cone,sword').split(',');
  log(`\n== d. 难度档（${C.LEVELS.std.name} ${C.LEVELS.std.turnLimit} 回合，随身 ${items.map(name).join('/')}，模式 ${MODE}，${N} 种子）==`);
  for (const rate of rates) {
    const tasks = [];
    for (const bot of BOTS4) for (let i = 0; i < N; i++) tasks.push({ level: 'std', seed: 900 + i, items, mode: MODE, bot, step: 3, rate, tune: TUNE });
    const res = await runAll(tasks);
    const w = {}, k = {};
    const row = BOTS4.map(bot => { const r = res.filter((_, j) => tasks[j].bot === bot); w[bot] = winOf(r); k[bot] = kptOf(r); return `${bot} ${P(w[bot])} (${f2(k[bot])}, 剩 ${mean(r.map(x => x.gate)).toFixed(1)})`; });
    const order = w.random < w.nearest && w.nearest <= Math.max(w.line, w.oracle) && k.random < k.nearest && k.nearest < k.oracle;
    const hit = w.random < 0.5 && w.nearest >= 0.6 && w.oracle >= 0.9;
    const sh = res.flatMap(r => r.showT);
    log(`补怪速率 ${rate.toFixed(2)} | ` + row.join(' | ') + (order ? '  序 ✓' : '  序 ✗') + (hit ? '  ← 达标' : '') + `  演出均 ${f2(mean(sh))}s P90 ${f2(pct(sh, 0.9))}s`);
  }
}

/** e. 首关脚本。 */
async function expE() {
  const N = NARG || 200;
  log(`\n== e. 首关脚本（${C.LEVELS.first.name}：首件风火葫芦 + 缺口两侧预摆鸦；${N} 种子手抖）==`);
  for (const mode of MODES) {
    const tasks = [];
    for (const bot of BOTS4) for (let i = 0; i < N; i++) tasks.push({ fn: 'firstShot', level: 'first', seed: 7000 + i, mode, bot, step: 1 });
    const res = await runAll(tasks);
    log(mode.padEnd(6) + BOTS4.map(bot => { const r = res.filter((_, k) => tasks[k].bot === bot); return `${bot} 有坠 ${P(mean(r.map(x => +x.fall)))} 均杀 ${f2(mean(r.map(x => x.kills)))}`; }).join(' | '));
  }
  for (const bot of ['random', 'nearest']) {
    const runs = await runAll(Array.from({ length: 48 }, (_, i) => ({ level: 'first', seed: 7000 + i, mode: MODE, bot })));
    log(`整关（${MODE} ${bot}，48 种子）：过关 ${P(winOf(runs))}，剩山门 ${mean(runs.map(x => x.gate)).toFixed(1)}`);
  }
}

/** f. 首领·石傀王。 */
async function expF() {
  const N = NARG || 24;
  log(`\n== f. 首领·石傀王（模式 ${MODE}，${N} 种子；随身 ${C.LEVELS.boss.items.map(name).join('/')}）==`);
  const tasks = []; for (const bot of BOTS4) for (let i = 0; i < N; i++) tasks.push({ level: 'boss', seed: 50 + i, mode: MODE, bot, step: 3, tune: TUNE });
  const res = await runAll(tasks);
  log(BOTS4.map(bot => { const r = res.filter((_, k) => tasks[k].bot === bot); return `${bot} 胜 ${P(winOf(r))} 均 ${mean(r.map(x => x.turns)).toFixed(1)} 掷`; }).join(' | '));
}

const t0 = Date.now();
const all = { g: expG, c: expC, d: expD, e: expE, f: expF };
for (const k of which === 'all' ? Object.keys(all) : which.split(',')) await all[k]();
log(`\n耗时 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
