import { FOX_DASH } from '../core/content.js';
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
  ['crow', 'fox', 'banner', 'golem', 'furnace', 'boss', 'caveKing', 'heartDemon'];
export const CLAY_PREVIEW_ROSTER = ['spiritboy', 'lanternGhost', 'burrower'] as const satisfies readonly ClayMonster[];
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
/** 22 live combat frames, packed for both web and WeChat. */
export const CLAY_ACTIVE_MONSTER_FRAMES: readonly string[] = [...CLAY_POSE_ROSTER.flatMap(clayFrames), 'en-bat'];
/** 5 frames for the web motion bench only. */
export const CLAY_PREVIEW_ONLY_FRAMES: readonly string[] = CLAY_PREVIEW_ROSTER.flatMap(clayFrames);

type PoseInput = { now: number; kind: EnemyId; frozen: boolean; slow: boolean; breakUntil: number;
  nextActionMs: number; dashUntil: number; hit: boolean; release: boolean; stagger?: boolean };

/** Behaviour only. `hit` is a heavy hit; light hits squeeze the current pose instead of replacing it. */
export function clayPose(input: PoseInput): ClayPose {
  if (input.frozen) return 'walk';
  if (input.stagger || input.hit) return 'hurt';
  if (input.release || input.dashUntil > input.now) return 'smash';
  if (input.breakUntil > input.now ||
      input.kind === 'fox' && !input.slow && input.nextActionMs - input.now <= FOX_DASH.windupMs) return 'charge';
  return 'walk';
}

const TAU = Math.PI * 2;
const ease = (n: number) => n * n * (3 - 2 * n);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const easeOut = (n: number) => 1 - (1 - n) ** 3;

/**
 * shift: sideways px · lift: px above the ground · rotation: rad · stretch: +wide/−tall squash ·
 * reach: px toward the gate (negative = recoil) · stride: seconds of simulated travel the body lags or leads by,
 * zero over each step, so a stomping body plants on footfall and catches up while airborne.
 * Pixel values are at the reference scale; the battle view scales them with depth.
 */
export type ClayStep = { shift: number; lift: number; rotation: number; stretch: number; reach?: number; stride?: number };
const STILL = () => ({ shift: 0, lift: 0, rotation: 0, stretch: 0 });

/** Asymmetric stomp keys: [u, lift, stretch, swagger] (lift/swagger normalised, stretch normalised to the landing squash). */
const STOMP: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0, 0], [.18, 0, .667, -.45], [.33, .55, -.762, .4], [.51, 1, -.2, 1], [.68, .24, -.48, .6],
  [.735, 0, 1, .3], [.88, 0, -.24, -.12], [1, 0, 0, 0]];
const TAKEOFF = .18, LANDING = .735;
function keys(u: number, table: readonly (readonly number[])[], width: number) {
  for (let i = 1; i < table.length; i++) {
    const [q, ...b] = table[i], [z, ...a] = table[i - 1];
    if (u <= q) {
      const f = ease((u - z) / (q - z));
      return a.map((n, j) => n + (b[j] - n) * f);
    }
  }
  return table[table.length - 1].slice(1, width + 1);
}

type Gait = { freq: number; lift: number; shift: number; rotation: number; stretch: number };
/** Steps per second and amplitudes. Boss ≈ 520 ms, golem ≈ 580 ms per weighty stomp. */
const GAITS: Partial<Record<Motion, Gait>> = {
  tiger: { freq: 1.92, lift: 21, shift: 6, rotation: .1, stretch: .115 },
  shield: { freq: 1.72, lift: 11, shift: 4, rotation: .06, stretch: .135 },
  venom: { freq: 2, lift: 14, shift: 6, rotation: .08, stretch: .1 },
  furnace: { freq: 3.4, lift: 12, shift: 9, rotation: .14, stretch: .095 },
  rush: { freq: 3, lift: 15, shift: 4, rotation: .075, stretch: .09 },
};
const OVERHEAT = 1.5;
const gaitFreq = (gait: Gait, overheat: boolean) => gait.freq * (overheat ? OVERHEAT : 1);
const stepCycle = (gait: Gait, time: number, uid: number, overheat = false) => time * gaitFreq(gait, overheat) + uid * .37;

type MotionOptions = { overheat?: boolean };

/** Only scale the pose; never change the combat hitbox, target, or simulation time. */
export function clayMotion(pose: ClayPose, time: number, uid: number, frozen: boolean, reduced: boolean,
  kind: ClayMonster = 'boss', actionProgress = 0, ascended = false, options: MotionOptions = {}): ClayStep {
  if (frozen || reduced) return STILL();
  const motion = CLAY_ROSTER[kind].motion;
  const t = clamp01(actionProgress);
  const arch = Math.sin(t * Math.PI);
  const float = motion === 'wing' || motion === 'mirror' || motion === 'siphon' || motion === 'fall';
  const phase = uid * 1.3;
  if (pose === 'walk') {
    const gait = GAITS[motion];
    if (gait) {
      const overheat = motion === 'furnace' && !!options.overheat;
      const cycle = stepCycle(gait, time, uid, overheat), u = cycle % 1, sign = Math.floor(cycle) % 2 ? -1 : 1;
      const [lift, stretch, swagger] = keys(u, STOMP, 3);
      const air = ease(clamp01((u - TAKEOFF) / (LANDING - TAKEOFF)));
      const boil = overheat ? 1.25 : 1;
      return { shift: sign * Math.sin(u * Math.PI) * gait.shift * boil, lift: lift * gait.lift * (overheat ? 1.15 : 1),
        rotation: sign * swagger * gait.rotation * boil, stretch: stretch * gait.stretch,
        stride: (air - u) / gaitFreq(gait, overheat) };
    }
    if (motion === 'wing') {
      // Quick flap up, long glide down, banking into each drift.
      const u = (time / .78 + uid * .37) % 1, bank = time * TAU / 2.3 + phase;
      const flap = u < .26 ? easeOut(u / .26) : 1 - ease((u - .26) / .74);
      return { shift: 8 * Math.sin(bank), lift: 9 + 13 * flap, rotation: .13 * Math.cos(bank) - .05 * flap,
        stretch: u < .26 ? -.085 * Math.sin(u / .26 * Math.PI) : .035 * Math.sin((u - .26) / .74 * Math.PI) };
    }
    if (motion === 'ritual') {
      // An eerie float: the body sways and the banner lags behind the sway.
      const a = time * 2.6 + phase;
      return { shift: 4.5 * Math.sin(a * .5), lift: 8 + 5 * Math.sin(a), rotation: .09 * Math.sin(a * .5 - .7),
        stretch: .04 * Math.sin(a * 2) };
    }
    if (float) {
      const a = time * 3.4 + phase;
      return { shift: 6 * Math.sin(a * .5), lift: 11 + 7 * Math.sin(a), rotation: .085 * Math.cos(a * .5),
        stretch: .055 * Math.sin(a * 2 + .6) };
    }
    const a = time * 5 + phase;
    return { shift: 4 * Math.sin(a), lift: 2.5 * (.5 + .5 * Math.sin(a * 2)), rotation: .03 * Math.sin(a),
      stretch: .07 * Math.sin(a * 2 + 1.2) };
  }
  if (pose === 'charge') {
    if (motion === 'rush') {
      // Stand alert, then a sleek low coil over the final ~120 ms of the windup before the dash.
      const coil = ease(clamp01((t - .75) / .25));
      const a = time * 9 + phase;
      return { shift: .8 * Math.sin(a * 3) * coil, lift: 2 * Math.abs(Math.sin(a)) * (1 - coil),
        rotation: .05 * coil, stretch: .03 * Math.sin(a * 2) * (1 - coil) + .16 * coil, reach: -4 * coil };
    }
    if (motion === 'shield') {
      // The shield face lights up; the body braces instead of crouching.
      const a = time * 18 + phase;
      return { shift: .8 * Math.sin(a), lift: 0, rotation: -.035 * t, stretch: .035 * t };
    }
    if (motion === 'ritual') {
      const a = time * 2.6 + phase;
      return { shift: 3 * Math.sin(a * .5) + .8 * Math.sin(time * 31) * t, lift: 9 + 7 * t + 2 * Math.sin(a),
        rotation: -.07 * ease(t), stretch: -.06 * t, reach: -5 * t };
    }
    // Tension climbs with the read bar; the clock keeps a tremor alive when the progress is pinned.
    const a = TAU * (4 * t + 8 * t * t) + time * (10 + 14 * t) + phase;
    const jitter = (motion === 'furnace' ? 2 : 1.2) + 2.2 * t * t;
    const stretch = Math.min(.15, .06 + .075 * t + (ascended ? .015 : 0) - .03 * Math.sin(3 * Math.PI * t) * (1 - t));
    return { shift: jitter * Math.sin(a), lift: (float ? 5 : 0) + .5 * jitter * Math.cos(a * 1.08),
      rotation: .065 * t + .012 * Math.cos(a), stretch };
  }
  if (pose === 'smash') {
    // Strike out, then settle smoothly back to zero so the return to walk never snaps.
    const lunge = t < .35 ? easeOut(t / .35) : 1 - ease((t - .35) / .65);
    const reach = motion === 'rush' ? 26 : motion === 'tiger' ? 22 : motion === 'wing' ? 16 : motion === 'furnace' ? 14 :
      motion === 'shield' ? 12 : motion === 'venom' ? 10 : motion === 'ritual' ? -10 : 6;
    const impact = Math.max(0, t - .35);
    const settle = 1 - ease(clamp01((t - .35) / .65));
    const stretch = (t < .35 ? -.11 * Math.sin(t / .35 * Math.PI / 2) : .11 * Math.exp(-4 * impact) * Math.cos(14 * impact)) *
      (motion === 'rush' ? -1.3 : 1) * (t < .35 ? 1 : settle);
    return { shift: 0, reach: reach * lunge,
      lift: (motion === 'burrow' ? 24 : motion === 'wing' ? -10 : motion === 'tiger' ? ascended ? 21 : 10 :
        motion === 'rush' ? 6 : 5) * arch,
      rotation: motion === 'ritual' ? -.14 * lunge :
        (motion === 'tiger' ? .1 : motion === 'rush' ? .08 : .04) * arch - .05 * Math.exp(-6 * impact) * Math.sin(18 * impact) * settle,
      stretch };
  }
  const hop = Math.sin(Math.PI * Math.min(1, t / .62)), settle = Math.max(0, t - .62) / .38;
  return { shift: 0, reach: -9 * Math.sin(Math.min(1, t * 2.2) * Math.PI / 2) * (1 - settle),
    lift: motion === 'fall' ? -20 * arch : 9 * hop + 3 * Math.abs(Math.sin(settle * Math.PI * 2)) * (1 - settle),
    rotation: (motion === 'fall' || motion === 'rush' || motion === 'shield' ? -.3 : -.12) * arch +
      .04 * Math.sin(t * 22) * (1 - t),
    stretch: .075 * arch + .06 * Math.cos(t * 30) * Math.exp(-5 * t) };
}

/** Crisp flutter with a zig-zag dart, distinct from the crow's glide. The bat keeps its single painted frame. */
export function batMotion(time: number, uid: number, reduced: boolean): ClayStep {
  if (reduced) return STILL();
  const beat = Math.sin(time * TAU * 7 + uid);
  const zig = (time * .9 + uid * .29) % 1, dart = zig < .5 ? zig * 4 - 1 : 3 - zig * 4;
  return { shift: 10 * Math.sign(dart) * Math.abs(dart) ** .6, lift: 20 + 3 * beat + 5 * Math.abs(Math.sin(time * 2.8 + uid)),
    rotation: .13 * Math.cos(zig * TAU) + .04 * beat, stretch: .07 * beat };
}

/** Seconds the stagger showcase runs after a break or interrupt (the boss's 1.2 s break control). */
export const CLAY_BREAK_SECONDS = 1.2;
/** [s, back, jump, tilt, w, h], after the Scheme 1 break bounce (p1-keypose-juice), compressed to the 1.2 s control. */
const BREAK: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 1.09, .89], [.058, 15, 13, .12, .91, 1.09], [.187, 43, 42, .155, 1.02, 1], [.302, 41, 23, .135, .96, 1.02],
  [.404, 39, 0, .095, 1.115, .87], [.542, 21, 15, -.125, .95, 1.055], [.68, 8, 0, -.092, 1.07, .946],
  [.791, 10, 5, .05, .99, 1.01], [.916, 7, 0, .022, 1.022, .98], [1.05, 3, 1, -.02, 1, 1.01], [1.2, 0, 0, 0, 1, 1]];
/** Landing beats of the break bounce (s), for the dust puffs. */
export const CLAY_BREAK_LANDINGS = [.404, .68] as const;

/** Launched back and up, spun, squashed on landing, then a small rebound. Ends exactly at rest. */
export function clayBreakMotion(seconds: number, side: number, reduced: boolean): ClayStep {
  if (reduced || seconds >= CLAY_BREAK_SECONDS || seconds < 0) return STILL();
  const [back, jump, tilt, w, h] = keys(seconds, BREAK, 5);
  return { shift: side * back * .18, reach: -back * .42, lift: jump * .62, rotation: side * tilt, stretch: (w - h) / 2 };
}

/** A short dust window right after a heavy footfall. Pure presentation; reads only the clock. */
export function clayStepDust(pose: ClayPose, time: number, uid: number, kind: ClayMonster,
  frozen: boolean, reduced: boolean, overheat = false) {
  const gait = GAITS[CLAY_ROSTER[kind].motion];
  if (pose !== 'walk' || frozen || reduced || !gait) return { active: false, progress: 0, side: 0 };
  const hot = overheat && kind === 'furnace';
  const cycle = stepCycle(gait, time, uid, hot);
  if (cycle < LANDING) return { active: false, progress: 0, side: 0 };
  const since = ((cycle % 1) - LANDING + 1) % 1;
  const freq = gaitFreq(gait, hot);
  const progress = since / (freq * Math.min(.24, .62 / freq));
  if (progress >= 1) return { active: false, progress: 0, side: 0 };
  return { active: true, progress, side: Math.floor(cycle - since) % 2 ? -1 : 1 };
}

export function clayPreviewState(elapsed: number) {
  const pt = ((elapsed % 3.1) + 3.1) % 3.1;
  if (pt < .88) return { pose: 'walk', progress: pt / .88 } as const;
  if (pt < 1.92) return { pose: 'charge', progress: (pt - .88) / 1.04 } as const;
  if (pt < 2.43) return { pose: 'smash', progress: (pt - 1.92) / .51 } as const;
  return { pose: 'hurt', progress: (pt - 2.43) / .67 } as const;
}
