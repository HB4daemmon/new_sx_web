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
  'swordStele',    // 太白剑意碑 Passive · sword
  'thunderBanner', // 五雷令旗   Passive · thunder
  'riverVase',     // 纳川玉壶   Passive · overflow
  'sealStele',     // 玄武镇碑   Passive · seal
  'turtleShell',   // 玄龟灵甲   Passive · blood
] as const;
export type ArtId = typeof ART_IDS[number];

/** 被动蓄势法宝的 3 / 5 / 8 阶里程碑效果 (11_PASSIVE_ARTIFACT_DESIGN §七.1). */
export const PASSIVE_PROC_IDS = [
  'swordGleam', 'swordShard', 'swordRain',          // 剑碑 3 / 5 / 8
  'dragBolt', 'heavenBolt', 'thunderPool',          // 雷旗 3 / 5 / 8（8 阶连雷跳转在 battle 里实现）
  'vaseFloor', 'vaseFlow', 'vaseReturn',            // 玉壶 3 / 5 / 8（没有弹道）
  'sealRefill', 'sealQuake', 'sealCrush',           // 镇碑 3 / 5 / 8
  'turtleShield', 'turtleRecoil', 'turtleMend',     // 龟甲 3 / 5 / 8
] as const;
export type PassiveProcId = typeof PASSIVE_PROC_IDS[number];

/** 全槽通用灵纹。 */
export const MOD_IDS = ['swift', 'breaker', 'retain', 'wellspring', 'ward'] as const;
// 渲染层过渡期仍会比较旧标识。品牌类型只允许比较，旧字符串不能赋值或通过 MOD_IDS 校验。
type RetiredModId = string & { readonly retiredMod: unique symbol };
export type ModId = typeof MOD_IDS[number] | RetiredModId;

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

/** 丹田绝技: body defaults + roguelike swappable dantians. */
export const ULT_IDS = ['guiyuan', 'qinglian', 'wanfa', 'zixiao', 'jiuzhuan'] as const;
export type UltId = typeof ULT_IDS[number];

/** 开局玩家自选的核心自动主武器. */
export const STARTER_ARTS = ['sword', 'fire', 'bell'] as const;
export type StarterArtId = typeof STARTER_ARTS[number];

/** Boss 读条远程/召唤/增益/减益技能. */
export const BOSS_SKILL_IDS = [
  'mountainWave',   // 山君：裂岳妖波（三路重弹）
  'rockFortify',    // 山君：玄岩啸群（叠甲盾+召援）
  'venomVolley',    // 古窟洞主：蚀灵毒弹（远弹+蚀灵降入灵）
  'demonBanner',    // 古窟洞主：百妖幡阵（召幡主疾狐+全场狂躁）
  'soulRend',       // 心魔/天劫：碎魂灵球（高伤远弹+封脉）
  'tribulationOrb', // 天劫妖王：万煞聚灵（符盾+召援+催雷）
  'tigerPounce',    // 山君：裂岳重扑（跃至门前重击，可被击退/冰封化解）
  'broodCocoon',    // 古窟洞主：蛊茧回春（符茧+持续回血，打碎茧即止）
  'fateCloud',      // 心魔：引劫入梦（凭空聚一朵劫云）
  'stormBrand',     // 天劫妖王：劫雷三叠（三路劫雷+催动全部劫云）
] as const;
export type BossSkillId = typeof BOSS_SKILL_IDS[number];

/** 行前卦签: first batch unlocked by the 1st settlement (07 §六.2 ①②③④⑦⑧). */
export const LOT_IDS = ['qingshi', 'qingzhuang', 'shunfeng', 'shouzhuo', 'jianming', 'xiangchi'] as const;
export type LotId = typeof LOT_IDS[number];

export const ENEMY_IDS = ['crow', 'bat', 'fox', 'golem', 'banner', 'furnace', 'boss', 'caveKing', 'heartDemon',
  'spiritboy', 'lanternGhost', 'burrower'] as const;
// boss = 山君 (act 1), caveKing = 古窟妖王 (act 2), heartDemon = 本我心魔 (act 3)
// spiritboy = 噬灵童子（吸灵）, lanternGhost = 提灯鬼（高飞俯袭）, burrower = 遁地穿山妖（潜行破土）

/** 精英词缀：SpawnGroup.affix 可选，首领不吃词缀。 */
export const AFFIX_IDS = [
  'thick',  // 厚甲：血量 ×1.5，自带一层甲
  'swift',  // 疾行：移速 ×1.5
  'split',  // 分裂：死后裂成两只小的
  'guard',  // 护卫：身边的同伴减伤
  'mend',   // 回春：死时为场上同伴回血
] as const;
export type AffixId = typeof AFFIX_IDS[number];
export type EnemyId = typeof ENEMY_IDS[number];

export const NODE_IDS = [
  'n1_firstFight', 'n1_batRaid', 'n2a_crowTide', 'n2b_bannerHunt', 'a1_ruins', 'a1_forge', 'a1_market',
  'a1_ridge', 'a1_dusk', 'a1_swarm', 'a1_guard', 'a1_spring', 'a1_market2', 'a1_forge2', 'n4_mountainLord',
  'a2_pass', 'a2_patrol', 'a2_tide', 'a2_wall', 'a2_ruins', 'a2_forge', 'a2_market',
  'n7_eliteBreak', 'a2_hunt', 'a2_flood', 'a2_kiln', 'a2_rampart',
  'a2_spring', 'a2_market2', 'a2_forge2', 'n8_caveKing',
  'n9_harvest', 'a3_patrol', 'a3_raid', 'a3_bastion', 'a3_ruins', 'a3_forge', 'a3_market',
  'n10_heartDemon', 'a3_elite', 'a3_legion', 'a3_storm', 'a3_rite',
  'a3_spring', 'a3_market2', 'a3_forge2', 'n12_tribulation',
] as const;
export type NodeId = typeof NODE_IDS[number];

export const CHOICE_IDS = [
  'refresh', 'leave', 'hone', 'reforge', 'salvage',
  'explore', 'pact', 'withdraw', 'heal', 'restFill', 'restTune', 'swapUlt',
] as const;
export type ChoiceId = typeof CHOICE_IDS[number];

/** The shared copy schema still declares a faction table. This expedition has no factions. */
export type FactionId = never;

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
  'passiveLow',     // 被动法宝长期停在低阶 {art, tier}
] as const;
export type DiagId = typeof DIAG_IDS[number];

/** Resonance micro-tags on offer cards (08 §三.3). */
export const RESONANCE_IDS = ['withArt', 'withBody', 'bridge'] as const;
export type ResonanceId = typeof RESONANCE_IDS[number];
