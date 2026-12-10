# 《随时修仙》V4 基本局内与局外系统规格书（定型版）

> 状态：**定型规格书（2026-12-10，已同步四方 Review 终稿）**  
> 配套总纲：[全系统定型方案大纲](05_CORE_SYSTEM_ARCHITECTURE.md) · [B 版「墨焰聚灵」](04_DEMO_B.md)  
> 用途：面向 `src/v4b/` 工程落地的局内/局外最小状态流转、规则与数据结构规格。

---

## 一、局内 ↔ 局外数据流转闭环

```text
┌──────────────────────── 局外 · 山门活桌面（ProfileState） ──────────────────┐
│  1. 永久大境界（练气→筑基→金丹→元婴→化神）—— 升级玉轮物理结构              │
│  2. 唯一本命（盘心形态：剑/钟/印 + 1~3 枚道纹，洞府免费切换）               │
│  3. 万宝录与卦签池（已解锁法宝/拓窍/心法/下山卦签 + 自选 1 枚首发顶印）     │
│  4. 双货币（灵石：小层修为与便利；太初母金/信物：首通与古龛掉落，锻道纹）   │
│  5. 吐纳灵珠（玉轮自转离线 8~12h 封顶）+ 江湖宿敌恩怨状态（6~10 位对手）    │
└──────────────┬───────────────────────────────────────────▲─────────────────┘
               │ 【下山寻缘】带入：                        │ 【归山结算】带回：
               │ · 永久境界玉轮规则 + 本命形态/道纹        │ · 灵石（含局内余石 50% 折算）
               │ · 已解锁池 + 首发顶印 + 本趟 1 支卦签     │ · 首通信物 / 古龛太初母金
               │ · 跨境灵压（若 永久境界 > 地界境界）      │ · 新图鉴/卦签解锁 + 宿敌恩怨更新
               ▼                                           │
┌──────────────────────── 局内 · 一趟 4 战 3 歇脚（RunState） ────────────────┐
│  · 6 项核心状态：护体 HP、5+1 玉轮（含单槽开锋）、心法(≤4)、局内灵石、      │
│    局内气势(起势/凝势/极境)、本趟卦签与因果标记                             │
│  · 跨战保留：护体 HP + 局内灵石 + 盘心丹田 + 红「封」蓄能（Auto 窍清零）    │
│  · 4 种节点模板：潮 / 破 / 夺 / 停盘（调阵、坊市暗拍截胡、盘面微奇遇）      │
│  · 免费节点级自动存档：切微信后台原样续打，不吞红封、不重刷随机             │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 二、核心规则速查

1. **跨战蓄能**：护体血量、局内灵石、**盘心丹田蓄能**、**红「封」手动印蓄能**跨战保留；普通 Auto 窍每战清零；所有停盘节点暂停供灵；调阵换位带走已有能量，换新法宝归零。
2. **行前卜卦（下山卦签）**：出门 3 选 1，签等分 **中平 / 上吉 / 上上签**（看签纹与墨印形，绝不用金/红稀有度色污染三段阶环）；卦签只改盘规或因果，绝不锁武器流派。
3. **单槽「开锋」**：单槽同名法宝淬炼、贴合核心拓窍或古炉淬器即翻刻为**八角墨金篆印**（外环充能仍死守青瓷/哑金/朱砂），满 3 阶朱砂出招触发清屏极意与大字印章换字。
4. **数值防崩盘**：局外小层修为面板总增幅硬封顶 `≤ +50%`；同阶地界靠操作（三阶 ≈ 一阶 8 倍）；仅当 `profile.realm > zone.realm` 时激活跨境灵压（高 1 境开局双灵河 + 旧敌护甲降 1 阶；高 2 境 60 秒狂飙回刷），旧地界普通灵石收益减半。

---

## 三、贴合 `src/v4b/` 的最小数据结构定义

```ts
export type Realm = 0 | 1 | 2 | 3 | 4;            // 0练气 1筑基 2金丹 3元婴 4化神
export type OmenTier = 'mid' | 'good' | 'top';    // 中平 / 上吉 / 上上签（零颜色污染）
export type BenmingForm = 'sword' | 'bell' | 'seal';
export type NodeMode = 'tide' | 'break' | 'seize' | 'rest'; // 潮 / 破 / 夺 / 停盘

// 局外永久存档（localStorage / wx.setStorageSync）
export interface ProfileState {
  version: 1;
  realm: Realm;
  realmExp: number;
  stones: number;                    // 局外灵石
  motherGold: number;                // 太初母金（锻本命道纹）
  benmingForm: BenmingForm;          // 剑胎 / 镇山钟 / 乾坤印
  equippedRunes: string[];           // 随 realm 解锁 1~3 槽
  unlockedRunes: string[];
  unlockedArts: ArtId[];
  unlockedMods: ModId[];
  unlockedMantras: MantraId[];
  unlockedOmens: string[];           // 已解锁下山卦签池
  starterArt: ArtId;                 // 自选 1 枚开局 12 点顶印
  zones: Record<string, {
    cleared: boolean;
    vaultBroken: boolean;            // 深层紫金古龛首破
    grudgeSettled: boolean;          // 旧账已算
  }>;
  rivals: Record<string, {
    lossesTo: number;                // 曾败给对方次数（>0 挂「前仇」印）
    winsAgainst: number;             // 曾斩杀对方次数（≥3 闻风丧胆）
    grudge: boolean;                 // 拍场压价/截胡结仇（触发截杀）
  }>;
  titleId: string;                   // 当前江湖名号
  idleClaimedAt: number;             // 吐纳灵珠上次领取时间戳
}

// 局内单趟历练状态（节点级自动存档，归山清空）
export interface RunState {
  seed: number;
  zoneId: string;
  zoneRealm: Realm;                  // 与 profile.realm 对比判定跨境灵压
  omenId: string;                    // 本趟行前卜卦签
  rivalId: string;                   // 本趟主要宿敌
  stepIdx: number;                   // 0..6（4 战 + 3 歇脚）
  hp: number;
  maxHp: number;
  momentum: 0 | 1 | 2;               // 0起势 1凝势 2极境沸腾（与永久境界解耦）
  runStones: number;
  karma: { robbedRival: boolean; sparedRival: boolean };
  slots: Array<{
    art: ArtId | null;
    mod: ModId | null;
    sharpened: boolean;              // 单槽八角印开锋态
    charge: number;                  // 仅红封跨战保留，Auto 每战清零
  }>;
  top: number;
  dantianCharge: number;             // 跨战保留
  evo: EvoId | null;                 // 第 2 战后凝势三选一
  mantras: MantraId[];               // 上限 4
  pendingOffers?: unknown;           // 锁定停盘三选一/奇遇，防切后台重刷
}
```
