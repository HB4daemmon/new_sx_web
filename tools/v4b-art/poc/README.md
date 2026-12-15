# V4-B 美术与动效方案 PoC 归档（以「镇岳山君」与黏土技能为例）

本目录归档 V4-B 怪物动画路线（方案 1–4）、Blender 宽画框三风格动作对比与黏土潮玩风技能特效 PoC，**尚未接入游戏运行时代码**，不影响 `npm run build:v4b` 图集构建与线上版本。

## 目录索引

- `p1-keypose-juice/`：**方案 1（暂定）** — 顶配原画 4 关键姿态（`pose_walk/charge/smash/hurt.webp`）+ 60fps 程序化 Juice（`demo.html`、`demo.gif`、`sheet.png`、`metrics.json`、`prompts.json`）
- `p2-paper-diorama/`：**方案 2** — 2D 纸片立牌 / 盲盒微缩棋子（`piece.webp`、`demo.html`、`demo.gif`、`sheet.png`、`metrics.json`）
- `p3-layered-rig/`：**方案 3** — 原画 7 部件 60fps 轻量骨骼拼偶（`part_*.webp`、`demo.html`、`demo.gif`、`sheet.png`、`metrics.json`）
- `p4-clay-stopmotion/`：**方案 4** — Blender 3D 刻意抽帧 8 帧黏土定格风（`webp/sm_*.webp`、`demo.html`、`demo.gif`、`sheet.png`、`metrics.json`）
- `vfx-clay/`：**黏土潮玩技能特效 PoC** — 6 件实体黏土特效 WebP（`fx-greatsword/bell/stamp/iceblock/fire-puff/thunder-cloud.webp`）、新旧对比 `vfx_before_after.gif`、六技能连播 `vfx_showcase.gif`、`fx_sheet.png`、`demo.html`、`metrics.json`
- `blender-style-gifs/`：**Blender V3 宽画框三风格动作对比**（`compare_3_styles.gif`、`compare_3_styles_sheet.png`、`style_a/b/c_*.gif`）

## 实测资源消耗对比

| 方案 | 入图集文件 | 游戏 WebP 体积 | 2048² 图集占比 | 生图 API | Blender 渲染 | 端到端耗时 |
|---|---:|---:|---:|---|---:|---:|
| **方案 1 · 原画 4 关键姿态 + 60fps Juice** | 4 张 | 216.7 KiB (`221,916 B`) | 14.06% | `gpt-image-2.6` × 3（并行 `84.7s`） | 0 s | 693.7 s |
| **方案 2 · 2D 纸片立牌 / 微缩棋子** | 1 张 | 75.7 KiB (`77,482 B`) | 5.18% | 0 次 | 0 s | 716.7 s |
| **方案 3 · 原画 7 部件 60fps 骨骼** | 7 件 | 76.7 KiB (`78,516 B`) | 5.48% | 0 次 | 0 s | 1,196.8 s |
| **方案 4 · Blender 8 帧黏土定格** | 8 张 | 220.4 KiB (`225,716 B`) | 28.13% | 0 次 | 61.7 s（6 核） | 768.6 s |
| **黏土技能特效 6 件套（`vfx-clay`）** | 6 张 | 96.5 KiB (`98,806 B`) | 9.38% | `gpt-image-2.6` × 2（并行 `112.6s`） | 0 s | — |
| *对照：现网 Blender V3 42 帧* | *42 张* | *1,677.2 KiB (`1,717,502 B`)* | *147.7%* | *0 次* | *252.3 s（16 核）* | *多轮迭代* |
