import type { ImpactKind } from './effects.js';

// scale = multiple of the impact size, max = width cap (px), lift = fraction of size above the contact point,
// anchorY = the texture row that sits on the (lifted) contact point.
export const CLAY_IMPACTS = {
  ring: { id: 'fx-clay-ring', scale: 1.6, max: 130, lift: 0, anchorY: .5 },
  slash: { id: 'fx-clay-slash', scale: 1.72, max: 138, lift: .08, anchorY: .5 },
  fire: { id: 'fx-clay-fire-puff', scale: 1.28, max: 108, lift: .06, anchorY: .84 },
  lightning: { id: 'fx-clay-thunder-cloud', scale: 1.42, max: 128, lift: 0, anchorY: .5 },
  bell: { id: 'fx-clay-bell', scale: 1.08, max: 116, lift: .42, anchorY: .54 },
} as const satisfies Record<ImpactKind, { id: string; scale: number; max: number; lift: number; anchorY: number }>;
export const CLAY_IMPACT_FRAMES = Object.values(CLAY_IMPACTS).map(({ id }) => id);

/** The thunder cloud always hovers this far above the struck enemy; the bolt in effects.ts starts from it. */
export const thunderCloudLift = (size: number) => Math.max(66, Math.min(92, size * 1.15));

const sat = (v: number) => Math.max(0, Math.min(1, v));
// Overshooting entrance used by the vfx-clay PoC.
const pop = (v: number) => 1 + (v - 1) ** 2 * (2.6 * v - 1);

export function clayImpactPose(kind: ImpactKind, size: number, progress: number, seed: number, reduced: boolean) {
  const effect = CLAY_IMPACTS[kind];
  const t = sat(progress);
  const enter = reduced ? 1 : pop(sat(t * 5));
  let width = Math.max(28, Math.min(effect.max, size * effect.scale)) * enter;
  const alpha = sat((1 - t) / .47);
  let lift = Math.min(105, size * effect.lift);
  let rotation = reduced ? 0 : Math.sin(seed) * .06 * (1 - t);
  let kick = reduced ? 0 : .12 * Math.exp(-5 * t) * Math.cos(18 * t);
  let scaleX = 1 + kick, scaleY = 1 - kick;
  switch (kind) {
    case 'bell':
      rotation = reduced ? 0 : .16 * Math.sin(t * 24) * (1 - t);
      kick = reduced ? 0 : .18 * Math.exp(-4 * t) * Math.cos(22 * t);
      scaleX = 1 + kick; scaleY = 1 - kick;
      break;
    case 'lightning': {
      width = Math.max(56, Math.min(134, size * 1.7)) * enter;
      lift = thunderCloudLift(size);
      const breathe = reduced ? 0 : Math.sin(t * 18);
      scaleX = 1 + .08 * breathe; scaleY = 1 - .035 * breathe;
      rotation = reduced ? 0 : .038 * Math.sin(t * 15 + seed);
      break;
    }
    case 'fire': {
      const sway = reduced ? 0 : Math.sin(t * 15 + seed);
      rotation = reduced ? 0 : .15 * Math.sin(t * 14 + seed);
      scaleX = 1 - .11 * sway; scaleY = 1 + .14 * sway;
      break;
    }
    case 'slash': {
      const side = Math.sin(seed) < 0 ? -1 : 1;
      rotation = reduced ? 0 : side * .48;
      const sweep = reduced ? 0 : Math.sin(Math.PI * t);
      scaleX = 1 + .16 * sweep; scaleY = 1 - .06 * sweep;
      break;
    }
  }
  return { width, scaleX, scaleY, alpha, lift, rotation, anchorY: effect.anchorY };
}
