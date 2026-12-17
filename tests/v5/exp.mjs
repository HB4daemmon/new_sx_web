// V5 第一阶段 bot 实验。用法：npm run build:v5 && node tests/v5/exp.mjs <a|b|c|d|e|all> [种子数]
// 环境变量：MODE（b/c/d 用的出手模式，缺省 A+2）、PAIRS（c 只跑部分配合，如 lei>split）。
import { runAll } from './pool.mjs';
import { C, mean, pct } from './lib.mjs';

const which = process.argv[2] || 'all';
const NARG = +process.argv[3] || 0;
const MODE = process.env.MODE || 'A+2';
const MODES = ['A', 'A+2', 'A+3.5', 'B'];
const BOTS4 = ['random', 'nearest', 'line', 'oracle'];
const P = x => (x * 100).toFixed(0).padStart(3) + '%';
const f2 = x => x.toFixed(2);
const log = (...a) => console.log(...a);
const winOf = r => mean(r.map(x => +x.win)), kptOf = r => mean(r.map(x => x.kpt));

async function expA() {
  const N = NARG || 48, NF = (NARG || 48) * 4;
  log(`\n== a. 出手模式定案（铜丸单件；整关 ${N} 种子 / 首掷 ${NF} 种子；手抖 σ=1.5°，B 为点选无角度误差）==`);
  for (const level of ['std', 'preset']) {
    log(`\n-- 关卡 ${C.LEVELS[level].name} --`);
    log('模式    bot      首掷有杀 首掷有坠 前三零杀 | 守住  击杀/手 剩山门 | 演出均s P90');
    const summary = {};
    for (const mode of MODES) {
      const tasks = [];
      for (const bot of BOTS4) {
        for (let i = 0; i < N; i++) tasks.push({ level, seed: 100 + i, items: ['stone'], mode, bot, step: 1 });
        for (let i = 0; i < NF; i++) tasks.push({ fn: 'firstShot', level, seed: 5000 + i, items: ['stone'], mode, bot, step: 1 });
      }
      const res = await runAll(tasks);
      summary[mode] = {};
      for (const bot of BOTS4) {
        const runs = res.filter((_, k) => tasks[k].bot === bot && !tasks[k].fn), fs = res.filter((_, k) => tasks[k].bot === bot && tasks[k].fn);
        const sh = runs.flatMap(x => x.showT);
        summary[mode][bot] = kptOf(runs);
        log(mode.padEnd(6), bot.padEnd(8), P(mean(fs.map(x => +x.kill))).padStart(7), P(mean(fs.map(x => +x.fall))).padStart(8), P(mean(runs.map(x => +x.zero3))).padStart(8),
          '|', P(winOf(runs)), f2(kptOf(runs)).padStart(6), mean(runs.map(x => x.gate)).toFixed(1).padStart(6), '|', f2(mean(sh)).padStart(6), f2(pct(sh, 0.9)));
      }
    }
    log('精通差距（击杀/手 之比）：');
    for (const mode of MODES) { const s = summary[mode]; log(' ', mode.padEnd(6), '看线/瞄最近', f2(s.line / s.nearest), ' 全知/瞄最近', f2(s.oracle / s.nearest), ' 瞄最近/乱掷', f2(s.nearest / s.random), (Math.max(s.line, s.oracle) / s.nearest >= 1.3 ? '  ≥1.3 ✓' : '  <1.3 ✗')); }
  }
}

async function expB() {
  const N = NARG || 24;
  log(`\n== b. 看体型换法宝（模式 ${MODE}，${N} 种子，各关 16 回合守山门）==`);
  const BRATE = { mixed: +(process.env.BRATE_MIXED || 0) || undefined, golems: +(process.env.BRATE_GOLEMS || 0) || undefined };
  log(`补怪速率：杂群 ${BRATE.mixed ?? '关卡缺省'}，重傀 ${BRATE.golems ?? '关卡缺省'}`);
  const hands = { '只带葫芦': ['gourd'], '只带飞剑': ['sword'], '两件都带': ['gourd', 'sword'] };
  for (const bot of ['oracle', 'nearest']) {
    const tot = {};
    for (const level of ['mixed', 'golems']) {
      const tasks = [];
      for (const h in hands) for (let i = 0; i < N; i++) tasks.push({ level, seed: 300 + i, items: hands[h], mode: MODE, bot, step: 2, rate: BRATE[level], bodyRule: { heavy: 'sword', light: 'gourd' }, h });
      const res = await runAll(tasks);
      const line = [];
      for (const h in hands) { const r = res.filter((_, k) => tasks[k].h === h); (tot[h] ??= []).push(...r); line.push(`${h} 守住 ${P(winOf(r))} 击杀/手 ${f2(kptOf(r))} 剩山门 ${mean(r.map(x => x.gate)).toFixed(1)}`); }
      log(`[${bot === 'oracle' ? '全知' : '瞄最近+看体型换'}] ${C.LEVELS[level].name.padEnd(10)} | ` + line.join(' | '));
    }
    const both = winOf(tot['两件都带']), best1 = Math.max(winOf(tot['只带葫芦']), winOf(tot['只带飞剑']));
    log(`  两关合计（不知道下一关是哪种时）：` + Object.keys(hands).map(h => `${h} ${P(winOf(tot[h]))}`).join('  ') + (both > best1 ? '  → 两件都带更稳 ✓' : '  → 两件都带不占优 ✗'));
  }
}

const PAIRS = [
  { a: 'lei', b: 'split', xinfa: [], tag: '引雷→分光' },
  { a: 'seal', b: 'sword', xinfa: ['huixiang'], tag: '留场镇岳印→飞剑+回响' },
  { a: 'seal', b: 'gourd', xinfa: [], tag: '镇岳印石墩聚怪×葫芦' },
  { a: 'ice', b: 'seal', xinfa: [], tag: '冰魄→镇岳印' },
  { a: 'rope', b: 'gourd', xinfa: [], tag: '缚妖索→葫芦' },
  // 以下为追加组（说明书 5 组之外，用来找哪些铺垫件能被多种收割件吃）
  { a: 'lei', b: 'gourd', xinfa: [], tag: '引雷→葫芦', extra: true },
  { a: 'lei', b: 'stone', xinfa: [], tag: '引雷→铜丸', extra: true },
  { a: 'ice', b: 'gourd', xinfa: [], tag: '冰魄→葫芦', extra: true },
  { a: 'ice', b: 'stone', xinfa: [], tag: '冰魄→铜丸', extra: true },
  { a: 'rope', b: 'split', xinfa: [], tag: '缚妖索→分光', extra: true },
];
async function expC() {
  const N = NARG || 16;
  const level = process.env.CLEVEL || 'trial';
  const tune = process.env.CTUNE ? JSON.parse(process.env.CTUNE) : {};
  const rate = process.env.CRATE ? +process.env.CRATE : undefined;
  const only = process.env.PAIRS ? process.env.PAIRS.split(',') : null;
  log(`\n== c. 配合（关卡 ${level}，模式 ${MODE}，两步前瞻 bot，${N} 种子；补怪速率 ${rate ?? '关卡缺省'}；tune ${JSON.stringify(tune)}）==`);
  const pairs = PAIRS.filter(p => (!only || only.includes(p.a + '>' + p.b)) && (!p.extra || process.env.EXTRA !== '0'));
  const tasks = [];
  const xs = [...new Set(pairs.map(p => JSON.stringify(p.xinfa)))];
  for (const xj of xs) for (const it of C.ITEM_IDS) for (let i = 0; i < N; i++) tasks.push({ level, seed: 600 + i, items: [it], xinfa: JSON.parse(xj), mode: MODE, bot: 'planner', tune, rate, key: 'single:' + xj + ':' + it });
  for (const p of pairs) for (let i = 0; i < N; i++) tasks.push({ level, seed: 600 + i, items: [p.a, p.b], pouchOrder: 'cycle', xinfa: p.xinfa, mode: MODE, bot: 'planner', tune, rate, key: 'pair:' + p.tag });
  const res = await runAll(tasks);
  const agg = key => { const r = res.filter((_, k) => tasks[k].key === key); return { win: winOf(r), kpt: kptOf(r), gate: mean(r.map(x => x.gate)), use: r.flatMap(x => x.items) }; };
  let ok = 0, okCore = 0;
  for (const xj of xs) {
    const singles = C.ITEM_IDS.map(it => ({ it, ...agg('single:' + xj + ':' + it) })).sort((a, b) => b.kpt - a.kpt);
    log(`单件连掷（心法 ${xj}）：` + singles.map(s => `${C.ITEMS[s.it].name} ${f2(s.kpt)}/${P(s.win).trim()}`).join('  '));
  }
  for (const p of pairs) {
    const xj = JSON.stringify(p.xinfa);
    const sa = agg('single:' + xj + ':' + p.a), sb = agg('single:' + xj + ':' + p.b), pr = agg('pair:' + p.tag);
    const best = C.ITEM_IDS.map(it => ({ it, ...agg('single:' + xj + ':' + it) })).sort((a, b) => b.kpt - a.kpt)[0];
    const top2 = sa.kpt >= sb.kpt ? { n: C.ITEMS[p.a].name, ...sa } : { n: C.ITEMS[p.b].name, ...sb };
    const gainPair = pr.kpt / top2.kpt - 1, gainAll = pr.kpt / best.kpt - 1;
    const shareA = pr.use.filter(x => x === p.a).length / (pr.use.length || 1);
    if (gainAll >= 0.15) { ok++; if (!p.extra) okCore++; }
    log(`${p.tag.padEnd(14)} 配合 击杀/手 ${f2(pr.kpt)} 守住 ${P(pr.win)} 剩山门 ${pr.gate.toFixed(1)} (铺垫件占 ${P(shareA).trim()}) | 两件中较强单件 ${top2.n} ${f2(top2.kpt)} → ${gainPair >= 0 ? '+' : ''}${(gainPair * 100).toFixed(0)}% | 全场最强单件 ${C.ITEMS[best.it].name} ${f2(best.kpt)} → ${gainAll >= 0 ? '+' : ''}${(gainAll * 100).toFixed(0)}%${gainAll >= 0.15 ? ' ✓' : ''}`);
  }
  log(`成立（比全场最强单件 ≥+15%）：说明书 5 组中 ${okCore}/${pairs.filter(p => !p.extra).length}，全部 ${ok}/${pairs.length}`);
}

async function expD() {
  const N = NARG || 48;
  const rates = (process.env.RATES || '0.6,0.8,0.9,1.2,1.3').split(',').map(Number);
  log(`\n== d. 难度档（常规石桥 20 回合，随身 铜丸/葫芦/飞剑，模式 ${MODE}，${N} 种子）==`);
  for (const rate of rates) {
    const tasks = [];
    for (const bot of BOTS4) for (let i = 0; i < N; i++) tasks.push({ level: process.env.DLEVEL || 'std', seed: 900 + i, items: ['stone', 'gourd', 'sword'], mode: MODE, bot, step: 2, rate });
    const res = await runAll(tasks);
    const row = BOTS4.map(bot => { const r = res.filter((_, k) => tasks[k].bot === bot); return `${bot} ${P(winOf(r))} (${f2(kptOf(r))})`; });
    const w = Object.fromEntries(BOTS4.map(bot => [bot, winOf(res.filter((_, k) => tasks[k].bot === bot))]));
    const hit = w.random < 0.5 && w.nearest >= 0.7 && Math.max(w.line, w.oracle) >= 0.9;
    log(`补怪速率 ${rate.toFixed(2)} | ` + row.join(' | ') + (hit ? '  ← 达标' : ''));
  }
}

async function expE() {
  const N = NARG || 200;
  log(`\n== e. 首关脚本（${C.LEVELS.first.name}：首颗风火葫芦 + 缺口两侧各三鸦；${N} 种子手抖）==`);
  for (const mode of MODES) {
    const tasks = [];
    for (const bot of BOTS4) for (let i = 0; i < N; i++) tasks.push({ fn: 'firstShot', level: 'first', seed: 7000 + i, mode, bot, step: 1 });
    const res = await runAll(tasks);
    log(mode.padEnd(6) + BOTS4.map(bot => { const r = res.filter((_, k) => tasks[k].bot === bot); return `${bot} 有坠 ${P(mean(r.map(x => +x.fall)))} 有杀 ${P(mean(r.map(x => +x.kill)))} 均杀 ${f2(mean(r.map(x => x.kills)))}`; }).join(' | '));
  }
  const runs = await runAll(Array.from({ length: 48 }, (_, i) => ({ level: 'first', seed: 7000 + i, mode: MODE, bot: 'nearest' })));
  log(`整关（${MODE} 瞄最近，48 种子）：过关 ${P(winOf(runs))}，平均 ${mean(runs.map(x => x.turns)).toFixed(1)} 掷`);
}

const t0 = Date.now();
async function expF() {
  const N = NARG || 24;
  log(`\n== f. 首领·石傀王（模式 ${MODE}，${N} 种子；随身 镇岳印/铜丸/葫芦）==`);
  for (const gongfa of ['stone', 'beads']) {
    const tasks = []; for (const bot of BOTS4) for (let i = 0; i < N; i++) tasks.push({ level: 'boss', seed: 50 + i, mode: MODE, bot, step: 2, gongfa });
    const res = await runAll(tasks);
    log(C.GONGFA[gongfa].name.padEnd(4) + ' | ' + BOTS4.map(bot => { const r = res.filter((_, k) => tasks[k].bot === bot); return `${bot} 胜 ${P(winOf(r))} 均 ${mean(r.map(x => x.turns)).toFixed(1)} 掷`; }).join(' | '));
  }
}

const all = { a: expA, b: expB, c: expC, d: expD, e: expE, f: expF };
for (const k of which === 'all' ? Object.keys(all) : which.split(',')) await all[k]();
log(`\n耗时 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
