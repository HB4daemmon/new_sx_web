import { ART, BODY, isPassiveArt, RELIC } from '../core/content.js';
import {
  AFFIX_IDS, ART_IDS, BODY_IDS, MOD_IDS, REALM_IDS, RELIC_IDS, ULT_IDS, type AffixId, type ArtId, type BodyId, type ModId, type UltId,
} from '../core/ids.js';
import { SLOT_INDICES, type MaxTier } from '../core/slots.js';
import type { LaunchQuery } from '../platform/types.js';
import { COPY } from './copy.js';
import { daoRank } from '../core/dao.js';
import {
  FIGHTS, PRESETS, relicCount, SPAWNS, TRIAL_TIERS, TrialRun, trialSlot, type Scenario,
} from './trial.js';

interface Host {
  readonly paused: boolean;
  pause(value: boolean): void;
  play(run: TrialRun): void;
  exit(): void;
}

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById('trial-' + id) as T;
const select = (id: string) => el<HTMLSelectElement>(id);
const button = (id: string) => el<HTMLButtonElement>(id);
function action(text: string, click: () => void) {
  const btn = document.createElement('button');
  btn.textContent = text;
  btn.onclick = click;
  return btn;
}
function checkbox(label: string, text: string) {
  const wrap = document.createElement('label');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('aria-label', label);
  wrap.append(input, text);
  return { wrap, input };
}

/** `floating` shows the on-canvas launch button (a developer shortcut); the pause-menu entry works either way. */
export function mountWorkbench(host: Host, floating = false) {
  const launch = button('launch'), drawer = el<HTMLDialogElement>('drawer'), tools = el('tools');
  const body = select('body'), ult = select('ult'), realm = select('realm'), scene = select('scene'), enemy = select('enemy');
  const warm = el<HTMLInputElement>('warm');
  let trial: TrialRun | null = null;
  let pausedBeforeOpen = false;
  for (const id of BODY_IDS) body.add(new Option(COPY.bodies[id].name, id));
  for (const id of ULT_IDS) ult.add(new Option(COPY.ults[id].name, id));
  for (const id of REALM_IDS) realm.add(new Option(COPY.realms[id], id));
  scene.add(new Option('自由木桩 · 持续刷怪', 'training'));
  scene.add(new Option('空场观摩 · 全部为空（手动召唤）', 'sandbox'));
  scene.add(new Option('问道试剑 · 60秒打榜（试剑台成绩不入正式榜）', 'dao'));
  const aliases: Partial<Record<Scenario, string>> = {
    n1_firstFight: '墨鸦试锋', n2b_bannerHunt: '招魂幡', n7_eliteBreak: '玄铁石傀精英', n8_caveKing: '洞主',
  };
  for (const node of FIGHTS) {
    const title = COPY.nodes[node.id].title;
    const alias = aliases[node.id];
    scene.add(new Option(`第${node.act}幕 · ${alias ? alias + ' / ' : ''}${title}`, node.id));
  }

  const slots = SLOT_INDICES.map(i => {
    const row = document.createElement('div');
    const art = document.createElement('select'), mod = document.createElement('select');
    const name = `槽 ${i + 1}`;
    art.setAttribute('aria-label', name + ' 法宝');
    mod.setAttribute('aria-label', name + ' 灵纹');
    art.add(new Option('空槽', ''));
    for (const [kind, label] of [['auto', '自动'], ['manual', '手动'], ['passive', '被动蓄势']] as const) {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const id of ART_IDS) if (ART[id].kind === kind) group.append(new Option(COPY.arts[id].name, id));
      art.append(group);
    }
    mod.add(new Option('无灵纹', ''));
    for (const id of MOD_IDS) mod.add(new Option(COPY.mods[id].name, id));
    const tier = document.createElement('select');
    tier.setAttribute('aria-label', name + ' 品阶上限');
    for (const n of [1, 2, 3]) tier.add(new Option(n + '阶', String(n)));
    const honed = checkbox(name + ' 已开锋', '开锋');
    row.append(String(i + 1), art, mod, tier, honed.wrap);
    el('slots').append(row);
    art.onchange = () => {
      // Moving a unique passive to a new slot takes one selection, even with a preset equipped.
      if (isPassiveArt(art.value as ArtId)) {
        for (const other of slots) {
          if (other.art !== art && other.art.value === art.value) other.art.value = '';
        }
      }
      syncSlots();
    };
    return { art, mod, tier, honed: honed.input };
  });

  function syncSlots() {
    for (const { art, tier, honed } of slots) {
      const passive = isPassiveArt(art.value as ArtId);
      tier.disabled = passive || !art.value;
      if (tier.disabled) tier.value = '3';
      honed.disabled = !art.value;
      if (honed.disabled) honed.checked = false;
    }
    el('rules').textContent = slots.some(s => isPassiveArt(s.art.value as ArtId)) ?
      '同名被动会从原槽移来。五枚灵纹均可镶嵌。' : '';
  }

  function countRelics() {
    el('count').textContent = `已选 ${relics.filter(r => r.count > 0).length} / ${relics.length}`;
  }
  const relics = RELIC_IDS.map(id => {
    const copy = COPY.relics[id];
    const item = document.createElement('div'), row = document.createElement('div');
    row.className = 'trial-row';
    const check = checkbox(copy.name, copy.name);
    const less = action('−', () => set(count - 1)), more = action('+', () => set(count + 1));
    less.setAttribute('aria-label', copy.name + ' 减一层');
    more.setAttribute('aria-label', copy.name + ' 加一层');
    const output = document.createElement('output'), detail = document.createElement('small');
    detail.textContent = copy.desc + ' · ' + copy.stack;
    row.append(check.wrap, less, output, more);
    item.append(row, detail);
    el('relics').append(item);
    let count = 0;
    function set(n: number, preset = false) {
      count = relicCount(id, n);
      check.input.checked = !!count;
      output.value = String(count);
      less.disabled = !count;
      more.disabled = count === RELIC[id].max;
      if (!preset) { customized(); countRelics(); }
    }
    check.input.onchange = () => set(check.input.checked ? 1 : 0);
    return { id, set, get count() { return count; } };
  });

  function applyPreset(preset: typeof PRESETS[number]) {
    body.value = preset.bodyId;
    realm.value = preset.realm;
    ult.value = preset.ultId ?? BODY[preset.bodyId];
    slots.forEach(({ art, mod, tier, honed }, i) => {
      const s = preset.slots[i];
      art.value = s.art ?? '';
      mod.value = s.mod ?? '';
      tier.value = String(s.maxTier);
      honed.checked = s.honed;
    });
    syncSlots();
    for (const r of relics) r.set(preset.relics[r.id] ?? 0, true);
    countRelics();
    presetButtons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(preset === PRESETS[i])));
    if (preset.scenario) scene.value = preset.scenario;
    el('hint').textContent = preset.hint;
  }
  const presetButtons = PRESETS.map(p => action(p.name, () => applyPreset(p)));
  el('presets').append(...presetButtons);
  applyPreset(PRESETS[0]);
  function customized() {
    presetButtons.forEach(btn => btn.setAttribute('aria-pressed', 'false'));
    el('hint').textContent = '自选配装 · 点选预设可重新套用';
  }
  body.onchange = () => {
    ult.value = BODY[body.value as BodyId];
    customized();
  };
  ult.onchange = realm.onchange = el('slots').onchange = customized;

  const toggle = button('toggle'), lock = button('lock');
  function expand(value: boolean) {
    el('actions').hidden = !value;
    toggle.setAttribute('aria-expanded', String(value));
    toggle.textContent = value ? '收起试剑台 ▴' : '试剑台 ▾';
  }
  toggle.onclick = () => expand(el('actions').hidden);
  function syncLock() {
    const locked = !!trial?.battle?.gateLocked;
    lock.setAttribute('aria-pressed', String(locked));
    lock.textContent = locked ? '已锁血' : '锁血';
  }
  lock.onclick = () => {
    if (trial?.battle) trial.battle.gateLocked = !trial.battle.gateLocked;
    syncLock();
  };
  button('dantian').onclick = () => trial?.battle?.inject('dantian');
  button('seals').onclick = () => trial?.battle?.inject('seals');
  button('heal').onclick = () => trial?.battle?.healGate();
  button('clear').onclick = () => trial?.battle?.clearField();
  for (const tier of TRIAL_TIERS) el('tiers').append(action(tier + ' 阶', () => trial?.battle?.inject(tier)));
  for (const id of SPAWNS) enemy.add(new Option(id === 'crow' ? '墨鸦群' : COPY.enemies[id].name, id));
  const affix = select('affix');
  affix.add(new Option('无词缀', ''));
  for (const id of AFFIX_IDS) affix.add(new Option('精英 · ' + COPY.affixes[id].name, id));
  const picked = () => (affix.value || null) as AffixId | null;
  button('spawn').onclick = () => trial?.battle?.summon(enemy.value as typeof SPAWNS[number], picked());
  button('solo').onclick = () => trial?.battle?.soloSummon(enemy.value as typeof SPAWNS[number], picked());
  button('half').onclick = () => trial?.battle?.halfHpTarget();
  button('cast').onclick = () => trial?.battle?.triggerCast();

  function open() {
    if (drawer.open) return;
    pausedBeforeOpen = host.paused;
    const finished = trial && !trial.battle ? trial.state : null;
    const result = el('result');
    result.hidden = !finished;
    if (finished) {
      const outcome = finished.settlement?.outcome;
      const message = outcome === 'lost' ? '阵门失守' : outcome === 'timeout' ? '试剑超时' : '试剑得胜';
      const dao = trial!.scenario === 'dao' ? trial!.daoTally : null;
      result.textContent = dao ? `问道试剑（试剑台）· 总伤害 ${Math.round(dao.damage)} · 峰值秒伤 ${Math.round(dao.peakDps)} · ${daoRank(dao.damage)}` :
        `${message} · ${finished.battleReports[0].elapsedMs / 1000} 秒`;
    }
    button('exit').hidden = !trial || !!finished;
    button('close').textContent = finished ? '退出试剑' : trial ? '继续试剑' : '关闭';
    drawer.showModal();
    if (finished) result.parentElement!.scrollTop = 0;
    host.pause(true);
  }
  function exit() {
    drawer.close();
    trial = null;
    host.exit();
  }
  function close() {
    if (trial && !trial.battle) return exit();
    drawer.close();
    host.pause(!trial && pausedBeforeOpen);
  }
  drawer.oncancel = event => { event.preventDefault(); close(); };
  button('back').onclick = launch.onclick = open;
  button('close').onclick = close;
  button('exit').onclick = exit;
  button('start').onclick = () => {
    trial = new TrialRun({
      bodyId: body.value as BodyId, ultId: ult.value as UltId, realm: realm.value as typeof REALM_IDS[number],
      slots: slots.map(s => trialSlot(s.art.value as ArtId || null, s.mod.value as ModId || null, s.honed.checked,
        Number(s.tier.value) as MaxTier)),
      relics: Object.fromEntries(relics.map(r => [r.id, r.count])),
    }, scene.value as Scenario, warm.checked);
    drawer.close();
    syncLock();
    expand(true);
    button('dantian').textContent = trial.state.bodyId === 'leigu' && trial.state.ultId === 'zixiao' ? '满雷势' : '满丹田';
    button('seals').disabled = !trial.battle?.stats.redSealSlots;
    const hasPassive = trial.state.slots.some(s => isPassiveArt(s.art));
    for (const btn of el('tiers').querySelectorAll('button')) btn.disabled = !hasPassive;
    host.play(trial);
  };

  return {
    id: launch.id,
    label: launch.textContent!,
    open,
    ready(query: LaunchQuery) {
      if (query.debug === '1' && query.workbench !== '0') open();
    },
    get openNow() { return drawer.open; },
    sync(current: string, paused: boolean) {
      launch.dataset.scene = current;
      launch.disabled = current === 'loading';
      launch.hidden = !floating || paused || !!trial;
      tools.hidden = paused || current !== 'battle' || !trial?.battle;
    },
  };
}
