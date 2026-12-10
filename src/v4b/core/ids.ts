// Shared content-id contract for V4 方案 B. core/, content/copy.ts and ui/ all key off these ids.
// Maintained by the orchestrator; add ids here first, then content tables and copy follow.

/** 道体. M1 plays B1 in UI; B2/B3 are implemented headless so the 07 §五 ledgers can be replayed. */
export const BODY_IDS = ['sanxiu', 'yaotong', 'leigu'] as const;
export type BodyId = typeof BODY_IDS[number];

/** 外圈法宝 (M1 subset of 07 §三). */
export const ART_IDS = [
  'sword',      // 青冥飞剑 Auto
  'fire',       // 离火阵 Auto
  'bell',       // 护山玉钟 Auto
  'greatsword', // 破岳重剑 Manual
  'thunder',    // 九霄雷印 Manual
  'pearl',      // 定风珠 Manual
  'stamp',      // 翻山铜印 Manual
  'pipe',       // 虹吸灵管 Conduit(Auto)
  'ladle',      // 渡灵玉瓢 Conduit(Manual)
  'censer',     // 聚灵香炉 Conduit(Auto)
] as const;
export type ArtId = typeof ART_IDS[number];

/** 槽位拓窍 (07 §四 subset). */
export const MOD_IDS = [
  'shallow',  // 浅口窍
  'abyss',    // 深渊窍
  'twin',     // 双溢窍
  'lock',     // 锁灵封
  'burst',    // 破封口
  'backflow', // 回流底
  'hover',    // 悬封匣
  'gourd',    // 倒扣葫口
] as const;
export type ModId = typeof MOD_IDS[number];

/** 修仙奇珍 (07 §五 subset: first-run unlocks + everything the four ledgers need). */
export const RELIC_IDS = [
  'splitSword',    // 分影剑匣
  'prism',         // 折光玄镜
  'pierceFeather', // 穿云灵翎
  'whirlTassel',   // 回旋剑穗
  'swordManual',   // 万剑残谱
  'thunderBell',   // 引雷铜铃
  'chimeJade',     // 响齿鸣玉
  'thunderCore',   // 紫霄雷核
  'arcRing',       // 电弧玉环 [桥梁]
  'twinChannel',   // 双渠引玉
  'chainClasp',    // 连环玉扣
  'bridge',        // 跨槽灵桥
  'triBell',       // 三色共鸣铃 [桥梁]
  'volley',        // 同色齐射符 [唯一]
  'quakeDrum',     // 破封余震鼓
  'abacus',        // 血玉算盘 [桥梁]
  'stoneLion',     // 护山石狮
] as const;
export type RelicId = typeof RELIC_IDS[number];

/** 丹田绝技: the three body-exclusive ones. */
export const ULT_IDS = ['guiyuan', 'jiuzhuan', 'zixiao'] as const; // 归元剑潮 / 九转开炉 / 紫霄引雷
export type UltId = typeof ULT_IDS[number];

/** 行前卦签: first batch unlocked by the 1st settlement (07 §六.2 ①②③④⑦⑧). */
export const LOT_IDS = ['qingshi', 'qingzhuang', 'shunfeng', 'shouzhuo', 'jianming', 'xiangchi'] as const;
export type LotId = typeof LOT_IDS[number];

export const ENEMY_IDS = ['crow', 'bat', 'fox', 'golem', 'banner', 'boss', 'caveKing', 'heartDemon'] as const;
// boss = 山君 (act 1), caveKing = 古窟妖王 (act 2), heartDemon = 本我心魔 (act 3)
export type EnemyId = typeof ENEMY_IDS[number];

/** First-run 12-node short map (07 §一.1). Branch variants share a step number. */
export const NODE_IDS = [
  'n1_firstFight',   // ① 30 秒首战
  'n2a_crowTide',    // ② 清快鸦潮
  'n2b_bannerHunt',  // ② 锁头斩后排招魂幡主
  'n3_teahouse',     // ③ 山野茶肆借火（事件）
  'n4_mountainLord', // ④ 幕底 · 山君破境战
  'n5_omen',         // ⑤ 冲突预告（事件，仅预览）
  'n6a_fawn',        // ⑥ 跟幼鹿抄近路
  'n6b_escort',      // ⑥ 赴护送约
  'n7_eliteBreak',   // ⑦ 破绽精英战
  'n8_caveKing',     // ⑧ 幕底 · 古窟妖王
  'n9_harvest',      // ⑨ 金丹双灵河割草潮
  'n10_heartDemon',  // ⑩ 本我心魔
  'n11_rest',        // ⑪ 劫前歇脚调阵（事件）
  'n12_tribulation', // ⑫ 九霄渡劫
] as const;
export type NodeId = typeof NODE_IDS[number];

/** Choices inside event nodes. */
export const CHOICE_IDS = [
  'teaWarm',    // ③ 送一缕灵换暖茶回血
  'teaTrial',   // ③ 试炼换新 Auto 法宝
  'restTune',   // ⑪ 微调站位
  'restFill',   // ⑪ 补满丹田
] as const;
export type ChoiceId = typeof CHOICE_IDS[number];

/** 江湖势力 (05 §三). M1 only writes one 未了事 at ⑥. */
export const FACTION_IDS = ['zhengdao', 'guishi', 'yaomeng'] as const; // 清微正道盟 / 万宝鬼市坊 / 荒原妖盟
export type FactionId = typeof FACTION_IDS[number];

export const REALM_IDS = ['lianqi', 'zhuji', 'jindan'] as const; // 练气 / 筑基 / 金丹
export type RealmId = typeof REALM_IDS[number];

/** 败因诊断 kinds emitted by core/diagnostics.ts; UI formats them with copy.diagnostics[kind] and the params. */
export const DIAG_IDS = [
  'gateLeak',       // 某节点阵门失血过多 {node, hp}
  'slowRed',        // 携红封但缺溢渡供灵，满红偏慢 {count, avgSec}
  'nearSet',        // 差一点成型 {have, need}
  'unusedDantian',  // 丹田满却久未使用 {sec}
  'skippedLock',    // 后排精英未锁头 {enemy}
  'cloudsHeavy',    // 渡劫墨云过多 {clouds}
  'overflowWaste',  // 作废灵点过多 {points}
] as const;
export type DiagId = typeof DIAG_IDS[number];

/** Resonance micro-tags on offer cards (08 §三.3). */
export const RESONANCE_IDS = ['withArt', 'withBody', 'bridge'] as const;
export type ResonanceId = typeof RESONANCE_IDS[number];
