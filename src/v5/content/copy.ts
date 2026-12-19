import type { LevelDef } from '../core/index.js';
import { ARTIFACTS, starRule, type Reward } from '../meta/index.js';

// 界面文案共用一处。关卡、法宝、心法的名称与规则说明仍由原始内容提供。
export const COPY = {
  ui: {
    gameTitle: '随时修仙', subtitle: '一掷下山', start: '下山闯关', home: '山门', back: '返回', exit: '回到地图',
    settings: '设置', pause: '暂歇', resume: '续战', restart: '重新挑战', abandon: '放弃试炼',
    muted: '静音', sound: '声音', on: '开', off: '关', vibration: ['震动关', '轻震动', '强震动'],
    drag: '拖拽瞄准', tap: '点妖选位', snap: '软吸附', unsaved: '本次进度可能无法保存',
    collection: '法宝收藏', daily: '每日一关', trial: '章末试炼', locked: '通章解锁', ready: '待挑战',
    jade: '灵玉', shard: '碎片', tier: '阶', get: '获得', unknown: '未收藏', fullTier: '已满阶', upgrade: '升阶',
    fixed: '本关指定法宝', choose: '选带法宝', full: '已带满，先点选一件卸下', launch: '上桥迎战',
    hp: '山门', left: '余掷', swap: '交换', next: '下一件', current: '本次法宝', ult: '绝技', armed: '已启用',
    stats: ['出手', '除妖', '坠崖'], xinfa: '心法', draft: '战利品三选一', skip: '跳过，进入下一关',
    win: '大获全胜', loss: '山门失守', empty: '掷数用尽', again: '再次挑战', nextLevel: '下一关', reselect: '重新选带',
    trialWin: '试炼圆满', trialEnd: '试炼结束', unlocked: '章末试炼已解锁', complete: '已过', trialLabel: '试炼',
    acquired: '已得', loading: '正在上山…', error: '初始化失败，请检查游戏资源和 WebGL 后刷新',
  },
  hints: {
    drag: '向上拖动瞄准，松手掷出', tap: '按住妖怪，左右滑动选碰点', release: '松手掷出', cancel: '松手取消',
    cuts: ['左切', '正撞', '右切'], down: '下滑取消', cliff: '瞄准崖边的鸦群，把它们炸下桥',
    armor: '用乌鸦撞石傀，能破甲', impact: '看盾牌数字，降到零就能击碎石傀',
    confirm: '能破甲 · 松手掷出', aim: '瞄准乌鸦 · 稍停看破甲', blocked: '推不动，借妖撞！',
  },
  marks: { fall: '坠', armor: '破甲', burn: '灼', thorn: '缠', smash: '碎', fill: '土', drill: '洞', ring: '震', collapse: '崩', crack: '裂' },
  // 三选一窄卡只列战术用途，关前和暂歇页保留完整规则。
  artifacts: {
    sword: '直线穿透至多三妖，撞壁钉入并开裂',
    gourd: '首碰爆炸推开群妖，留下十字火海',
    cone: '飞越妖群钻出横向空洞，震落洞边的妖',
    flag: '插旗三回合，落雷劈最近的妖并传导',
    thorn: '横铺荆棘，减速并刺伤路过的妖',
    bell: '立钟挡路，撞钟震退周围的妖',
  } as Record<string, string>,
  metric: { spare: '余掷', gate: '山门', gatePct: '山门', kills: '除妖', falls: '击落', throws: '出手' },
  deepest: (n: number) => '最深 ' + n + ' 关',
  pass: (n: number) => '第 ' + n + ' 关首通获得',
  combo: (n: number) => '一掷 ' + n + ' 妖',
  cooldown: (n: number) => '冷却 ' + n + ' 回合',
  daily: (key: string, best: number, tier: number) => key + ' · 最佳 ' + best + ' 分 · 法宝均为 ' + tier + ' 阶',
  streak: (n: number) => '每日一关 · 连续 ' + n + ' 天',
  score: (n: number, best: number) => '本次 ' + n + ' 分 · 最佳 ' + best + ' 分',
  trial: (n: number) => '连闯 ' + n + ' 关，山门耐久跨关保留。每关获胜后选一种增益，直到最后一关。',
  cleared: (n: number, max: number) => '已过 ' + n + ' / ' + max + ' 关',
};
export function goal(lv: LevelDef) {
  const obj = lv.objective;
  switch (obj.type) {
    case 'boss': return '击败石傀王';
    case 'fall': return '击落 ' + obj.n + ' 只妖';
    case 'kill': return '除掉 ' + obj.n + ' 只妖';
    case 'clear': return '消灭全部妖怪';
    default: return '守住山门 ' + lv.turnLimit + ' 回合';
  }
}
export function targets(lv: LevelDef) {
  const { by, two, three } = starRule(lv);
  const value = (n: number) => by === 'gatePct' ? Math.round(100 * n) + '%' : String(n);
  return COPY.metric[by] + (by === 'throws' ? ' ≤ ' : ' ≥ ') + value(two) + ' 得二星，' + value(three) + ' 得三星';
}
export function rewards(r: Reward) {
  return [
    r.jade ? COPY.ui.jade + ' +' + r.jade : '',
    ...(r.artifacts ?? []).map(id => COPY.ui.get + ARTIFACTS[id].name),
    ...Object.entries(r.shards ?? {}).map(([id, n]) => ARTIFACTS[id].name + COPY.ui.shard + ' +' + n),
  ].filter(Boolean).join(' · ');
}
