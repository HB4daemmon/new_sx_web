import { createGame, ITEM_IDS, LEVELS, setCell, T_FIRE, T_HOLE, T_ICE, T_THORN, type ItemId, type LevelDef } from '../core/index.js';
import { DEFAULT_BOOK, DEFAULT_CHAPTERS, isArtifact, type ChapterDef, type LevelBook, type PlayConfig } from '../meta/index.js';
import { toCoreLevel, type LevelFile } from '../tools/levelfile.js';

export interface ChapterSource { name: string; levels: LevelFile[] }
export const itemKey = (id: string) => id === 'vine' ? 'thorn' : id;
const metaKey = (id: string) => id === 'thorn' && !isArtifact(id) ? 'vine' : id;

// 对齐前的外层目录用 vine，内核只接受 thorn。对齐后完整保留外层编译的配置。
function playable(cfg: PlayConfig) {
  if (!cfg.meta.artifacts.includes('vine')) return cfg;
  const items = cfg.meta.artifacts.map(itemKey).filter((id): id is ItemId => ITEM_IDS.some(k => k === id));
  return { ...cfg, items };
}

export function startGame(cfg: PlayConfig) {
  const state = createGame(playable(cfg));
  state.gateMax = cfg.meta.gateMax;
  // 临时关卡适配器才会保留作者格式。新版工具已在开局时处理预设地形。
  const legacy = cfg.level.terrain;
  if (legacy && ('walls' in legacy || 'cells' in legacy || 'props' in legacy)) {
    const { cells, walls } = legacy as LevelFile['terrain'] & object;
    const types = { fire: T_FIRE, hole: T_HOLE, thorn: T_THORN, ice: T_ICE };
    for (const cell of cells ?? []) if (cell.t !== 'flat') setCell(state, cell.c, cell.r, types[cell.t], cell.ttl ?? 0);
    for (const w of walls?.weak ?? []) state.walls[w.side].fill(w.hp, w.r0, w.r1 + 1);
  }
  return state;
}

function unwrap(source: LevelDef | { level: LevelDef }) {
  return 'level' in source ? source.level : source;
}

export function campaign(src: ChapterSource) {
  const base = DEFAULT_CHAPTERS[0];
  const ids = src.levels.map(f => f.id);
  const aligned = base.levels.length === ids.length && ids.every((id, i) => id === base.levels[i]);
  const book: LevelBook = { ...LEVELS, ...DEFAULT_BOOK };
  const notes = new Map(src.levels.map(f => [f.id, f]));
  for (const f of src.levels) {
    if (aligned && book[f.id]) continue;
    const level = unwrap(toCoreLevel(f));
    const rocks = f.terrain?.props?.filter(p => p.kind === 'rock').map(p => [p.c, p.r] as [number, number]);
    if (rocks?.length) level.terrain = { ...level.terrain, rocks };
    const stars = f.stars && { ...f.stars, by: String(f.stars.by) === 'throwsLeft' ? 'spare' : f.stars.by };
    book[f.id] = Object.assign({}, level,
      stars && !('stars' in level) ? { stars } : {},
      !('loadout' in level) && f.items.length === 1 ? { loadout: { fixed: f.items.map(metaKey) } } : {});
  }
  // 旧章节含已撤下的灰盒关。过渡期间从本章取试炼关，按教学顺序发放下一关法宝。
  const chapter: ChapterDef = aligned ? base : {
    ...base, name: src.name, levels: ids,
    trial: base.trial && {
      ...base.trial, pool: ids.slice(0, -1).map((level, i) => ({ level, from: Math.floor(i / 2) })),
      final: ids[ids.length - 1],
    },
    firstClear: Object.fromEntries(ids.map((id, i) => [id, {
      jade: i === ids.length - 1 ? 60 : 20,
      artifacts: (src.levels[i + 1]?.items ?? ['flag']).map(metaKey),
    }])),
  };
  return { chapter, chapters: [chapter], book, notes };
}

export function goal(lv: LevelDef) {
  const obj: { type: string; n?: number } = lv.objective;
  switch (obj.type) {
    case 'boss': return '击败石傀王';
    case 'fall': return '击落 ' + obj.n + ' 只妖';
    case 'kill': return '除掉 ' + obj.n + ' 只妖';
    case 'clear': return '消灭全部妖怪';
    default: return '守住山门 ' + lv.turnLimit + ' 回合';
  }
}
