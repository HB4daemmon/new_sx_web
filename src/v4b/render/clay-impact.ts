import type { ImpactKind } from './effects.js';

// scale = multiple of the existing impact size, lift = above the contact point.
export const CLAY_IMPACTS = {
  ring: { id: 'fx-clay-ring', scale: 1.75, lift: 0 },
  slash: { id: 'fx-clay-slash', scale: 2.15, lift: .1 },
  fire: { id: 'fx-clay-fire-puff', scale: 2.05, lift: .53 },
  lightning: { id: 'fx-clay-thunder-cloud', scale: 2.15, lift: 1.1 },
  greatsword: { id: 'fx-clay-greatsword', scale: 1.9, lift: .64 },
  bell: { id: 'fx-clay-bell', scale: 1.38, lift: .3 },
  frost: { id: 'fx-clay-iceblock', scale: 1.45, lift: .25 },
  qinglian: { id: 'fx-clay-qinglian', scale: 1.37, lift: .16 },
  wanfa: { id: 'fx-clay-wanfa', scale: 1.35, lift: .36 },
  stamp: { id: 'fx-clay-stamp', scale: 1.48, lift: .43 },
  venom: { id: 'fx-clay-venom', scale: 1.55, lift: .25 },
} as const satisfies Record<ImpactKind, { id: string; scale: number; lift: number }>;
export const CLAY_IMPACT_FRAMES = Object.values(CLAY_IMPACTS).map(({ id }) => id);

export function clayImpactPose(kind: ImpactKind, size: number, progress: number, seed: number, reduced: boolean) {
  const effect = CLAY_IMPACTS[kind];
  const t = Math.max(0, Math.min(1, progress));
  const peak = reduced ? 1 : .75 + .3 * (1 - (1 - t) ** 3);
  const width = Math.max(28, Math.min(215, size * effect.scale)) * peak;
  const alpha = Math.max(0, Math.min(1, (1 - t) / .47));
  const lift = Math.min(105, size * effect.lift);
  const drop = !reduced && (kind === 'greatsword' || kind === 'stamp') ? (1 - Math.min(1, t * 5)) * 38 : 0;
  return { width, alpha, lift: lift + drop, rotation: reduced ? 0 :
    kind === 'slash' ? (Math.sin(seed) < 0 ? -.42 : .32) : Math.sin(seed) * .08 * (1 - t) };
}
