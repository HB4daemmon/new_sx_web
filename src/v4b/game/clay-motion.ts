import { FOX_DASH } from '../core/content.js';
import type { EnemyId } from '../core/ids.js';

export const CLAY_POSES = ['walk', 'charge', 'smash', 'hurt'] as const;
export type ClayPose = typeof CLAY_POSES[number];
type Motion = 'wing' | 'rush' | 'ritual' | 'shield' | 'siphon' | 'furnace' | 'fall' | 'burrow' | 'tiger' | 'venom' | 'mirror';
export const CLAY_ROSTER = {
  crow: { name: '墨鸦', motion: 'wing', actions: ['扑飞', '收翼蓄势', '俯冲', '失衡掉羽'] },
  fox: { name: '疾风赤狐', motion: 'rush', actions: ['疾走', '伏身闪金光', '赤焰疾冲', '截停翻滚'] },
  banner: { name: '招魂幡主', motion: 'ritual', actions: ['拖幡移步', '竖幡聚符', '挥幡发弹', '盾符震散'] },
  golem: { name: '八卦盾傀', motion: 'shield', actions: ['举盾慢推', '加固正挡', '举盾顶撞', '碎盾后仰'] },
  spiritboy: { name: '噬灵童子', motion: 'siphon', actions: ['托钵浮游', '钵口聚灵', '牵丝吸灵', '炸钵回灵'] },
  furnace: { name: '丹炉爆傀', motion: 'furnace', actions: ['捧炉狂奔', '炉腹红热', '抛身炸炉', '跌落或熄火'] },
  lanternGhost: { name: '提灯鬼', motion: 'fall', actions: ['提灯高飞', '灯笼鼓胀', '甩灯俯袭', '爆灯坠地'] },
  burrower: { name: '遁地穿山妖', motion: 'burrow', actions: ['泥包潜行', '土垄抬头', '破土突袭', '出土翻滚'] },
  boss: { name: '镇岳山君', motion: 'tiger', actions: ['虎步', '举杵蓄势', '裂岳重扑', '反噬倒飞'] },
  caveKing: { name: '古窟洞主', motion: 'venom', actions: ['毒雾伏行', '聚蛊读条', '毒雨或蛊丝', '灵障反震'] },
  heartDemon: { name: '本我心魔', motion: 'mirror', actions: ['镜影悬浮', '剪影聚形', '偷师或引劫', '祥雷反噬'] },
} as const satisfies Record<string, { name: string; motion: Motion; actions: readonly string[] }>;
export type ClayMonster = keyof typeof CLAY_ROSTER;
export const CLAY_POSE_ROSTER: readonly (ClayMonster & EnemyId)[] =
  ['crow', 'fox', 'banner', 'golem', 'furnace', 'boss', 'caveKing', 'heartDemon'];
export const CLAY_PHASE_BOSSES = ['boss', 'caveKing', 'heartDemon'] as const;
export const isClayMonster = (kind: string): kind is ClayMonster => Object.prototype.hasOwnProperty.call(CLAY_ROSTER, kind);
export const clayPoseFrame = (kind: ClayMonster, pose: ClayPose, ascended = false) =>
  `en-${kind.toLowerCase()}-pose-${ascended ? 'rage-' : ''}${pose}`;
export const CLAY_POSE_FRAMES = [...CLAY_POSE_ROSTER.flatMap(kind => CLAY_POSES.map(pose => clayPoseFrame(kind, pose))),
  ...CLAY_PHASE_BOSSES.flatMap(kind => CLAY_POSES.map(pose => clayPoseFrame(kind, pose, true)))];
export const CLAY_PREVIEW_FRAMES = (Object.keys(CLAY_ROSTER) as ClayMonster[])
  .flatMap(kind => CLAY_POSES.map(pose => clayPoseFrame(kind, pose))).concat(CLAY_POSE_FRAMES);

type PoseInput = { now: number; kind: EnemyId; frozen: boolean; slow: boolean; breakUntil: number;
  nextActionMs: number; dashUntil: number; overheat: boolean; hit: boolean; release: boolean };

export function clayPose(input: PoseInput): ClayPose {
  if (input.frozen) return 'walk';
  if (input.hit) return 'hurt';
  if (input.release || input.dashUntil > input.now) return 'smash';
  if (input.breakUntil > input.now || input.overheat ||
      input.kind === 'fox' && !input.slow && input.nextActionMs - input.now <= FOX_DASH.windupMs) return 'charge';
  return 'walk';
}

const TAU = Math.PI * 2;
const ease = (n: number) => n * n * (3 - 2 * n);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Asymmetric stomp keys: [u, lift, stretch, swagger] (lift/swagger normalised, stretch normalised to the landing squash). */
const STOMP: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0, 0], [.18, 0, .667, -.45], [.33, .55, -.762, .4], [.51, 1, -.2, 1], [.68, .24, -.48, .6],
  [.735, 0, 1, .3], [.88, 0, -.24, -.12], [1, 0, 0, 0]];
const LANDING = .735;
function stompKeys(u: number) {
  for (let i = 1; i < STOMP.length; i++) {
    const [q, ...b] = STOMP[i], [z, ...a] = STOMP[i - 1];
    if (u <= q) {
      const f = ease((u - z) / (q - z));
      return a.map((n, j) => n + (b[j] - n) * f) as [number, number, number];
    }
  }
  return [0, 0, 0] as [number, number, number];
}

type Gait = { freq: number; lift: number; shift: number; rotation: number; stretch: number };
const GAITS: Partial<Record<Motion, Gait>> = {
  tiger: { freq: 2.25, lift: 16, shift: 7, rotation: .1, stretch: .105 },
  shield: { freq: 1.85, lift: 9, shift: 4.5, rotation: .06, stretch: .065 },
  venom: { freq: 2.1, lift: 12, shift: 6, rotation: .08, stretch: .09 },
  furnace: { freq: 3.4, lift: 12, shift: 8, rotation: .125, stretch: .095 },
  rush: { freq: 3.2, lift: 13, shift: 6.5, rotation: .085, stretch: .085 },
};
const stepCycle = (gait: Gait, time: number, uid: number) => time * gait.freq + uid * .37;

/** Only scale the pose; never change the combat hitbox, target, or simulation time. */
export function clayMotion(pose: ClayPose, time: number, uid: number, frozen: boolean, reduced: boolean,
  kind: ClayMonster = 'boss', actionProgress = 0, ascended = false) {
  if (frozen || reduced) return { shift: 0, lift: 0, rotation: 0, stretch: 0 };
  const motion = CLAY_ROSTER[kind].motion;
  const t = clamp01(actionProgress);
  const arch = Math.sin(t * Math.PI);
  const float = motion === 'wing' || motion === 'mirror' || motion === 'siphon' || motion === 'fall';
  const phase = uid * 1.3;
  if (pose === 'walk') {
    const gait = GAITS[motion];
    if (gait) {
      const cycle = stepCycle(gait, time, uid), u = cycle % 1, sign = Math.floor(cycle) % 2 ? -1 : 1;
      const [lift, stretch, swagger] = stompKeys(u);
      return { shift: sign * Math.sin(u * Math.PI) * gait.shift, lift: lift * gait.lift,
        rotation: sign * swagger * gait.rotation, stretch: stretch * gait.stretch };
    }
    if (float) {
      const a = time * (motion === 'wing' ? 5.2 : 3.4) + phase;
      return { shift: 6 * Math.sin(a * .5), lift: 11 + 7 * Math.sin(a), rotation: .085 * Math.cos(a * .5),
        stretch: .055 * Math.sin(a * 2 + .6) };
    }
    const a = time * (motion === 'ritual' ? 4.2 : 5) + phase;
    if (motion === 'ritual') return { shift: 3 * Math.sin(a * .5), lift: 7 * Math.abs(Math.sin(a)),
      rotation: .07 * Math.sin(a * .5), stretch: .06 * Math.cos(a * 2) };
    return { shift: 4 * Math.sin(a), lift: 2.5 * (.5 + .5 * Math.sin(a * 2)), rotation: .03 * Math.sin(a),
      stretch: .07 * Math.sin(a * 2 + 1.2) };
  }
  if (pose === 'charge') {
    // Tension climbs with the read bar; the clock keeps a tremor alive when the progress is pinned.
    const a = TAU * (4 * t + 8 * t * t) + time * (10 + 14 * t) + phase;
    const jitter = (motion === 'furnace' ? 2 : 1.2) + 2.2 * t * t;
    const stretch = Math.min(.15, .06 + .075 * t + (ascended ? .015 : 0) - .03 * Math.sin(3 * Math.PI * t) * (1 - t));
    return { shift: jitter * Math.sin(a), lift: (float ? 5 : 0) + .5 * jitter * Math.cos(a * 1.08),
      rotation: .065 * t + .012 * Math.cos(a), stretch };
  }
  if (pose === 'smash') {
    const reach = motion === 'rush' || motion === 'tiger' ? 18 : motion === 'furnace' ? 9 : 4;
    const lunge = Math.sin(Math.min(1, t / .42) * Math.PI / 2) * (1 - .4 * ease(clamp01((t - .42) / .58)));
    const impact = Math.max(0, t - .42);
    const stretch = t < .42 ? -.11 * Math.sin(t / .42 * Math.PI / 2) : .11 * Math.exp(-4 * impact) * Math.cos(14 * impact);
    return { shift: reach * lunge,
      lift: (motion === 'burrow' ? 24 : motion === 'wing' ? -10 : motion === 'tiger' ? ascended ? 21 : 8 : 5) * arch,
      rotation: (motion === 'tiger' ? .1 : motion === 'rush' ? .08 : .04) * arch - .05 * Math.exp(-6 * impact) * Math.sin(18 * impact),
      stretch };
  }
  const hop = Math.sin(Math.PI * Math.min(1, t / .62)), settle = Math.max(0, t - .62) / .38;
  return { shift: -7 * Math.sin(Math.min(1, t * 2.2) * Math.PI / 2) * (1 - .5 * settle),
    lift: motion === 'fall' ? -20 * arch : 9 * hop + 3 * Math.abs(Math.sin(settle * Math.PI * 2)) * (1 - settle),
    rotation: (motion === 'fall' || motion === 'rush' || motion === 'shield' ? -.3 : -.12) * arch +
      .04 * Math.sin(t * 22) * (1 - t),
    stretch: .075 * arch + .06 * Math.cos(t * 30) * Math.exp(-5 * t) };
}

/** A short dust window right after a heavy footfall. Pure presentation; reads only the clock. */
export function clayStepDust(pose: ClayPose, time: number, uid: number, kind: ClayMonster,
  frozen: boolean, reduced: boolean) {
  const gait = GAITS[CLAY_ROSTER[kind].motion];
  if (pose !== 'walk' || frozen || reduced || !gait) return { active: false, progress: 0, side: 0 };
  const cycle = stepCycle(gait, time, uid);
  if (cycle < LANDING) return { active: false, progress: 0, side: 0 };
  const since = ((cycle % 1) - LANDING + 1) % 1;
  const progress = since / (gait.freq * Math.min(.24, .62 / gait.freq));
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
