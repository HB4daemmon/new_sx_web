import type { LevelDef } from '../core/index.js';
import {
  ARTIFACTS, checkLoadout, collectionView, loadoutRules, progressView, starRule, upgradeArtifact,
  type LoadoutRules, type Profile, type Reward,
} from '../meta/index.js';
import type { Atlas } from '../render/art.js';
import { nodes } from '../render/landscape.js';
import { goal, itemKey, type campaign } from './chapter.js';

export type Scene = 'title' | 'map' | 'prepare' | 'collection' | 'play' | 'pause' | 'result' | 'draft';
export const el = (id: string) => document.getElementById(id)!;
export const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
const name = (id: string) => ARTIFACTS[id].name;
const close = '<button class="round back" id="back" aria-label="返回地图">‹</button>';
const place = (i: number) => 'left:' + nodes[i][0] + 'px;top:' + nodes[i][1] + 'px';

export function rewards(r: Reward) {
  return [
    r.jade ? '灵玉 +' + r.jade : '',
    ...(r.artifacts ?? []).map(id => '获得' + name(id)),
    ...Object.entries(r.shards ?? {}).map(([id, n]) => name(id) + '碎片 +' + n),
  ].filter(Boolean).join(' · ');
}

function targets(lv: LevelDef) {
  const { by, two, three } = starRule(lv);
  const label: Record<string, string> = { spare: '余掷', throwsLeft: '余掷', gate: '山门', gatePct: '山门', kills: '除妖', falls: '击落', throws: '出手' };
  const value = (n: number) => by === 'gatePct' ? Math.round(100 * n) + '%' : String(n);
  return label[by] + (by === 'throws' ? ' ≤ ' : ' ≥ ') + value(two) + ' 得二星，' + value(three) + ' 得三星';
}

export function menus(profile: Profile, data: ReturnType<typeof campaign>, atlas: Atlas,
  show: (scene: Scene, html: string) => void, save: () => void, back: () => void) {
  const { chapter, chapters, book } = data;
  const icon = (id: string) => '<img alt="" src="' + atlas.icon('item/' + itemKey(id)) + '">';
  function map(home: () => void, select: (n: number) => void, trial: () => void, daily: () => void) {
    const progress = progressView(profile, chapters, book)[0];
    const open = progress.trial?.unlocked;
    show('map', `<button class="round back" id="back" aria-label="返回标题">‹</button>
      <div class="map-title"><h2>${chapter.name}</h2><p>★ ${progress.stars} / ${progress.maxStars}　灵玉 ${profile.jade}</p></div>
      ${progress.levels.map((v, i) => `<button id="level-${i + 1}" class="stop ${v.id === progress.next ? 'current' : ''}"
        style="${place(i)}" ${v.unlocked ? '' : 'disabled'}><b>${i + 1}</b><span>${v.name}</span>
        ${v.unlocked ? '<em>' + (v.cleared ? stars(v.stars) : '待挑战') + '</em>' : ''}</button>`).join('')}
      <button id="trial" class="stop ${open ? 'current' : ''}" style="${place(progress.levels.length)}" ${open ? '' : 'disabled'}>
        <b>试</b><span>章末试炼</span><em>${open ? '最深 ' + progress.trial!.bestDepth + ' 关' : '通章解锁'}</em></button>
      <div class="map-foot"><button class="plain" id="collection">${icon('gourd')}法宝收藏</button>
      <button class="plain" id="daily">${icon('flag')}每日一关</button></div>`);
    el('back').onclick = home;
    progress.levels.forEach((v, i) => { if (v.unlocked) el('level-' + (i + 1)).onclick = () => select(i); });
    if (open) el('trial').onclick = trial;
    el('daily').onclick = daily;
    el('collection').onclick = () => collection(profile.loadout[0]);
  }

  function collection(id: string) {
    const items = collectionView(profile), current = items.find(it => it.id === id)!;
    const def = ARTIFACTS[id], cost = current.nextCost;
    const unlock = chapter.levels.findIndex(key => chapter.firstClear?.[key]?.artifacts?.includes(id));
    show('collection', `<div class="veil">${close}<div class="sheet cabinet">
      <h2>法宝收藏</h2><p>已得 ${items.filter(v => v.owned).length} / ${items.length}　·　灵玉 ${profile.jade}</p>
      <div class="rack">${items.map(it => `<button id="artifact-${it.id}" class="card ${it.owned ? '' : 'locked'}" aria-pressed="${it.id === id}">
        ${icon(it.id)}${name(it.id)}<small>${it.owned ? it.tier + ' 阶' : '未收藏'}</small></button>`).join('')}</div>
      <section><strong>${def.name}</strong> · 碎片 ${current.shards}<p>${def.desc}</p>
        ${def.tiers.map((t, i) => `<div class="tier ${current.tier > i ? 'active' : ''}">${current.tier > i ? '✓' : i + 1} ${t.name} · ${t.desc}</div>`).join('')}
      </section>
      <button class="action" id="upgrade" ${current.canUpgrade ? '' : 'disabled'}>${!current.owned ? (unlock < 0 ? '尚未收藏' : '第 ' + (unlock + 1) + ' 关首通获得')
        : !cost ? '已满阶' : '升阶 · ' + cost.jade + ' 灵玉' + (cost.shards ? ' + ' + cost.shards + ' 碎片' : '')}</button>
      </div></div>`);
    el('back').onclick = back;
    for (const it of items) el('artifact-' + it.id).onclick = () => collection(it.id);
    el('upgrade').onclick = () => { if (upgradeArtifact(profile, id).ok) { save(); collection(id); } };
  }

  // 主线、试炼与每日共用选带面板。固定教学关和每日关直接展示本局配装。
  function prepare(title: string, hint: string, lv: LevelDef | null, rules: LoadoutRules, start: (ids: string[]) => void) {
    const fixed = rules.fixed, list = fixed ?? rules.owned;
    const picks = [...(fixed ?? rules.suggested)];
    show('prepare', `<div class="veil">${close}<div class="sheet cabinet">
      <h2>${title}</h2>
      ${lv ? '<p class="goal">' + goal(lv) + '</p><small>' + targets(lv) + '</small>' : ''}
      <p class="lesson">${hint}</p>
      <strong id="selection"></strong>
      <div class="rack">${list.map(id => `<button class="card" id="pick-${id}" ${fixed ? 'disabled' : ''}>${icon(id)}${name(id)}</button>`).join('')}</div>
      <p id="details"></p><button class="action" id="launch">上桥迎战</button>
      </div></div>`);
    el('back').onclick = back;
    function sync(id: string) {
      const issue = checkLoadout(rules, picks);
      el('selection').textContent = fixed ? '本关指定法宝' : '选带法宝　' + picks.length + ' / ' + rules.slots;
      for (const item of list) el('pick-' + item).setAttribute('aria-pressed', String(picks.includes(item)));
      el('details').textContent = issue ?? (name(id) + ' · ' + ARTIFACTS[id].desc);
      (el('launch') as HTMLButtonElement).disabled = !!issue;
    }
    for (const id of list) el('pick-' + id).onclick = () => {
      const i = picks.indexOf(id);
      if (i >= 0) picks.splice(i, 1);
      else if (picks.length < rules.slots) picks.push(id);
      else { el('details').textContent = '已带满，先点选一件卸下'; return; }
      sync(id);
    };
    sync(picks[0] ?? list[0]);
    el('launch').onclick = () => start(picks);
  }

  function trialRules() {
    const rules = loadoutRules(profile, { ...book[chapter.levels[0]], items: [], loadout: undefined } as LevelDef);
    const slots = Math.min(rules.slots, chapter.trial?.pouchMax ?? 4);
    return { ...rules, slots, min: Math.min(slots, rules.min), fixed: null, suggested: rules.suggested.slice(0, slots) };
  }
  return { map, prepare, trialRules };
}
