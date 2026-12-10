# 《随时修仙》V4 方案 B 开发计划：纯 Linux 闭环直出微信小游戏

> 状态：**开发中（2026-12-10 立项）**。用户拍板走方案 B：不用 Cocos，**纯 TS 脱引擎核心 + 轻量 2D WebGL（PixiJS v8）+ Node 自动合图 + `PlatformAdapter` + `dist-wxgame/` + `miniprogram-ci`**，从写代码到上传微信体验版全部在 Linux 上完成。
> 基线：B 版「墨焰聚灵」（`src/v4b/`，见 [04_DEMO_B.md](04_DEMO_B.md)）。规则以 [05](05_CORE_SYSTEM_ARCHITECTURE.md) / [06](06_IN_OUT_SYSTEMS_SPEC.md) / [07](07_CORE_CONTENT_DESIGN_V1.md) 为准；里程碑对应 [08](08_WECHAT_MINIGAME_PLAN.md) 的 M0/M1 和 M3 的发版链路，但把 Cocos 壳换成 WebGL + 小游戏适配层。

## 分工

| 角色 | 负责 |
|---|---|
| Claude（编排） | 拆任务、定接口与 id 契约、前端风格（配色、组件、版式、动效节奏、美术生成）、集成、验收 |
| Gemini 4 Neon | 全部面向玩家的文案：`src/v4b/content/copy.ts` |
| GPT 6.2 Sol | 复杂代码逻辑：确定性内核、局内外状态机、渲染层、平台适配、构建与发版链路 |
| GPT 6.2 Astra | 代码 review（每个阶段结束后一轮，问题回给 Sol 修） |

## 目录（沿用 `src/v4b/`，不动 A 版 `src/v4/`）

```text
src/v4b/
├── core/        # 纯 TS，零 DOM / 零引擎：整数毫点单拍总线、3 套 RNG 流、内容表、RunState/ProfileState、节点状态机、败因诊断
│   └── ids.ts   # 全仓共享的内容 id 契约（Claude 维护；core、copy、ui 都只认这里的 id）
├── content/
│   ├── copy-schema.ts  # 文案结构类型（Claude 维护）
│   └── copy.ts         # 文案正文（Neon 维护）
├── platform/    # PlatformAdapter：types.ts / web-mock.ts / wxgame.ts（存储、音频、震动、安全区、触摸、生命周期、激励视频占位、分享占位）
├── render/      # PixiJS v8 渲染层：图集精灵、Shader 白闪/冰冻/置灰、粒子、文字
└── ui/          # 场景与交互：标题、行前卦签、三幕路线图、战斗、事件节点、三选一、结算（败因诊断单）
```

构建产物：`dist-v4b/`（网页试玩，端口 4176）与 `dist-wxgame/`（微信小游戏工程，`game.js` + `game.json` + `project.config.json`），都不入库。

## 里程碑与验收

### P1 · 确定性内核 + 首趟 12 节点（headless）
- 整数毫点（`1 灵点 = 1000`），每拍 `0.25s`，`slotCap / tierStep` 覆盖，单拍 5 步结算，四类施放分账，「作废」单列，守恒恒等式每拍可审计。
- 境界入流 `3.0 / 3.5 / 4.5 点/拍` 与红线 `18 / 21 / 27 点/秒`；Auto 顶窍每 2 拍出招、离顶衰减；红封、悬封匣、回流底、破封口、浅口、深渊、双溢、锁灵封、倒扣葫口。
- 三套独立 RNG 流（`mapStream / lootStream / combatStream`），同种子 + 同命令流 ⇒ 同终态哈希。
- 首趟 12 节点三幕（07 §一.1）、空丹田散修 B1、跳过（+15 灵石）、未了事 1 桩、3 朵墨云渡劫、败因诊断 2–3 条、共鸣微标。
- 局外档案 `ProfileState`（版本号 + 迁移）、单趟 `RunState` 节点级原子存档；第 1 趟结算解锁首批 6 卦签 / 6 拓窍 / 6 奇珍，第 2 趟起可抽卦签。
- 单测：07 §五 四组脉冲账本逐行复现、玉瓢 3 算例、守恒红线、红线截断、确定性重放；`bot` 首趟 0 广告可通。

### P2 · 平台适配 + 构建链（与 P1 并行）
- `PlatformAdapter` 三实现；esbuild 打 web 与 wxgame 两个目标；Pixi v8 小游戏 DOMAdapter。
- Node 合图脚本：`assets/v4b/*.webp` → 图集（≤ 2048²）+ 帧表，构建时生成。
- `dist-wxgame/` 工程可被 `miniprogram-ci` 打包校验；主包体积报告，目标 `< 2.5 MB`。
- 发版脚本 `scripts/wx-upload.mjs`：appid 与私钥只从环境变量 / 被忽略的本地文件读取，不入库。

### P3 · WebGL 渲染与全流程 UI
- 战斗画面移植到 Pixi（≤ 10 DrawCall 目标；白闪、冰冻改 Shader，去掉每图 3 份离屏 Canvas）。
- 新增场景：行前卦签、三幕路线图、事件节点、三选一（含跳过与共鸣微标）、败因诊断结算、下趟解锁实物。
- 前端风格按本文「风格规范」。

### P4 · Review、单测、Playwright 验收
- Astra review → Sol 修 → 再审直至无 P0/P1。
- `node --test tests/v4b/*.test.mjs` 全绿；Playwright 跑网页端整趟三幕 + 小游戏包在 `wx` 模拟层下启动、触摸、存档。

## 风格规范（前端）

墨焰国漫：暗底高对比，粗墨描边、两阶硬边平涂，不做渐变塑料感。

| 令牌 | 值 | 用途 |
|---|---|---|
| `ink` | `#14111d` | 描边、底色 |
| `night` | `#1c1628` / `#2b2236` | 面板底 / 面板内层 |
| `paper` | `#efe6d2` / `#fff3dc` | 卡面、气泡 |
| `gold` | `#ffe9b8` / `#e9b23c` | 标题字 / 主按钮 |
| `cinnabar` | `#d8322a` / `#b81f22` | 主行动按钮、印章、红封 |
| 阶色 | 青 `#4fc7a0` · 金 `#f0b429` · 朱 `#e8382e` | **只表示充能阶数**，不用于稀有度 |
| 形制 | 素玉 / 刻纹 / 八角古篆 / 竹纹 | 稀有度只靠形制区分 |
| 标题字 | 楷体栈 `STKaiti, KaiTi, Kaiti SC, Noto Serif SC` | 标题、印章、节点名 |
| 正文字 | `PingFang SC, Noto Sans SC, Microsoft YaHei` | 说明、数值 |

- **面板**：外层 `ink` 圆角 12 + 内层 `night` 偏移 2px，硬阴影向下 3px；不用模糊阴影。
- **按钮**：主行动 `cinnabar` 底 + `paper` 字；次要 `#cfc4df` 底 + `ink` 字；高度 ≥ 44 逻辑像素。
- **印章**：方印朱底白字，入场 0.12s 由 1.6 倍砸到 1 倍 + 轻震屏。
- **路线图**：竖向卷轴，三幕自下而上，节点为墨圈印记，已走过的路径是实墨线，未走的是虚线，分岔用两枚并列印记；墨云以可数的朵数画在顶部天空。
- **零伤害飘字、零教学弹窗**：引导一律用就地气泡（已有 `bubble` 样式）。

## 实现口径（开发中拍板，补充 05–07 未写死的数值）

| 事项 | 口径 |
|---|---|
| 07 账本 2 起点 | 表中初态按「热身一拍后的快照」处理；`5.25 点/拍` 视为筑基红线四拍均值，截断按 `21 点/模拟秒` 执行 |
| 07 账本 4 起点 | 二阶 24 点悬封匣是人工算例初态；运行时跨战只保留满三阶红封，二阶清零 |
| 散修筑基后溢渡微流 | 回收量 = `min(本拍原本要作废的量, 本拍总溢量 × 10%)`，具名常量 |
| 雷骨短拨余劲 | 每层折 `1` 点，计入当秒新生红线，具名常量 |
| 机关首动兜底 | 心魔破绽窗内点心魔本体、夺宝点目标匣、赌石点目标石，均算合法首动；任何开局都有解 |
| 坏档 | 路线与图不符、版本不符即丢弃本趟、保留局外档案；更高版本的档案原样保留，本次以内存档游玩 |
| 渲染帧与模拟 | 战斗与单趟共用整数微秒时钟，任意帧切分得到同一终态哈希 |
| 重甲减伤 | 未破甲的轻击只保留 `15%`（`ARMOR_CHIP`，回到 B 版 Demo 的手感取向）。单测约束：完全不操作必须在第 2–3 幕失败，脚本机器人必须通关 |

## 当前进度

| 阶段 | 状态 |
|---|---|
| P1 确定性内核 | 完成，经两轮 review 修复；70 项单测 |
| P2 平台适配 + 构建链 | 完成，经一轮 review 修复；微信主包 2.11 MiB |
| P3 WebGL 渲染与全流程 UI | 完成；网页 `index.html` 为新版，旧 Canvas2D Demo 移至 `legacy.html` |
| P4 验收 | 73 项单测；微信模拟层、网页入口、整趟 12 节点触摸流程、存档恢复、UI 防误触与长会话 GL 缓冲、三档视口 17 画面截图全部通过 |
| 终审 | Codex 额度用尽、astra 下线后，按用户安排由 Claude 负责：两轮独立子代理 review。修复不操作也能通关、法宝袋满丢件（改为拒绝并就地提示）、Pixi 大图形 GL 缓冲泄漏（UI 图形统一强制合批）、存储写入异常卡死、微信产物降到 es2019、调试调速仅 `?debug=1` 可用、启动 seed 只用于首局、只读档案下本会话进度可延续、跨场景连点穿透等 |

运行：`npm run dev:v4b`（4176）· `npm run test:v4b` · `npm run test:v4b:e2e` · `npm run test:v4b:screens` · `npm run build:wxgame` · `npm run wx:check` · `npm run test:wxgame`。上传体验版：`node scripts/wx-upload.mjs --preview`，凭据见 `tools/wx-ci/README.md`（appid 与私钥只放环境变量或被忽略的 `var/wx-ci/`）。

真机未验证：iOS 静音键出声、线性马达、千元机帧率、真实 `miniprogram-ci` 上传（需要 appid 与上传私钥）。
