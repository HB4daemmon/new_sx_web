// Art styles: each style is a palette for the code-drawn wheel/UI plus a folder of generated sprites.

export type StyleId = 'guochao' | 'ink' | 'qinglv';

export interface Palette {
  ink: string; paper: string; plaque: string; stone: string; stoneLine: string;
  jade: string; jadeDark: string; jadeLight: string; gold: string; goldDark: string; cinnabar: string;
  empty: string; medal: string; tiers: [string, string, string]; qi: string; qiLight: string;
  line: number; page: string;
}

export interface StyleDef { id: StyleId; name: string; blurb: string; palette: Palette }

export const STYLES: Record<StyleId, StyleDef> = {
  guochao: {
    id: 'guochao', name: '国潮 Q 版', blurb: '已锁定基线：3px 暖墨描边 + 硬边平涂',
    palette: {
      ink: '#3E3228', paper: '#F6F1E6', plaque: '#FBF6EA', stone: '#E9DFC9', stoneLine: '#CDBF9F',
      jade: '#86C9A8', jadeDark: '#4E9C7C', jadeLight: '#C6EAD5', gold: '#E0B040', goldDark: '#A97B1C', cinnabar: '#D2412F',
      empty: '#D8D1C2', medal: '#FCFAF2', tiers: ['#5DBB93', '#E2B23C', '#D8402E'], qi: '#7CCFAE', qiLight: '#DDF5EA',
      line: 3, page: '#2a241e',
    },
  },
  ink: {
    id: 'ink', name: '水墨淡彩', blurb: '新方向：宣纸留白 + 干笔墨线，更“仙”更静',
    palette: {
      ink: '#2B2A28', paper: '#F3EEE2', plaque: '#F7F3E8', stone: '#E6E0D2', stoneLine: '#C9C1AF',
      jade: '#A8CDBD', jadeDark: '#5F8F7D', jadeLight: '#DCEDE4', gold: '#C9A24A', goldDark: '#8E6E25', cinnabar: '#B83A2E',
      empty: '#D9D4C8', medal: '#FAF7EF', tiers: ['#6FAE96', '#C9A24A', '#B83A2E'], qi: '#9FC9BA', qiLight: '#E8F3EE',
      line: 2.4, page: '#22211f',
    },
  },
  qinglv: {
    id: 'qinglv', name: '青绿金碧', blurb: '新方向：宋画石青石绿 + 金线，更显贵气',
    palette: {
      ink: '#1E3846', paper: '#F2E9D3', plaque: '#F7EFDA', stone: '#EADCBB', stoneLine: '#CDB88C',
      jade: '#4FA88B', jadeDark: '#1E6B5A', jadeLight: '#A8D8C6', gold: '#D2A54E', goldDark: '#97702A', cinnabar: '#C8452F',
      empty: '#D6CCB5', medal: '#FBF5E6', tiers: ['#38A383', '#D4A643', '#C8452F'], qi: '#5DB79A', qiLight: '#D3EEE3',
      line: 2.6, page: '#12232c',
    },
  },
};

export const SPRITES = ['bg-path', 'hero', 'en-crow', 'en-bat', 'en-golem', 'en-banner', 'en-boss',
  'ic-sword', 'ic-fire', 'ic-bell', 'ic-greatsword', 'ic-thunder', 'ic-pearl', 'ic-pipe', 'ic-ladle', 'ic-dantian'] as const;

export type Sprites = Partial<Record<string, HTMLImageElement>>;
const cache = new Map<StyleId, Sprites>();

/** Loads a style's sprites; resolves when all settled (missing images fall back to code drawing). */
export function loadStyle(style: StyleId): Promise<Sprites> {
  const hit = cache.get(style);
  if (hit) return Promise.resolve(hit);
  const out: Sprites = {};
  cache.set(style, out);
  return Promise.all(SPRITES.map(id => new Promise<void>(done => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { out[id] = img; done(); };
    img.onerror = () => done();
    img.src = `./assets/v4/${style}/${id}.webp`;
  }))).then(() => out);
}
