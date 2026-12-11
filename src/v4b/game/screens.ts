import { Container, Graphics } from 'pixi.js';
import { LOT_GROUP } from '../core/content.js';
import type { NodeId } from '../core/ids.js';
import type { Run } from '../core/run.js';
import { C, M } from '../ui/theme.js';
import { bambooSlip, button, cloudRow, form, image, label, NODE_GLYPH, nodeMarker, panel, sealStamp, type Art, type Box, type Point, ink } from './components/index.js';
import { COPY, diagnosisLine, format } from './copy.js';
import type { Stage } from './layout.js';

export type AddButton = (id: string, title: string, rect: Box, action: () => void, primary?: boolean) => void;
export type Stats = { kills: number; combo: number; casts: number; dantian: number };

export function screenBackdrop(root: Container, art: Art, s: Stage, id: string, shade = .45) {
  image(root, art, id, s.width / 2, s.height / 2, s.width, s.height, true);
  root.addChild(ink().rect(0, 0, s.width, s.height).fill({ color: C.ink, alpha: shade }));
}

export function hud(root: Container, s: Stage, run: Run, add: AddButton, pause: () => void) {
  const { x, y, w } = s.safe;
  const state = run.state;
  const current = run.battle;
  const numbers = current ? Math.ceil(current.gateHp) : Math.ceil(state.gateHp);
  const line = panel(root, { x, y, w, h: 50 });
  const realm = label(root, COPY.realms[state.realm], x + 12, y + 5, { size: 19, kai: true, align: 'left', color: C.gold });
  const stats = label(root, '', x + 12, y + 29, { size: 13, align: 'left', color: C.mistText });
  add('pause', COPY.ui.pause, { x: x + w - 66, y: y + 2, w: 63, h: M.btnH }, pause, false);
  const update = () => {
    const battle = run.battle;
    const hp = Math.ceil(battle?.gateHp ?? state.gateHp ?? numbers);
    const stones = state.spiritStones + (battle?.stonesEarned ?? 0);
    stats.text = `${COPY.ui.hp} ${hp}/${state.gateMaxHp}   ${COPY.ui.stones} ${stones}   ${COPY.ui.unresolved} ${state.worldState.unfinishedAffairs.length}`;
    realm.text = COPY.realms[state.realm];
    line.alpha = .96;
  };
  update();
  return update;
}

export function battleHud(root: Container, s: Stage, run: Run, add: AddButton, pause: () => void) {
  const { x, y, w } = s.safe;
  const battle = run.battle!;
  const title = run.currentNode ? COPY.nodes[run.currentNode.id].title : '';
  const starts = [...new Set(battle.spec.groups.map(group => group.atMs))].sort((a, b) => a - b);
  const header = w - 73;
  const plate = ink().roundRect(x, y + 2, header, 30, 7).fill(C.cinnabarDeep)
    .stroke({ color: C.ink, width: 2.5 });
  const gate = ink();
  root.addChild(plate, gate);
  const wave = label(root, '', x + 10, y + 6, { size: 15, align: 'left', kai: true, color: C.paperHi });
  const sign = { x: x + w - 68, y: y + 52, w: 68, h: 25 };
  root.addChild(ink().roundRect(sign.x, sign.y, sign.w, sign.h, 4).fill(C.ink)
    .stroke({ color: C.goldBtn, width: 1.5 }));
  label(root, COPY.realms[run.state.realm], sign.x + sign.w / 2, sign.y + 2, { size: 16, kai: true, color: C.gold });
  const life = label(root, '', x + 8, y + 35, { size: 12, align: 'left', outline: 3 });
  const stones = label(root, '', x + 3, y + 59, { size: 14, align: 'left', color: C.gold, outline: 3 });
  add('pause', COPY.ui.pause, { x: x + w - 64, y, w: 64, h: M.btnH }, pause, false);
  let trailing = battle.gateHp / run.state.gateMaxHp;
  let lastHp = trailing;
  let delay = 0;
  const update = (dt = 0) => {
    const current = Math.max(1, starts.filter(time => time <= battle.elapsedMs).length);
    wave.text = `${format(COPY.ui.wave, { current, total: starts.length })} · ${title}`;
    const hp = Math.max(0, Math.ceil(battle.gateHp));
    const limit = run.state.gateMaxHp;
    const ratio = Math.min(1, hp / limit);
    if (ratio < lastHp) delay = .18;
    delay = Math.max(0, delay - dt);
    trailing = delay ? Math.max(trailing, ratio) : Math.max(ratio, trailing - dt * .59);
    lastHp = ratio;
    const bw = header - 4, by = y + 35;
    gate.clear().roundRect(x, by, header, 20, 5).fill(C.ink).stroke({ color: '#736145', width: 1.25 });
    if (trailing > 0) gate.roundRect(x + 2, by + 2, bw * trailing, 16, 4).fill(C.paperHi);
    if (ratio > 0) gate.roundRect(x + 2, by + 2, bw * ratio, 16, 4)
      .fill(ratio > .62 ? '#288768' : ratio > .29 ? '#c9942b' : '#c93434');
    life.text = `${COPY.ui.hp}  ${hp} / ${limit}`;
    stones.text = `${COPY.ui.stones}  ${run.state.spiritStones + battle.stonesEarned}`;
  };
  update();
  return update;
}

export const ROW = 91;
export const ACT = 44;
export const mapHeight = 12 * ROW + 3 * ACT + 65;
function nodeY(step: number) { return 115 + (12 - step) * ROW + Math.floor((12 - step) / 4) * ACT; }
export function mapWindow(s: Stage): Box {
  return { x: s.safe.x, y: s.safe.y + 59, w: s.safe.w, h: s.safe.h - 119 };
}
export function defaultScroll(s: Stage, run: Run) {
  const target = Math.min(...run.availableNodes.map(node => node.step));
  const window = mapWindow(s);
  return Math.min(mapHeight - window.h, Math.max(0, nodeY(target) - window.h * .57));
}

export function routeMap(
  root: Container, atlas: Art, s: Stage, run: Run, offset: number, selected: NodeId | null,
  add: AddButton, onEnter: (id: NodeId) => void, onTune: () => void,
) {
  const r = mapWindow(s);
  // Built once at offset 0; scrolling only moves this container (no per-frame rebuild).
  const scroll = new Container();
  scroll.y = -offset;
  root.addChild(scroll);
  const mask = ink().roundRect(r.x, r.y, r.w, r.h, 12).fill(C.paper);
  root.addChild(mask);
  scroll.mask = mask;
  image(scroll, atlas, 'bg-map', r.x + r.w / 2, r.y + mapHeight / 2, r.w, mapHeight, true);
  scroll.addChild(ink().rect(r.x, r.y, r.w, mapHeight).fill({ color: C.paper, alpha: .08 }));
  cloudRow(scroll, atlas, run.state.worldState.tribulationClouds,
    { x: r.x + 23, y: r.y + 9, w: r.w - 46, h: 50 });
  label(scroll, `${COPY.ui.clouds} ${run.state.worldState.tribulationClouds}`, r.x + r.w / 2, r.y + 56,
    { size: 13, color: C.paperHi, outline: true });
  const graph = run.state.actGraph;
  const walk = run.state.visitedNodeIds;
  const positions = new Map(graph.map(node => {
    const siblings = graph.filter(other => other.step === node.step);
    const col = siblings.length === 2 ? siblings.indexOf(node) === 0 ? .25 : .75 : node.step % 2 ? .46 : .54;
    return [node.id, { x: r.x + r.w * col, y: r.y + nodeY(node.step) }];
  }));
  // One small Graphics per route edge: Pixi 8.12 leaks GL buffers when it destroys a single large (≥400-vertex) Graphics.
  for (const node of graph) for (const id of node.next) {
    const edge = ink();
    scroll.addChild(edge);
    const a = positions.get(node.id)!;
    const b = positions.get(id)!;
    const walked = walk.indexOf(node.id) >= 0 && walk[walk.indexOf(node.id) + 1] === id;
    const lerp = (t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (walked) edge.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: C.ink, width: 5 });
    else for (let i = 0; i < 1; i += .115) {
      const p = lerp(i), q = lerp(Math.min(1, i + .06));
      edge.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ color: C.ink, width: 2, alpha: .8 });
    }
  }
  COPY.ui.actNames.forEach((name, act) => {
    const y = r.y + nodeY(4 * (act + 1)) - 29;
    const band = ink().rect(r.x, y - 6, r.w, 30).fill({ color: C.ink, alpha: .5 })
      .moveTo(r.x, y + 24).lineTo(r.x + r.w, y + 24).stroke({ color: C.goldBtn, width: 1, alpha: .5 });
    scroll.addChild(band);
    const seal = sealStamp(['一', '二', '三'][act], 22);
    seal.position.set(r.x + 22, y + 9);
    scroll.addChild(seal);
    label(scroll, name, r.x + 40, y - 1, { size: 16, kai: true, color: C.gold, outline: true, align: 'left' });
  });
  const nodes = graph.map(node => {
    const p = positions.get(node.id)!;
    const isOpen = run.state.visibleNodeIds.includes(node.id);
    const isWalked = walk.includes(node.id);
    nodeMarker(scroll, p, COPY.nodes[node.id].title, isOpen ? 'open' : isWalked ? 'walked' : 'future',
      node.kind === 'choice' ? 'bamboo' : node.kind === 'event' ? 'engraved' : node.step % 4 === 0 ? 'octagon' : 'plain',
      NODE_GLYPH[node.id] ?? '');
    return { id: node.id, ...p, radius: 23, open: isOpen, walked: isWalked };
  });
  void selected; void onEnter; // the selection panel lives in its own layer (nodePanel) so selecting never rebuilds the route
  const tune = COPY.choices.restTune.name;
  add('tune', tune, { x: r.x, y: s.bottom - 47, w: 106, h: M.btnH }, onTune, false);
  const forthcoming = run.availableNodes.find(n => n.id === 'n10_heartDemon');
  if (forthcoming) run.heartDemonSilhouettes.forEach((id, i) => {
    image(root, atlas, `ic-${id}`, r.x + r.w - 20 - i * 38, s.bottom - 25, 33, 34).tint = C.mist;
  });
  return { nodes, area: r, scroll };
}

/** Bottom panel for the selected route node; drawn into its own layer so the route is built once per visit. */
export function nodePanel(layer: Container, s: Stage, run: Run, selected: NodeId,
  add: (layer: Container, id: string, title: string, rect: Box, action: () => void) => void, onEnter: (id: NodeId) => void) {
  const r = mapWindow(s);
  const line = COPY.nodes[selected];
  panel(layer, { x: r.x + 5, y: r.y + r.h - 118, w: r.w - 10, h: 109 });
  label(layer, line.intro, r.x + r.w / 2, r.y + r.h - 109, { size: 13, wrap: r.w - 34 });
  add(layer, 'enter', COPY.ui.enterNode, { x: r.x + 41, y: r.y + r.h - 61, w: r.w - 82, h: M.btnH }, () => onEnter(selected));
  void run;
}

export function lotScreen(
  root: Container, atlas: Art, s: Stage, run: Run, add: AddButton, draw: () => void, carry: () => void, revealed: boolean,
) {
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  screenBackdrop(root, atlas, s, 'bg-map', .72);
  label(root, COPY.ui.drawLot, cx, y + h * .14, { size: 38, kai: true, color: C.gold, outline: true });
  const id = revealed ? run.state.omenId : null;
  const lot = id ? COPY.lots[id] : undefined;
  const base = y + h * .28;
  panel(root, { x: cx - 112, y: base, w: 224, h: 235 });
  bambooSlip(root, cx, base + 12, 54, 118, lot ? lot.name : null, !!id && LOT_GROUP[id] === 'double');
  if (lot) {
    const grade = sealStamp(lot.grade.split('·')[0] ?? lot.grade, 26);
    grade.position.set(cx + 50, base + 30);
    root.addChild(grade);
    label(root, lot.grade, cx, base + 140, { size: 14, color: C.gold, kai: true });
    label(root, lot.desc, cx, base + 165, { size: 13, wrap: 196 });
  }
  add(revealed ? 'carry' : 'draw', revealed ? COPY.ui.carryOn : COPY.ui.drawLot,
    { x: cx - 120, y: s.bottom - 67, w: 240, h: M.btnH }, revealed ? carry : draw);
}

export function settlementScreen(
  root: Container, atlas: Art, s: Stage, run: Run, stats: Stats, add: AddButton, again: () => void, title: () => void,
) {
  const result = run.state.settlement!;
  const { x, y, w, h } = s.safe;
  const cx = x + w / 2;
  const font = h < 650 ? 11 : 12;
  const place = (ratio: number) => y + h * ratio;
  screenBackdrop(root, atlas, s, 'bg-peak', .73);
  const stamp = sealStamp(result.won ? COPY.stamps.ascend : COPY.ui.settlementLose, h < 650 ? 57 : 70);
  stamp.position.set(cx, place(.068));
  root.addChild(stamp);
  label(root, result.won ? COPY.ui.settlementWin : COPY.ui.settlementLose, cx, place(.129),
    { size: 27, kai: true, color: C.gold, outline: true });
  label(root, format(COPY.ui.runNo, { n: run.profile.totalRuns }), cx, place(.18), { size: 12 });
  const report = run.state.battleReports;
  const sum = (key: 'elapsedMs' | 'voidedMilli') => report.reduce((total, entry) => total + entry[key], 0);
  panel(root, { x, y: place(.215), w, h: h * .138 });
  label(root, COPY.ui.statsTitle, cx, place(.225), { kai: true, size: 15, color: C.gold });
  const values = [stats.kills, stats.combo, stats.casts, stats.dantian, Math.round(sum('voidedMilli') / 1000),
    `${Math.round(sum('elapsedMs') / 1000)} s`];
  Object.values(COPY.ui.stats).forEach((line, index) => {
    label(root, `${line} ${values[index]}`, x + 11 + (index % 3) * (w - 18) / 3,
      place(.263 + Math.floor(index / 3) * .041), { align: 'left', size: font });
  });
  panel(root, { x, y: place(.373), w, h: h * .217 }, C.paper);
  label(root, COPY.ui.diagnosisTitle, x + 13, place(.385), { kai: true, size: 17, color: C.ink, align: 'left' });
  const diagnoses = result.diagnoses.map(d => diagnosisLine(d, run));
  diagnoses.forEach((line, index) => label(root, line, x + 13, place(.428 + index * .051),
    { align: 'left', size: font, wrap: w - 26, color: C.ink }));
  const unlocks = result.unlocks;
  const items = [
    ...unlocks.lots.map(id => ({ name: COPY.lots[id].name, shape: 'bamboo' as const, icon: '' })),
    ...unlocks.mods.map(id => ({ name: COPY.mods[id].name, shape: 'engraved' as const, icon: '' })),
    ...unlocks.relics.map(id => ({ name: COPY.relics[id].name, shape: 'octagon' as const, icon: `rl-${id}` })),
  ];
  if (items.length) {
    const row = h * .07;
    panel(root, { x, y: place(.61), w, h: h * .271 });
    label(root, COPY.ui.unlockTitle, cx, place(.617), { kai: true, size: 17, color: C.gold });
    items.forEach(({ name, shape, icon }, i) => {
      const px = x + (i % 6 + .5) * w / 6;
      const py = place(.674) + Math.floor(i / 6) * row;
      root.addChild(form(ink(), px, py, 14, shape, C.paper, C.ink));
      if (icon) image(root, atlas, icon, px, py, 29, 29);
      else { const t = label(root, name[0], px, py, { kai: true, size: 14, color: C.ink }); t.anchor.y = .5; }
      label(root, name.length > 4 ? name.slice(0, 4) : name, px, py + 16, { kai: true, size: 11 });
    });
  }
  add('title', COPY.ui.toTitle, { x, y: s.bottom - 47, w: (w - 11) / 2, h: M.btnH }, title, false);
  add('again', COPY.ui.again, { x: x + (w + 11) / 2, y: s.bottom - 47, w: (w - 11) / 2, h: M.btnH }, again);
  return { diagnoses, unlocks: items.map(item => item.name) };
}
