import type { ArtId, BodyId, LotId, RelicId, UltId } from './ids.js';

interface ArtDef {
  kind: 'auto' | 'manual';
  conduit?: boolean;
  engine: 'sword' | 'thunder' | 'overflow' | 'seal' | 'blood';
  power: number;
}

export const ART: Record<ArtId, ArtDef> = {
  sword: { kind: 'auto', engine: 'sword', power: 33 },
  fire: { kind: 'auto', engine: 'overflow', power: 38 },
  bell: { kind: 'auto', engine: 'blood', power: 21 },
  greatsword: { kind: 'manual', engine: 'seal', power: 190 },
  thunder: { kind: 'manual', engine: 'thunder', power: 98 },
  pearl: { kind: 'manual', engine: 'seal', power: 45 },
  stamp: { kind: 'manual', engine: 'seal', power: 110 },
  pipe: { kind: 'auto', engine: 'overflow', power: 38, conduit: true },
  ladle: { kind: 'manual', engine: 'overflow', power: 0, conduit: true },
  censer: { kind: 'auto', engine: 'overflow', power: 0, conduit: true },
};

export const BODY: Record<BodyId, UltId> = { sanxiu: 'guiyuan', yaotong: 'jiuzhuan', leigu: 'zixiao' };
export type RelicEngine = ArtDef['engine'] | 'market';
interface RelicDef { engine: RelicEngine; bridge?: RelicEngine; max?: number }
export const RELIC: Record<RelicId, RelicDef> = {
  splitSword: { engine: 'sword', max: 3 },
  prism: { engine: 'sword' },
  pierceFeather: { engine: 'sword' },
  whirlTassel: { engine: 'sword' },
  swordManual: { engine: 'sword' },
  thunderBell: { engine: 'thunder' },
  chimeJade: { engine: 'thunder' },
  thunderCore: { engine: 'thunder' },
  arcRing: { engine: 'thunder', bridge: 'seal' },
  twinChannel: { engine: 'overflow' },
  chainClasp: { engine: 'overflow', max: 3 },
  bridge: { engine: 'overflow' },
  triBell: { engine: 'overflow', bridge: 'sword' },
  volley: { engine: 'seal', max: 1 },
  quakeDrum: { engine: 'seal' },
  abacus: { engine: 'market', bridge: 'overflow' },
  stoneLion: { engine: 'blood', max: 3 },
};

/** Small equipment combinations with a concrete interaction in the core. */
export const RELIC_SETS = [
  { art: 'sword', relics: ['splitSword', 'pierceFeather'] },
  { art: 'thunder', relics: ['thunderCore', 'arcRing'] },
  { art: 'ladle', relics: ['chainClasp', 'volley'] },
] as const satisfies readonly { art: ArtId; relics: readonly RelicId[] }[];

export const LOT_GROUP: Record<LotId, 'plain' | 'double'> = {
  qingshi: 'plain', qingzhuang: 'plain', shunfeng: 'plain', shouzhuo: 'plain',
  jianming: 'double', xiangchi: 'double',
};
