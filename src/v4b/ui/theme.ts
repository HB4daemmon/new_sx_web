// Shared colors for the jade, gold and cinnabar clay interface.
export const FONT_KAI = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';
export const FONT_SANS = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif';

export const C = {
  ink: '#24484c', night: '#214e51', nightIn: '#235f65', nightLine: '#528e84',
  paper: '#fff3db', paperHi: '#fffaf0', gold: '#ffe59a', goldBtn: '#efb556',
  cinnabar: '#da5136', cinnabarDeep: '#a33623', mist: '#aed6cc', mistText: '#edfff9',
  warn: '#ffc593', jadeShield: '#a7ffe7',
};

/** Index = tier (0 empty, 1 青瓷, 2 哑金, 3 朱砂). */
export const TIER = ['#568493', '#24efb5', '#ffd32e', '#ff492a'] as const;
export const TIER_DARK = ['#23516a', '#0c957f', '#d6800b', '#b02c2d'] as const;
/** 被动 8 阶及以上：朱色环加金色描边双线与流光（只用于表现）。 */
export const TIER_APEX = { ring: '#ff492a', edge: '#ffe16a', glint: '#fffbe0' } as const;
/** 被动「势」小方印、星位与玉质斜面（黏土）。 */
export const PASSIVE_TONE = {
  seal: '#1fae8c', sealEdge: '#d9ffe9', star: '#ffc93a', starOff: '#f3e2b0', bevel: '#9ef3d6', warn: '#ff5a32',
} as const;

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
