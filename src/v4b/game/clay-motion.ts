import { FOX_DASH, LANTERN } from '../core/content.js';
import type { EnemyId } from '../core/ids.js';

/** Behaviour poses. A monster without a sculpted frame for a pose keeps its walk frame and plays the pose procedurally. */
export const CLAY_POSES = ['walk', 'charge', 'smash', 'hurt'] as const;
export type ClayPose = typeof CLAY_POSES[number];
type Motion = 'wing' | 'rush' | 'ritual' | 'shield' | 'siphon' | 'furnace' | 'fall' | 'burrow' | 'tiger' | 'venom' | 'mirror';
export const CLAY_ROSTER = {
  crow: { name: '墨鸦', motion: 'wing', actions: ['扑飞', '收翼蓄势', '俯冲', '失衡掉羽'] },
  fox: { name: '疾风赤狐', motion: 'rush', actions: ['疾走', '伏身蓄势', '赤焰疾冲', '截停翻滚'] },
  banner: { name: '招魂幡主', motion: 'ritual', actions: ['拖幡移步', '竖幡聚符', '挥幡发弹', '盾符震散'] },
  golem: { name: '八卦盾傀', motion: 'shield', actions: ['举盾慢推', '盾面亮纹', '举盾顶撞', '碎盾后仰'] },
  spiritboy: { name: '噬灵童子', motion: 'siphon', actions: ['托钵浮游', '钵口聚灵', '牵丝吸灵', '炸钵回灵'] },
  furnace: { name: '丹炉爆傀', motion: 'furnace', actions: ['捧炉狂奔', '炉腹红热', '抛身炸炉', '跌落或熄火'] },
  lanternGhost: { name: '提灯鬼', motion: 'fall', actions: ['提灯高飞', '灯笼鼓胀', '甩灯俯袭', '爆灯坠地'] },
  burrower: { name: '遁地穿山妖', motion: 'burrow', actions: ['泥包潜行', '土垄抬头', '破土突袭', '出土翻滚'] },
  boss: { name: '镇岳山君', motion: 'tiger', actions: ['虎步', '举杵蓄势', '裂岳重扑', '反噬倒飞'] },
  caveKing: { name: '古窟洞主', motion: 'venom', actions: ['毒雾伏行', '聚蛊读条', '毒雨或蛊丝', '灵障反震'] },
  heartDemon: { name: '本我心魔', motion: 'mirror', actions: ['镜影悬浮', '剪影聚形', '偷师或引劫', '祥雷反噬'] },
} as const satisfies Record<string, { name: string; motion: Motion; actions: readonly string[] }>;
export type ClayMonster = keyof typeof CLAY_ROSTER;

/**
 * The sculpted frames each monster ships, decoupled from behaviour. Agile mobs keep one crisp walk frame and
 * act out every pose with procedural squash, hop and lunge; the bosses keep their signature silhouettes.
 */
export const CLAY_MONSTER_POSES = {
  crow: ['walk'], fox: ['walk'], banner: ['walk'], golem: ['walk'], furnace: ['walk'], spiritboy: ['walk'],
  boss: ['walk', 'charge', 'smash', 'hurt'],
  caveKing: ['walk', 'smash'], heartDemon: ['walk', 'smash'],
  lanternGhost: ['walk', 'smash'], burrower: ['walk', 'smash'],
} as const satisfies Record<ClayMonster, readonly ClayPose[]>;
/** Monsters that fight in the live game. The rest are previewed on the web only. */
export const CLAY_POSE_ROSTER: readonly (ClayMonster & EnemyId)[] =
  ['crow', 'fox', 'banner', 'golem', 'furnace', 'boss', 'caveKing', 'heartDemon', 'spiritboy', 'lanternGhost', 'burrower'];
export const CLAY_PREVIEW_ROSTER = [] as const satisfies readonly ClayMonster[];
export const CLAY_PHASE_BOSSES = ['boss', 'caveKing', 'heartDemon'] as const;
export const isClayMonster = (kind: string): kind is ClayMonster => Object.prototype.hasOwnProperty.call(CLAY_ROSTER, kind);
const hasSecondForm = (kind: string) => (CLAY_PHASE_BOSSES as readonly string[]).includes(kind);
export const clayPoseFrame = (kind: ClayMonster, pose: ClayPose, ascended = false) =>
  `en-${kind.toLowerCase()}-pose-${ascended ? 'rage-' : ''}${pose}`;
/** Texture for a behaviour pose: the sculpted frame when shipped, otherwise the walk frame of the same form. */
export function clayTextureId(kind: ClayMonster, pose: ClayPose, ascended = false) {
  const poses: readonly ClayPose[] = CLAY_MONSTER_POSES[kind];
  return clayPoseFrame(kind, poses.includes(pose) ? pose : 'walk', ascended && hasSecondForm(kind));
}
/** The standing frame used for map signs, previews and the first draw of a monster. */
export const clayBaseFrame = (kind: string) => isClayMonster(kind) ? clayPoseFrame(kind, 'walk') : `en-${kind.toLowerCase()}`;
export const clayFrames = (kind: ClayMonster) => (hasSecondForm(kind) ? [false, true] : [false])
  .flatMap(rage => CLAY_MONSTER_POSES[kind].map(pose => clayPoseFrame(kind, pose, rage)));
/** 27 live combat frames, packed for both web and WeChat. */
export const CLAY_ACTIVE_MONSTER_FRAMES: readonly string[] = [...CLAY_POSE_ROSTER.flatMap(clayFrames), 'en-bat'];
/** Frames for the web motion bench only (none at present: every sculpted monster fights). */
export const CLAY_PREVIEW_ONLY_FRAMES: readonly string[] = CLAY_PREVIEW_ROSTER.flatMap(clayFrames);

type PoseInput = { now: number; kind: EnemyId; frozen: boolean; slow: boolean; breakUntil: number;
  nextActionMs: number; dashUntil: number; hit: boolean; release: boolean; stagger?: boolean };

/** Behaviour only. `hit` is a heavy hit; light hits squeeze the current pose instead of replacing it. */
export function clayPose(input: PoseInput): ClayPose {
  if (input.frozen) return 'walk';
  if (input.stagger || input.hit) return 'hurt';
  if (input.release || input.dashUntil > input.now) return 'smash';
  if (input.breakUntil > input.now ||
      input.kind === 'fox' && !input.slow && input.nextActionMs - input.now <= FOX_DASH.windupMs ||
      input.kind === 'lanternGhost' && input.nextActionMs - input.now <= LANTERN.windupMs) return 'charge';
  return 'walk';
}

const TAU = Math.PI * 2;
const ease = (n: number) => n * n * (3 - 2 * n);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const easeOut = (n: number) => 1 - (1 - n) ** 3;

/**
 * shift: sideways px · lift: px above the ground · rotation: rad · stretch: +wide/−tall squash ·
 * reach: px toward the gate (negative = recoil) · stride: seconds of simulated travel the body lags or leads by,
 * returning to the same offset each step, so the body plants on footfall and catches up while airborne.
 * Pixel values are at the reference scale; the battle view scales them with depth.
 */
export type ClayStep = { shift: number; lift: number; rotation: number; stretch: number; reach?: number; stride?: number };
const STILL = () => ({ shift: 0, lift: 0, rotation: 0, stretch: 0 });

const ramp = (t: number, start: number, end: number) => ease(clamp01((t - start) / (end - start)));
const arc = (u: number) => 4 * u * (1 - u);
const fraction = (n: number) => n - Math.floor(n);

type Gait = { freq: number; plant: number; accent: number; lift: number; shift: number; roll: number; squash: number };
/** Plant is the grounded fraction. Accent borrows time from the following step for a longer leading bound. */
const GAITS: Partial<Record<Motion, Gait>> = {
  tiger:   { freq: 1.68, plant: .49, accent: .08, lift: 19, shift: 5, roll: .047, squash: .084 },
  shield:  { freq: 1.45, plant: .61, accent: .04, lift: 10, shift: 4, roll: .033, squash: .058 },
  venom:   { freq: 1.82, plant: .42, accent: .13, lift: 11, shift: 8, roll: .052, squash: .042 },
  furnace: { freq: 3.05, plant: .37, accent: .11, lift: 12, shift: 5, roll: .073, squash: .067 },
  rush:    { freq: 3.15, plant: .28, accent: .21, lift: 15, shift: 2, roll: .023, squash: .069 },
};

/** One clock for weight transfer and dust. Phase zero is contact, even on the shorter trailing step. */
function footfall(gait: Gait, time: number, uid: number, hot: boolean) {
  const freq = gait.freq * (hot ? 1.32 : 1);
  const pair = 2 * fraction((time * freq + uid * .37) / 2);
  const lead = 1 + gait.accent;
  const side = pair < lead ? 1 : -1;
  const span = 1 + side * gait.accent;
  const u = (side === 1 ? pair : pair - lead) / span;
  return { u, side, duration: span / freq, freq };
}

function walk(motion: Motion, time: number, uid: number, hot: boolean): ClayStep {
  const gait = GAITS[motion];
  if (gait) {
    const { u, side, duration, freq } = footfall(gait, time, uid, hot);
    const air = clamp01((u - gait.plant) / (1 - gait.plant));
    const flight = arc(air);
    // Feet stay put through compression. Transfer weight onto the other side before landing.
    const carry = ease(air);
    const weight = side * (1 - 2 * ramp(u, gait.plant * .65, .94));
    const load = 1 - ramp(u, gait.plant * .18, gait.plant) + ramp(air, .82, 1);
    const height = gait.lift * (side === 1 ? 1 : 1 - 1.8 * gait.accent);
    // The fox lengthens across the bound. The furnace tips under its load. The cave king coils sideways.
    const rush = motion === 'rush';
    const lean = rush ? .062 * flight : motion === 'furnace' ? -.04 * flight : 0;
    const roll = motion === 'venom' ? side * (1 - 2 * ramp(u, .12, .8)) : weight;
    return { shift: gait.shift * weight, lift: height * flight * (hot ? 1.12 : 1),
      rotation: gait.roll * roll + lean, stretch: gait.squash * (load - (rush ? 1.12 : .47) * flight),
      // Centre the lag around zero with a common offset so alternating durations join continuously.
      stride: (carry - u) * duration + gait.plant / (2 * freq) };
  }

  const phase = uid * .37;
  if (motion === 'wing') {
    // One wingbeat carries the crow through a long, quiet bank. No flapping in the glide.
    const u = fraction(time / 1.14 + phase);
    const bank = TAU * (time / 2.28 + phase);
    const rise = ramp(u, 0, .22) - ramp(u, .24, 1);
    const push = arc(clamp01(u / .22));
    return { shift: 11 * Math.sin(bank), lift: 7 + 17 * rise, rotation: .118 * Math.cos(bank) - .04 * push,
      stretch: -.073 * push, reach: 4 * (1 - rise) };
  }
  if (motion === 'ritual') {
    // A slow dragging step. The pole tips after the body has already started to move.
    const u = fraction(time / 1.31 + phase);
    const pull = ramp(u, .08, .41) - ramp(u, .45, .93);
    const trail = ramp(u, .19, .55) - ramp(u, .57, 1);
    return { shift: -3 + 6 * pull, lift: 2 + 12 * pull, rotation: .066 * (pull - 1.7 * trail),
      stretch: .027 * (trail - pull), reach: 4 * trail };
  }
  if (motion === 'burrow') {
    const u = fraction(time / .84 + phase);
    const heave = ramp(u, .14, .45) - ramp(u, .46, .77);
    return { shift: 2 * heave, lift: 5 * heave, rotation: -.055 * heave, stretch: .06 - .11 * heave };
  }
  // The mirror hangs at the crest, the lantern swings around its handle, the child drifts upright.
  const a = TAU * (time / (motion === 'mirror' ? 1.76 : motion === 'fall' ? 2.1 : 1.58) + phase);
  if (motion === 'fall') return { shift: 9 * Math.sin(a), lift: 13 + 9 * Math.sin(a) ** 2,
    rotation: .14 * Math.sin(a - .35), stretch: 0 };
  if (motion === 'mirror') return { shift: 5 * Math.sin(a), lift: 21 - 15 * (.5 + .5 * Math.cos(a)) ** 2,
    rotation: -.048 * Math.sin(a), stretch: .023 * Math.cos(a) };
  return { shift: 4 * Math.sin(a), lift: 10 + 6 * Math.cos(a), rotation: -.035 * Math.sin(a), stretch: 0 };
}

/** Two quick strokes on changing direction, then coast to the other side. */
export function batMotion(time: number, uid: number, reduced: boolean): ClayStep {
  if (reduced) return STILL();
  const pair = 2 * fraction(time / 1.32 + uid * .29);
  const u = fraction(pair), side = pair < 1 ? 1 : -1;
  const dart = ramp(u, .08, .84);
  const beat = arc(clamp01(u / .22)) + .67 * arc(clamp01((u - .26) / .2));
  return { shift: 12 * side * (2 * dart - 1), lift: 14 + 11 * arc(dart) + 4 * beat,
    rotation: .17 * side * arc(dart), stretch: -.056 * beat };
}

/** A short dust window right after a heavy footfall. Pure presentation; reads only the clock. */
export function clayStepDust(pose: ClayPose, time: number, uid: number, kind: ClayMonster,
  frozen: boolean, reduced: boolean, overheat = false) {
  const gait = GAITS[CLAY_ROSTER[kind].motion];
  if (pose !== 'walk' || frozen || reduced || !gait) return { active: false, progress: 0, side: 0 };
  const { u, side, duration } = footfall(gait, time, uid, kind === 'furnace' && overheat);
  const progress = u / Math.min(gait.plant, .17 / duration);
  return progress < 1 ? { active: true, progress, side } : { active: false, progress: 0, side: 0 };
}

type MotionOptions = { overheat?: boolean };
const body = (reach: number, lift: number, rotation: number, stretch: number, shift = 0) =>
  ({ reach, lift, rotation, stretch, shift });

function blend(a: ClayStep, b: ClayStep, t: number): ClayStep {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return body((a.reach ?? 0) * (1 - t) + (b.reach ?? 0) * t, a.lift * (1 - t) + b.lift * t,
    a.rotation * (1 - t) + b.rotation * t, a.stretch * (1 - t) + b.stretch * t, a.shift * (1 - t) + b.shift * t);
}

/** Key silhouettes: reach down the lane, height, tilt, squash, lateral shift. The cast starts where the windup ends. */
const STRIKES = {
  tiger:   { ready: body(-13, 0, -.088, .12, -4),   hit: body(31, 0, .108, .145, 3), arc: 16 },
  shield:  { ready: body(-8, 0, -.065, .036),       hit: body(22, 0, .083, .07), arc: 2 },
  venom:   { ready: body(-9, 3, -.135, .088, -8),   hit: body(19, 4, .12, -.065, 10), arc: 6 },
  mirror:  { ready: body(-7, 27, -.06, -.075, 3),   hit: body(23, 5, .092, .054, -7), arc: 0 },
  rush:    { ready: body(-10, 0, .061, .155),       hit: body(28, 6, .085, .095), arc: 4 },
  furnace: { ready: body(-4, 0, -.08, .097),        hit: body(21, 0, .18, .13), arc: 23 },
  ritual:  { ready: body(5, 17, .107, -.065, 4),    hit: body(-16, 8, -.148, .075, -4), arc: 1 },
  wing:    { ready: body(-6, 21, -.12, -.06),       hit: body(19, -11, .115, .06), arc: 0 },
  fall:    { ready: body(-6, 24, -.16, -.073, -5),  hit: body(16, -8, .21, .09, 6), arc: 0 },
  siphon:  { ready: body(-7, 16, -.08, -.05),       hit: body(14, 7, .06, -.08), arc: 0 },
  burrow:  { ready: body(-5, 0, -.045, .117),       hit: body(11, 27, .14, -.1), arc: 0 },
};

/** Gather, suspend, then lock the silhouette just before release. No wall-clock shake on a held cast. */
function windup(motion: Motion, t: number): ClayStep {
  const ready = STRIKES[motion].ready;
  if (motion === 'rush') return blend(STILL(), ready, ramp(t, .52, .94));
  if (motion === 'shield') return blend(STILL(), ready, ramp(t, 0, .56));
  if (motion === 'mirror' || motion === 'wing' || motion === 'fall' || motion === 'siphon') {
    // Draw up from a hover, keeping clear of the ground throughout the cast.
    return blend(body(0, 12, 0, 0), ready, ramp(t, .09, .86));
  }
  if (motion === 'ritual') return blend(body(0, 6, 0, 0), ready, ramp(t, .12, .82));
  if (motion === 'venom') {
    // Coil sideways first, then pull the head back to spit.
    return blend(STILL(), { ...ready, reach: ready.reach * ramp(t, .42, .91) }, ramp(t, .03, .57));
  }
  return blend(STILL(), ready, .68 * ramp(t, 0, .47) + .32 * ramp(t, .66, .94));
}

/** BattleView already tumbles and squeezes on a heavy hit. Add one recoil and catch, without another spin. */
function hurt(motion: Motion, t: number): ClayStep {
  const heavy = motion === 'shield' || motion === 'tiger';
  const roll = motion === 'rush' || motion === 'burrow' || motion === 'fall';
  const back = easeOut(clamp01(t / .29)) * (1 - ramp(t, .42, 1));
  const hit = ramp(t, 0, .18) - ramp(t, .48, .84);
  const catchFoot = ramp(t, .54, .7) - ramp(t, .7, 1);
  const hop = arc(clamp01(t / .7));
  const lift = motion === 'fall' || motion === 'wing' ? -17 * hit : (heavy ? 3 : roll ? 13 : 8) * hop;
  return body(-(heavy ? 11 : 17) * back, lift, -(roll ? .29 : heavy ? .087 : .135) * hit,
    .068 * catchFoot - .032 * hop, motion === 'wing' ? -9 * back : 0);
}

/** Only scale the pose; never change the combat hitbox, target, or simulation time. */
export function clayMotion(pose: ClayPose, time: number, uid: number, frozen: boolean, reduced: boolean,
  kind: ClayMonster = 'boss', actionProgress = 0, ascended = false, options: MotionOptions = {}): ClayStep {
  if (frozen || reduced) return STILL();
  const motion = CLAY_ROSTER[kind].motion;
  const hot = motion === 'furnace' && !!options.overheat;
  if (pose === 'walk') return walk(motion, time, uid, hot);
  const t = clamp01(actionProgress);
  if (pose === 'charge') {
    const ready = windup(motion, t);
    return t < .22 ? blend(walk(motion, time, uid, hot), ready, ramp(t, 0, .22)) : ready;
  }
  if (pose === 'hurt') {
    const step = hurt(motion, t);
    return t < .7 ? step : blend(step, walk(motion, time, uid, hot), ramp(t, .7, 1));
  }

  // Match BattleView's .35 impact hold and the furnace's final approach (only 0 to .35 is played).
  const strike = STRIKES[motion];
  const contact = .35;
  if (t < contact) {
    const u = t / contact;
    const dash = motion === 'rush';
    const punch = blend(strike.ready, strike.hit, dash ? easeOut(u) : ease(u));
    const flight = arc(u);
    const height = motion === 'tiger' && ascended ? 24 : strike.arc;
    return { ...punch, lift: punch.lift + height * flight,
      stretch: punch.stretch - (dash ? .085 : height > 10 ? .19 : .05) * flight };
  }
  // Plant through the first frame after contact. The fox stays low and long until it brakes.
  const hold = motion === 'rush' ? .63 : .46;
  if (t <= hold) return strike.hit;
  const recovery = ramp(t, hold, 1);
  const step = blend(strike.hit, walk(motion, time, uid, hot), recovery);
  const brake = motion === 'rush' ? .065 : -.052;
  return { ...step, stretch: step.stretch + brake * arc(recovery) };
}

/** Seconds the stagger showcase runs after a break or interrupt (the boss's 1.2 s break control). */
export const CLAY_BREAK_SECONDS = 1.2;
/** Landing beats of the break bounce (s), for the dust puffs. */
export const CLAY_BREAK_LANDINGS = [.404, .68] as const;

/** Launch, stick the first landing, then one diminishing rebound. The dizzy stars carry the quiet recovery. */
export function clayBreakMotion(seconds: number, side: number, reduced: boolean): ClayStep {
  if (reduced || seconds >= CLAY_BREAK_SECONDS || seconds < 0) return STILL();
  const [land, settle] = CLAY_BREAK_LANDINGS;
  const spring = land + .052;
  const launch = arc(clamp01(seconds / land));
  const rebound = arc(clamp01((seconds - spring) / (settle - spring)));
  const back = easeOut(clamp01(seconds / .23)) *
    (18 - 14 * ramp(seconds, spring, settle) - 4 * ramp(seconds, settle + .11, CLAY_BREAK_SECONDS));
  const tilt = .16 * ramp(seconds, 0, .14) - .24 * ramp(seconds, spring, settle)
    + .08 * ramp(seconds, settle + .05, 1.13);
  const squash = .09 * (1 - ramp(seconds, 0, .07)) - .047 * launch + .125 * (ramp(seconds, land - .055, land)
    - ramp(seconds, spring, spring + .078)) + .063 * (ramp(seconds, settle - .05, settle) - ramp(seconds, settle, .87));
  return body(-back, 27 * launch + 9 * rebound, side * tilt, squash, side * back * .44);
}

export function clayPreviewState(elapsed: number) {
  const pt = ((elapsed % 3.1) + 3.1) % 3.1;
  if (pt < .88) return { pose: 'walk', progress: pt / .88 } as const;
  if (pt < 1.92) return { pose: 'charge', progress: (pt - .88) / 1.04 } as const;
  if (pt < 2.43) return { pose: 'smash', progress: (pt - 1.92) / .51 } as const;
  return { pose: 'hurt', progress: (pt - 2.43) / .67 } as const;
}
