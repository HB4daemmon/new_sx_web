import { pathToFileURL } from 'node:url';
import { assertLedger } from '../../build/v4b/core/bus.js';
import { createStreams, random } from '../../build/v4b/core/rng.js';
import { Run } from '../../build/v4b/core/run.js';
import { slotCap, tierOf, tierStep, wrapSlot } from '../../build/v4b/core/slots.js';
import { ART } from '../../build/v4b/core/content.js';
import { createProfile, unlocksThrough } from '../../build/v4b/core/profile.js';
import { offerSet } from '../../build/v4b/core/offers.js';
import { loadoutOf, mainSet } from '../../build/v4b/core/sets.js';

function rotate(run, target) {
  if (!run.battle) return;
  const top = run.battle.wheel.top;
  if (target === top) return;
  const clockwise = wrapSlot(target - top);
  const dir = clockwise <= 2 ? 1 : -1;
  run.apply({ op: 'drag', dir, teethPassed: dir === 1 ? clockwise : 5 - clockwise, targetSlotIdx: target });
}

const BOSSES = ['boss', 'caveKing', 'heartDemon'];
/** 轮转打法当前在喂谁：主武器还是红封。 */
const feeding = new WeakMap();
const tap = (run, command) => run.battle && !run.battle.outcome && run.apply(command);

function heartTap(run) {
  const { battle } = run;
  const demon = battle.enemies.find(enemy => enemy.kind === 'heartDemon');
  if (demon && battle.wheel.puzzleLockActive && demon.breakUntil > battle.elapsedMs) tap(run, { op: 'tap_enemy', enemyUid: demon.uid });
}

/** 轮转打法：喂红封、留阶等首领读条、按场面换主武器；`mark` 时手动点名首领。 */
/** `diligent`：每秒顺拨到下一件法宝（雷骨默认如此，其余道体默认不这么拨）。 */
export function fight(run, { mark = true, diligent } = {}) {
  const { battle } = run;
  const wheel = battle.wheel;
  // A boss kill routs the field and ends the battle inside any command: stop issuing orders then.
  const act = command => run.battle === battle && !battle.outcome && run.apply(command);
  const red = wheel.slots.find(slot => slot.art === 'greatsword');
  // 判断是否留红封，选敌由战斗系统完成。
  const elites = battle.enemies.filter(enemy => ['banner', 'golem', ...BOSSES].includes(enemy.kind));
  const elite = elites.find(enemy => enemy.kind === 'banner') ??
    elites.find(enemy => enemy.breakUntil > battle.elapsedMs) ?? elites[0];
  const cloud = battle.clouds.find(item => item.status === 'gathering' &&
    item.strikeMs - battle.elapsedMs < 3200 && item.strikeMs > battle.elapsedMs);
  heartTap(run);
  const boss = battle.enemies.find(enemy => BOSSES.includes(enemy.kind));
  // 场次拉长后石傀走得到门前：贴门的重甲每秒砸门，优先点名并用红封敲掉。
  const siege = battle.enemies.filter(enemy => enemy.kind === 'golem' && enemy.z > .7).sort((a, b) => b.z - a.z || a.uid - b.uid)[0];
  if (mark && run.battle === battle && !battle.outcome && !wheel.puzzleLockActive) {
    // 首领战里自动选敌会盯着首领：有杂兵过了半场就点名最靠前的那只，否则点名首领吃增伤。
    const front = boss && battle.enemies.filter(enemy => enemy.z > .5 && !BOSSES.includes(enemy.kind) && enemy.armor === 0)
      .sort((a, b) => b.z - a.z || a.uid - b.uid)[0];
    const wanted = (boss && siege?.uid) ?? front?.uid ?? boss?.uid ?? null;
    if (wanted !== battle.markedUid && battle.cloudLock === null) act({ op: 'tap_enemy', enemyUid: wanted });
  }
  // 雷骨：攒到八层，或首领读条时有三层就劈；其余道体满了就放。
  const casting = battle.enemies.some(enemy => enemy.breakUntil > battle.elapsedMs);
  if (wheel.usesMomentum ? wheel.canUseUltimate && battle.enemies.length && (wheel.leiguMomentum >= 8 || casting) :
    wheel.canUseUltimate && battle.enemies.length >= 2) act({ op: 'tap_dantian' });
  const tier = red ? tierOf(red) : 0;
  const full = red && tier >= red.maxTier;
  // 首领读条要两阶才断得了（上限一阶的红封一阶即可）：读条前留阶，不够就继续喂。
  const need = Math.min(2, red?.maxTier ?? 3);
  const now = battle.elapsedMs;
  const bossCasting = boss && boss.breakUntil > now;
  const bossSoon = boss && !bossCasting && boss.nextActionMs - now < 2500;
  const eliteCasting = battle.enemies.some(enemy => enemy.breakUntil > now && !BOSSES.includes(enemy.kind));
  const armored = elite && elite.armor > 0 && elite.hitShield === 0;
  const release = bossCasting ? tier >= need : eliteCasting ? true : bossSoon ? false : siege && boss ? tier >= 1 :
    full ? ((!elite && battle.enemies.length >= 4) || (elite && elite.breakUntil === 0 && elite.nextActionMs - now > 1900)) :
    !!armored; // 没蓄满也先放一阶把重甲敲开
  if (red && wheel.canRelease(red.index) && release) act({ op: 'tap_slot', slotIdx: red.index });
  if (run.battle !== battle || battle.outcome) return;
  // 主武器离顶会慢慢转空：掉到一阶以下就拨回去喂满，再去喂红封（转起一件再喂下一件）。
  const crowd = battle.enemies.filter(enemy => enemy.z > 0.28).length >= 4;
  // 人多先铺离火阵；没有就拿玉钟群减顶上。
  const main = wheel.slots.find(slot => slot.art === (crowd ? 'fire' : 'sword')) ?? (crowd ? wheel.slots.find(slot => slot.art === 'bell') : undefined) ??
    wheel.slots.find(slot => slot.art === 'sword') ??
    wheel.slots.find(slot => slot.art);
  const sword = wheel.slots.find(slot => slot.art === 'sword') ?? main;
  if (sword && sword.chargeMilli < tierStep(sword)) feeding.set(battle, 'main');
  else if (sword && sword.chargeMilli >= slotCap(sword)) feeding.set(battle, 'red');
  const mustBreak = red && bossCasting && tier < need;
  const holdRed = red && !full && (mustBreak || feeding.get(battle) !== 'main') &&
    (elite || ['elite', 'boss'].includes(run.currentNode.kind)) && !cloud;
  // 跑得快的（赤狐、爆傀、鬼蝠）过了中场就得回主武器拦，等贴门再回头来不及。
  const rushing = enemy => enemy.armor === 0 && enemy.z > (['fox', 'furnace', 'bat'].includes(enemy.kind) ? .45 : .83);
  if (holdRed && (mustBreak || !battle.enemies.some(rushing) || elite?.z > 0.8)) {
    rotate(run, red.index);
  } else if (main) rotate(run, feeding.get(battle) === 'main' && sword ? sword.index : main.index);
  if (red && wheel.pipePending && !wheel.puzzleLockActive && red.chargeMilli < slotCap(red)) {
    act({ op: 'tap_slot', slotIdx: red.index });
  }
  // 雷骨勤拨：没有别的事要拨时，每秒顺着同一方向挪到下一件法宝上攒雷劲。
  if (run.battle === battle && !battle.outcome && (diligent ?? wheel.usesMomentum) && !wheel.puzzleLockActive) {
    const beat = (beats.get(battle) ?? 0) + 1;
    beats.set(battle, beat);
    const occupied = wheel.slots.filter(slot => slot.art).map(slot => slot.index);
    if (beat % 4 === 0 && occupied.length > 1) {
      const next = occupied.find(index => index > wheel.top) ?? occupied[0];
      act({ op: 'drag', dir: 1, teethPassed: wrapSlot(next - wheel.top), targetSlotIdx: next });
    }
  }
  if (run.battle === battle) run.step(0.25);
}
const beats = new WeakMap();

/**
 * 战利品与货架的拿法：凑四件 > 升阶 > 补空槽 > 奇珍，战利品白拿时再收新法宝与灵纹。
 * 先找方向再成型：不满四件时优先拿一件不用手点的法宝（自动或蓄势，离火阵清群优先），之后升阶，还有空槽再补。
 */
function wanted(run, free) {
  const list = run.state.offers;
  const equipped = run.state.slots.filter(slot => slot.art).length;
  const usable = o => o.kind === 'art' && !o.upgrade && ART[o.id].kind !== 'manual' && !ART[o.id].conduit;
  const fire = list.findIndex(o => usable(o) && o.id === 'fire');
  const handsFree = fire >= 0 ? fire : list.findIndex(usable);
  // 主套路的件排在升阶之后、其它奇珍之前。
  const loadout = loadoutOf(run.state.slots, run.state.relics);
  const main = mainSet(loadout);
  const setPiece = main ? list.findIndex(o => offerSet(o, loadout, main.id)) : -1;
  return [equipped < 4 ? handsFree : -1, list.findIndex(o => o.kind === 'art' && o.upgrade),
    equipped < 5 ? handsFree : -1, setPiece, list.findIndex(o => o.kind === 'relic'),
    ...(free ? [list.findIndex(o => o.kind === 'art'), list.findIndex(o => o.kind === 'mod'),
      list.findIndex(o => o.kind === 'stones')] : [])].find(i => i >= 0) ?? -1;
}

/** 亮了就点：任何放得出的红封都点，绝技满了就放。 */
function tapReady(run) {
  const { battle } = run;
  const wheel = battle.wheel;
  if (wheel.canUseUltimate && battle.enemies.length >= 2) tap(run, { op: 'tap_dantian' });
  for (const slot of wheel.slots) {
    if (run.battle !== battle || battle.outcome) return;
    if (wheel.canRelease(slot.index)) run.apply({ op: 'tap_slot', slotIdx: slot.index });
  }
}

/**
 * 输入风格：idle 完全不操作；park 停盘不拨、亮了就点；light 偶尔拨一下、亮了就点；
 * random 乱拨；rotation 有章法地轮转。
 * `body` 指定道体（默认散修）；`offers: 'skip'` 跳过所有奖励；`route: 'dodge'` 每手只挑第一张牌：不碰精英、不逛坊市（灵石一路攒着）；`profile` 传入老玩家档（非首局）。
 */
export function playFirstRun(seed, { banner = seed % 2 === 1, bats = seed % 4 >= 2, storage, profile, style = 'rotation',
  offers = 'bot', route = 'bot', mark = true, body, diligent } = {}) {
  // The input generator has its own stream so random gestures never reroll game outcomes.
  const inputs = createStreams(seed);
  let pulse = 0;
  const run = new Run(seed, { storage, profile, bodyId: body });
  const milestones = [];
  for (let i = 0; i < 12000 && run.state.phase !== 'settlement'; i++) {
    const { phase } = run.state;
    if (phase === 'lot') {
      run.apply({ op: 'draw_lot' });
    } else if (phase === 'starter') {
      run.apply({ op: 'choose_starter', art: 'sword' });
    } else if (phase === 'map') {
      const available = run.availableNodes;
      const venue = node => !['battle', 'elite', 'boss'].includes(node.kind);
      const hurt = run.state.gateHp < run.state.gateMaxHp * .6;
      const crowdReady = run.state.slots.some(slot => slot.art === 'fire');
      const steady = available.filter(node => ['重甲压阵', '后排施法'].includes(node.trait));
      const suited = !crowdReady && steady.length ? steady : available;
      const target = route === 'dodge' ? available.find(venue) ?? available[0] :
        available.find(node => node.id === (bats ? 'n1_batRaid' : 'n1_firstFight')) ??
        available.find(node => node.id === (banner ? 'n2b_bannerHunt' : 'n2a_crowTide')) ??
        // 场所：血线不足六成先找灵泉；攒够一件奇珍的钱就逛坊市；否则探秘境、泡灵泉。
        (hurt ? available.find(node => node.kind === 'spring') : undefined) ??
        (run.state.spiritStones >= 120 && offers !== 'skip' ? available.find(node => node.kind === 'market') : undefined) ??
        available.find(node => node.kind === 'ruins' || node.kind === 'spring') ??
        // 其余战斗手牌按种子轮着走，24 个种子把每个节点位都打到；没有离火阵清群的构筑避开妖潮与疾影。
        suited[(Math.floor(seed / 4) + available[0].step) % suited.length];
      if (!run.apply({ op: 'choose_node', targetNodeId: target.id })) throw new Error('Invalid route ' + target.id);
    } else if (phase === 'event') {
      const kind = run.currentNode.kind;
      if (kind === 'market' && offers !== 'skip') {
        // 坊市：按与战利品相同的次序，买得起就买，买不动了再走。
        for (let pickAt = wanted(run, false); pickAt >= 0 && run.state.spiritStones >= run.price(run.state.offers[pickAt]); pickAt = wanted(run, false)) {
          if (!run.apply({ op: 'buy', index: pickAt })) break;
        }
      }
      const slotIdx = run.state.slots.find(slot => slot.art && !slot.honed)?.index;
      // 灵泉：血线掉到六成以下就回血，否则蓄灵。
      const hurt = run.state.gateHp < run.state.gateMaxHp * .6;
      const optionId = { forge: slotIdx === undefined ? 'reforge' : 'hone', spring: hurt ? 'heal' : 'restFill',
        ruins: 'withdraw', market: 'leave' }[kind];
      if (!run.apply({ op: 'choose_event', optionId, slotIdx })) throw new Error('Invalid choice ' + kind);
    } else if (phase === 'offer') {
      const first = run.currentNode.step === 1;
      const list = run.state.offers;
      // 首局头两场沿用固定的教学拿法；此后与第二趟起一样，奖励池不固定。
      const index = offers === 'skip' ? -1 : run.state.isFirstRunCurated && run.currentNode.step <= 2 ?
        list.findIndex(offer => first ? offer.id === 'fire' : ['stoneLion', 'quakeDrum', 'twinChannel'].includes(offer.id)) :
        wanted(run, true);
      // 不指定槽位：新法宝按默认落位进主武器的空邻位。
      if (index < 0 || !run.apply({ op: 'choose_offer', index })) run.apply({ op: 'skip' });
    } else if (phase === 'battle') {
      if (style === 'rotation') fight(run, { mark, diligent });
      else {
        const wheel = run.battle.wheel;
        const occupied = wheel.slots.filter(slot => slot.art).map(slot => slot.index);
        if (style !== 'idle') heartTap(run);
        if (style === 'random' && pulse % 8 === 0) rotate(run, occupied[Math.floor(random(inputs, 'combatStream') * occupied.length)]);
        if (style === 'light' && pulse % 32 === 0) rotate(run, occupied[(occupied.indexOf(wheel.top) + 1) % occupied.length]);
        if (run.battle && (style === 'park' || (style !== 'idle' && pulse % 4 === 0))) tapReady(run);
        if (run.battle) run.step(.25);
        pulse++;
      }
    }
    milestones.push(...run.drainEvents().filter(event =>
      ['node', 'realm', 'finished', 'break', 'puzzleUnlocked', 'cloud'].includes(event.type)));
  }
  if (!run.state.settlement) throw new Error('Bot stalled at ' + run.state.currentNodeId);
  return { run, milestones };
}

/** 已通关过一趟的档案：第二趟起的难度档，带着第一趟结算发的那批解锁（签、灵纹、三件奇珍）。 */
export function veteranProfile() {
  const earned = unlocksThrough(1);
  const base = createProfile();
  return { ...base, totalRuns: 1, unlockedOmens: [...earned.lots], unlockedMods: [...earned.mods],
    unlockedRelics: [...earned.relics], unlockedArtifacts: [...new Set([...base.unlockedArtifacts, ...earned.arts])] };
}

export function summarize(states) {
  const count = states.length;
  const mean = read => states.reduce((sum, state) => sum + read(state), 0) / count;
  const reports = states.flatMap(state => state.battleReports.map(report =>
    ({ ...report, kind: state.actGraph.find(node => node.id === report.node).kind })));
  const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
  const seconds = kind => median(reports.filter(report => report.kind === kind).map(report => report.elapsedMs)) / 1000;
  const normal = reports.filter(report => report.kind === 'battle');
  return {
    wins: states.filter(state => state.settlement?.won).length, count,
    gateHp: mean(state => state.gateHp),
    wallLost: mean(state => state.battleReports.reduce((sum, battle) => sum + battle.wallLost, 0)),
    nodes: mean(state => state.visitedNodeIds.length),
    battleSeconds: mean(state => state.battleReports.reduce((sum, battle) => sum + battle.elapsedMs, 0)) / 1000,
    stones: mean(state => state.spiritStones),
    normalSeconds: seconds('battle'), bossSeconds: seconds('boss'),
    idle: normal.reduce((n, r) => n + r.idleMs, 0) / Math.max(1, normal.reduce((n, r) => n + r.elapsedMs, 0)),
    fallen: [1, 2, 3].map(act => states.filter(state => !state.settlement?.won && state.actIndex === act).length),
    peakAlive: Math.max(0, ...reports.map(report => report.peakAlive ?? 0)),
  };
}

// Run the same routes, event choices and reward priorities with each input policy.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const count = Number(process.argv[2] ?? 24);
  const line = (label, options) => {
    const states = Array.from({ length: count }, (_, i) => {
      const { run } = playFirstRun(i + 1, options);
      run.drainLedgers().forEach(assertLedger);
      return run.state;
    });
    const r = summarize(states);
    console.log(`${label.padEnd(22)} ${String(r.wins).padStart(2)}/${count} clears, end HP ${r.gateHp.toFixed(1).padStart(5)}, damage ${r.wallLost.toFixed(1).padStart(6)}, ` +
      `nodes ${r.nodes.toFixed(1).padStart(4)}, battle time ${r.battleSeconds.toFixed(0).padStart(3)}s, median fight ${r.normalSeconds.toFixed(1)}s / boss ${r.bossSeconds.toFixed(1)}s, ` +
      `stones ${r.stones.toFixed(0).padStart(4)}, defeats by act ${r.fallen.join('/')}, idle ${(100 * r.idle).toFixed(1)}%, peak alive ${r.peakAlive}`);
  };
  for (const [name, extra] of [['首局', {}], ['第二趟起', { profile: veteranProfile() }]]) {
    console.log(`== ${name} ==`);
    for (const style of ['idle', 'park', 'light', 'random', 'rotation']) line(style, { style, ...extra });
    line('rotation 不点名', { style: 'rotation', mark: false, ...extra });
    line('rotation 全跳过奖励', { style: 'rotation', offers: 'skip', ...extra });
    line('park 全跳过奖励', { style: 'park', offers: 'skip', ...extra });
    line('rotation 不逛坊市', { style: 'rotation', route: 'dodge', ...extra });
  }
  // 三种道体在同一套输入风格下的强度对比（第二趟起的难度档）。
  console.log('== 道体对比 ==');
  for (const body of ['sanxiu', 'yaotong', 'leigu']) {
    for (const style of ['park', 'light', 'rotation']) line(`${body} ${style}`, { style, body, diligent: false, profile: veteranProfile() });
    line(`${body} 勤拨`, { style: 'rotation', body, diligent: true, profile: veteranProfile() });
  }
}
