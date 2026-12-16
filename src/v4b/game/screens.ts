import { Container } from 'pixi.js';
import { WHEEL_PHYSICS as PHYSICS } from '../core/slots.js';
import { isPassiveArt, LOT_GROUP } from '../core/content.js';
import { BODY_IDS, type BodyId, type ChoiceId, type LotId, type StarterArtId } from '../core/ids.js';
import { STEPS_PER_ACT, type NodeKind, type RunNode } from '../core/map.js';
import { PRICES } from '../core/offers.js';
import { nextUnlocks } from '../core/profile.js';
import type { SlotIndex } from '../core/slots.js';
import { RUINS_STONES, SALVAGE_STONES, type Run, type RunCommand } from '../core/run.js';
import { C, M } from '../ui/theme.js';
import {
  bambooCup, bambooSlip, card, cardDetailRect, ceramic, detailButton, keyword, runeIcon, pop, image, label, PressFace, panel, rule,
  sealStamp, type Art, type Box, ink,
} from './components/index.js';
import { buildTitle, COPY, diagnosisLine, format, honeEffect, offerFace, shareRows, slotEffect, starterFace, type ShareRow } from './copy.js';
import { offerEntry, ultEntry, type Entry } from './loadout.js';
import type { Stage } from './layout.js';
import { DAO_MS, daoRank, type DaoEntry } from '../core/dao.js';
import { clayBaseFrame } from './clay-motion.js';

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
    stats.text = `${COPY.ui.hp} ${hp}/${state.gateMaxHp}   ${COPY.ui.stones} ${stones}`;
    realm.text = COPY.realms[state.realm];
    stats.scale.set(1);
    if (stats.width > w - 149) stats.scale.set((w - 149) / stats.width);
    line.alpha = .98;
  };
  update();
  return update;
}

export function battleHud(root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, pause: () => void, speed?: SpeedToggle) {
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
  if (speed) speedButton(s, add, speed);
  let trailing = battle.gateHp / run.state.gateMaxHp;
  let lastHp = trailing;
  let delay = 0;
  const update = (dt = 0) => {
    // 战术波次（动态清波会提前拉下波，按已刷出的波次计）；未分波的场次回落到出怪时刻。
    const tagged = battle.spec.groups.some(group => group.wave);
    const current = tagged ? battle.waveCurrent : Math.max(1, starts.filter(time => time <= battle.elapsedMs).length);
    const total = tagged ? battle.waveTotal : starts.length;
    wave.text = total ? format(COPY.ui.wave, { current, total }) : `${Math.floor(battle.elapsedMs / 1000)} s`;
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
  battle: ['战斗', 'ic-sword'], elite: ['精英', 'ic-greatsword'], market: ['坊市', 'ui-ingot'],
  forge: ['器炉', 'ic-censer'], ruins: ['秘境', 'rl-prism'],
  spring: ['灵泉', 'ic-ladle'], boss: ['首领', 'ic-thunder'],
};

function fit(text: ReturnType<typeof label>, width: number) {
  if (text.width > width) text.scale.set(width / text.width);
  return text;
}

function signIcon(node: RunNode) {
  if (node.id === 'n4_mountainLord') return clayBaseFrame('boss');
  if (node.id === 'n8_caveKing') return clayBaseFrame('caveKing');
  if (!node.trait) return seals[node.kind][1];
  return ({
    重甲压阵: clayBaseFrame('golem'), 疾影突进: clayBaseFrame('bat'), 后排施法: clayBaseFrame('banner'),
    妖潮群聚: clayBaseFrame('crow'), 心魔封印: clayBaseFrame('heartDemon'), 首领渡劫: 'ic-thunder',
  })[node.trait];
}

/**
 * 劫云到第三幕渡劫才生效：首局前两幕不显示计数，除非秘境取宝已经加过劫云。
 * 第二趟起玩家已知其意，全程显示。
 */
export function cloudsMatter(run: Run) {
  return !run.state.isFirstRunCurated || run.state.actIndex >= 3 || run.tribulationPressure !== PHYSICS.CLOUDS_BASE;
}

// Keep the route cards and venue buttons readable even below the WeChat capsule.
// Fit the 112 px lower half and the raised top slot into the remaining height.
export function routeWheel(s: Stage, map: boolean) {
  const scale = Math.min(1, Math.max(.5, (s.safe.h - (map ? 354 : 330)) / 239));
  const center = s.bottom - (map ? 55 : 0) - 112 * scale;
  return { scale, center, top: center - 127 * scale };
}

export function routeMap(root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, onTune: () => void) {
  const { x, y, w } = s.safe;
  const cx = x + w / 2;
  const hand = run.availableNodes;
  const { act, step } = hand[0];
  const current = (step - 1) % STEPS_PER_ACT + 1;
  const progress = `第${['一', '二', '三'][act - 1]}幕 · ${current}/${STEPS_PER_ACT} 步`;
  const line = y + 73;
  ceramic(root, { x, y: line - 18, w, h: 36 }, 'teal');
  fit(label(root, progress, x + 14, line - 1, { size: 16, kai: true, align: 'left' }), 128).anchor.y = .5;
  const bar = root.addChild(ink());
  const unit = (w - (cloudsMatter(run) ? 247 : 161)) / STEPS_PER_ACT;
  for (let i = 0; i < STEPS_PER_ACT; i++) {
    bar.roundRect(x + 147 + i * unit, line - 5, unit - 4, 8, 4)
      .fill(i < current ? i === current - 1 ? C.gold : C.jadeShield : C.ink);
  }
  const clouds = cloudsMatter(run);
  if (clouds) {
    image(root, atlas, 'fx-cloud', x + w - 79, line - 1, 31, 24);
    label(root, COPY.ui.clouds + ' ' + run.tribulationPressure, x + w - 40, line - 1,
      { size: 15, kai: true, color: C.gold }).anchor.y = .5;
  }

  const top = y + 101;
  const room = routeWheel(s, true).top - top;
  const lot = step === 1 && run.state.omenId ? COPY.lots[run.state.omenId] : null;
  const hint = run.saveDetached ? COPY.ui.saveDetached : lot ? lot.name + ' · ' + lot.desc : hand[0].id === 'n12_tribulation' ?
    `本战落雷 ${run.tribulationPressure} 次，落雷前自动集火劫云` :
    hand.length === 1 ? '点击首领，迎战破境' : COPY.ui.mapHint;
  const height = Math.min(286, room - 32);
  const area = { x, y: top + (room - height - 32) / 2, w, h: height };
  const gap = 9;
  const width = Math.min(252, (w - (hand.length - 1) * gap) / hand.length);
  const tags: Partial<Record<NodeKind, string>> = {
    market: PRICES.mod + '石起', forge: '可熔铸', ruins: '深入有险', spring: clouds ? '可消劫云' : '可回气血',
  };
  const nodes = hand.map((node, i) => {
    const mid = cx + (i - (hand.length - 1) / 2) * (width + gap);
    const rect = { x: mid - width / 2, y: area.y, w: width, h: height };
    const face = new PressFace(root, rect);
    const [type] = seals[node.kind];
    const boss = node.kind === 'boss';
    const color = boss || node.kind === 'elite' ? 'red' : node.kind === 'ruins' ? 'amethyst' : 'teal';
    const { title, intro } = COPY.nodes[node.id];
    const text = (str: string, cy: number, size: number, fill: string, bold = true) =>
      fit(label(face, str, mid, cy, { size, kai: bold, color: fill }), width - 14).anchor.y = .5;
    const badgeH = Math.min(34, height * .16);
    const base = area.y + height;
    const badgeY = area.y + 7;
    const footY = base - badgeH - 9;
    const titleY = footY - Math.min(50, height * .24);
    const iconTop = badgeY + badgeH + 2;
    const iconSize = Math.min(width * .78, titleY - 14 - iconTop);
    ceramic(face, rect, boss ? 'honey' : 'ivory');
    ceramic(face, { x: mid - 34, y: badgeY, w: 68, h: badgeH }, color);
    text(type, badgeY + badgeH / 2 - 1, 15, C.paperHi);
    image(face, atlas, signIcon(node), mid, (iconTop + titleY - 14) / 2, iconSize, iconSize);
    text(title, titleY, boss ? 22 : 18, C.ink);
    const benefit = node.step === 1 && !run.state.isFirstRunCurated ?
      run.profile.unlockedArtifacts.some(isPassiveArt) ? '可选蓄势法宝' : '可选新法宝' : intro;
    text(benefit, (titleY + footY) / 2 + 2, boss ? 16 : 14, C.cinnabarDeep, false);
    const tag = node.trait ?? tags[node.kind]!;
    const tagW = Math.min(104, width - 18);
    ceramic(face, { x: mid - tagW / 2, y: footY, w: tagW, h: badgeH }, node.trait ? 'gilt' : 'teal');
    text(tag, footY + badgeH / 2 - 1, 14, node.trait ? C.gold : C.paperHi);
    return { id: node.id, kind: node.kind, trait: node.trait, face, rect };
  });
  fit(label(root, hint, cx, area.y + height + 6,
    { size: 15, kai: true, outline: 4, color: run.saveDetached ? C.warn : C.paperHi }), w - 10);
  add('tune', COPY.ui.equipTitle, { x: cx - 91, y: s.bottom - M.btnH, w: 182, h: M.btnH }, onTune, false);
  return { nodes, area };
}

type Decision = Extract<RunCommand, { op: 'choose_event' | 'buy' }>;
export function eventScreen(root: Container, atlas: Art, s: Stage, run: Run, slotIdx: SlotIndex,
  add: AddButton, choose: (command: Decision) => void, notice: string | null, onDetail?: (entry: Entry) => void,
  marketPinned = false) {
  const { x, y, w, h } = s.safe;
  const state = run.state, node = run.currentNode!, slot = state.slots[slotIdx];
  const cx = x + w / 2;
  const compact = h < 572;
  const body = y + (compact ? 91 : 117);
  const wheelTop = routeWheel(s, false).top;
  const space = wheelTop - 32 - body;
  const name = COPY.nodes[node.id].title;
  ceramic(root, { x, y: y + 55, w, h: compact ? 30 : 56 }, 'teal');
  image(root, atlas, seals[node.kind][1], x + 31, compact ? y + 70 : y + 82, 47, compact ? 30 : 47);
  if (!compact) {
    label(root, name, x + 61, y + 57, { size: 19, color: C.gold, kai: true, align: 'left' });
    if (cloudsMatter(run)) label(root, '劫云 ' + run.tribulationPressure, x + w - 50, y + 60, { size: 15, kai: true });
  }
  const ruins = state.ruins;
  const hints: Partial<Record<NodeKind, string>> = {
    market: '购宝自动装入空槽，满槽自动收入行囊',
    forge: '点下方槽位选宝，未满3阶先升阶',
    spring: '选一项机缘，立即生效',
    ruins: '已得 ' + RUINS_STONES + ' 灵石和' + (ruins ? COPY.mods[ruins.mod].name : ''),
  };
  fit(label(root, notice || hints[node.kind] || '', x + 61, body - 32,
    { size: 13, align: 'left', color: notice ? C.warn : C.mistText }), w - 74);

  const row = (i: number, count: number, icon: string, title: string, sub: string, action: string,
    id: string, command: Decision, primary: boolean, reserved = 0, detailEntry?: Entry) => {
    const gap = 5, step = Math.min(94, (space - reserved + gap) / count);
    const top = body + i * step + Math.max(0, (space - reserved - count * step) / 2);
    const height = step - gap, center = top + height / 2;
    ceramic(root, { x, y: top, w, h: height }, 'ivory');
    const badge = detailEntry?.badge ?? (id === 'hone' && slot.art ? COPY.arts[slot.art] : undefined);
    if (badge?.tag === COPY.ui.runeLabel) runeIcon(root, x + 28, center, Math.min(39, height - 4), title);
    else image(root, atlas, icon, x + 28, center, 39, Math.min(47, height - 4));
    const hasDetail = !!detailEntry && !!onDetail;
    const width = w - (hasDetail ? 216 : 182);
    const small = height < 54;
    const heading = fit(label(root, title, x + 52, center,
      { size: small ? 14 : 16, kai: true, color: C.ink, align: 'left' }), width - (badge ? 39 : 0));
    const detail = label(root, sub, x + 52, center,
      { size: small ? 11 : 12, color: C.night, align: 'left', wrap: width });
    detail.style.lineHeight = small ? 12 : 14;
    const available = height - heading.height;
    if (detail.height > available) detail.scale.set(available / detail.height);
    heading.y = center - (heading.height + detail.height) / 2;
    detail.y = heading.y + heading.height;
    if (badge) keyword(root, heading.x + heading.width + 21, heading.y + heading.height / 2, badge);
    if (hasDetail) {
      const hit = { x: x + w - 156, y: center - 16, w: 32, h: 32 };
      detailButton(root, hit);
      add(id + '-detail', '', hit, () => onDetail!(detailEntry!), false);
    }
    add(id, action, { x: x + w - 120, y: center - 22, w: 114, h: 44 }, () => choose(command), primary);
  };
  const act = (optionId: ChoiceId): Decision => ({ op: 'choose_event', optionId, slotIdx });
  if (node.kind === 'market') {
    state.offers.forEach((offer, i) => {
      const face = offerFace(offer), price = run.price(offer);
      const buyCmd: Decision = marketPinned ? { op: 'buy', index: i, slotIdx } : { op: 'buy', index: i };
      row(i, 3, face.icon ?? 'ui-tier', face.copy.name, face.copy.desc, '购入 ' + price + '石',
        'buy-' + i, buyCmd, state.spiritStones >= price, 51, offerEntry(offer, run));
    });
    if (!state.offers.length) label(root, '货架已空，可换一架', cx, body + space / 3, { size: 17, outline: true });
    const width = (w - 6) / 2;
    run.eventChoices.forEach((id, i) => {
      const price = id === 'refresh' ? PRICES.refresh : 0;
      add(id, COPY.choices[id].name + (price ? ' ' + price + '石' : ''),
        { x: x + (width + 6) * i, y: body + space - 45, w: width, h: 44 }, () => choose(act(id)), id === 'leave');
    });
  } else if (ruins) {
    const deeper = ruins.depth < 3;
    const cardH = space - 58;
    ceramic(root, { x, y: body, w, h: cardH }, 'ivory');
    const spacing = Math.min(34, (cardH - 10) / 5);
    const center = body + cardH / 2;
    const treasure = ruins.honed ? COPY.arts[ruins.honed].name + '已开锋' : ruins.relic ?
      '获得' + COPY.relics[ruins.relic].name : '已拿到首层宝物';
    const next = ruins.depth === 2 && slot.art && !slot.honed ? '开锋' + COPY.arts[slot.art].name : '得上品奇珍';
    const lines = [
      '古修秘境 · 第' + ruins.depth + '层',
      treasure,
      ruins.risk === 'wound' ? '山门受损' : '山门无损',
      deeper ? '下一层 · ' + next : '额外奇珍 · ' + COPY.relics[ruins.bonus!].name,
      deeper ? `${run.riskPercent}% 概率损失 ${Math.ceil(run.riskDamage)} 点山门气血` : '取宝会增加一朵劫云，渡劫多一道雷',
    ];
    lines.forEach((line, i) => {
      const size = Math.min(spacing * .73, i === 0 ? 20 : i === 1 ? 17 : 14);
      fit(label(root, line, cx, center + (i - 2) * spacing,
        { size, color: i === 1 || i === 4 ? C.cinnabarDeep : C.ink, kai: i < 2 }), w - 30).anchor.y = .5;
    });
    const width = (w - 10) / 2;
    run.eventChoices.forEach((id, i) => add(id, COPY.choices[id].name,
      { x: x + i * (width + 10), y: body + space - 47, w: width, h: 46 },
      () => choose(act(id)), id === 'withdraw'));
  } else {
    const full = state.gateHp >= state.gateMaxHp;
    const primary = node.kind === 'forge' ? 'hone' : full ? 'restFill' : 'heal';
    const socket = node.kind === 'forge' ? offerFace(state.offers[0]).copy : null;
    const springUlt = state.springUlt;
    const choices: Partial<Record<ChoiceId, [string, string, string?, Entry?]>> = {
      hone: [slot.art ? 'ic-' + slot.art : 'ic-sword', slot.art ? COPY.arts[slot.art].name : '选择法宝', honeEffect(slot.art, slot.maxTier)],
      reforge: ['ui-tier', socket?.name ?? '', socket?.desc, state.offers[0] ? offerEntry(state.offers[0], run) : undefined],
      salvage: ['ui-ingot', '得' + SALVAGE_STONES + '灵石'],
      heal: ['ic-ladle', full ? '山门气血已满' : '山门回血 35%'],
      restFill: ['ic-dantian', '丹田与红封'],
      swapUlt: ['ic-dantian', springUlt ? COPY.ults[springUlt].name : COPY.ults[state.ultId].name,
        springUlt ? `${COPY.ults[springUlt].role} · ${COPY.ults[springUlt].desc}` : undefined,
        springUlt ? ultEntry(springUlt) : undefined],
      restTune: ['fx-cloud', '劫云 −1'],
    };
    run.eventChoices.forEach((id, i) => {
      const option = COPY.choices[id];
      const [icon, title, detail, entry] = choices[id]!;
      const actionLabel = id === 'hone' && slot.art && !isPassiveArt(slot.art) && slot.maxTier < 3 ? `升至${slot.maxTier + 1}阶` : option.name;
      row(i, run.eventChoices.length, icon, title, detail ?? option.desc, actionLabel, id, act(id), id === primary, 0, entry);
    });
  }
  // 选槽条只在所选槽位会改变结果时出现：器炉、坊市，以及秘境第二层（下一层给所选法宝开锋）。
  if (node.kind === 'forge' || node.kind === 'market' || ruins?.depth === 2) {
    ceramic(root, { x: x + 7, y: wheelTop - 26, w: w - 14, h: 25 }, 'gilt');
    const tierTag = slot.art && !isPassiveArt(slot.art) ? `·${slot.maxTier}阶` : '';
    const equipped = slot.art ? COPY.arts[slot.art].name + tierTag + (slot.honed ? '·锋' : '') : '空槽';
    const slotBar = node.kind === 'market' && !marketPinned
      ? '自动入空槽（满则入行囊）· 点轮指定槽位'
      : '点轮选槽 · ' + (slotIdx + 1) + '　' + equipped + ' / ' + (slot.mod ? COPY.mods[slot.mod].name : COPY.ui.noMod);
    label(root, slotBar, cx, wheelTop - 23, { size: 13, kai: true, color: C.gold });
  }
}

/** 择器页的道体格子：一枚黏土小牌，写两字名；未解锁的压暗、挂小锁并写解锁条件。 */
function bodyChip(parent: Container, r: Box, id: BodyId, chosen: boolean, locked: boolean) {
  const root = new PressFace(parent, r);
  const tile = ceramic(root, r, locked ? 'ochre' : chosen ? 'honey' : 'ivory');
  const copy = COPY.bodies[id];
  const mid = r.x + r.w / 2;
  if (locked) {
    tile.alpha = .5;
    // 小锁：实心黏土块，不描边不发光。
    const g = root.addChild(ink());
    const lx = r.x + 17, ly = r.y + r.h / 2 + 2;
    g.roundRect(lx - 5, ly - 12, 10, 12, 5).fill(C.ink).roundRect(lx - 2.5, ly - 9.5, 5, 8, 2.5).fill('#8a6a4c')
      .roundRect(lx - 7.5, ly - 5, 15, 12, 3).fill(C.ink).circle(lx, ly + 1, 2).fill('#c9a56b');
    label(root, copy.short, mid + 9, r.y + 4, { size: 15, kai: true, color: C.paperHi }).alpha = .8;
    fit(label(root, copy.unlock, mid + 9, r.y + 24, { size: 11, color: C.paperHi }), r.w - 34).alpha = .8;
    return root;
  }
  label(root, copy.short, mid, r.y + r.h / 2, { size: 18, kai: true, color: C.ink }).anchor.y = .5;
  if (chosen) root.addChild(ink().circle(r.x + 15, r.y + r.h / 2, 5).fill(C.cinnabarDeep).circle(r.x + 14, r.y + r.h / 2 - 1.5, 1.8).fill(C.paperHi));
  return root;
}

export function starterScreen(root: Container, atlas: Art, s: Stage, run: Run, selected: StarterArtId | null,
  body: BodyId = run.state.bodyId, peek: BodyId = body) {
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  screenBackdrop(root, atlas, s, 'bg-map', .42);
  label(root, COPY.ui.starterTitle, cx, y + 18, { size: 34, kai: true, color: C.gold, outline: 6 });
  fit(label(root, COPY.ui.starterHint, cx, y + 62, { size: 14, kai: true, color: C.paperHi, outline: 3 }), w - 16);
  const options = run.starterOptions;
  const gap = 8;
  const cardW = Math.min(124, (w - (options.length - 1) * gap) / options.length);
  // 第二趟起开局自动抽签：签牌就放在标题下，不多一次点击。
  const omen = run.state.omenId;
  const strip = { x: x + 8, y: y + 86, w: w - 16, h: 46 };
  // 道体一行：首局只有散修、还在学拨盘，整行不出现；之后三格常驻，没解锁的写明条件。
  const showBodies = !run.state.isFirstRunCurated;
  const rowY = (omen ? strip.y + strip.h : y + 86) + 8;
  const rowH = showBodies ? 68 : 0;
  const cardTop = showBodies ? rowY + rowH + 6 : omen ? strip.y + strip.h + 8 : y + 96;
  let cardH = Math.min(300, Math.max(200, h - 220));
  const cardY = Math.max(cardTop, y + (h - 76 - cardH) / 2 + 22);
  if (omen || showBodies) cardH = Math.max(150, Math.min(cardH, s.bottom - 100 - cardY));
  const motion = omen ? lotStrip(root, strip, omen) : undefined;
  const bodies = !showBodies ? [] : BODY_IDS.map((id, i) => {
    const chipW = (w - 16 - 2 * gap) / 3;
    const rect: Box = { x: x + 8 + i * (chipW + gap), y: rowY, w: chipW, h: M.btnH };
    const locked = !run.profile.unlockedBodies.includes(id);
    return { id, rect, locked, face: bodyChip(root, rect, id, id === body, locked) };
  });
  if (showBodies) {
    const copy = COPY.bodies[peek];
    const line = run.profile.unlockedBodies.includes(peek) ? `${COPY.ui.bodyRow}【${copy.short}】${copy.tagline}`
      : `${copy.name} · ${copy.unlock}`;
    fit(label(root, line, cx, rowY + M.btnH + 5, { size: 14, kai: true, color: C.paperHi, outline: 3 }), w - 16);
  }
  const items = options.map((art, i) => {
    const rx = cx + (i - (options.length - 1) / 2) * (cardW + gap) - cardW / 2;
    const rect: Box = { x: rx, y: cardY, w: cardW, h: cardH };
    const faceData = starterFace(art);
    const face = card(root, atlas, rect, faceData.copy, faceData.form, faceData.icon, selected === art);
    return { art, rect, detailRect: cardDetailRect(rect), face };
  });
  const foot = selected ? `已选【${COPY.arts[selected].name}】· 附赠破岳重剑（1阶）` : '轻点选定本命法宝，点右上「详」看各阶详情';
  fit(label(root, foot, cx, cardY + cardH + 14, { size: 14, kai: true, color: C.gold, outline: 3 }), w - 16);
  return { items, bodies, confirmY: Math.min(s.bottom - 58, cardY + cardH + 46), motion };
}

/** 本趟灵签：签名和一句效果，入场约 0.4 秒弹出，金光随即散去。 */
function lotStrip(root: Container, r: Box, id: LotId) {
  const lot = COPY.lots[id];
  const mid = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  const glow = root.addChild(new Container());
  glow.position.set(mid.x, mid.y);
  glow.scale.set(.4);
  const rays = radiance(glow, 0, 0);
  const plate = root.addChild(new Container());
  plate.pivot.set(mid.x, mid.y);
  plate.position.set(mid.x, mid.y);
  ceramic(plate, r, 'gilt');
  const slip = plate.addChild(new Container());
  slip.position.set(r.x + 26, mid.y);
  slip.rotation = -.2;
  bambooSlip(slip, 0, -28, 20, 56, null, LOT_GROUP[id] === 'double');
  const text = r.x + 50, room = r.w - 60;
  fit(label(plate, COPY.ui.lotDrawn + ' · ' + lot.name, text, r.y + 5, { size: 16, kai: true, color: C.gold, align: 'left' }), room);
  fit(label(plate, lot.desc, text, r.y + 26, { size: 13, color: C.paperHi, align: 'left' }), room);
  return (t: number) => {
    const rise = pop(t / .4);
    plate.scale.set(.7 + .3 * rise);
    plate.alpha = Math.min(1, .2 + t * 6);
    rays(t, Math.max(0, 1 - t / .4));
    glow.alpha = Math.max(0, 1 - t / .6);
  };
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

const SHARE_TONES = ['#e8c645', '#3ad9ab', '#aed6cc'] as const;

/** 「谁在出力」：前三名来源各占一栏，名字、占比和一条按占比填充的泥条。 */
export function shareStrip(root: Container, r: Box, rows: readonly ShareRow[], caption: string) {
  if (!rows.length) return;
  const head = 62;
  label(root, caption, r.x, r.y + r.h / 2, { size: 13, kai: true, color: C.gold, align: 'left', outline: true }).anchor.y = .5;
  const column = (r.w - head) / 3;
  const g = root.addChild(ink());
  rows.slice(0, 3).forEach((row, i) => {
    const left = r.x + head + i * column, bar = column - 8, by = r.y + r.h - 7;
    fit(label(root, `${row.name} ${Math.max(1, Math.round(row.share * 100))}%`, left + bar / 2, r.y - 1,
      { size: 13, kai: true, outline: true }), bar);
    g.roundRect(left, by, bar, 6, 3).fill({ color: C.ink, alpha: .72 })
      .roundRect(left, by, Math.max(6, bar * row.share), 6, 3).fill(SHARE_TONES[i]);
  });
}

export function settlementScreen(
  root: Container, atlas: Art, s: Stage, run: Run, stats: Stats, add: AddButton, again: () => void, title: () => void,
  dao?: { start: () => void; board: () => void },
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
  const gap = Math.min(8, h * .012);
  let top = place(.207);
  if (!result.won) {
    // 失败先看走到了哪：离首领还差几步，比一串数字更让人想再来。
    const reached = Math.max(1, run.state.visitedNodeIds.length);
    const step = (reached - 1) % STEPS_PER_ACT + 1;
    const values = { act: ['一', '二', '三'][run.state.actIndex - 1], step, left: STEPS_PER_ACT - step };
    ceramic(root, { x, y: top, w, h: 30 }, 'red');
    fit(label(root, format(step < STEPS_PER_ACT ? COPY.ui.stoppedAt : COPY.ui.stoppedAtBoss, values), cx, top + 15,
      { size: 15, kai: true, color: C.paperHi }), w - 20).anchor.y = .5;
    top += 30 + gap;
  }
  const seconds = Math.round(run.state.battleReports.reduce((total, entry) => total + entry.elapsedMs, 0) / 1000);
  const records: [string, string][] = [
    [COPY.ui.stats.kills, String(stats.kills)], [COPY.ui.stats.maxCombo, String(stats.combo)],
    [COPY.ui.stats.time, seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`],
  ];
  const recordH = Math.max(52, h * .088);
  panel(root, { x, y: top, w, h: recordH });
  records.forEach(([name, value], index) => {
    const mid = x + (index + .5) * w / records.length;
    fit(label(root, value, mid, top + recordH * .34, { size: 21, kai: true, color: C.gold }), w / records.length - 14).anchor.y = .5;
    label(root, name, mid, top + recordH * .72, { size: font, color: C.mistText }).anchor.y = .5;
  });
  top += recordH + gap;
  // 本趟构筑：套路称号 + 前三名出力来源。没成套只给一句怎么凑的提示。
  const build = buildTitle(run);
  // 旧档一次补发一大批解锁时，这一栏让给解锁格。
  const crowded = result.unlocks.lots.length + result.unlocks.mods.length + result.unlocks.relics.length > 5;
  const shares = crowded ? [] : shareRows(run.state.battleReports);
  if (!crowded) {
    const buildH = shares.length ? 66 : 32;
    panel(root, { x, y: top, w, h: buildH });
    const buildName = label(root, build.title, x + 13, top + 16, { kai: true, size: 17, color: C.gold, align: 'left' });
    buildName.anchor.y = .5;
    const buildSub = label(root, build.sub, x + w - 13, top + 16, { size: 12, color: C.mistText });
    buildSub.anchor.set(1, .5);
    const subRoom = w - 26 - buildName.width - 10;
    if (buildSub.width > subRoom) buildSub.scale.set(Math.max(.1, subRoom / buildSub.width));
    shareStrip(root, { x: x + 13, y: top + 31, w: w - 26, h: 28 }, shares, COPY.build.shareRun);
    top += buildH + gap;
  }
  // 只给一条下趟能照做的建议（内核按权重排序，取首条），没有可说的就夸一句。
  const diagnoses = result.diagnoses.slice(0, 1).map(d => diagnosisLine(d, run));
  const adviceH = Math.max(70, h * .118);
  panel(root, { x, y: top, w, h: adviceH }, C.paper);
  label(root, COPY.ui.diagnosisTitle, x + 13, top + 7, { kai: true, size: 16, color: C.cinnabarDeep, align: 'left' });
  const advice = label(root, diagnoses[0] ?? (result.won ? COPY.ui.adviceWon : COPY.ui.adviceLost), x + 13, top + 30,
    { align: 'left', size: font + 1, wrap: w - 26, color: C.ink });
  if (advice.height > adviceH - 36) advice.scale.set((adviceH - 36) / advice.height);
  top += adviceH + gap;

  const unlocks = result.unlocks;
  // 这一趟通关解锁了新道体：单独一条金牌写明是谁、怎么玩，下趟择器页就能选。
  for (const id of unlocks.bodies ?? []) {
    const copy = COPY.bodies[id];
    const stripH = 48;
    ceramic(root, { x, y: top, w, h: stripH }, 'gilt');
    const tag = sealStamp(COPY.ui.bodyNew[0], 30);
    tag.rotation = -.12;
    tag.position.set(x + 30, top + stripH / 2);
    root.addChild(tag);
    fit(label(root, `${COPY.ui.bodyNew} · ${copy.name}`, x + 56, top + 5, { size: 17, kai: true, color: C.gold, align: 'left' }), w - 66);
    fit(label(root, `${copy.tagline}（${COPY.ui.bodyNewHint}）`, x + 56, top + 27, { size: 12, color: C.paperHi, align: 'left' }), w - 66);
    top += stripH + gap;
  }
  const named = (batch: typeof unlocks) => [
    ...(batch.arts ?? []).map(id => ({ name: COPY.arts[id].short, shape: 'plain' as const, icon: `ic-${id}` })),
    ...batch.relics.map(id => ({ name: COPY.relics[id].name, shape: 'octagon' as const, icon: `rl-${id}` })),
    ...batch.mods.map(id => ({ name: COPY.mods[id].name, shape: 'engraved' as const, icon: '' })),
    ...batch.lots.map(id => ({ name: COPY.lots[id].name, shape: 'bamboo' as const, icon: '' })),
  ];
  const items = named(unlocks);
  const upcoming = nextUnlocks(run.profile);
  // 主按钮放大占右侧拇指位；问道按钮占用上一排时解锁区相应收短。
  const actionH = 54;
  const floor = s.bottom - actionH - (dao ? M.btnH + 8 : 0) - gap;
  const nextH = upcoming ? 26 : 0;
  if (items.length || upcoming) {
    const head = items.length ? 30 : 6;
    // 一趟最多发 5 件，一排放得下；旧档补发的大批次收成小格，超过三排只列前三排。
    const few = items.length <= 5;
    const perRow = few ? Math.max(4, items.length) : 6;
    const cell = few ? 40 : 30;
    const row = cell + 24;
    const rows = Math.max(0, Math.min(3, Math.ceil(items.length / perRow), Math.floor((floor - top - head - nextH - 6) / row)));
    const shown = items.length > rows * perRow ? items.slice(0, Math.max(0, rows * perRow - 1)) : items;
    const box = { x, y: top, w, h: head + rows * row + nextH + 6 };
    panel(root, box);
    if (items.length) label(root, COPY.ui.unlockTitle, cx, top + 5, { kai: true, size: 17, color: C.gold });
    const cellAt = (i: number) => ({ px: x + (i % perRow + .5) * w / perRow, py: top + head + cell / 2 + 2 + Math.floor(i / perRow) * row });
    shown.forEach(({ name, shape, icon }, i) => {
      const { px, py } = cellAt(i);
      ceramic(root, { x: px - cell / 2, y: py - cell / 2, w: cell, h: cell }, shape === 'bamboo' ? 'honey' : 'ivory');
      if (icon) image(root, atlas, icon, px, py, cell - 1, cell - 1);
      else label(root, name[0], px, py, { kai: true, size: cell * .47, color: C.ink }).anchor.y = .5;
      fit(label(root, name, px, py + cell / 2 + 1, { kai: true, size: few ? 12 : 11 }), w / perRow - 4);
    });
    if (shown.length < items.length && rows) {
      const { px, py } = cellAt(shown.length);
      label(root, format(COPY.ui.unlockMore, { n: items.length - shown.length }), px, py, { kai: true, size: 13, color: C.gold }).anchor.y = .5;
    }
    if (upcoming) {
      fit(label(root, format(COPY.ui.unlockNext, { items: named(upcoming).map(item => item.name).join('、') }),
        cx, box.y + box.h - nextH / 2 - 4, { kai: true, size: 14, color: C.paperHi }), w - 20).anchor.y = .5;
    }
  }
  if (dao) {
    // 通关第三幕：主按钮进入问道试剑，旁边随时查看问道榜。
    const wide = w - 96;
    const rowY = s.bottom - actionH - 8 - M.btnH;
    add('dao-start', DAO_TEXT.start, { x, y: rowY, w: wide, h: M.btnH }, dao.start);
    add('dao-board', DAO_TEXT.board, { x: x + wide + 8, y: rowY, w: w - wide - 8, h: M.btnH }, dao.board, false);
  }
  // 「再次下山」是这一页的主按钮；「返回山门」退为旁边的小按钮。
  const side = Math.min(112, w * .3);
  add('title', COPY.ui.toTitle, { x, y: s.bottom - M.btnH, w: side, h: M.btnH }, title, false);
  add('again', COPY.ui.again, { x: x + side + 9, y: s.bottom - actionH, w: w - side - 9, h: actionH }, again, !dao);
  return { diagnoses, unlocks: items.map(item => item.name), build: build.title, shares: shares.map(row => row.name), bodies: unlocks.bodies ?? [] };
}

// ---------- 问道试剑 ----------
export const DAO_TEXT = {
  title: '问道试剑', start: '问道试剑 · 60秒打榜', board: '问道榜', again: '再战问道', report: '问道战报',
  record: '新纪录！', empty: '尚无问道成绩 · 通关第三幕后可试剑打榜', damage: '总伤害', peak: '峰值秒伤', rank: '评级',
  body: '道体', lineup: '核心阵容', place: '榜上第 {n} 名', off: '未入前十',
} as const;
export type SpeedToggle = { value: number; toggle: () => void };

/** 战斗顶部的黏土倍速钮（1× / 1.5×），位于暂停钮与境界签下方，不压转盘。 */
export function speedButton(s: Stage, add: AddButton, speed: SpeedToggle) {
  const { x, y, w } = s.safe;
  add('speed', speed.value > 1 ? '1.5×' : '1×', { x: x + w - 64, y: y + 77, w: 64, h: 44 }, speed.toggle, speed.value > 1);
}

/** 问道试剑 HUD：倒计时、跳动的总伤害、峰值秒伤与当前评级。 */
export function daoHud(root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, pause: () => void, speed?: SpeedToggle) {
  const { x, y, w } = s.safe;
  const battle = run.battle!;
  const header = w - 73;
  ceramic(root, { x, y, w: header, h: 64 }, 'teal');
  ceramic(root, { x: x + 4, y: y + 3, w: 82, h: 30 }, 'red');
  const clock = label(root, '', x + 45, y + 4, { size: 20, kai: true, color: C.paperHi });
  label(root, DAO_TEXT.title, x + 92, y + 8, { size: 14, kai: true, color: C.gold, align: 'left' });
  const total = label(root, '0', x + header - 10, y + 3, { size: 26, kai: true, color: C.gold, outline: 4 });
  total.anchor.x = 1;
  label(root, DAO_TEXT.damage, x + 10, y + 41, { size: 12, align: 'left', color: C.mistText });
  const peak = label(root, '', x + header - 10, y + 41, { size: 12, color: C.paperHi, outline: 3 });
  peak.anchor.x = 1;
  const sign = { x: x + w - 68, y: y + 52, w: 68, h: 25 };
  ceramic(root, sign, 'gilt');
  const rank = label(root, '', sign.x + sign.w / 2, sign.y + 4, { size: 13, kai: true, color: C.gold });
  add('pause', COPY.ui.pause, { x: x + w - 64, y, w: 64, h: M.btnH }, pause, false);
  if (speed) speedButton(s, add, speed);
  let shown = 0;
  let bump = 0;
  const update = (dt = 0) => {
    const dao = battle.dao;
    if (!dao) return;
    clock.text = `${(Math.max(0, DAO_MS - battle.elapsedMs) / 1000).toFixed(1)}s`;
    const target = Math.round(dao.damage);
    if (target > shown) bump = .14;
    shown = Math.min(target, Math.max(shown + 1, Math.round(shown + (target - shown) * Math.min(1, dt * 12 + .25))));
    total.text = String(shown);
    bump = Math.max(0, bump - dt);
    total.scale.set(1);
    const maxW = Math.max(80, header - 156);
    const baseScale = total.width > maxW ? maxW / total.width : 1;
    total.scale.set(baseScale * (1 + bump * 1.1));
    peak.text = `${DAO_TEXT.peak} ${Math.round(dao.peakDps)}`;
    const name = daoRank(dao.damage);
    if (rank.text !== name) rank.text = name;
  };
  update();
  return update;
}

/** 60 秒结束后的专属战报。 */
export function daoReport(root: Container, atlas: Art, s: Stage, entry: DaoEntry, result: { place: number; record: boolean } | null,
  add: AddButton, again: () => void, board: () => void, title: () => void) {
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  screenBackdrop(root, atlas, s, 'bg-peak', .42);
  const artHeight = h * .144;
  const banner = image(root, atlas, 'end-victory', cx, y + artHeight / 2, w, artHeight, true);
  const crop = ink().roundRect(x, y, w, artHeight, 8).fill(C.ink);
  root.addChild(crop);
  banner.mask = crop;
  label(root, DAO_TEXT.report, cx, y + artHeight + 8, { size: 28, kai: true, color: C.gold, outline: true });
  const top = y + artHeight + 52;
  panel(root, { x, y: top, w, h: 232 });
  rule(root, cx, top + 20, 49, 118);
  label(root, entry.rank, cx, top + 26, { size: 34, kai: true, color: C.gold, outline: 4 });
  if (result?.record) {
    const stamp = label(root, DAO_TEXT.record, x + w - 12, top + 12, { size: 18, kai: true, color: C.warn, outline: 3 });
    stamp.anchor.x = 1;
    stamp.rotation = .12;
  }
  const rows: [string, string][] = [
    [DAO_TEXT.damage, String(entry.damage)], [DAO_TEXT.peak, String(entry.peakDps)],
    [DAO_TEXT.body, COPY.bodies[entry.bodyId].name],
    [DAO_TEXT.rank, result ? result.place ? format(DAO_TEXT.place, { n: result.place }) : DAO_TEXT.off : '—'],
  ];
  rows.forEach(([name, value], i) => {
    const ry = top + 82 + i * 30;
    label(root, name, x + 18, ry, { size: 15, align: 'left', color: C.mistText });
    const v = label(root, value, x + w - 18, ry - 3, { size: 19, kai: true, color: C.paperHi });
    v.anchor.x = 1;
  });
  label(root, DAO_TEXT.lineup, cx, top + 244, { size: 15, kai: true, color: C.gold, outline: 3 });
  entry.arts.forEach((art, i) => {
    const px = cx + (i - (entry.arts.length - 1) / 2) * 52;
    ceramic(root, { x: px - 22, y: top + 270, w: 44, h: 44 }, 'ivory');
    image(root, atlas, `ic-${art}`, px, top + 292, 40, 40);
  });
  const half = (w - 11) / 2;
  add('dao-again', DAO_TEXT.again, { x, y: s.bottom - 101, w, h: M.btnH }, again);
  add('dao-board', DAO_TEXT.board, { x, y: s.bottom - 47, w: half, h: M.btnH }, board, false);
  add('title', COPY.ui.toTitle, { x: x + half + 11, y: s.bottom - 47, w: half, h: M.btnH }, title, false);
}

/** 问道榜：本地 Top 10，绘在暂停层上。 */
export function daoBoard(root: Container, atlas: Art, s: Stage, board: readonly DaoEntry[]) {
  const { x, y, w } = s.safe;
  const cx = x + w / 2;
  label(root, DAO_TEXT.board, cx, y + 4, { size: 31, color: C.gold, kai: true });
  const top = y + 52;
  const maxH = Math.max(64, s.bottom - 56 - top);
  const row = board.length ? Math.min(46, Math.floor((maxH - 18) / board.length)) : 46;
  panel(root, { x, y: top, w, h: Math.min(maxH, Math.max(1, board.length) * row + 18) });
  if (!board.length) label(root, DAO_TEXT.empty, cx, top + 16, { size: 13, color: C.mistText, wrap: w - 30 });
  board.forEach((entry, i) => {
    const ry = top + 10 + i * row;
    label(root, String(i + 1), x + 22, ry + 4, { size: 19, kai: true, color: i < 3 ? C.gold : C.paperHi });
    label(root, entry.rank, x + 42, ry, { size: 14, kai: true, color: C.gold, align: 'left' });
    label(root, `${COPY.bodies[entry.bodyId].name} · ${DAO_TEXT.peak} ${entry.peakDps}`, x + 42, ry + 19,
      { size: 11, color: C.mistText, align: 'left' });
    // The title scene loads no artifact icons; the board then lists the ranking without them.
    entry.arts.slice(0, 5).forEach((art, k) => {
      if (atlas.get(`ic-${art}`)) image(root, atlas, `ic-${art}`, x + w - 150 + k * 20, ry + 27, 17, 17);
    });
    const dmg = label(root, String(entry.damage), x + w - 12, ry + 1, { size: 18, kai: true, color: C.paperHi });
    dmg.anchor.x = 1;
  });
}
