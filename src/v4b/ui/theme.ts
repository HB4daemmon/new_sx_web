// Shared colors for the jade, gold and cinnabar cartoon interface.
export const FONT_KAI = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';
export const FONT_SANS = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';

export type Theme = 'cartoon' | 'clay';
export const THEME_KEY = 'v4b:theme';
export const themeName = { cartoon: 'Q版卡通', clay: '黏土潮玩' };
const cartoon = {
  ink: '#123044',
  night: '#185464',
  nightIn: '#176276',
  nightLine: '#358588',
  paper: '#fff3d5',
  paperHi: '#fffff1',
  gold: '#ffeb89',
  goldBtn: '#ffbc27',
  cinnabar: '#ff4b32',
  cinnabarDeep: '#c92b23',
  mist: '#b2e1e2',
  mistText: '#e7fffa',
  warn: '#ffb37a',
  jadeShield: '#84fbff',
};
const ceramic: typeof cartoon = {
  ink: '#24484c', night: '#214e51', nightIn: '#235f65', nightLine: '#528e84',
  paper: '#fff3db', paperHi: '#fffaf0', gold: '#ffe59a', goldBtn: '#efb556',
  cinnabar: '#da5136', cinnabarDeep: '#a33623', mist: '#aed6cc', mistText: '#edfff9',
  warn: '#ffc593', jadeShield: '#a7ffe7',
};

// One Pixi stage per game. Change the live palette only when the replacement atlas is ready.
export let C = cartoon;
export let clay = false;
export function setTheme(theme: Theme) {
  clay = theme === 'clay';
  C = clay ? ceramic : cartoon;
}

/** Index = tier (0 empty, 1 青瓷, 2 哑金, 3 朱砂). */
export const TIER = ['#568493', '#24efb5', '#ffd32e', '#ff492a'] as const;
export const TIER_DARK = ['#23516a', '#0c957f', '#d6800b', '#b02c2d'] as const;

/** Category shapes also appear on the corresponding color-coded cards: 素玉 plain disc, 刻纹 engraved ring, 八角古篆 octagon, 竹纹 bamboo slip. */
export type Form = 'plain' | 'engraved' | 'octagon' | 'bamboo';

export const hex = (css: string): number => parseInt(css.slice(1), 16);

/** Component metrics (logical px, 360-wide stage). */
export const M = {
  gutter: 12,
  panelRadius: 18,
  panelInset: 2,
  hardShadow: 3,
  btnH: 44,
  btnRadius: 19,
  cardW: 104,
  cardH: 132,
  nodeR: 21,
  stampIn: 0.12, // s: seal slams from 1.6x to 1x
  stampScale: 1.6,
} as const;

/** Motion timings (s). */
export const T = {
  liftWheel: 0.21,
  cardRise: 0.19,
  bannerIn: 0.15,
  mapScroll: 0.39,
  nodePulse: 1.4,
} as const;
