# 《随时修仙》V4 局内与局外系统规格、确定性结算总线与状态机

> 版本：**V3.1 终审定稿版（已完成 Codex & Grok 3 轮深度评审与全部 P0/P1 尾项收口）**  
> 配套架构：[05_CORE_SYSTEM_ARCHITECTURE.md](05_CORE_SYSTEM_ARCHITECTURE.md) · 内容全书：[07_CORE_CONTENT_DESIGN_V1.md](07_CORE_CONTENT_DESIGN_V1.md)  
> 工程基线：`src/v4b/`（Canvas2D + TypeScript + WebAudio，零骨骼动画）

---

## 一、整数毫点物理常量 & 五槽下标契约

> 所有灵点与比例运算底层采用**整数毫点（`1 灵点 = 1000 milliPoints`）**，仅用整数乘除，余数归下标更小的槽，彻底消除跨手机/跨浏览器浮点分叉。

```ts
export type CompassPos = 'top' | 'left_near' | 'right_near' | 'left_far' | 'right_far';
export type SlotIndex = 0 | 1 | 2 | 3 | 4;

export const WHEEL_PHYSICS = {
  MILLI_PER_POINT: 1000,
  PULSE_INTERVAL_MS: 250,            // 原生脉冲 0.25s / 拍（4 拍/秒）
  DEFAULT_TIER_STEP: 12_000,         // 默认 1 阶 = 12 灵点，满 3 阶 = 36 灵点
  SHALLOW_TIER_STEP: 6_000,          // 浅口窍：6 / 12 / 18
  ABYSS_TIER_STEP: 18_000,           // 深渊窍：18 / 36 / 54
  BASE_INFLOW_PER_PULSE: {           // 十二点钟顶窍原生基础入流（毫点/拍）
    qi: 3_000,                       // 12 点/秒，红线 18 点/秒（12 拍 = 3.00s 满默认）
    foundation: 3_500,               // 14 点/秒，红线 21 点/秒（第 11 拍 = 2.75s 满默认）
    core: 4_500,                     // 18 点/秒，红线 27 点/秒（8 拍 = 2.00s 满默认）
  },
  MAX_NEW_SPIRIT_RATIO_NUM: 3,       // 红线 = 本境每秒入流 × 3 / 2（1.5 倍）
  MAX_NEW_SPIRIT_RATIO_DEN: 2,
  AUTO_FIRE_INTERVAL_PULSES: 2,      // Auto 仅坐镇顶窍时每 2 拍开火 1 次（不耗灵）
  AUTO_DECAY_PER_PULSE: 3_000,       // Auto 离顶后默认每拍衰减 3 点
  GOURD_DECAY_PER_PULSE: 1_000,      // 倒扣葫口离顶后每拍衰减 1 点
  MAX_HARD_CC_MS: 1500,              // 单次硬控/封槽硬上限 1.5s
  CC_IMMUNITY_AFTER_MS: 1000,        // 单目标硬控结束后 1.0s 免控保护（防无缝永冻）
  MAX_CHAIN_DEPTH: 4,
  MAX_PROJECTILES_PER_CAUSAL: 24,    // 单根因果横向派生弹软帽（超额并入主弹倍率防低端机卡顿）
  MAX_AFFAIRS: 2,
  CLOUDS_BASE: 3,
  CLOUDS_MAX: 9,
  DRAG_TAKEOVER_PX: 8,               // 拖动超过 8 逻辑像素即接管转盘并取消长按/点放
  LONG_PRESS_MS: 400,                // 聚宝财修长按买灵阈值
  LONG_PRESS_COST_STONES: 25,        // 长按买灵与波间预押统一固定 25 灵石
} as const;
```

---

## 二、局外档案 `ProfileState` 与单趟原子存档 `RunState`

```ts
export interface ProfileState {
  schemaVersion: number;
  totalRuns: number;                 // 普通历练胜败皆计；主动重开同开局、短帖与周榜不推进计数
  clearedAct3Count: number;
  bestEndlessFloor: number;
  unlockedBodies: DaoBodyId[];       // 初始 ['empty_dantian']
  unlockedArtifacts: ArtifactId[];
  unlockedMods: ModId[];
  unlockedRelics: RelicId[];
  unlockedDantians: DantianId[];
  unlockedOmens: OmenId[];
  unlockedActs: ActThemeId[];
  enlightenments: AchievementId[];   // 顿悟仅写入档案、自下一趟历练生效，不篡改当趟公平种子
  veinContract: {                    // 第 10 趟结算且已解锁奇珍 >= 40 开放，仅单人历练生效
    mode: 'none' | 'focused' | 'chaotic';
    bannedEngine: RelicEngineTag | null;
    preferredEngine: RelicEngineTag | null;
  };
  season: {
    activeSeasonId: SeasonId;
    seasonPoints: number;
    claimedSeasonMilestones: string[];
  };
  settings: {
    spiritSlowCruise: boolean;       // 免费默认关；周榜强制关闭
    sfxEnabled: boolean;
    screenShakeLevel: 0 | 1 | 2;
  };
}
```

```ts
export type FactionTriState = 'ally' | 'neutral' | 'hostile';
export type BonusEchoSource = 'incense' | 'sword_echo';

export interface UnfinishedAffair {
  affairId: string;
  faction: 'righteous' | 'market' | 'wild';
  kind: 'stolen_bond' | 'escort_vow' | 'wild_shortcut' | 'debt_chain';
  tokenLabel: string;
  boundInstanceId?: string;          // 精确绑定袋中唯一未解封 instanceId，不连坐已有同名叠层
  dueNodeId: string;                 // 若玩家选路错过 dueNodeId 或幕末未结，自动平移至下一必经关口或幕底前强制触发
  visitsRemaining: 1 | 2;
  opponentSilhouetteKey: string;
}

export interface RelicInstance {
  instanceId: string;                // 唯一实例 ID
  id: RelicId;
  stacks: number;                    // 仅解封后合并叠层；只叠弹数/颗数/范围，严禁叠第二乘区
  sealedByChain: boolean;            // true 时完全不生效
  lastTriggerMs: number;
  meltedFormula?: {                  // S2 熔炉当趟临时产物，归山分解，禁入图鉴/公平池
    triggerFrom: RelicId;
    payloadFrom: RelicId;
  };
}

export interface WheelSlot {
  index: SlotIndex;
  artifact: ArtifactInstance | null; // 空槽可暂存灵点但不攻击
  modId: ModId | null;               // 每槽至多 1 枚拓窍（还魂底窍限定仅可装于 Manual 槽）
  chargeMilli: number;               // 0 ~ getSlotCap(slot)
  tier: 0 | 1 | 2 | 3;               // 读取该槽 tierStep 判定（默认 12/24/36，浅口 6/12/18，深渊 18/36/54）
  isManual: boolean;
  /** 丹鼎药童分栏记账（硬约束 wenPills + wuPills <= 3，互不覆盖） */
  wenPills: 0 | 1 | 2 | 3;
  wuPills: 0 | 1 | 2 | 3;
  pillProgressMilli: number;         // 原生溢灵每满 12_000 凝 1 丹，保留余数（满 3 丹时停凝清零）
  /** 运行时固定槽位下标绑定 */
  boundTargetSlotIdx?: SlotIndex;
  /** 附招队列（最多 3 枚，按入队顺序 FIFO 消费，区分香炉青烟与 S3 残剑意） */
  bonusEchoQueue: BonusEchoSource[];
  /** 虹吸灵管专属：目标实际收灵脉冲计数（每 4 拍管径升 1 阶，不改 chargeMilli、不触发 onTierUp） */
  siphonPulseCount?: number;
  lockedUntilFoundation?: boolean;
  sealedMs?: number;                 // 临时封槽硬上限 1500ms
}

export interface RunState {
  runId: string;
  contentVersion: string;
  seed: number;
  mode: 'expedition' | 'short_share' | 'fair_weekly';
  seasonId: SeasonId;
  isFirstRunCurated: boolean;        // 第 1 趟独立 12 节点短图（通关不计入无尽提前首通）
  bodyId: DaoBodyId;
  realm: 'qi' | 'foundation' | 'core';
  actIndex: 1 | 2 | 3;
  endlessFloor: number;              // 0 主线；>=1 无尽问道（敌血封顶第 3 幕精英，不结聚宝盆利）
  activeExtraSeasonAnomaly: SeasonId | null;
  actGraph: ActMapGraph;
  currentNodeId: string;

  /** 三套独立确定性 RNG 游标（切后台/弹道数/看影子绝不互相污染） */
  rngStreams: {
    mapStream: number;
    combatStream: number;
    rewardStream: number;
  };

  slots: [WheelSlot, WheelSlot, WheelSlot, WheelSlot, WheelSlot];
  dantian: DantianState;
  wheelAngleDeg: number;
  activeSlotIndex: SlotIndex;
  lastPlayerDir: 1 | -1 | 0;         // 0=开局未拨前不凝丹；仅玩家有效落定才更新

  gateHp: number;
  gateMaxHp: number;
  scarredHpCapLoss: number;          // 魔胎/燃血本战不可治疗裂痕
  spiritStones: number;
  /** 经济与商道原子账本 */
  economyLedger: {
    runFirstShopDiscountUsed: boolean; // 万宝贵宾令全趟首单 8 折标记
    redPostFreeStealUsed: boolean;     // 《满路红帖》全趟唯一 1 件免费抢货标记
    vaultReceipt: {                    // 《聚宝盆残底》每幕限 1 笔未取回 50 石，进下一幕同一事务返 75 并清空
      depositedAct: 1 | 2;
      principal: 50;
    } | null;
    boughtItemIdsThisNode: string[];   // 同节点禁止买卖套利
    shopFreeRefreshUsedThisNode: boolean;
  };

  omenId: OmenId | null;
  relics: RelicInstance[];
  emberPoolMilli: number;            // 独立余烬池（上限 36_000；仅 player_manual 引爆）
  bagArtifacts: ArtifactInstance[];  // 最多 3 件
  bagMods: ModId[];
  guestModForNextFight: ModId | null;

  worldState: {
    righteous: FactionTriState;
    market: FactionTriState;
    wild: FactionTriState;
    tribulationClouds: number;       // 3 ~ 9 朵可数墨云
    unfinishedAffairs: UnfinishedAffair[]; // 硬上限 2 桩
    righteousGuestSwordNextFight: boolean;
    marketDebtStones: number;
  };

  /** IAA 临时借缘逐位审计（任意字段非零/true 禁入公平榜与好友帖） */
  adBoosts: {
    usedCount: number;               // 单趟上限 2
    keepOneRerollCount: number;
    forgeFreeHoneUsed: boolean;
    borrowedUnownedBody: boolean;
    claimedAdTxIds: string[];        // 幂等事务 ID（防断网重复发奖）
  };

  carryOver: {
    dantianChargeMilli: number;
    manualSealedChargeMilli: [number, number, number, number, number];
    preStakedSlotIdx: SlotIndex | null; // 财修波间预押槽（固定 25 石，每战限 1 次）
    preStakedStones: 0 | 25;
    /** 仅活在夺宝/赌石/心魔当前节点内！任何方式离开该节点强制置 false，未兑现预押原额退石 */
    puzzleLockActive: boolean;
    lastBattleUsedArtifacts: ArtifactId[]; // 上一实战实际用过的至多 3 件法宝
  };
}
```

---

## 三、确定性结算总线、触摸裁决表与防软锁护栏

### 1. 八事件总线与施放来源矩阵
```ts
export type CastKind = 'auto_base' | 'player_manual' | 'free_cast' | 'projection';
export type RotationSource = 'player_drag' | 'system';

export interface BusEvent {
  type:
    | 'onNaturalPulse'
    | 'onTierUp'
    | 'onOverflowPulse'
    | 'onCast'
    | 'onProjectileFire'
    | 'onEnemyHit'
    | 'onEnemyKill'
    | 'onEconomyOrHp';
  originCausalId: number;            // 根脉冲或根玩家命令编号；延迟命中继承（0.35s 延迟按 simTick=2 拍整数调度）
  chainDepth: number;                // 根为 0；硬上限 4
  castKind?: CastKind;
  slotIdx?: SlotIndex;
  amountMilli?: number;
}
```
> 玩家点丹田搬灵、拨盘、长按买灵均为**玩家输入命令**，按 `simTick` 进入模拟循环，不混充总线衍生事件；`projection`（香炉青烟/残剑意）可正常触发命中与击杀事件，但不计入《万剑残谱》25 道主弹道；`free_cast` 复刻/齐射绝不扣原槽（齐射自身规则除外）、双封镜面延迟 2 拍期间原槽新充灵点完整保留。

### 2. 触摸手势唯一裁决表（单次手势只提交 1 个动作）
| 优先级 | 手势判定 | 精确裁决结果 |
|---|---|---|
| **1（最高）** | 手指按下后滑动超过 `8px` | 立即接管玉轮拨转；**立即撤销任何进行中的长按买灵（零扣款）**；松手仅执行 72° 吸附，绝不触发点击施法 |
| **2** | 聚宝财修在未满红封原地按住 `≥400ms`（且未滑超 `8px`） | 浮现「25 灵石」墨印；若随后滑超 `8px` 或触发系统取消/切后台，**零扣款取消**；原地松手扣 25 石填满该槽，**同次松手绝不顺带放招** |
| **3** | 空丹田散修处于「管灵待交棒」态轻点任意外槽 | 优先将管内灵点按目标剩余容量交棒灌入（余量留管内），**同次轻点不触发该槽红封释放** |
| **4** | 原地轻点可释放红封槽 | 触发 `player_manual` 破封 |
| **5** | 原地轻点盘心丹田 | 满灵则放丹田绝技；未满时仅散修触发抽存顶窍 50% 灵点 |
| **独立上屏** | 轻点上半屏敌人 | 打上持久朱砂锁头角标（若玩家单手不点上屏，始终有“离门最近 / 当前露破绽精英”默认目标保底） |

### 3. 机关节点合法首动 & 奖励三选一防软锁
- **机关最差盘面保底**：进心魔前按当前入场盘面校验首破动词（少于 3 招按实展示）；即使玩家全 Auto、全 Manual、仅 1 攻击槽或零灵零石入场，所有机关的首破动作均可通过**基础入流连续攻击打破首扣/首裂纹/首破绽**完成解锁，绝不死锁。
- **奖励三选一可终止枚举算法**：
  1. 先枚举当前 `unlockedRelics` 中所有合法候选（排除已持 `[唯一]`、排除 `focused` 模式下含被禁标签的奇珍）；
  2. 6 个标准引擎标签固定为 `sword | thunder | overflow | seal | market | blood`，每件 `[桥梁]` 奇珍标注 `triggerTag` 与 `payloadTag`；
  3. 依次填充 `slotA`（盘面已有触发源共振；`chaotic` 模式取袋中最少引擎）→ `slotB`（剩余池广谱发现，`focused` 偏好权重 `×1.35`）→ `slotC`（强制排除 `slotA/slotB` 引擎与偏好/第一引擎，优先桥梁与主题件）；
  4. **可终止降级链**：若 `slotC` 候选为空，依次放宽「异系要求」→「偏好/主题约束」→ 仍不足 3 件则按实际合法件数展示（若为 0 件，弹出固定补偿「+35 灵石」），**严禁无终止重抽**。
- **敌人携财与夺宝碎片上限**：原生敌人持唯一共享钱包 `carryStones`（召唤物指针共享母体剩余额度，不复制）；秘境每只原生逃匣最多被 `缚/定` 拽落 `2` 次藤茧/风印碎片。

---

## 四、双轨问道帖（一幕同图短帖 vs 三幕同契周榜）

```ts
/** 1. 好友一幕同图短帖（第 1 趟结算即开放接战！拉新核心入口） */
export interface ShortActShareCard {
  cardId: string;
  contentVersion: string;
  seed: number;
  actIndex: 1 | 2 | 3;               // 第 2/3 幕附统一标准开场境界、血量与盘面模板
  poolPreset: 'S1_STANDARD';
  creatorBodyDisplayId: DaoBodyId;   // 仅作卡片展示！
  creatorOmenId: OmenId | null;
  creatorClouds: number;
  creatorClearTimeMs: number;
  creatorGateHpLeft: number;
  featuredRelics: RelicId[];         // 最多 3 枚（第 1 趟不足 3 枚按实展示）
  highlightTag: string;
  /** 接战者从「已解锁道体 ∪ ['empty_dantian']」中自选（首趟玩家 100% 可接）；凶签改素竹同步减 1 朵墨云 */
  receiverBodyPool: 'UNLOCKED_OR_BASE';
  requireZeroAd: true;
  privateOnFail: true;               // 阵亡私密，仅过关弹出炫耀对比
}

/** 2. 周赛三幕同契公平榜（第 11 趟结算解锁，第 12 趟起可发帖冲榜） */
export type ReplayCommand =
  | { simTick: number; seq: number; nodeId: string; op: 'choose_node'; targetNodeId: string }
  | { simTick: number; seq: number; nodeId: string; op: 'drag'; dir: 1 | -1; teethPassed: number; targetSlotIdx: SlotIndex }
  | { simTick: number; seq: number; nodeId: string; op: 'manual_cast'; slotIdx: SlotIndex }
  | { simTick: number; seq: number; nodeId: string; op: 'dantian_cast'; targetSlotIdx?: SlotIndex }
  | { simTick: number; seq: number; nodeId: string; op: 'long_press_fill'; slotIdx: SlotIndex }
  | { simTick: number; seq: number; nodeId: string; op: 'pre_stake'; slotIdx: SlotIndex }
  | { simTick: number; seq: number; nodeId: string; op: 'lock_target'; enemyUid: number }
  | { simTick: number; seq: number; nodeId: string; op: 'shop_action' | 'reward_pick' | 'affair_choice' | 'omen_swap' | 'puzzle_stop'; optionId: string };

export interface FairWeeklyTicket {
  ticketId: string;
  contentVersion: string;
  seasonId: SeasonId;
  weekId: string;
  seed: number;                      // 派生三套独立 RNG 流
  poolPreset: 'SEASON_FULL';
  lockedBodyId: DaoBodyId;
  lockedOmenId: OmenId;
  /** 由服务端按「该周该种子是否已有登记记录」判定，客户端不可自报 */
  serverVerifiedAttemptKind: 'blind_first' | 'retry';
  requireZeroAd: true;
  forceSlowCruiseOff: true;
  disableVeinContract: true;
  disableMidRunEnlightenmentPool: true;
  /** 完整有向命令流与服务端重放校验哈希（先交卷再回放好友影子） */
  commandLog: ReplayCommand[];
  serverReplayedStateHash: string;
  serverVerifiedClearTimeMs: number;
  serverVerifiedRemainingHp: number;
}
```
