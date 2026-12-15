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
  if (input.hit) return 'hurt';
  if (input.frozen) return 'walk';
  if (input.release || input.dashUntil > input.now) return 'smash';
  if (input.breakUntil > input.now || input.overheat ||
      input.kind === 'fox' && !input.slow && input.nextActionMs - input.now <= FOX_DASH.windupMs) return 'charge';
  return 'walk';
}

/** Only scale the pose; never change the combat hitbox, target, or simulation time. */
export function clayMotion(pose: ClayPose, time: number, uid: number, frozen: boolean, reduced: boolean,
  kind: ClayMonster = 'boss', actionProgress = 0, ascended = false) {
  if (frozen || reduced) return { shift: 0, lift: 0, rotation: 0, stretch: 0 };
  const motion = CLAY_ROSTER[kind].motion;
  const wave = Math.sin(time * (pose === 'charge' ? 14 : motion === 'rush' ? 13 : 8) + uid * 1.3);
  const t = Math.max(0, Math.min(1, actionProgress));
  const arch = Math.sin(t * Math.PI);
  const float = motion === 'wing' || motion === 'mirror' || motion === 'siphon' || motion === 'fall';
  if (pose === 'walk') return { shift: (motion === 'furnace' ? 5 : 2) * wave,
    lift: (float ? 12 : motion === 'burrow' ? 1 : 4) * Math.abs(wave),
    rotation: (motion === 'furnace' ? .085 : .025) * wave, stretch: (motion === 'shield' ? .02 : .045) * wave };
  if (pose === 'charge') return { shift: (motion === 'furnace' ? 2.4 : .7) * wave, lift: float ? 5 : 0,
    rotation: .013 * wave, stretch: .06 + (ascended ? .04 : .025) * wave };
  if (pose === 'smash') return { shift: (motion === 'rush' || motion === 'tiger' ? 14 : 3) * arch,
    lift: (motion === 'burrow' ? 24 : motion === 'wing' ? -10 : motion === 'tiger' && ascended ? 21 : 5) * arch,
    rotation: (motion === 'tiger' ? .1 : .04) * arch, stretch: -.1 * arch };
  return { shift: -4 * arch, lift: (motion === 'fall' ? -20 : 5) * arch,
    rotation: (motion === 'fall' || motion === 'rush' || motion === 'shield' ? -.3 : -.12) * arch,
    stretch: .075 * arch };
}

export function clayPreviewState(elapsed: number) {
  const pt = ((elapsed % 3.1) + 3.1) % 3.1;
  if (pt < .88) return { pose: 'walk', progress: pt / .88 } as const;
  if (pt < 1.92) return { pose: 'charge', progress: (pt - .88) / 1.04 } as const;
  if (pt < 2.43) return { pose: 'smash', progress: (pt - 1.92) / .51 } as const;
  return { pose: 'hurt', progress: (pt - 2.43) / .67 } as const;
}
