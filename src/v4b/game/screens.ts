import { Container } from 'pixi.js';
import { WHEEL_PHYSICS as PHYSICS } from '../core/slots.js';
import { LOT_GROUP } from '../core/content.js';
import { FACTION_IDS, type NodeId, type ChoiceId } from '../core/ids.js';
import { isFight, type NodeKind, type RunNode } from '../core/map.js';
import { PRICES } from '../core/offers.js';
import type { SlotIndex } from '../core/slots.js';
import { RUINS_STONES, SALVAGE_STONES, type Run, type RunCommand, type Echo } from '../core/run.js';
import { C, M } from '../ui/theme.js';
import { bambooCup, bambooSlip, ceramic, pop, image, label, PressFace, panel, rule, sealStamp, type Art, type Box, ink } from './components/index.js';
import { COPY, diagnosisLine, format, honeEffect, offerFace, slotEffect } from './copy.js';
import type { Stage } from './layout.js';

export type AddButton = (id: string, title: string, rect: Box, action: () => void, primary?: boolean) => void;
export type Stats = { kills: number; combo: number; casts: number; dantian: number };

export function screenBackdrop(root: Container, art: Art, s: Stage, id: string, shade = .45) {
  image(root, art, id, s.width / 2, s.height / 2, s.width, s.height, true);
  root.addChild(ink().rect(0, 0, s.width, s.height).fill({ color: '#165465', alpha: shade }));
}

/** Keep the cover subject clear of the safe-area controls, including short Safari viewports. */
export function titleScene(root: Container, atlas: Art, s: Stage) {
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  image(root, atlas, 'bg-cover', s.width / 2, s.height / 2, s.width, s.height, true);
  const wash = ink();
  for (let i = 0; i < 80; i++) {
    wash.rect(0, s.height - (i + 1) * 3, s.width, 3).fill({ color: '#051724', alpha: .37 * (1 - i / 80) ** 1.3 });
  }
  root.addChild(wash);
  const titleWidth = Math.min(w * .79, w - 136 + Math.max(0, h - 675) * .37);
  const title = image(root, atlas, 'title-ink', cx, y + h * .098, titleWidth, h * .12);
  const tagline = y + h * .181;
  ceramic(root, { x: cx - 93, y: tagline - 17, w: 186, h: 33 }, 'red');
  rule(root, cx, tagline, 64, 79);
  label(root, COPY.ui.subtitle.split('').join(' '), cx, tagline - 12, { size: 17, kai: true });
  const sparks = Array.from({ length: 21 }, (_, i) => {
    const dot = ink().regularPoly(0, 0, 1.2 + i % 3, 4).fill(i % 3 ? C.gold : '#ff7437');
    root.addChild(dot);
    return dot;
  });
  const scale = title.scale.x;
  return (t: number) => {
    title.scale.set(scale * (1 + .28 * Math.max(0, 1 - t / .32) ** 3));
    sparks.forEach((dot, i) => {
      const phase = (i * .618 + t * (.09 + i % 3 * .025)) % 1;
      dot.position.set(x + w * ((i * .381) % 1) + Math.sin(t + i) * 18, y + h * (.98 - phase * .68));
      dot.alpha = Math.sin(phase * Math.PI) * .82;
      dot.rotation = t * .7 + i;
    });
  };
}

export function hud(root: Container, s: Stage, run: Run, add: AddButton, pause: () => void) {
  const { x, y, w } = s.safe;
  const state = run.state;
  const current = run.battle;
  const numbers = current ? Math.ceil(current.gateHp) : Math.ceil(state.gateHp);
  const line = panel(root, { x, y, w, h: 50 });
  ceramic(root, { x: x + 6, y: y + 6, w: 60, h: 34 }, 'gilt');
  const realm = label(root, COPY.realms[state.realm], x + 36, y + 10, { size: 18, kai: true, color: C.gold, outline: 3 });
  const stats = label(root, '', x + 75, y + 14, { size: 14, kai: true, align: 'left', color: C.paperHi });
  add('pause', COPY.ui.pause, { x: x + w - 66, y: y + 2, w: 63, h: M.btnH }, pause, false);
  const update = () => {
    const battle = run.battle;
    const hp = Math.ceil(battle?.gateHp ?? state.gateHp ?? numbers);
    const stones = state.spiritStones + (battle?.stonesEarned ?? 0);
    stats.text = `${COPY.ui.hp} ${hp}/${state.gateMaxHp}   ${COPY.ui.stones} ${stones}   ${COPY.ui.unresolved} ${state.worldState.unfinishedAffairs.length}`;
    realm.text = COPY.realms[state.realm];
    stats.scale.set(1);
    if (stats.width > w - 149) stats.scale.set((w - 149) / stats.width);
    line.alpha = .98;
  };
  update();
  return update;
}

export function battleHud(root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, pause: () => void) {
  const { x, y, w } = s.safe;
  const battle = run.battle!;
  const title = battle.spec.title ?? (run.currentNode ? COPY.nodes[run.currentNode.id].title : '');
  const starts = [...new Set(battle.spec.groups.map(group => group.atMs))].sort((a, b) => a - b);
  const header = w - 73;
  ceramic(root, { x, y, w: header, h: 55 }, 'teal');
  ceramic(root, { x: x + 4, y: y + 3, w: 108, h: 26 }, 'red');
  image(root, atlas, 'ui-ingot', x + 11, y + 68, 23, 18);
  const gate = ink();
  root.addChild(gate);
  label(root, title, x + 124, y + 5, { size: 16, color: C.gold, kai: true, align: 'left' });
  const wave = label(root, '', x + 10, y + 6, { size: 15, align: 'left', kai: true, color: C.paperHi });
  const sign = { x: x + w - 68, y: y + 52, w: 68, h: 25 };
  ceramic(root, sign, 'gilt');
  label(root, COPY.realms[run.state.realm], sign.x + sign.w / 2, sign.y + 2, { size: 16, kai: true, color: C.gold });
  const life = label(root, '', x + 8, y + 33, { size: 12, align: 'left', outline: 3 });
  const stones = label(root, '', x + 25, y + 59, { size: 14, align: 'left', color: C.gold, outline: 3 });
  // 顶部说明栏：被动坐顶时显示阶数与距下一里程碑的差额，离顶预警时显示「将跌落」。
  const passiveLine = label(root, '', x + (w - 68) / 2 + 40, y + 60, { size: 12, kai: true, outline: 3 });
  const passiveRoom = w - 68 - 100;
  add('pause', COPY.ui.pause, { x: x + w - 64, y, w: 64, h: M.btnH }, pause, false);
  let trailing = battle.gateHp / run.state.gateMaxHp;
  let lastHp = trailing;
  let delay = 0;
  const update = (dt = 0) => {
    const current = Math.max(1, starts.filter(time => time <= battle.elapsedMs).length);
    wave.text = starts.length ? format(COPY.ui.wave, { current, total: starts.length }) : `${Math.floor(battle.elapsedMs / 1000)} s`;
    const hp = Math.max(0, Math.ceil(battle.gateHp));
    const limit = run.state.gateMaxHp;
    const ratio = Math.min(1, hp / limit);
    if (ratio < lastHp) delay = .18;
    delay = Math.max(0, delay - dt);
    trailing = delay ? Math.max(trailing, ratio) : Math.max(ratio, trailing - dt * .59);
    lastHp = ratio;
    const bw = header - 14, by = y + 30;
    gate.clear().roundRect(x + 5, by, header - 10, 20, 10).fill('#123d43')
      .stroke({ color: '#a5f5d5', alpha: .35, width: .8 });
    if (trailing > 0) gate.roundRect(x + 7, by + 2, bw * trailing, 16, 8).fill(C.paperHi);
    if (ratio > 0) {
      const width = bw * ratio;
      gate.roundRect(x + 7, by + 2, width, 16, 8).fill(ratio > .62 ? '#0aba79' : ratio > .29 ? '#efa139' : '#eb5734');
      if (width > 10) gate.roundRect(x + 8, by + 2, width - 2, 10, 5).fill({ color: '#cbffe9', alpha: .19 })
        .roundRect(x + 11, by + 2.5, width - 8, 2, 1).fill({ color: '#fff7df', alpha: .55 })
        .roundRect(x + 11, by + 14, width - 8, 3, 1.5).fill({ color: C.ink, alpha: .19 });
    }
    const wheel = battle.wheel;
    const warned = wheel.slots.find(slot => wheel.kindOf(slot.index) === 'passive' && wheel.passiveWarning(slot.index));
    const shown = wheel.kindOf(wheel.top) === 'passive' ? wheel.slots[wheel.top] : warned;
    passiveLine.visible = !!shown;
    if (shown) {
      const text = slotEffect(shown, shown === warned);
      if (passiveLine.text !== text) {
        passiveLine.text = text;
        passiveLine.scale.set(Math.min(1, passiveRoom / Math.max(1, passiveLine.width / passiveLine.scale.x)));
      }
      passiveLine.style.fill = shown === warned ? C.warn : C.paperHi;
    }
    life.text = `${COPY.ui.hp}  ${hp} / ${limit}`;
    stones.text = `${COPY.ui.stones}  ${run.state.spiritStones + battle.stonesEarned}`;
  };
  update();
  return update;
}

const seals: Record<NodeKind, [string, string]> = {
  battle: ['伏妖', 'ic-sword'], elite: ['镇妖', 'ic-greatsword'], market: ['坊市', 'ui-ingot'],
  forge: ['器炉', 'ic-censer'], dojo: ['悟道', 'rl-swordManual'], ruins: ['秘境', 'rl-prism'],
  spring: ['灵泉', 'ic-ladle'], boss: ['破境', 'ic-thunder'],
};
const attitudes = { neutral: '中立', ally: '交好', hostile: '敌对' };
const echoes: Record<Echo, string> = {
  paid: '灵债还清 · 坊市减价', defaulted: '失信商盟 · 墨云+1', collected: '催债 · 还剩一战',
  ambushed: '守墓伏兵已退', escorted: '护送功成 · 赏25石', gift: '山野还礼 · 赏35石', dispelled: '正道散劫 · 墨云−1',
};

function fit(text: ReturnType<typeof label>, width: number) {
  if (text.width > width) text.scale.set(width / text.width);
  return text;
}

function omen(node: RunNode, run: Run) {
  const world = run.state.worldState;
  if (node.id === 'n12_tribulation') return '雷×' + run.tribulationPressure;
  if (!isFight(node)) return ({ market: '云−1', ruins: '云+?', spring: '云−1',
    dojo: world.factions.righteous === 'ally' ? '云−1' : '客剑' } as Partial<Record<NodeKind, string>>)[node.kind];
}

export function routeMap(root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, onTune: () => void) {
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  const { visitedNodeIds: walk, visibleNodeIds: open, worldState: world } = run.state;
  const act = run.availableNodes[0].act;
  const graph = run.state.actGraph.filter(n => n.act === act);
  ceramic(root, { x, y: y + 54, w, h: 33 }, 'gilt');
  FACTION_IDS.forEach((id, i) => {
    const attitude = world.factions[id];
    label(root, COPY.factions[id].name + '·' + attitudes[attitude], x + 47 + i * 89, y + 61,
      { size: 13, kai: true, color: attitude === 'hostile' ? C.warn : attitude === 'ally' ? C.jadeShield : C.paperHi });
  });
  image(root, atlas, 'fx-cloud', x + w - 76, y + 70, 34, 24);
  label(root, '劫云 ' + world.tribulationClouds, x + w - 35, y + 60, { size: 14, color: C.gold, kai: true });

  const pending = world.unfinishedAffairs.map(a => a.kind === 'debt' ? '灵债' + a.amount + '石·余' + a.visitsRemaining + '战' :
    a.kind === 'escort_vow' ? '护送·客剑' : a.kind === 'ambush' ? '守墓伏兵' : '山野赏赐');
  const mark = pending.length === 1 ?
    ({ debt: '催债', escort_vow: '客剑', ambush: '伏兵', wild_gift: '赏赐' })[world.unfinishedAffairs[0].kind] :
    pending.length ? '因果' : '';
  fit(label(root, ['一', '二', '三'][act - 1] + '幕 · ' + COPY.ui.actNames[act - 1] +
    (pending.length ? '　' + pending.join(' / ') : ''), cx, y + 92,
    { size: 16, kai: true, color: C.gold, outline: true }), w - 6);
  const area = { x, y: y + 119, w, h: h - 235 };
  const rowH = area.h / 5;
  const radius = Math.min(27, (rowH - 22) / 2);
  const positions = new Map(graph.map(node => {
    const row = graph.filter(n => n.step === node.step);
    return [node.id, { x: x + w * (row.indexOf(node) + .5) / row.length,
      y: area.y + (4.5 - (node.step - 1) % 5) * rowH - 8 }];
  }));
  const reachable = new Set(open);
  const imminent = new Set(open);
  for (const node of graph) {
    if (reachable.has(node.id)) node.next.forEach(id => reachable.add(id));
    if (imminent.has(node.id) && !isFight(node)) node.next.forEach(id => imminent.add(id));
    for (const id of node.next) {
      const a = positions.get(node.id)!, b = positions.get(id);
      if (!b) continue;
      const walked = walk.includes(node.id) && walk.includes(id);
      const bright = walked || (node.id === run.state.currentNodeId && open.includes(id));
      const edge = root.addChild(ink());
      edge.alpha = bright || reachable.has(node.id) ? 1 : .23;
      edge.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: '#5f462e', width: bright ? 8 : 5, alpha: .8 })
        .moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: bright ? '#ffb538' : '#ebcd91', width: bright ? 5 : 2 });
      for (let i = 1; i < 9; i++) edge.circle(a.x + (b.x - a.x) * i / 9, a.y + (b.y - a.y) * i / 9, bright ? 2 : 1.6)
        .fill(C.paperHi);
    }
  }
  const nodes = graph.map(node => {
    const p = positions.get(node.id)!;
    const active = open.includes(node.id), walked = walk.includes(node.id);
    const face = new PressFace(root, { x: p.x - radius, y: p.y - radius, w: radius * 2, h: radius * 2 });
    if (!reachable.has(node.id) && !walked) face.alpha = .46;
    const [kind, icon] = seals[node.kind];
    if (active) face.addChild(ink().circle(p.x, p.y, radius + 3).fill(C.goldBtn)
      .circle(p.x, p.y, radius + 4).stroke({ color: C.paperHi, width: 2 }));
    image(face, atlas, active ? 'ui-active' : walked ? 'ui-center' : 'ui-socket', p.x, p.y, radius * 2, radius * 2);
    image(face, atlas, icon, p.x, p.y, radius * 1.45, radius * 1.45);
    const caption = node.kind === 'boss' ? COPY.nodes[node.id].title :
      node.kind === 'battle' || node.id === 'n10_heartDemon' ? kind + '·' + COPY.nodes[node.id].title : kind;
    ceramic(face, { x: p.x - 51, y: p.y + radius - 3, w: 102, h: 22 }, active ? 'red' : 'teal');
    fit(label(face, caption, p.x, p.y + radius - 2, { size: 13, kai: true, color: active ? C.gold : C.paperHi }), 96);
    const stamp = (dx: number, dy: number, text: string, material: 'seal' | 'gilt' | 'amethyst') => {
      ceramic(face, { x: p.x + dx - 17, y: p.y + dy - 9, w: 34, h: 18 }, material);
      label(face, text, p.x + dx, p.y + dy - 8, { size: 11, kai: true });
    };
    stamp(-36, -8, COPY.factions[node.faction].name, 'gilt');
    const forecast = omen(node, run);
    if (forecast) stamp(36, -8, forecast, 'amethyst');
    if (mark && imminent.has(node.id) && isFight(node)) stamp(36, 10, mark, 'seal');
    const selection = face.addChild(ink().roundRect(p.x - 52, p.y + radius - 4, 104, 24, 7)
      .stroke({ color: '#fff588', width: 3 }));
    selection.visible = false;
    return { id: node.id, ...p, face, selection, radius: Math.max(23, radius + 2), open: active, walked, visible: true };
  });
  add('tune', '调阵易位', { x, y: s.bottom - 47, w: 108, h: M.btnH }, onTune, false);
  return { nodes, area };
}

export function nodePanel(layer: Container, s: Stage, run: Run, selected: NodeId | null,
  add: (layer: Container, id: string, title: string, rect: Box, action: () => void) => void, onEnter: (id: NodeId) => void) {
  const { x, w } = s.safe;
  const world = run.state.worldState;
  const line = selected && COPY.nodes[selected];
  const available = selected && run.state.visibleNodeIds.includes(selected);
  panel(layer, { x, y: s.bottom - 110, w, h: 56 });
  const node = run.state.actGraph.find(n => n.id === selected);
  const bonus = node && isFight(node) && node.kind !== 'boss' && world.factions[node.faction] === 'ally' ? '友军赠一层护盾。' : '';
  const message = selected === 'n12_tribulation' ?
    `墨云${world.tribulationClouds}朵，未了灵债与伏兵添雷，共${run.tribulationPressure}道。锁定云结可提前破雷。` :
    line ? bonus + line.intro : world.echoes.map(id => echoes[id]).join('　') || COPY.ui.mapHint;
  const words = label(layer, message, x + w / 2, s.bottom - 83, { size: 14, wrap: w - 30 });
  words.anchor.y = .5;
  if (selected && line && available) {
    add(layer, 'enter', COPY.ui.enterNode + ' · ' + line.title, { x: x + 116, y: s.bottom - 47, w: w - 116, h: M.btnH }, () => onEnter(selected));
  } else {
    label(layer, line ? line.title + ' · 仅供预览' : '先选印信，再踏入此关', x + (w + 110) / 2, s.bottom - 37,
      { size: 15, kai: true, color: C.gold, outline: true });
  }
}

type Decision = Extract<RunCommand, { op: 'choose_event' | 'buy' }>;
export function eventScreen(root: Container, atlas: Art, s: Stage, run: Run, slotIdx: SlotIndex,
  add: AddButton, choose: (command: Decision) => void, notice: string | null) {
  const { x, y, w, h } = s.safe;
  const state = run.state, node = run.currentNode!, slot = state.slots[slotIdx];
  const cx = x + w / 2;
  const compact = h < 572;
  const body = y + (compact ? 91 : 117);
  const space = s.bottom - 258 - body;
  const name = COPY.nodes[node.id].title;
  ceramic(root, { x, y: y + 55, w, h: compact ? 30 : 56 }, 'teal');
  image(root, atlas, seals[node.kind][1], x + 31, compact ? y + 70 : y + 82, 47, compact ? 30 : 47);
  if (!compact) {
    label(root, name, x + 61, y + 57, { size: 19, color: C.gold, kai: true, align: 'left' });
    label(root, '墨云 ' + state.worldState.tribulationClouds, x + w - 50, y + 60, { size: 15, kai: true });
  }
  const ruins = state.ruins;
  const debt = state.worldState.unfinishedAffairs.find(a => a.kind === 'debt');
  const hints: Partial<Record<NodeKind, string>> = {
    market: debt?.kind === 'debt' ? '灵债契 · 两战内自动偿还 ' + debt.amount + ' 石' :
      state.worldState.factions.market === 'hostile' ? COPY.factions.market.feud : '可赊一宝，两战内还款，逾期结仇添云',
    forge: '点下方槽位选宝，炉火只够炼一次',
    dojo: '选一脉立护送誓，下战客剑相助，胜赏25石',
    spring: '一泉三用，只能择一',
    ruins: '第一层已得 ' + RUINS_STONES + ' 灵石和' + (ruins ? COPY.mods[ruins.mod].name : ''),
  };
  fit(label(root, notice || hints[node.kind] || '', x + 61, body - 32,
    { size: 13, align: 'left', color: notice ? C.warn : C.mistText }), w - 74);

  const row = (i: number, count: number, icon: string, title: string, sub: string, action: string,
    id: string, command: Decision, primary: boolean, reserved = 0) => {
    const gap = 5, step = Math.min(94, (space - reserved + gap) / count);
    const top = body + i * step + Math.max(0, (space - reserved - count * step) / 2);
    const height = step - gap, center = top + height / 2;
    ceramic(root, { x, y: top, w, h: height }, 'ivory');
    image(root, atlas, icon, x + 28, center, 39, Math.min(47, height - 4));
    const width = w - 182;
    const small = height < 54;
    const heading = fit(label(root, title, x + 52, center,
      { size: small ? 14 : 16, kai: true, color: C.ink, align: 'left' }), width);
    const detail = label(root, sub, x + 52, center,
      { size: small ? 11 : 12, color: C.night, align: 'left', wrap: width });
    detail.style.lineHeight = small ? 12 : 14;
    const available = height - heading.height;
    if (detail.height > available) detail.scale.set(available / detail.height);
    heading.y = center - (heading.height + detail.height) / 2;
    detail.y = heading.y + heading.height;
    add(id, action, { x: x + w - 120, y: center - 22, w: 114, h: 44 }, () => choose(command), primary);
  };
  const act = (optionId: ChoiceId): Decision => ({ op: 'choose_event', optionId, slotIdx });
  if (node.kind === 'market') {
    state.offers.forEach((offer, i) => {
      const face = offerFace(offer), credit = run.canBorrow(offer), price = run.price(offer);
      const caption = credit ? '签灵债契\n还' + (price + PRICES.creditFee) + '石' : '购入 ' + price + '石';
      row(i, 3, face.icon ?? 'ui-tier', face.copy.name, face.copy.desc, caption,
        'buy-' + i, { op: 'buy', index: i, credit, slotIdx }, !credit && state.spiritStones >= price, 51);
    });
    if (!state.offers.length) label(root, '货架已空，可换一架', cx, body + space / 3, { size: 17, outline: true });
    const width = (w - 12) / 3;
    run.eventChoices.forEach((id, i) => {
      const price = id === 'refresh' ? PRICES.refresh : id === 'dispel' ? PRICES.dispel : 0;
      add(id, COPY.choices[id].name + (price ? ' ' + price + '石' : ''),
        { x: x + (width + 6) * i, y: body + space - 45, w: width, h: 44 }, () => choose(act(id)), id === 'leave');
    });
  } else if (ruins) {
    const deeper = ruins.depth < 3;
    const pact = run.eventChoices.includes('pact');
    const risks = { safe: '安然无恙', cloud: '天劫墨云 +1', wound: '山门受损', ambush: '守墓伏兵将在下战出现' };
    ceramic(root, { x, y: body, w, h: space - 58 }, 'ivory');
    const center = body + (space - 58) / 2;
    label(root, '秘境 · 第' + ruins.depth + '层', cx, center - 61, { size: 20, color: C.ink, kai: true });
    const treasure = ruins.honed ? COPY.arts[ruins.honed].name + '已开锋' : ruins.relic ?
      '获得' + COPY.relics[ruins.relic].name : '此刻撤离，下战再得山野赏赐';
    label(root, treasure, cx, center - 30, { size: 16, kai: true, color: C.cinnabarDeep });
    label(root, risks[ruins.risk], cx, center - 5, { size: 14, color: C.ink });
    label(root, deeper ? '下层' + (ruins.depth === 1 ? '得上品奇珍' : '开锋所选宝或得上品') +
      ' · ' + run.riskPercent + '%遇险' : '已至墓底，携宝返程', cx, center + 17, { size: 14, color: C.ink });
    if (deeper || pact) label(root, pact ? COPY.choices.pact.desc : COPY.choices.explore.desc, cx, center + 39, { size: 13, color: C.night });
    const width = (w - 10) / 2;
    run.eventChoices.forEach((id, i) => add(id, COPY.choices[id].name,
      { x: deeper || pact ? x + i * (width + 10) : cx - width / 2, y: body + space - 47, w: width, h: 46 },
      () => choose(act(id)), id === 'withdraw'));
  } else {
    const icons: Partial<Record<ChoiceId, string>> = {
      hone: 'ic-sword', reforge: 'ui-tier', salvage: 'ui-ingot', heal: 'ic-ladle', restFill: 'ic-dantian', restTune: 'fx-cloud',
    };
    run.eventChoices.forEach((id, i) => {
      const option = COPY.choices[id];
      const item = node.kind === 'dojo' ? offerFace(state.offers[i]) : undefined;
      const title = item?.copy.name ?? (id === 'reforge' ? offerFace(state.offers[0]).copy.name :
        id === 'salvage' ? '得' + SALVAGE_STONES + '灵石' : option.name);
      row(i, run.eventChoices.length, item?.icon ?? icons[id] ?? 'ui-tier', title,
        id === 'hone' ? honeEffect(slot.art) : item?.copy.desc ?? option.desc, option.name, id, act(id), i === 0);
    });
  }
  ceramic(root, { x: x + 7, y: s.bottom - 252, w: w - 14, h: 25 }, 'gilt');
  const equipped = slot.art ? COPY.arts[slot.art].name + (slot.honed ? '·锋' : '') : '空槽';
  label(root, '点轮选槽 · ' + (slotIdx + 1) + '　' + equipped + ' / ' + (slot.mod ? COPY.mods[slot.mod].name : COPY.ui.noMod),
    cx, s.bottom - 249, { size: 13, kai: true, color: C.gold });
}

/** The same gold rays and stars tie the draw and realm celebrations together. */
function radiance(root: Container, cx: number, cy: number) {
  const sun = root.addChild(ink());
  const stars = root.addChild(new Container());
  sun.position.set(cx, cy);
  stars.position.set(cx, cy);
  sun.blendMode = 'add';
  for (let i = 1; i < 11; i++) sun.circle(0, 0, i * 24).fill({ color: '#ffbe49', alpha: .068 - i * .0056 });
  for (let i = 0; i < 18; i++) {
    const a = Math.PI * i / 9;
    const radius = i % 2 ? 246 : 300;
    sun.poly([0, 0, radius * Math.cos(a), radius * Math.sin(a),
      radius * Math.cos(a + .14), radius * Math.sin(a + .14)], true).fill({ color: '#fff084', alpha: .12 });
  }
  for (let i = 0; i < 23; i++) {
    stars.addChild(ink().star(0, 0, 4, 5 + i % 7, 2.6).fill('#fff9ac').stroke({ color: '#ffac23', width: 1.5 }));
  }
  return (time: number, burst = 0) => {
    sun.rotation = time * .21;
    sun.alpha = .65 + .35 * burst;
    stars.children.forEach((star, i) => {
      const a = i * 2.4 - time * .12;
      const r = 122 + i % 6 * 16 + 29 * burst;
      star.position.set(Math.cos(a) * r, Math.sin(a) * r);
      star.scale.set(.8 + .4 * Math.sin(i + time * 5) + burst);
    });
  };
}

export function lotScreen(
  root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, draw: () => void, carry: () => void, revealed: boolean, revealedAt: number,
) {
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  screenBackdrop(root, atlas, s, 'bg-map', .44);
  const base = y + h * .415;
  const rays = radiance(root, cx, base);
  label(root, COPY.ui.lotTitle, cx, y + h * .072, { size: 40, kai: true, color: C.gold, outline: 7 });
  const id = revealed ? run.state.omenId : null;
  const lot = id ? COPY.lots[id] : undefined;
  const slips = root.addChild(new Container());
  const info = y + h * .63;
  if (lot) {
    bambooSlip(slips, 0, -113, 80, 226, lot.name, !!id && LOT_GROUP[id] === 'double');
    const grade = sealStamp(lot.grade.split('·')[0] ?? lot.grade, 41);
    grade.position.set(54, -70);
    grade.rotation = .13;
    slips.addChild(grade);
    panel(root, { x: x + 8, y: info, w: w - 16, h: 114 }, C.paper);
    label(root, lot.grade, cx, info + 10, { size: 21, color: C.cinnabarDeep, kai: true });
    label(root, lot.desc, cx, info + 44, { size: 16, color: C.ink, wrap: w - 53 });
  } else {

    bambooCup(slips);
    label(root, COPY.ui.lotHint, cx, info + 17, { size: 17, kai: true, outline: 5 });
  }
  add(revealed ? 'carry' : 'draw', revealed ? COPY.ui.carryOn : COPY.ui.drawLot,
    { x: cx - 127, y: s.bottom - 78, w: 254, h: 56 }, revealed ? carry : draw);
  return (t: number) => {
    const elapsed = Math.max(0, t - revealedAt);
    const rise = lot ? pop(elapsed / .24) : 1;
    rays(t, lot ? Math.max(0, 1 - elapsed / .38) : 0);
    slips.position.set(cx, base + (lot ? 92 * (1 - rise) : 16 + 5 * Math.sin(t * 5)));
    slips.scale.set(Math.min(1.27, h / 637) * (.42 + .58 * rise));
    slips.rotation = lot ? (rise - 1) * .4 : .14 * Math.sin(t * 9) * (.55 + .45 * Math.cos(t * 3));
  };
}

export function realmScreen(root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, confirm: () => void) {
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2, gold = run.state.realm === 'jindan';
  screenBackdrop(root, atlas, s, gold ? 'bg-peak' : 'bg-dusk', .32);
  const artY = y + h * .365;
  const artH = Math.min(w * .655, h * .39);
  panel(root, { x, y: artY - artH / 2 - 4, w, h: artH + 9 }, C.paper);
  const picture = image(root, atlas, gold ? 'realm-gold' : 'realm-jade', cx, artY, w - 6, artH, true);
  picture.mask = root.addChild(ink().roundRect(x + 3, artY - artH / 2, w - 6, artH, 16).fill(C.paper));
  const rays = radiance(root, cx, artY);
  label(root, COPY.stamps.realmUp, cx, y + h * .038, { size: 42, kai: true, color: C.gold, outline: 8 });
  const plaque = root.addChild(new Container());
  plaque.position.set(cx, artY + artH / 2 + 14);
  ceramic(plaque, { x: -116, y: -34, w: 232, h: 66 }, gold ? 'seal' : 'gilt');
  for (const side of [-1, 1]) plaque.addChild(ink().star(side * 75, -2, 4, 13, 5).fill(C.gold));
  label(plaque, COPY.realms[run.state.realm], 0, -3, { size: 40, kai: true, outline: 6 }).anchor.y = .5;
  const by = y + h * .676;
  const rate = (id: keyof typeof PHYSICS.BASE_INFLOW_PER_PULSE) => PHYSICS.BASE_INFLOW_PER_PULSE[id] / PHYSICS.MILLI_PER_POINT;
  panel(root, { x: x + 15, y: by, w: w - 30, h: h * .161 }, C.paper);
  label(root, '每拍基础灵气', cx, by + h * .014, { size: 17, kai: true, color: C.night });
  label(root, rate(gold ? 'zhuji' : 'lianqi') + '   ➜   ' + rate(run.state.realm), cx, by + h * .056,
    { size: 32, kai: true, color: C.cinnabarDeep });
  add('realm-continue', COPY.ui.confirm, { x: cx - 125, y: s.bottom - h * .122, w: 250, h: 55 }, confirm);
  return (t: number) => {
    rays(t, Math.max(0, 1 - t / .42));
    plaque.scale.set(.68 + .32 * pop(t / .23));
  };
}

export function settlementScreen(
  root: Container, atlas: Art, s: Stage, run: Run, stats: Stats, add: AddButton, again: () => void, title: () => void,
) {
  const result = run.state.settlement!;
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  const font = h < 650 ? 12 : 13;
  const place = (ratio: number) => y + h * ratio;
  screenBackdrop(root, atlas, s, 'bg-peak', .39);
  const artHeight = h * .144;
  const banner = image(root, atlas, result.won ? 'end-victory' : 'end-defeat', cx, y + artHeight / 2, w, artHeight, true);
  const crop = ink().roundRect(x, y, w, artHeight, 8).fill(C.ink);
  root.addChild(crop);
  banner.mask = crop;
  label(root, result.won ? COPY.ui.settlementWin : COPY.ui.settlementLose, x + 6, place(.148),
    { size: 26, kai: true, color: C.gold, outline: true, align: 'left' });
  const count = label(root, format(COPY.ui.runNo, { n: run.profile.totalRuns }), x + w - 6, place(.163),
    { size: 14, outline: true });
  count.anchor.x = 1;
  const report = run.state.battleReports;
  const sum = (key: 'elapsedMs' | 'voidedMilli') => report.reduce((total, entry) => total + entry[key], 0);
  panel(root, { x, y: place(.213), w, h: h * .142 });
  rule(root, cx, place(.225) + 10, 49, 118);
  label(root, COPY.ui.statsTitle, cx, place(.225), { kai: true, size: 16, color: C.gold });
  const values = [stats.kills, stats.combo, stats.casts, stats.dantian, Math.round(sum('voidedMilli') / 1000),
    `${Math.round(sum('elapsedMs') / 1000)} s`];
  Object.values(COPY.ui.stats).forEach((line, index) => {
    const left = x + 12 + (index % 3) * (w - 12) / 3;
    const top = place(.265 + Math.floor(index / 3) * .04);
    label(root, line, left, top, { size: font, align: 'left', color: C.mistText });
    const value = label(root, String(values[index]), left + w / 3 - 20, top - 2, { size: font + 2, kai: true, color: C.gold });
    value.anchor.x = 1;
    if (value.width > 46) value.scale.set(46 / value.width);
  });
  const hasUnlocks = Object.values(result.unlocks).some(ids => ids.length);
  const reviewTop = hasUnlocks ? .373 : .414;
  panel(root, { x, y: place(reviewTop), w, h: h * (hasUnlocks ? .217 : .36) }, C.paper);
  label(root, COPY.ui.diagnosisTitle, x + 13, place(reviewTop + .012), { kai: true, size: 17, color: C.cinnabarDeep, align: 'left' });
  const diagnoses = result.diagnoses.map(d => diagnosisLine(d, run));
  diagnoses.forEach((line, index) => label(root, line, x + 13, place(reviewTop + .055 + index * (hasUnlocks ? .051 : .07)),
    { align: 'left', size: font, wrap: w - 26, color: C.ink }));
  const unlocks = result.unlocks;
  const items = [
    ...unlocks.lots.map(id => ({ name: COPY.lots[id].name, shape: 'bamboo' as const, icon: '' })),
    ...unlocks.mods.map(id => ({ name: COPY.mods[id].name, shape: 'engraved' as const, icon: '' })),
    ...unlocks.relics.map(id => ({ name: COPY.relics[id].name, shape: 'octagon' as const, icon: `rl-${id}` })),
    ...(unlocks.arts ?? []).map(id => ({ name: COPY.arts[id].short, shape: 'plain' as const, icon: `ic-${id}` })),
  ];
  if (items.length) {
    const row = h * .075;
    panel(root, { x, y: place(.61), w, h: h * .271 });
    label(root, COPY.ui.unlockTitle, cx, place(.617), { kai: true, size: 17, color: C.gold });
    items.forEach(({ name, shape, icon }, i) => {
      const px = x + (i % 6 + .5) * w / 6;
      const py = place(.668) + Math.floor(i / 6) * row;
      ceramic(root, { x: px - 15, y: py - 15, w: 30, h: 30 }, shape === 'bamboo' ? 'honey' : 'ivory');
      if (icon) image(root, atlas, icon, px, py, 29, 29);
      else { const t = label(root, name[0], px, py, { kai: true, size: 14, color: C.ink }); t.anchor.y = .5; }
      label(root, name.length > 4 ? name.slice(0, 4) : name, px, py + 15, { kai: true, size: 11 });
    });
  }
  add('title', COPY.ui.toTitle, { x, y: s.bottom - 47, w: (w - 11) / 2, h: M.btnH }, title, false);
  add('again', COPY.ui.again, { x: x + (w + 11) / 2, y: s.bottom - 47, w: (w - 11) / 2, h: M.btnH }, again);
  return { diagnoses, unlocks: items.map(item => item.name) };
}
