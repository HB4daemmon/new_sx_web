import { Container } from 'pixi.js';
import { WHEEL_PHYSICS as PHYSICS } from '../core/slots.js';
import { LOT_GROUP } from '../core/content.js';
import type { NodeId } from '../core/ids.js';
import type { Run } from '../core/run.js';
import { C, clay, M } from '../ui/theme.js';
import { bambooCup, bambooSlip, ceramic, pop, cloudRow, form, image, label, NODE_GLYPH, nodeMarker, panel, rule, sealStamp, type Art, type Box, type Point, ink } from './components/index.js';
import { COPY, diagnosisLine, format } from './copy.js';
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
  const titleWidth = clay ? Math.min(w * .79, w - 136 + Math.max(0, h - 675) * .37) : w * .79;
  const title = image(root, atlas, 'title-ink', cx, y + h * .098, titleWidth, h * .12);
  const tagline = y + h * .181;
  if (clay) ceramic(root, { x: cx - 93, y: tagline - 17, w: 186, h: 33 }, 'red');
  else root.addChild(ink().poly([cx - 84, tagline - 12, cx + 96, tagline - 16, cx + 78, tagline - 7,
    cx + 87, tagline + 10, cx - 96, tagline + 15, cx - 78, tagline + 6], true).fill(C.cinnabar).stroke({ color: C.ink, width: 2.6 }));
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
  if (clay) ceramic(root, { x: x + 6, y: y + 6, w: 60, h: 34 }, 'gilt');
  else root.addChild(ink().roundRect(x + 7, y + 6, 59, 33, 13).fill('#079b91').stroke({ color: C.ink, width: 2 }));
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
  const title = run.currentNode ? COPY.nodes[run.currentNode.id].title : '';
  const starts = [...new Set(battle.spec.groups.map(group => group.atMs))].sort((a, b) => a - b);
  const header = w - 73;
  if (clay) {
    ceramic(root, { x, y, w: header, h: 55 }, 'teal');
    ceramic(root, { x: x + 4, y: y + 3, w: 108, h: 26 }, 'red');
    image(root, atlas, 'ui-ingot', x + 11, y + 68, 23, 18);
  } else {
    root.addChild(ink().roundRect(x, y, header, 55, 15).fill(C.nightIn)
      .stroke({ color: C.ink, width: 3 })
      .roundRect(x + 3, y + 3, 109, 26, 11).fill('#e04523'));
  }
  const gate = ink();
  root.addChild(gate);
  label(root, title, x + 124, y + 5, { size: 16, color: C.gold, kai: true, align: 'left' });
  const wave = label(root, '', x + 10, y + 6, { size: 15, align: 'left', kai: true, color: C.paperHi });
  const sign = { x: x + w - 68, y: y + 52, w: 68, h: 25 };
  if (clay) ceramic(root, sign, 'gilt');
  else root.addChild(ink().roundRect(sign.x, sign.y, sign.w, sign.h, 10).fill(C.night)
    .stroke({ color: C.goldBtn, width: 1.5 }));
  label(root, COPY.realms[run.state.realm], sign.x + sign.w / 2, sign.y + 2, { size: 16, kai: true, color: C.gold });
  const life = label(root, '', x + 8, y + 33, { size: 12, align: 'left', outline: 3 });
  const stones = label(root, '', x + (clay ? 25 : 3), y + 59, { size: 14, align: 'left', color: C.gold, outline: 3 });
  add('pause', COPY.ui.pause, { x: x + w - 64, y, w: 64, h: M.btnH }, pause, false);
  let trailing = battle.gateHp / run.state.gateMaxHp;
  let lastHp = trailing;
  let delay = 0;
  const update = (dt = 0) => {
    const current = Math.max(1, starts.filter(time => time <= battle.elapsedMs).length);
    wave.text = format(COPY.ui.wave, { current, total: starts.length });
    const hp = Math.max(0, Math.ceil(battle.gateHp));
    const limit = run.state.gateMaxHp;
    const ratio = Math.min(1, hp / limit);
    if (ratio < lastHp) delay = .18;
    delay = Math.max(0, delay - dt);
    trailing = delay ? Math.max(trailing, ratio) : Math.max(ratio, trailing - dt * .59);
    lastHp = ratio;
    const bw = header - (clay ? 14 : 8), by = y + (clay ? 30 : 32);
    if (clay) {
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
    } else {
      gate.clear().roundRect(x + 2, by, header - 4, 20, 5).fill(C.ink).stroke({ color: C.ink, width: 1.25 });
      if (trailing > 0) gate.roundRect(x + 4, by + 2, bw * trailing, 16, 4).fill(C.paperHi);
      if (ratio > 0) gate.roundRect(x + 4, by + 2, bw * ratio, 16, 4)
        .fill(ratio > .62 ? '#10c785' : ratio > .29 ? '#ffad16' : '#f03f29');
      if (ratio > .04) gate.roundRect(x + 5, by + 3, bw * ratio - 2, 4, 2).fill({ color: C.paperHi, alpha: .22 });
    }
    life.text = `${COPY.ui.hp}  ${hp} / ${limit}`;
    stones.text = `${COPY.ui.stones}  ${run.state.spiritStones + battle.stonesEarned}`;
  };
  update();
  return update;
}

export const ROW = 98;
export const ACT = 56;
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
  root.addChildAt(ink().roundRect(r.x - 2, r.y - 2, r.w + 4, r.h + 5, 15)
    .fill(C.ink).stroke({ color: C.gold, width: 2 }), root.getChildIndex(scroll));
  const mask = ink().roundRect(r.x, r.y, r.w, r.h, 12).fill(C.paper);
  root.addChild(mask);
  scroll.mask = mask;
  const landscape = image(scroll, atlas, 'bg-map', r.x + r.w / 2, r.y + mapHeight / 2, r.w, mapHeight, true);
  landscape.width = r.w * 1.9;
  scroll.addChild(ink().rect(r.x, r.y, r.w, mapHeight).fill({ color: '#16897d', alpha: .11 }));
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
    if (clay) {
      edge.moveTo(a.x, a.y + 2).lineTo(b.x, b.y + 2).stroke({ color: '#75532c', alpha: .58, width: 6 });
      for (let i = 0; i < 1; i += .088) {
        const p = lerp(i);
        edge.circle(p.x, p.y, 3.6).fill(walked ? '#e79836' : '#e1bc7f')
          .circle(p.x - .35, p.y - .55, 2.8).fill(walked ? C.gold : '#fff4cd');
      }
      continue;
    }
    edge.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: C.ink, alpha: .7, width: 7 });
    if (walked) edge.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ color: C.goldBtn, width: 5 });
    else for (let i = 0; i < 1; i += .115) {
      const p = lerp(i), q = lerp(Math.min(1, i + .06));
      edge.moveTo(p.x, p.y).lineTo(q.x, q.y).stroke({ color: C.paperHi, width: 4, cap: 'round' });
    }
  }
  COPY.ui.actNames.forEach((name, act) => {
    const y = r.y + nodeY(4 * (act + 1)) - 60;
    if (clay) ceramic(scroll, { x: r.x - 13, y: y - 6, w: 162, h: 32 }, 'gilt');
    else scroll.addChild(ink().roundRect(r.x - 13, y - 6, 162, 32, 15).fill(C.nightIn).stroke({ color: C.ink, width: 2.5 })
      .moveTo(r.x, y + 24).lineTo(r.x + 129, y + 24).stroke({ color: C.goldBtn, width: 1, alpha: .5 }));
    const seal = sealStamp(['一', '二', '三'][act], 22);
    seal.position.set(r.x + 22, y + 9);
    scroll.addChild(seal);
    label(scroll, name, r.x + 40, y - 1, { size: 16, kai: true, color: C.gold, outline: true, align: 'left' });
  });
  const nodes = graph.map(node => {
    const p = positions.get(node.id)!;
    const isOpen = run.state.visibleNodeIds.includes(node.id);
    const isWalked = walk.includes(node.id);
    const face = nodeMarker(scroll, p, COPY.nodes[node.id].title, isOpen ? 'open' : isWalked ? 'walked' : 'future',
      node.kind === 'choice' ? 'bamboo' : node.kind === 'event' ? 'engraved' : node.step % 4 === 0 ? 'octagon' : 'plain',
      NODE_GLYPH[node.id] ?? '');
    return { id: node.id, ...p, face, radius: 27, open: isOpen, walked: isWalked };
  });
  void selected; void onEnter; // the selection panel lives in its own layer (nodePanel) so selecting never rebuilds the route
  const tune = COPY.choices.restTune.name;
  add('tune', tune, { x: r.x, y: s.bottom - 47, w: 106, h: M.btnH }, onTune, false);
  const forthcoming = run.availableNodes.find(n => n.id === 'n10_heartDemon');
  if (!forthcoming) label(root, COPY.ui.mapHint, r.x + (r.w + 106) / 2, s.bottom - 35, { size: 14, outline: true });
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
  label(layer, line.intro, r.x + r.w / 2, r.y + r.h - 109, { size: 14, wrap: r.w - 34 });
  add(layer, 'enter', COPY.ui.enterNode + ' · ' + line.title, { x: r.x + 41, y: r.y + r.h - 61, w: r.w - 82, h: M.btnH }, () => onEnter(selected));
  void run;
}

/** The same gold rays and stars tie the draw and realm celebrations together. */
function radiance(root: Container, cx: number, cy: number) {
  const sun = root.addChild(ink());
  const stars = root.addChild(new Container());
  sun.position.set(cx, cy);
  stars.position.set(cx, cy);
  if (clay) {
    sun.blendMode = 'add';
    for (let i = 1; i < 11; i++) sun.circle(0, 0, i * 24).fill({ color: '#ffbe49', alpha: .068 - i * .0056 });
  }
  for (let i = 0; i < 18; i++) {
    const a = Math.PI * i / 9;
    const radius = i % 2 ? 246 : 300;
    sun.poly([0, 0, radius * Math.cos(a), radius * Math.sin(a),
      radius * Math.cos(a + .14), radius * Math.sin(a + .14)], true).fill({ color: '#fff084', alpha: clay ? .12 : .36 });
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
    if (!clay) for (const i of [-3, 3, -2, 2, -1, 1, 0]) {
      const slip = slips.addChild(new Container());
      slip.rotation = i * .165;
      slip.position.set(i * 13, 28 + Math.abs(i) * 5);
      bambooSlip(slip, 0, -169, 30, 158, null);
    }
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
  if (clay) ceramic(plaque, { x: -116, y: -34, w: 232, h: 66 }, gold ? 'seal' : 'gilt');
  else plaque.addChild(ink().roundRect(-116, -31, 232, 67, 30).fill('#b4570e').stroke({ color: C.ink, width: 4 })
    .roundRect(-114, -33, 228, 61, 28).fill(C.goldBtn).stroke({ color: C.ink, width: 3 })
    .roundRect(-106, -27, 212, 50, 23).fill(gold ? C.cinnabar : '#069b89').stroke({ color: C.ink, width: 3 }));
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
  ];
  if (items.length) {
    const row = h * .075;
    panel(root, { x, y: place(.61), w, h: h * .271 });
    label(root, COPY.ui.unlockTitle, cx, place(.617), { kai: true, size: 17, color: C.gold });
    items.forEach(({ name, shape, icon }, i) => {
      const px = x + (i % 6 + .5) * w / 6;
      const py = place(.668) + Math.floor(i / 6) * row;
      if (clay) ceramic(root, { x: px - 15, y: py - 15, w: 30, h: 30 }, shape === 'bamboo' ? 'honey' : 'ivory');
      else root.addChild(form(ink(), px, py, 14, shape, C.paper, C.ink));
      if (icon) image(root, atlas, icon, px, py, 29, 29);
      else { const t = label(root, name[0], px, py, { kai: true, size: 14, color: C.ink }); t.anchor.y = .5; }
      label(root, name.length > 4 ? name.slice(0, 4) : name, px, py + 15, { kai: true, size: 11 });
    });
  }
  add('title', COPY.ui.toTitle, { x, y: s.bottom - 47, w: (w - 11) / 2, h: M.btnH }, title, false);
  add('again', COPY.ui.again, { x: x + (w + 11) / 2, y: s.bottom - 47, w: (w - 11) / 2, h: M.btnH }, again);
  return { diagnoses, unlocks: items.map(item => item.name) };
}
