import { COPY, goal } from '../content/copy.js';
import { currentItem, GONGFA, ITEMS, nextItem, ultReady, W } from '../core/index.js';
import type { Atlas } from '../render/art.js';
import type { Battle, Gesture, Mode } from './battle.js';
import { ceramic, image, ink, label, PressFace, Screen, text } from './components/index.js';
import { C, M } from './components/theme.js';
import { battleHelp, swipeDemo, type Lesson } from './onboarding.js';

const ui = COPY.ui;
export function battleHud(screen: Screen, atlas: Atlas, b: Battle, title: string, lesson: Lesson, mode: Mode,
  speed: number, pause: () => void, toggle: () => void, swap: () => void, ult: () => void) {
  const s = b.state, root = screen.root;
  const x = M.gutter, y = M.gutter, w = W - 2 * x, header = w - 73;
  ceramic(root, { x, y, w: header, h: 55 }, 'teal');
  ceramic(root, { x: x + 4, y: y + 3, w: 108, h: 26 }, 'red');
  const left = text(root, '', x + 58, y + 15, 15);
  text(root, title, x + 201, y + 15, 16, C.gold, 164);
  const gate = root.addChild(ink());
  const life = label(root, '', x + 10, y + 31, { size: 12, align: 'left', outline: 3 });
  const objective = label(root, '', x - 5, y + 55, { size: 14, kai: true, color: C.gold, align: 'left', outline: 4 });
  screen.button('pause', ui.pause, { x: x + w - 64, y, w: 64, h: M.btnH }, pause);
  screen.button('speed', speed > 1 ? '1.5×' : '1×', { x: x + w - 64, y: y + 50, w: 64, h: M.btnH }, toggle, speed > 1);

  ceramic(root, { x: 6, y: 563, w: 381, h: 88 }, 'teal');
  const dial = root.addChild(ink());
  dial.circle(55, 603, 49).fill('#774222').circle(55, 599, 49).fill('#f3ad42')
    .circle(55, 598, 46).fill('#fff4bd').circle(55, 600, 43).fill('#ffda91');
  for (let r = 42; r > 0; r -= 2) {
    dial.circle(55, 599 - (42 - r) * .25, r).fill({ color: '#fff4ce', alpha: .046 });
  }
  for (let i = 0; i < 6; i++) {
    const x = 27 + i * 7, y = 608 - i * 7 + .56 * i * i;
    dial.circle(x, y, 3.7 - i * .25).fill(C.ink);
  }
  dial.circle(76, 583, 8).stroke({ width: 2, color: C.ink });
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    dial.moveTo(76 + dx * 5, 583 + dy * 5).lineTo(76 + dx * 11, 583 + dy * 11).stroke({ width: 2, color: C.ink });
  }
  ceramic(root, { x: 16, y: 613, w: 80, h: 27 }, 'honey');
  text(root, mode === 'tap' ? ui.tap : ui.drag, 56, 625, 15, '#603115');
  const swapBox = { x: 106, y: 570, w: 183, h: 74 }, face = new PressFace(root, swapBox);
  face.addChild(ink().roundRect(106, 570, 183, 73, 17).fill('#133f40').stroke({ color: C.nightLine, width: 1.5 }));
  text(face, ui.current, 146, 581, 12, C.gold);
  text(face, ui.next, 249, 581, 12, C.mist);
  const head = image(face, atlas, 'item/' + currentItem(s), 146, 605, 56, 32);
  const icon = image(face, atlas, 'item/' + currentItem(s), 249, 605, 56, 32);
  for (const x of [146, 249]) ceramic(face, { x: x - 34, y: 622, w: 68, h: 19 }, 'ivory');
  const item = text(face, '', 146, 631, 13, C.ink);
  const nextName = text(face, '', 249, 631, 13, C.ink);
  const exchange = screen.add('swap', swapBox, face, swap);
  const arrow = text(face, '⇄', 197, 600, 22, C.gold);
  const action = text(face, ui.swap, 197, 618, 11, C.gold);
  const ultBox = { x: 293, y: 568, w: 88, h: 77 }, seal = new PressFace(root, ultBox);
  const hot = ceramic(seal, ultBox, 'honey'), active = ceramic(seal, ultBox, 'red');
  const tag = text(seal, '', 337, 588, 12, C.ink);
  const power = text(seal, GONGFA[s.gongfa].ult, 337, 617, 24, C.ink, 76);
  const ultimate = screen.add('ult', ultBox, seal, ult);
  const notice = text(root, '', W / 2, 127, 20, C.gold, 335, true, true);
  const tip = text(root, '', W / 2, 603, 13, C.paperHi, 350, true, true);
  const demo = root.addChild(ink());
  let trailing = s.gate / s.gateMax, lastHp = -1, delay = 0;
  function health(dt: number) {
    const hp = Math.max(0, s.gate), limit = s.gateMax;
    const ratio = Math.min(1, hp / limit);
    if (ratio === lastHp && trailing === ratio) return;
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
    life.text = ui.hp + '   ' + hp + '/' + limit;
  }
  function sync(armed: boolean, gesture?: Gesture) {
    const next = nextItem(s), id = currentItem(s), obj = s.level.objective;
    objective.text = obj.type === 'kill' ? COPY.metric.kills + ' ' + s.kills + ' / ' + obj.n
      : obj.type === 'fall' ? COPY.metric.falls + ' ' + s.falls + ' / ' + obj.n : goal(s.level);
    objective.scale.set(1);
    if (objective.width > 91) objective.scale.set(91 / objective.width);
    left.text = ui.left + '   ' + Math.max(0, s.level.turnLimit - s.throws);
    item.text = ITEMS[id].name;
    const locked = b.busy || !!gesture;
    exchange.disabled = locked || !next || next === id;
    action.visible = !!next && next !== id;
    arrow.text = action.visible ? '⇄' : '→';
    arrow.y = action.visible ? 600 : 605;
    head.texture = atlas.get('item/' + id);
    head.scale.set(Math.min(58 / head.texture.width, 33 / head.texture.height));
    nextName.text = next ? ITEMS[next].name : '—';
    if (next) {
      icon.texture = atlas.get('item/' + next);
      icon.scale.set(Math.min(58 / icon.texture.width, 33 / icon.texture.height));
    }
    icon.visible = !!next;
    face.alpha = locked ? .78 : 1;
    ultimate.disabled = locked || !ultReady(s);
    ultimate.pressed = armed;
    seal.alpha = ultimate.disabled ? .63 : 1;
    active.visible = armed; hot.visible = !armed;
    tag.text = s.ultCd ? COPY.cooldown(s.ultCd) : armed ? ui.armed : ui.ult;
    tag.style.fill = power.style.fill = armed ? C.paperHi : '#763315';
    hint(armed, gesture);
    health(0);
  }
  function hint(armed: boolean, gesture?: Gesture) {
    const message = b.busy ? '' : battleHelp(s, lesson, mode, armed, gesture);
    tip.text = message;
    tip.position.set(W / 2, gesture ? 606 : 434);
    tip.scale.set(1);
    if (tip.width > (gesture ? 170 : 320)) tip.scale.set((gesture ? 170 : 320) / tip.width);
    face.visible = !gesture;
    demo.visible = !!lesson && !gesture && !s.throws && !b.busy && !armed;
  }
  screen.animate = (clock, dt) => {
    health(dt);
    notice.text = !b.messageTime ? '' : b.damage ? ui.hp + ' −' + b.damage : b.combo >= 2 ? COPY.combo(b.combo) : '';
    notice.alpha = Math.min(1, b.messageTime * 4);
    if (demo.visible) swipeDemo(demo, s, lesson, mode, clock);
  };
  return { sync, hint, tip };
}
