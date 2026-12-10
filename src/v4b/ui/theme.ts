// 墨焰国漫 design tokens for V4 方案 B (see docs/shanhai/v4/09_PLAN_B_DEV.md「风格规范」). Renderer-agnostic:
// colors are CSS hex strings, plus numeric 0xRRGGBB variants for Pixi. Tier colors ONLY mean charge tier.

export const FONT_KAI = '"STKaiti","KaiTi","Kaiti SC","Noto Serif SC",serif';
export const FONT_SANS = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';

export const C = {
  ink: '#14111d',
  night: '#1c1628',
  nightIn: '#2b2236',
  nightLine: '#5b4c70',
  paper: '#efe6d2',
  paperHi: '#fff3dc',
  gold: '#ffe9b8',
  goldBtn: '#e9b23c',
  cinnabar: '#d8322a',
  cinnabarDeep: '#b81f22',
  mist: '#cfc4df',
  mistText: '#d9cfe8',
  warn: '#ff9b7a',
  jadeShield: '#8fe6ff',
} as const;

/** Index = tier (0 empty, 1 青瓷, 2 哑金, 3 朱砂). */
export const TIER = ['#5d5866', '#4fc7a0', '#f0b429', '#e8382e'] as const;
export const TIER_DARK = ['#3a3542', '#1f7a5e', '#a8740a', '#9c1a14'] as const;

/** Rarity is shape, never color: 素玉 plain disc, 刻纹 engraved ring, 八角古篆 octagon, 竹纹 bamboo slip. */
export type Form = 'plain' | 'engraved' | 'octagon' | 'bamboo';

export const hex = (css: string): number => parseInt(css.slice(1), 16);

/** Component metrics (logical px, 360-wide stage). */
export const M = {
  gutter: 12,
  panelRadius: 12,
  panelInset: 2,
  hardShadow: 3,
  btnH: 44,
  btnRadius: 10,
  cardW: 104,
  cardH: 132,
  nodeR: 17,
  stampIn: 0.12, // s: seal slams from 1.6x to 1x
  stampScale: 1.6,
} as const;

/** Motion timings (s). */
export const T = {
  liftWheel: 0.35,   // wheel slides up 10% between waves
  cardRise: 0.28,
  bannerIn: 0.15,
  mapScroll: 0.6,
  nodePulse: 1.4,
} as const;
