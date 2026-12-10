# 《随时修仙》V4 1.0 局内与局外数据结构及状态机规格（封版）

> 状态：**V4 1.0 工程封版（2026-12-10，已按两轮四方收敛定稿瘦身）**  
> 配套文档：[终极定稿大纲](05_CORE_SYSTEM_ARCHITECTURE.md) · [1.0 首发锁定内容账本](07_CORE_CONTENT_DESIGN_V1.md) · 代码基线 `src/v4b/`  
> 本版关键瘦身：**1.0 删掉独立心法层、本命道纹层、太初母金货币与小层攻血百分比**，确保 1–2 人 4–6 周零坏档落地。

---

## 一、局内 ↔ 局外最小数据流转闭环

```text
┌──────────────────────── 局外 · 山门活桌面（ProfileState） ──────────────────┐
│  1. 永久境界（1.0 实装 0练气 → 1筑基，破境只改玉轮物理结构：溢渡连锁）       │
│  2. 唯一本命（盘心形态：剑胎 / 镇山钟 / 乾坤印，筑基解锁后免费切换）         │
│  3. 剥洋葱解锁进度（runCount + 已解锁法宝/拓窍/丹田技/卦签/场景旗标）        │
│  4. 单一货币（灵石：吐纳灵珠 + 结算折算；1.0 不做第二种货币）                │
│  5. 宿敌与山门生态（zhaoStage / shanjunStage + nextRunHook 下把活钩子）      │
└──────────────┬───────────────────────────────────────────▲─────────────────┘
               │ 【下山寻缘】带入：                        │ 【归山结算】带回：
               │ · 永久境界规则 + 本命形态 + 1 支卦签      │ · 灵石（含局内余石 50% 折算）
               │ · 已解锁池 + 自选 1 枚首发顶印            │ · 保底 1 件新解锁玩具（或顿悟提前）
               │ · 跨境灵压（若 永久境界 > 地界境界）      │ · 宿敌阶段更新 + 下把 3 签 & nextRunHook
               ▼                                           │
┌──────────────────────── 局内 · 4 战 3 歇脚（RunState） ─────────────────────┐
│  · 4 层构筑：外圈法宝(含单槽开锋) / 槽位拓窍 / 盘心丹田技 / 1 支卦签         │
│  · 跨战保留：护体 HP + 局内灵石 + 盘心丹田 + 红「封」蓄能（Auto 窍清零）     │
│  · 唯一实物链：bannerHolder（单值枚举，节点提交点原子落盘，零坏档）          │
│  · 临时广告：tempBoons + adUsed（归山清空，不写永久数值，标 assisted）       │
│  · 免费节点自动存档：切微信后台原样续打，不吞红封、不重刷随机                │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 二、核心工程护栏（6 条铁律）

1. **唯一实物链零坏档（`bannerHolder` 单枚举）**：押山幡任意时刻只有唯一持有人（`vault | fox | auction | player | zhao | settled`），只在「清波进歇脚」与「确认启程」两个原子提交点与存档一起落盘；读档若非法则回退至 `vault` 并清空本趟 `grudge`，绝不碰玩家盘上已装法宝。
2. **前 10 把共用一套装配器**：通过 `runCount` 局次旗标开关夺宝/卦签/坊会/古炉/山君，绝不写 10 套独立教程代码。
3. **1 件/把发放与顿悟去重**：每次结算无论胜负只翻出 1 张新玩具卡；局内达成顿悟成就（「悟」字印章）可把队列里对应条目提前，已得项自动跳过不重复发放。
4. **单手护栏**：1.0 顺拨与逆拨完全等价；第 3 把后右下提供本地可选开关 `autoPatrol`（器灵缓巡：满朱砂溢渡 1.8s 后顺拨一齿，触盘立即退让 3.5s，**永不代点红封/丹田/停盘选项**）；默认智能锁头优先级为 `蓄力法相 > 逃跑宝物容器 > 最近敌人`。
5. **非默认场景特化 ≤ 8 格**：所有实时场景只用 4 种目标原语（杂兵、重甲、蓄力法相、宝物容器），1.0 实占 5 格特化动词。
6. **广告绝对隔离**：`tempBoons` 归山即焚；`adUsed` 限选/试轨 1 次 + 请援轨 1 次（总计 ≤ 2 次），前 2 把隐藏入口；`assisted === true` 的局不进公平榜；所有平衡用 0 广告新档过 `tests/v4b/bot.mjs` 验收。

---

## 三、贴合 `src/v4b/` 的 1.0 最小 TypeScript 数据结构

```ts
export type Realm = 0 | 1;                                    // 1.0: 0练气 1筑基（1.5 扩 2金丹）
export type OmenTier = 'mid' | 'good' | 'top';                // 中平 / 上吉 / 上上签（竹纹形制，零颜色污染）
export type BenmingForm = 'sword' | 'bell' | 'seal';          // 剑胎 / 镇山钟 / 乾坤印
export type NodeMode = 'tide' | 'break' | 'seize' | 'rest';   // 潮 / 破 / 夺 / 停盘
export type BannerHolder = 'vault' | 'fox' | 'auction' | 'player' | 'zhao' | 'settled';

// 局外永久存档（localStorage / wx.setStorageSync）
export interface ProfileState {
  version: 2;
  runCount: number;                  // 累计下山次数，驱动前 10 把渐进解锁旗标
  realm: Realm;                      // 永久大境界（只改玉轮物理结构，零攻血百分比）
  realmReady: boolean;               // 是否满足筑基渡劫条件（首通青崖 + 修为攒满）
  stones: number;                    // 1.0 唯一局外货币：灵石
  benmingForm: BenmingForm;
  unlockedForms: BenmingForm[];      // 初始 ['sword']，筑基解锁 bell / seal
  unlockedArts: ArtId[];
  unlockedMods: ModId[];
  unlockedOmens: string[];
  enlightened: string[];             // 已达成顿悟成就 ID（防重复发放）
  starterArt: ArtId;                 // 首通青崖后开放：出门自选 1 枚开局 12 点顶印
  zhaoStage: 'new' | 'feud' | 'robbed' | 'tamed'; // 3 胜后 tamed：赵无咎住山门扫地
  zhaoWins: number;
  shanjunCleared: boolean;
  vaultBroken: boolean;              // 筑基回访青崖砸开深层紫金古龛
  autoPatrol: boolean;               // 本地偏好开关：器灵缓巡（第 3 把解锁，默认 false）
  nextOmens: string[];               // 结算页预摇好的下一把 3 支卦签
  nextRunHook: string;               // 跨局活因果短句（如「携缚仙索追回押山幡」）
  idleClaimedAt: number;             // 吐纳灵珠上次领取时间戳
}

// 局内单趟状态（节点原子自动存档，归山清空）
export interface RunState {
  seed: number;
  zoneId: 'qingya';
  zoneRealm: Realm;                  // profile.realm > zoneRealm 时触发跨境灵压降敌 1 阶甲
  omenId: string | null;             // 第 1–2 把为 null，第 3 把起 3 选 1
  stepIdx: number;                   // 0..6（4 战 + 3 歇脚）
  hp: number;
  maxHp: number;
  runStones: number;
  bannerHolder: BannerHolder;        // 1.0 唯一实物链状态（任意时刻唯一持有人）
  grudge: boolean;                   // 本趟是否在坊会仗剑截胡（决定第 3 战必遇赵无咎截杀）
  slots: Array<{
    art: ArtId | null;
    mod: ModId | null;               // 拓窍绑槽位
    sharpened: boolean;              // 单槽八角墨金篆印开锋态
    charge: number;                  // 仅红封跨战保留，Auto 每战归零
  }>;
  top: number;
  dantianCharge: number;             // 跨战保留
  adUsed: { choice: boolean; aid: boolean }; // 分轨上限：选/试 1 次 + 请援 1 次
  assisted: boolean;                 // 看过任一广告置 true，不进公平榜
  tempBoons: {                       // 归山全部清空
    borrowedArt?: ArtId;             // 云游借器本趟试用法宝
    tempSharpenSlot?: number;        // 借炉临时开锋槽位
    tempTwinRiver?: boolean;         // 借境·终战双灵河极境天象
    revived?: boolean;               // 师尊玉佩续命已用
  };
  pendingNode?: unknown;             // 锁定当前歇脚/拍品选项，防切后台重刷
}
```
