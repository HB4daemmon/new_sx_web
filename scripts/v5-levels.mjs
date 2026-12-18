// V5 关卡管线：校验 content/v5 关卡 → 适配当前内核 → 用内核 bot（乱掷/瞄最近/看线/全知）自动验证可解、
// 给出一/二/三星阈值与难度报告。运行：npm run v5:levels [-- 选项]
//   --seeds N       每个 bot 跑几个种子（缺省 24）
//   --only a,b      只跑这些关卡 id
//   --write         把建议星级写回关卡文件（stars 字段）
//   --strict        难度超出关卡 target 也算失败（退出码 1）
//   --gen K         另外评估章末试炼五档生成器：每档 K 关（缺省不跑）
//   --mode M        出手模式（缺省 A+2，即拖动瞄准 + ±2° 软吸）
// 报告写到 content/v5/reports/levels.md 与 levels.json。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from '../build/v5/tools/index.js';
import * as C from '../build/v5/core/index.js';
import { runAll } from '../tests/v5/pool.mjs';
import { writeContent } from './v5-content.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(root, 'content/v5');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const SEEDS = +opt('seeds', 24), ONLY = opt('only', '') ? String(opt('only')).split(',') : null;
const WRITE = !!opt('write', false), STRICT = !!opt('strict', false), GEN = +opt('gen', 0) || 0, MODE = String(opt('mode', 'A+2'));
const BOTS = ['random', 'nearest', 'line', 'oracle'];
const BOT_CN = { random: '乱掷', nearest: '瞄最近', line: '看线', oracle: '全知' };
const P = x => (x * 100).toFixed(0) + '%';
const mean = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const pct = (a, p) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; };
const t0 = Date.now();

const manifest = JSON.parse(await readFile(path.join(CONTENT, 'manifest.json'), 'utf8'));

let failed = false;
const entries = [];
for (const ch of manifest.chapters) for (const rel of ch.levels) {
  const file = path.join(CONTENT, rel), raw = JSON.parse(await readFile(file, 'utf8'));
  if (ONLY && !ONLY.includes(raw.id)) continue;
  const errs = T.validateLevelFile(raw);
  if (errs.length) { failed = true; console.log(`✗ ${rel}: ${errs.join('；')}`); continue; }
  let level;
  try { level = C.parseLevel(JSON.parse(JSON.stringify(T.toCoreLevel(raw)))); }
  catch (e) { failed = true; console.log(`✗ ${rel}: 适配内核失败 ${e.message}`); continue; }
  entries.push({ chapter: ch, rel, file, raw, level });
}

async function evaluate(level, seed0, n, bots = BOTS) {
  const tasks = [];
  for (const bot of bots) for (let i = 0; i < n; i++) tasks.push({ level, seed: seed0 + i, mode: MODE, bot, step: 2 });
  const res = await runAll(tasks);
  const by = {};
  for (const bot of bots) by[bot] = res.filter((_, k) => tasks[k].bot === bot);
  return by;
}

const summarize = runs => {
  const wins = runs.filter(r => r.win), sh = runs.flatMap(r => r.showT);
  return {
    win: mean(runs.map(r => +r.win)), throws: mean(wins.map(r => r.turns)), gate: mean(runs.map(r => r.gate)),
    kpt: mean(runs.map(r => r.kpt)), firstFall: mean(runs.map(r => +!!r.first?.fall)), firstKill: mean(runs.map(r => +!!r.first?.kill)),
    showMean: mean(sh), showP90: pct(sh, 0.9),
  };
};

const report = [], json = { mode: MODE, seeds: SEEDS, levels: [] };
report.push(`# V5 关卡评测报告`, '', `> 由 \`npm run v5:levels\` 生成，勿手改。出手模式 ${MODE}（手抖 σ=1.5°），每 bot ${SEEDS} 种子，全知 bot 角度步长 2°。`,
  `> 内核法宝 ${C.ITEM_IDS.join('/')}；关卡按内核真实地形字段（grid/terrain/walls）开局，无代用。`, '');
report.push('| 关卡 | 教学 | 目标 | 乱掷 | 瞄最近 | 看线 | 全知 | 难度 | 可解 | 星级（by：二/三） | 首掷有坠(看线) | 演出 P90 | 备注 |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');

for (const e of entries) {
  const { raw, level } = e;
  const by = await evaluate(level, raw.seed ?? 1000, SEEDS);
  const sum = Object.fromEntries(BOTS.map(b => [b, summarize(by[b])]));
  const starBy = raw.stars?.by ?? T.defaultStarBy(raw.objective);
  const sug = T.suggestStars(starBy, raw.turnLimit, Object.fromEntries(BOTS.map(b => [b, by[b].map(r => ({ win: r.win, throws: r.turns, gate: r.gate }))])));
  const rule = raw.stars ?? sug;
  const starDist = Object.fromEntries(BOTS.map(b => {
    const s = by[b].map(r => T.starsOf({ ...raw, stars: rule ?? undefined }, { win: r.win, throws: r.turns, gate: r.gate }));
    return [b, [1, 2, 3].map(k => mean(s.map(x => +(x >= k))))];
  }));
  const flags = [];
  for (const [b, rng] of Object.entries(raw.target || {})) { const w = sum[b].win; if (w < rng[0] - 1e-9 || w > rng[1] + 1e-9) flags.push(`${BOT_CN[b]}过关 ${P(w)} 超出目标 ${P(rng[0])}–${P(rng[1])}`); }
  if (sum.oracle.win === 0) { flags.push('全知 bot 未解出'); failed = true; }
  if (STRICT && flags.length) failed = true;
  const stale = raw.stars && sug && (raw.stars.two !== sug.two || raw.stars.three !== sug.three);
  if (WRITE && sug) {
    raw.stars = sug;
    await writeFile(e.file, T.formatJson(raw) + '\n');
  }
  const o = raw.objective, obj = o.type === 'fall' ? `坠落 ${o.n}/${raw.turnLimit} 掷` : o.type === 'kill' ? `击杀 ${o.n}/${raw.turnLimit} 掷` : o.type === 'clear' ? `清场/${raw.turnLimit} 掷` : o.type === 'boss' ? `首领/${raw.turnLimit} 掷` : `守 ${raw.turnLimit} 回合`;
  const cellW = b => `${P(sum[b].win)}` + (sum[b].win > 0 ? (starBy === 'gate' ? ` 血${sum[b].gate.toFixed(1)}` : ` ${sum[b].throws.toFixed(1)}掷`) : '');
  const note = [...flags, stale ? `文件星级 ${raw.stars.two}/${raw.stars.three} ≠ 建议 ${sug.two}/${sug.three}` : ''].filter(Boolean).join('；');
  report.push(`| ${raw.index}. ${raw.name} | ${raw.teach ?? ''} | ${obj} | ${BOTS.map(cellW).join(' | ')} | ${T.difficultyLabel(sum.nearest.win)} | ${T.solvability(sum.oracle.win)} | ${rule ? `${rule.by === 'gate' ? '剩血' : '余掷'}：${rule.two}/${rule.three}` : '—'} | ${P(sum.line.firstFall)} | ${sum.line.showP90.toFixed(2)}s | ${note} |`);
  json.levels.push({ id: raw.id, name: raw.name, label: T.difficultyLabel(sum.nearest.win), summary: sum, suggested: sug, stars: rule, starDist, flags });
  console.log(`${flags.length ? '!' : '✓'} ${raw.id} ${raw.name}：` + BOTS.map(b => `${BOT_CN[b]} ${P(sum[b].win)}`).join(' ') + ` | 星 ${rule ? rule.two + '/' + rule.three : '—'}${sug && !raw.stars ? '' : ''}${flags.length ? ' | ' + flags.join('；') : ''}`);
}

report.push('', '## 各 bot 得星率（≥1★ / ≥2★ / ≥3★）', '', '| 关卡 | ' + BOTS.map(b => BOT_CN[b]).join(' | ') + ' |', '|---|---|---|---|---|');
for (const L of json.levels) report.push(`| ${L.name} | ` + BOTS.map(b => L.starDist[b].map(P).join(' / ')).join(' | ') + ' |');
report.push('', '说明：三星阈值 = 看线 bot（熟练玩家代理）半数局能达到的分数；二星 = 瞄最近 bot（新手代理）半数局能达到的分数，且低于三星。',
  '难度按瞄最近过关率：入门 ≥95%、易 ≥85%、中 ≥65%、难 ≥40%、极难 <40%。可解按全知过关率：≥90% 可解。');

if (GEN) {
  report.push('', `## 章末试炼生成器（每档 ${GEN} 关 × 每 bot 4 种子）`, '', '| 档 | 乱掷 | 瞄最近 | 看线 | 全知 | 均妖数 |', '|---|---|---|---|---|---|');
  json.trial = [];
  for (let tier = 1; tier <= T.TRIAL_TIERS.length; tier++) {
    const acc = Object.fromEntries(BOTS.map(b => [b, []])); let mons = 0;
    for (let k = 0; k < GEN; k++) {
      const lf = T.trialLevel(9000 + tier * 100 + k, tier), lv = T.toCoreLevel(lf);
      mons += (lf.initial?.length || 0) + lf.spawn.table.reduce((a, r) => a + r.mons.length, 0);
      const by = await evaluate(lv, 4000 + k * 10, 4);
      for (const b of BOTS) acc[b].push(...by[b]);
    }
    const w = Object.fromEntries(BOTS.map(b => [b, mean(acc[b].map(r => +r.win))]));
    json.trial.push({ tier, win: w });
    report.push(`| ${tier} | ` + BOTS.map(b => P(w[b])).join(' | ') + ` | ${(mons / GEN).toFixed(1)} |`);
    console.log(`试炼 ${tier} 档：` + BOTS.map(b => `${BOT_CN[b]} ${P(w[b])}`).join(' '));
  }
}

// 难度曲线：按瞄最近过关率，后一关不应明显比前一关容易（容差 10 个百分点）
const curve = json.levels.map(l => l.summary.nearest.win);
const dips = curve.flatMap((w, i) => i && w > curve[i - 1] + 0.1 ? [`${json.levels[i].id} 比上一关容易 ${P(w - curve[i - 1])}`] : []);
report.push('', '## 难度曲线（瞄最近过关率，应大体单调下降）', '', json.levels.map((l, i) => `${i + 1}.${P(curve[i])}(${l.label})`).join(' → '), dips.length ? '\n逆序：' + dips.join('；') : '\n无明显逆序（容差 10 个百分点）。');
console.log('难度曲线：' + curve.map(P).join(' → ') + (dips.length ? '  逆序：' + dips.join('；') : ''));
if (WRITE) console.log('写入 ' + path.relative(root, await writeContent()));
await mkdir(path.join(CONTENT, 'reports'), { recursive: true });
if (!ONLY) {
  await writeFile(path.join(CONTENT, 'reports/levels.md'), report.join('\n') + '\n');
  await writeFile(path.join(CONTENT, 'reports/levels.json'), JSON.stringify(json, null, 1) + '\n');
}
console.log(`\n${entries.length} 关，耗时 ${((Date.now() - t0) / 1000).toFixed(0)}s${ONLY ? '（--only 不写报告）' : '，报告 content/v5/reports/levels.md'}`);
if (failed) process.exitCode = 1;
