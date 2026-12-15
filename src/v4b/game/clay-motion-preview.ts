import { CLAY_PHASE_BOSSES, CLAY_POSES, CLAY_ROSTER, clayMotion, clayPoseFrame, clayPreviewState,
  clayStepDust, isClayMonster, type ClayMonster, type ClayPose } from './clay-motion.js';

import { CLAY_IMPACTS, clayImpactPose } from '../render/clay-impact.js';
import type { ImpactKind } from '../render/effects.js';

type Frame = { x: number; y: number; w: number; h: number };
type Sheet = { frames: Record<string, { frame: Frame }>; meta: { image: string } };
const atlas = new Map<string, { page: string; frame: Frame }>();
const images = new Map<string, Promise<HTMLImageElement>>();
const select = document.querySelector<HTMLSelectElement>('#monster')!;
const ascendedButton = document.querySelector<HTMLButtonElement>('#ascended')!;
const status = document.querySelector<HTMLElement>('#status')!;
const readout = document.querySelector<HTMLElement>('#readout')!;
const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
const context = canvas.getContext('2d')!;
const clips = document.querySelector<HTMLElement>('#clips')!;
const phases = new Set<string>(CLAY_PHASE_BOSSES);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let current: ClayMonster = 'crow', ascended = false, fixed: ClayPose | null = reduced ? 'walk' : null;
let start = performance.now(), request = 0;
let fxKind: ImpactKind | null = null, fxStart = 0;
const FX_MS = 900;
const buttons = new Map<ClayPose | null, HTMLButtonElement>();
for (const [id, row] of Object.entries(CLAY_ROSTER)) select.add(new Option(row.name, id));
for (const [pose, label] of [[null, '连播'], ['walk', '移动'], ['charge', '蓄势'], ['smash', '出招'], ['hurt', '受击']] as const) {
  const button = document.createElement('button');
  button.textContent = label;
  button.setAttribute('aria-pressed', String(fixed === pose));
  buttons.set(pose, button);
  button.onclick = () => {
    fixed = pose;
    start = performance.now();
    for (const [value, pick] of buttons) pick.setAttribute('aria-pressed', String(value === fixed));
  };
  clips.append(button);
}
select.onchange = () => {
  if (!isClayMonster(select.value)) return;
  current = select.value;
  ascended = false;
  ascendedButton.hidden = !phases.has(current);
  ascendedButton.setAttribute('aria-pressed', 'false');
  start = performance.now();
};
ascendedButton.onclick = () => {
  ascended = !ascended;
  ascendedButton.setAttribute('aria-pressed', String(ascended));
  start = performance.now();
};
ascendedButton.hidden = true;
function loadImage(path: string) {
  let job = images.get(path);
  if (!job) {
    const img = new Image();
    img.src = path;
    job = img.decode().then(() => img);
    images.set(path, job);
  }
  return job;
}

function motionCue(pose: ClayPose, progress: number, ground: number) {
  if (reduced) return;
  const t = Math.max(0, Math.min(1, progress)), strength = Math.sin(t * Math.PI);
  context.save();
  context.lineCap = 'round';
  if (current === 'spiritboy' && (pose === 'charge' || pose === 'smash')) {
    // This is a reference lane for the preview, not a simulation of the jade wheel.
    context.strokeStyle = '#da86ff';
    context.lineWidth = 2 + strength * 4;
    context.globalAlpha = .6 + strength * .3;
    context.setLineDash([5, 8]);
    context.lineDashOffset = -t * 35;
    context.beginPath();
    context.moveTo(256, 121);
    context.quadraticCurveTo(344 - 55 * strength, 254, 420, 395);
    context.stroke();
  }
  const color = pose === 'hurt' && current === 'golem' ? '#d9ae6b' :
    pose === 'hurt' && current === 'lanternGhost' ? '#ff765b' :
    pose === 'hurt' && current === 'spiritboy' ? '#ec9eff' :
    pose === 'smash' && current === 'burrower' ? '#c98941' :
    pose === 'smash' && current === 'furnace' ? '#fe8238' :
    pose === 'smash' && current === 'fox' ? '#fd622a' : null;
  if (color) {
    context.fillStyle = color;
    context.globalAlpha = Math.min(1, (1 - t) * 1.65);
    for (let i = 0; i < 11; i++) {
      const side = i % 2 ? -1 : 1, x = 256 + side * (54 + t * (42 + i * 7));
      const y = ground - (current === 'golem' ? 130 : current === 'lanternGhost' ? 105 : 21) -
        (12 + 5 * i) * strength + i % 3 * 14;
      context.beginPath();
      context.arc(x, y, 2 + ((i * 7) % 5) * (1 - t), 0, Math.PI * 2);
      context.fill();
    }
  }
  context.restore();
}
async function drawImpact(now: number) {
  if (!fxKind) return;
  const t = (now - fxStart) / FX_MS;
  if (t >= 1) { fxKind = null; return; }
  const data = atlas.get(CLAY_IMPACTS[fxKind].id);
  if (!data) return;
  const image = await loadImage(data.page);
  const pose = clayImpactPose(fxKind, 100, t, 1, reduced), { x, y, w, h } = data.frame;
  const dw = pose.width, dh = pose.width * h / w;
  context.save();
  context.globalAlpha = pose.alpha;
  context.translate(256 + pose.offsetX, 300 - pose.lift);
  context.rotate(pose.rotation);
  context.scale(pose.scaleX, pose.scaleY);
  context.drawImage(image, x, y, w, h, -dw / 2, -dh * pose.anchorY, dw, dh);
  context.restore();
}
async function loadJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ': HTTP ' + response.status);
  return response.json();
}

async function draw(now: number) {
  const clock = (now - start) / 1000;
  const { pose, progress } = fixed ? { pose: fixed, progress: Math.min(1, clock / .55) } : clayPreviewState(clock);
  const id = clayPoseFrame(current, pose, ascended);
  const token = ++request;
  try {
    const data = atlas.get(id);
    if (!data) throw new Error('缺少姿态：' + id);
    const image = await loadImage(data.page);
    if (token !== request) return;
    const step = clayMotion(pose, clock, 1, false, reduced, current, progress, ascended);
    const { x, y, w, h } = data.frame;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const ground = 376, size = 316;
    // Contact shadow shrinks while airborne and spreads on a stomp, as in the live battle view.
    const airborne = Math.min(1, Math.max(0, step.lift * 2) / 48);
    const spread = 1 + Math.max(0, step.stretch) * 1.6 - airborne * .38;
    context.fillStyle = '#10101895';
    context.globalAlpha = 1 - airborne * .45;
    context.beginPath();
    context.ellipse(256 + step.shift, ground - 5, 89 * spread, 13 * spread, 0, 0, 2 * Math.PI);
    context.fill();
    context.globalAlpha = 1;
    const dust = clayStepDust(pose, clock, 1, current, false, reduced);
    if (dust.active) {
      const u = dust.progress, fx = 256 + step.shift * 2 + dust.side * size * .16;
      for (let layer = 0; layer < 2; layer++) {
        context.fillStyle = layer ? '#fff2cc' : '#c7864a';
        context.globalAlpha = (.7 - layer * .05) * (1 - u);
        context.beginPath();
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4, d = (.73 + .27 * Math.sin(i * 17)) * 52 * (.34 + Math.sqrt(u));
          const b = 7 * (1 + .48 * Math.cos(i * 8)) * (1 - u * .7);
          const px = fx + d * Math.cos(a), py = ground - 4 + d * .16 * Math.sin(a) - Math.sin(Math.PI * u) * b * 1.3 - layer * 3;
          context.moveTo(px + b, py);
          context.ellipse(px, py, b, b * .68, 0, 0, 2 * Math.PI);
        }
        context.fill();
      }
      context.globalAlpha = 1;
    }
    context.save();
    context.translate(256 + step.shift * 2, ground - step.lift * 2);
    context.rotate(step.rotation);
    context.scale(1 + step.stretch, 1 - step.stretch);
    context.drawImage(image, x, y, w, h, -size / 2, -size * .958, size, size);
    context.restore();
    motionCue(pose, progress, ground);
    await drawImpact(now);
    if (canvas.dataset.sprite !== id) canvas.dataset.sprite = id;
    const caption = CLAY_ROSTER[current].actions[CLAY_POSES.indexOf(pose)] +
      (ascended ? ' · 半血形态' : '');
    if (readout.textContent !== caption) readout.textContent = caption;
    status.textContent = '';
  } catch (error) {
    status.textContent = (error as Error).message;
  }
  requestAnimationFrame(draw);
}

void (async () => {
  const { pages } = await loadJson<{ pages: string[] }>('./atlas/index.json');
  const sheets = await Promise.all(pages.map(file => loadJson<Sheet>('./atlas/' + file)));
  for (const { frames, meta } of sheets) for (const [id, { frame }] of Object.entries(frames)) {
    atlas.set(id, { frame, page: './atlas/' + meta.image });
  }
  const grid = document.querySelector<HTMLElement>('#fx')!;
  for (const kind of Object.keys(CLAY_IMPACTS) as ImpactKind[]) {
    const data = atlas.get(CLAY_IMPACTS[kind].id);
    const button = document.createElement('button');
    button.dataset.fx = kind;
    const thumb = document.createElement('canvas');
    thumb.width = thumb.height = 64;
    if (data) void loadImage(data.page).then(image => {
      const { x, y, w, h } = data.frame, k = Math.min(64 / w, 64 / h);
      thumb.getContext('2d')!.drawImage(image, x, y, w, h, (64 - w * k) / 2, (64 - h * k) / 2, w * k, h * k);
    });
    button.append(thumb, kind);
    button.onclick = () => { fxKind = kind; fxStart = performance.now(); };
    grid.append(button);
  }
  requestAnimationFrame(draw);
})().catch((error: Error) => { status.textContent = error.message; });
