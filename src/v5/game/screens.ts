import { Container } from 'pixi.js';
import { COPY, goal, targets } from '../content/copy.js';
import { H, W, type LevelDef } from '../core/index.js';
import {
  ARTIFACTS, checkLoadout, collectionView, progressView, upgradeArtifact,
  type LoadoutRules, type Profile, type trialView,
} from '../meta/index.js';
import type { Atlas } from '../render/art.js';
import { nodes } from '../render/landscape.js';
import { itemKey, type campaign } from './chapter.js';
import { ceramic, image, ink, pop, PressFace, rule, Screen, starShape, text, type Box } from './components/index.js';
import { C, M, T } from './components/theme.js';

export type Scene = 'title' | 'settings' | 'map' | 'prepare' | 'collection' | 'play' | 'pause' | 'result' | 'draft';
const ui = COPY.ui, cx = W / 2;
const back = { x: M.gutter, y: M.gutter, w: 64, h: M.btnH };
const centered = (y: number, w = 244, h = 50) => ({ x: cx - w / 2, y, w, h });
const headline = (root: Container, title: string, y = 61) => text(root, title, cx, y, 32, C.gold, 228, true, true);
const subtitle = (root: Container, value: string, y: number, color = C.paperHi) =>
  text(root, value, cx, y, 16, color, 365, true, true);
function stars(root: Container, x: number, y: number, n: number, r: number) {
  const g = root.addChild(ink());
  for (let i = 0; i < 3; i++) {
    const mid = x + (i - 1) * r * 2.35;
    starShape(g, mid, y + r * .1, r).fill('#8b4e23');
    starShape(g, mid, y, r).fill(i < n ? '#ffcc3c' : '#537874').stroke({ color: C.gold, width: r * .12 });
  }
}

export interface Summary {
  title: string; subtitle: string; detail: string; score: number | null;
  action: string; next: () => void; won: boolean;
  stats: { throws: number; kills: number; falls: number };
}

export function screens(screen: Screen, atlas: Atlas, profile: Profile, data: ReturnType<typeof campaign>,
  show: (scene: Scene) => void, save: () => void, map: () => void, upgrade: () => void) {
  const { chapter, chapters, book } = data;
  const root = screen.root;
  function backdrop(id: string, shade: number) {
    image(root, atlas, atlas.has(id) ? id : 'bg/sky', cx, H / 2, W, H, true);
    if (shade) root.addChild(ink().rect(0, 0, W, H).fill({ color: '#092732', alpha: shade }));
  }
  function title(begin: () => void, settings: () => void, mute: () => void) {
    show('title');
    backdrop('bg-cover', 0);
    const wash = root.addChild(ink());
    for (let i = 0; i < 80; i++) {
      wash.rect(0, H - (i + 1) * 3, W, 3).fill({ color: '#051724', alpha: .37 * (1 - i / 80) ** 1.3 });
    }
    const logo = atlas.has('title-ink') ? image(root, atlas, 'title-ink', cx, 74, 233, 76) : headline(root, ui.gameTitle, 74);
    ceramic(root, centered(110, 186, 33), 'red');
    rule(root, cx, 127, 64, 79);
    text(root, ui.subtitle.split('').join(' '), cx, 125, 17);
    if (!atlas.has('bg-cover')) {
      image(root, atlas, 'item/sword', cx, 373, 308, 308).rotation = -.34;
      image(root, atlas, 'hero', cx, 318, 196, 196);
    }
    const sparks = Array.from({ length: 21 }, (_, i) =>
      root.addChild(ink().regularPoly(0, 0, 1.2 + i % 3, 4).fill(i % 3 ? C.gold : '#ff7437')));
    const scale = logo.scale.x;
    screen.animate = t => {
      logo.scale.set(scale * (1 + .28 * Math.max(0, 1 - t / .32) ** 3));
      sparks.forEach((dot, i) => {
        const phase = (i * .618 + t * (.09 + i % 3 * .025)) % 1;
        dot.position.set(12 + 369 * ((i * .381) % 1) + Math.sin(t + i) * 18, 12 + 635 * (.98 - phase * .68));
        dot.alpha = Math.sin(phase * Math.PI) * .82;
        dot.rotation = t * .7 + i;
      });
    };
    screen.button('begin', ui.start, centered(545, 254, 54), begin, true);
    screen.button('settings', ui.settings, back, settings);
    const r = { ...back, x: 333, w: 48 }, face = new PressFace(root, r);
    ceramic(face, r, 'teal');
    const g = face.addChild(ink().poly([344,29,350,29,357,23,357,43,350,37,344,37]).fill(C.paperHi));
    if (profile.settings.sfx) g.moveTo(356 + 12 * Math.cos(.72), 33 - 12 * Math.sin(.72)).arc(356, 33, 12, -.72, .72).stroke({ color: C.paperHi, width: 2 });
    else g.moveTo(362, 28).lineTo(371, 38).moveTo(371, 28).lineTo(362, 38).stroke({ color: C.warn, width: 2 });
    screen.add('mute', r, face, mute, false, !profile.settings.sfx);
  }

  function chapterMap(home: () => void, select: (i: number) => void, trial: () => void, daily: () => void) {
    show('map');
    backdrop('bg-map', .27);
    const progress = progressView(profile, chapters, book)[0], open = !!progress.trial?.unlocked;
    screen.button('back', ui.home, back, home);
    ceramic(root, { x: 82, y: 12, w: 299, h: 48 }, 'teal');
    text(root, chapter.name, 154, 34, 19, C.gold, 132);
    text(root, '★ ' + progress.stars + '/' + progress.maxStars + '   ' + ui.jade + ' ' + profile.jade, 293, 34, 15, C.paperHi, 147);
    const path = root.addChild(ink());
    for (let i = 1; i < nodes.length; i++) {
      const [x, y] = nodes[i - 1], [tx, ty] = nodes[i];
      for (const d of [.42, .5, .58]) {
        path.circle(x + (tx - x) * d, y + (ty - y) * d, 3.8).fill(progress.levels[i - 1].cleared ? C.gold : C.mist);
      }
    }
    const nodesData = [...progress.levels, { id: 'trial', name: ui.trial, unlocked: open, stars: 0, cleared: false }];
    nodesData.forEach((v, i) => {
      const [x, y] = nodes[i], last = v.id === 'trial', active = v.id === progress.next || (last && open);
      const r = { x: x - 50, y: y - 45, w: 100, h: 90 };
      const face = new PressFace(root, r);
      ceramic(face, r, active ? 'honey' : v.unlocked ? 'ivory' : 'teal');
      const stamp = { x: x - 23, y: y - 40, w: 46, h: 25 };
      ceramic(face, stamp, active || last ? 'red' : v.unlocked ? 'teal' : 'gilt');
      text(face, last ? ui.trialLabel : String(i + 1), x, y - 29, 15);
      text(face, v.name, x, y - 1, 16, v.unlocked ? C.ink : C.mistText, 88);
      if (v.cleared) stars(face, x, y + 22, v.stars, 9);
      else if (last || active) text(face, last ? open ? COPY.deepest(progress.trial!.bestDepth) : ui.locked : ui.ready,
        x, y + 22, 13, v.unlocked ? C.cinnabarDeep : C.mist, 85);
      else {
        face.addChild(ink().arc(x, y + 19, 4, Math.PI, 2 * Math.PI).stroke({ color: C.mist, width: 2 })
          .roundRect(x - 7, y + 19, 14, 10, 3).fill(C.mist).circle(x, y + 23, 1.6).fill(C.ink));
      }
      if (!v.unlocked) face.alpha = .87;
      if (active) screen.animate = t => {
        if (!screen.pressing(face)) face.scale.set(1 + .026 * Math.sin(t * Math.PI * 2 / T.nodePulse));
      };
      screen.add(last ? 'trial' : 'level-' + (i + 1), r, face, last ? trial : () => select(i), !v.unlocked);
    });
    screen.button('collection', ui.collection, { x: 14, y: 586, w: 177, h: 51 }, () => collection(profile.loadout[0]));
    screen.button('daily', ui.daily, { x: 202, y: 586, w: 177, h: 51 }, daily, true);
  }

  function card(id: string, key: string, r: Box, selected: boolean, action: () => void, caption = '', locked = false) {
    const face = new PressFace(root, r), x = r.x + r.w / 2, y = r.y;
    if (selected) face.addChild(ink().roundRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4, 20).fill('#ffe744'));
    ceramic(face, r, 'ivory');
    ceramic(face, { x: r.x + 3, y: y + 3, w: r.w - 6, h: 29 }, selected ? 'red' : 'teal');
    text(face, ARTIFACTS[key].name, x, y + 16, 16, C.paperHi, r.w - 15);
    const room = r.h - (caption ? 60 : 38);
    image(face, atlas, 'item/' + itemKey(key), x, y + 33 + room / 2, r.w - 13, room).alpha = locked ? .46 : 1;
    if (caption) text(face, caption, x, y + r.h - 17, 14, locked ? C.ink : C.cinnabarDeep, r.w - 12);
    screen.add(id, r, face, action, false, selected);
  }

  function collection(id: string) {
    show('collection');
    backdrop('bg-map', .38);
    const items = collectionView(profile), current = items.find(it => it.id === id) ?? items[0];
    id = current.id;
    const def = ARTIFACTS[id], cost = current.nextCost;
    const unlock = chapter.levels.findIndex(key => chapter.firstClear?.[key]?.artifacts?.includes(id));
    screen.button('back', ui.back, back, map);
    headline(root, ui.collection, 45);
    subtitle(root, ui.acquired + ' ' + items.filter(v => v.owned).length + ' / ' + items.length + '　·　' + ui.jade + ' ' + profile.jade, 83);
    items.forEach((it, i) => card('artifact-' + it.id, it.id,
      { x: 12 + i % 4 * 94, y: 111 + Math.floor(i / 4) * 124, w: 87, h: 114 }, it.id === id,
      () => collection(it.id), it.owned ? it.tier + ' ' + ui.tier : ui.unknown, !it.owned));
    ceramic(root, centered(366, 369, 197), 'teal');
    text(root, def.name + ' · ' + ui.shard + ' ' + current.shards, cx, 389, 19, C.gold);
    text(root, def.desc, cx, 439, 14, C.paperHi, 335, false, false, 333);
    def.tiers.forEach((t, i) => text(root, (current.tier > i ? '✓' : i + 1) + ' ' + t.name + ' · ' + t.desc,
      cx, 500 + 34 * i, 14, current.tier > i ? C.jadeShield : C.gold, 341));
    screen.button('upgrade', !current.owned ? (unlock < 0 ? ui.unknown : COPY.pass(unlock + 1))
      : !cost ? ui.fullTier : ui.upgrade + ' · ' + cost.jade + ' ' + ui.jade + (cost.shards ? ' + ' + cost.shards + ' ' + ui.shard : ''),
      centered(582, 300), () => { if (upgradeArtifact(profile, id).ok) { save(); upgrade(); collection(id); } }, true, !current.canUpgrade);
  }

  function prepare(title: string, hint: string, lv: LevelDef | null, rules: LoadoutRules, start: (ids: string[]) => void) {
    const fixed = rules.fixed, list = fixed ?? rules.owned, picks = [...(fixed ?? rules.suggested)];
    function draw(key: string, warning = '') {
      show('prepare');
      backdrop('bg-map', .37);
      screen.button('back', ui.back, back, map);
      headline(root, title, 47);
      if (lv) {
        subtitle(root, goal(lv), 86);
        subtitle(root, targets(lv), 111, C.gold);
      }
      text(root, hint, cx, lv ? 155 : 119, 15, C.paperHi, 350, true, true, 346);
      const issue = checkLoadout(rules, picks);
      subtitle(root, fixed ? ui.fixed : ui.choose + '   ' + picks.length + ' / ' + rules.slots, 202, C.gold);
      const cols = Math.min(4, list.length), w = Math.min(166, (376 - cols * 8) / cols);
      const h = list.length <= 4 ? 196 : 105;
      list.forEach((id, i) => {
        const r = { x: cx + (i % cols - cols / 2) * (w + 8) + 4, y: 230 + Math.floor(i / 4) * (h + 9), w, h };
        const selected = picks.includes(id);
        card('pick-' + id, id, r, selected && !fixed, () => {
          if (!fixed) {
            if (selected) picks.splice(picks.indexOf(id), 1);
            else if (picks.length < rules.slots) picks.push(id);
            else return draw(id, ui.full);
          }
          draw(id);
        }, fixed ? '' : selected ? '✓ ' + (picks.indexOf(id) + 1) : '');
      });
      ceramic(root, centered(463, 369, 99), 'teal');
      text(root, warning || issue || ARTIFACTS[key].desc, cx, 511, 15, warning || issue ? C.warn : C.paperHi, 330, false, false, 330);
      screen.button('launch', ui.launch, centered(582), () => start(picks), true, !!issue);
    }
    draw(picks[0] ?? list[0]);
  }

  function draft(v: ReturnType<typeof trialView>, choose: (i?: number) => void) {
    show('draft');
    backdrop('bg-map', .42);
    headline(root, ui.draft, 79);
    subtitle(root, COPY.cleared(v.depth, v.stages) + ' · ' + ui.hp + ' ' + v.gate + ' / ' + v.gateMax, 122);
    const cards = v.offers.map((o, i) => {
      const x = cx + (i - (v.offers.length - 1) / 2) * 125;
      const r = { x: x - 59, y: 173, w: 118, h: 301 };
      const face = new PressFace(root, r);
      ceramic(face, r, 'ivory');
      ceramic(face, { x: x - 56, y: 176, w: 112, h: 43 }, o.kind === 'upgrade' ? 'red' : 'teal');
      const parts = o.title.split('·');
      text(face, parts.pop()!, x, 196, 18, C.paperHi, 99);
      if (parts.length) text(face, parts[0], x, 236, 14, C.cinnabarDeep);
      const frame = o.kind === 'artifact' || o.kind === 'upgrade' ? 'item/' + o.id : o.kind === 'xinfa' ? 'item/flag' : 'gate';
      image(face, atlas, frame, x, 301, 96, 95);
      const detail = o.kind === 'artifact' ? COPY.artifacts[o.id] ?? o.desc : o.desc;
      const desc = text(face, detail, x, 409, 15, C.ink, 102, false, false, 99);
      if (desc.height > 106) desc.scale.set(106 / desc.height);
      screen.add('offer-' + i, r, face, () => choose(i));
      return face;
    });
    screen.animate = time => cards.forEach((face, i) => {
      if (screen.pressing(face)) return;
      const t = Math.max(0, (time - i * .04) / T.cardRise);
      face.y = face.pivot.y + 20 * (1 - pop(t));
      face.alpha = Math.min(1, .65 + .7 * t);
    });
    screen.button('skip', ui.skip, centered(548, 213, 46), () => choose());
  }
  function result(r: Summary) {
    show('result');
    backdrop('bg-map', .49);
    const end = r.won ? 'end-victory' : 'end-defeat';
    const banner = image(root, atlas, end, cx, 100, 369, 125, true);
    const crop = root.addChild(ink().roundRect(12, 38, 369, 125, 12).fill(C.ink));
    banner.mask = crop;
    root.addChild(ink().roundRect(12, 38, 369, 125, 12).stroke({ color: C.gold, width: 2 }));
    headline(root, r.title, 226);
    if (r.score !== null) stars(root, cx, 279, r.score, 20);
    else rule(root, cx, 279, 8, 125);
    subtitle(root, r.subtitle, 323);
    ceramic(root, centered(352, 363, 152), 'teal');
    [r.stats.throws, r.stats.kills, r.stats.falls].forEach((value, i) => {
      const x = cx + (i - 1) * 112;
      text(root, String(value), x, 383, 27, C.gold);
      text(root, ui.stats[i], x, 414, 15);
    });
    text(root, r.detail, cx, 462, 14, C.gold, 330, false, false, 328);
    screen.button('continue', r.action, centered(539), r.next, true);
    if (r.next !== map) screen.button('exit', ui.exit, centered(600, 185, 44), map);
  }
  return { title, chapterMap, prepare, draft, result, backdrop };
}
