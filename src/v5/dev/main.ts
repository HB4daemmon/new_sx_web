// V5 灰盒试玩页：单 canvas，可切换出手模式 / 法宝 / 关卡 / 功法 / 心法。只用于人手试玩与截图，不是正式表现。
import {
  AIM_MODES, GONGFA, H, ITEMS, ITEM_IDS, LAUNCH, LEVELS as CORE_LEVELS, MON, T_FIRE, T_HOLE, T_ICE, T_THORN, W, angleTo, assist, assistWidth, clampAngle, createGame,
  currentItem, finishThrow, nextItem, objectiveText, preview, startThrow, stepShot, swap, tapAngles, ultReady,
  type LevelDef,
  type AimMode, type Ball, type GameState, type GongfaId, type ItemId, type Preview, type Shot,
} from '../core/index.js';

import { CONTENT_CHAPTERS, toCoreLevel } from '../tools/index.js';

/** 灰盒关卡：内核内置关 + content/v5 章节关。 */
const LEVELS: Record<string, LevelDef> = { ...CORE_LEVELS, ...Object.fromEntries(CONTENT_CHAPTERS.flatMap(ch => ch.levels.map(f => [f.id, { ...toCoreLevel(f), name: `${f.id} ${f.name}` }]))) };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), g = cv.getContext('2d')!;
const qs = new URLSearchParams(location.search);

const cfg = {
  mode: (qs.get('mode') as AimMode) || 'A+2',
  level: qs.get('level') || 'first',
  gongfa: (qs.get('gongfa') as GongfaId) || 'stone',
  items: (qs.get('items')?.split(',') as ItemId[] | undefined) || null as ItemId[] | null,
  seed: +(qs.get('seed') || 1),
};

let S: GameState;
let shot: Shot | null = null, showClock = 0;
let adv: null | { t: number; before: Map<number, { x: number; y: number }> } = null;
let ultArmed = false;
interface Aim { id: number; x0: number; y0: number; hist: { t: number; a: number }[]; angle: number | null; pv: Preview | null; cancel: boolean; monId?: number; side?: -1 | 0 | 1 }
let aim: Aim | null = null;
const fx: { k: string; x: number; y: number; t: number; x2?: number; y2?: number; kind?: string }[] = [];
let banner = '', bannerT = 0;

function restart() {
  const level = LEVELS[cfg.level];
  S = createGame({ level, seed: cfg.seed, items: cfg.items || level.items, gongfa: cfg.gongfa });
  shot = null; adv = null; aim = null; ultArmed = false; fx.length = 0; $('over').classList.remove('show');
  banner = level.name; bannerT = 90; syncUi();
}

// —— 设置面板 ——
function buildPanel() {
  const modes = $('modes');
  const label: Record<AimMode, string> = { A: 'A 拖动', 'A+2': 'A+ 软吸2°', 'A+3.5': 'A+ 软吸3.5°', B: 'B 点妖' };
  modes.innerHTML = '';
  for (const m of AIM_MODES) { const b = document.createElement('button'); b.textContent = label[m]; b.className = m === cfg.mode ? 'on' : ''; b.onclick = () => { cfg.mode = m; buildPanel(); }; modes.appendChild(b); }
  const lv = $<HTMLSelectElement>('level'); lv.innerHTML = Object.values(LEVELS).map(l => `<option value="${l.id}">${l.name}</option>`).join(''); lv.value = cfg.level;
  lv.onchange = () => { cfg.level = lv.value; cfg.items = null; buildPanel(); restart(); };
  const gf = $<HTMLSelectElement>('gongfa'); gf.innerHTML = (Object.keys(GONGFA) as GongfaId[]).map(k => `<option value="${k}">${GONGFA[k].name}（绝技${GONGFA[k].ult}：${GONGFA[k].ultDesc}）</option>`).join(''); gf.value = cfg.gongfa;
  gf.onchange = () => { cfg.gongfa = gf.value as GongfaId; restart(); };
  const cur = cfg.items || LEVELS[cfg.level].items || ['gourd'];
  $('items').innerHTML = ITEM_IDS.map(k => `<label><input type="checkbox" value="${k}" ${cur.includes(k) ? 'checked' : ''}>${ITEMS[k].name}</label>`).join('');
  $('items').querySelectorAll('input').forEach(el => el.addEventListener('change', () => {
    const sel = [...$('items').querySelectorAll('input')].filter(i => (i as HTMLInputElement).checked).map(i => (i as HTMLInputElement).value as ItemId);
    cfg.items = sel.length ? sel : ['gourd']; restart();
  }));
  $<HTMLInputElement>('seed').value = String(cfg.seed);
}
$('gear').onclick = () => $('panel').classList.toggle('open');
$('close').onclick = () => $('panel').classList.remove('open');
$('restart').onclick = () => { cfg.seed = +$<HTMLInputElement>('seed').value || 1; restart(); $('panel').classList.remove('open'); };
$('again').onclick = () => { cfg.seed++; restart(); };
$('swap').onclick = () => { if (!shot && !adv && S.result === 'play') { swap(S); aim = null; syncUi(); } };
$('ult').onclick = () => { if (ultReady(S)) { ultArmed = !ultArmed; syncUi(); } };

function syncUi() {
  const nx = nextItem(S);
  ($('swap') as HTMLButtonElement).disabled = !nx || nx === currentItem(S) || !!shot;
  const u = $('ult') as HTMLButtonElement; u.disabled = !ultReady(S);
  u.textContent = ultReady(S) ? (ultArmed ? '✓' : '') + GONGFA[S.gongfa].ult : `${GONGFA[S.gongfa].ult} ${S.ultCd}`;
  u.style.background = ultArmed ? '#d9622f' : '#9b3b2a';
}

// —— 缩放适配 ——
function fit() {
  const k = Math.min(innerWidth / W, innerHeight / H), wrap = $('wrap');
  wrap.style.transform = `translate(${-W * k / 2}px, ${-H * k / 2}px) scale(${k})`;
}
addEventListener('resize', fit);

// —— 输入 ——
const FIELD_BOTTOM = 572;
function pos(e: PointerEvent) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; }
const busy = () => !!shot || !!adv || S.result !== 'play';

function updateAimA(a: Aim, raw: number) {
  const item = currentItem(S), w = assistWidth(cfg.mode);
  const ang = w ? assist(S, item, raw, w, ultArmed) : clampAngle(raw);
  a.angle = ang; a.pv = preview(S, item, ang, ultArmed);
}
function updateAimB(a: Aim) {
  const opts = tapAngles(S, currentItem(S), a.monId!); const o = opts[(a.side ?? 0) + 1]; if (!o) return;
  a.angle = o.angle; a.pv = preview(S, currentItem(S), o.angle, ultArmed, 0.25);
}

cv.addEventListener('pointerdown', e => {
  if (busy() || aim) return;
  const p = pos(e); if (p.y > FIELD_BOTTOM) return;
  $('panel').classList.remove('open');
  if (cfg.mode === 'B') {
    let best: { id: number; d: number } | null = null;
    for (const m of S.mons) { const d = Math.hypot(m.x - p.x, m.y - p.y) - m.r; if (d < 16 && (!best || d < best.d)) best = { id: m.id, d }; }
    if (!best) return;
    aim = { id: e.pointerId, x0: p.x, y0: p.y, hist: [], angle: null, pv: null, cancel: false, monId: best.id, side: 0 };
    updateAimB(aim);
  } else aim = { id: e.pointerId, x0: p.x, y0: p.y, hist: [], angle: null, pv: null, cancel: false };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', e => {
  if (!aim || e.pointerId !== aim.id) return;
  const p = pos(e), dx = p.x - aim.x0, dy = p.y - aim.y0;
  if (cfg.mode === 'B') {
    aim.cancel = dy > 56;
    const side = (dx < -18 ? -1 : dx > 18 ? 1 : 0) as -1 | 0 | 1;
    if (side !== aim.side) { aim.side = side; updateAimB(aim); }
    return;
  }
  if (Math.hypot(dx, dy) < 14) { aim.angle = null; aim.pv = null; return; }
  const raw = Math.atan2(dx, -dy) * 180 / Math.PI;
  aim.cancel = Math.abs(raw) > 100;
  const now = performance.now(); aim.hist.push({ t: now, a: raw }); while (aim.hist.length > 40) aim.hist.shift();
  if (!aim.cancel) updateAimA(aim, raw);
});
cv.addEventListener('pointercancel', () => { aim = null; });
cv.addEventListener('pointerup', e => {
  if (!aim || e.pointerId !== aim.id) return;
  const a = aim; aim = null;
  if (a.cancel || a.angle == null) return;
  let angle = a.angle;
  if (cfg.mode !== 'B' && a.hist.length) {
    // 防抬指抖动：取抬指前 80ms 的手指角，再按模式吸附
    const t = performance.now() - 80; let raw = a.hist[0].a;
    for (const h of a.hist) if (h.t <= t) raw = h.a;
    const w = assistWidth(cfg.mode); angle = w ? assist(S, currentItem(S), raw, w, ultArmed) : clampAngle(raw);
  }
  fire(angle);
});

function fire(angle: number) {
  shot = startThrow(S, angle, ultArmed); ultArmed = false; showClock = 0; syncUi();
}

// —— 主循环 ——
let k0 = 0;
function tick() {
  if (shot) {
    if (showClock === 0) k0 = S.kills;
    const T = S.tune; const rate = shot.t < T.ffT ? 1 : T.ffRate;
    showClock += 1 / 60;
    let alive = true; const steps = Math.round(2 * rate);
    for (let i = 0; i < steps && alive; i++) alive = stepShot(shot);
    for (const f of shot.fx) if (!(f as { seen?: boolean }).seen) { (f as { seen?: boolean }).seen = true; fx.push({ ...f, t: 0 }); }
    if (!alive) {
      const before = new Map(S.mons.filter(m => !m.dead).map(m => [m.id, { x: m.x, y: m.y }]));
      const g0 = S.gate;
      finishThrow(S, shot); const k = S.kills - k0; shot = null;
      for (const f of S.turnFx) fx.push({ ...f, t: -0.25 });
      if (k >= 3) { banner = `一掷 ${k} 妖！`; bannerT = 70; }
      if (S.gate < g0) { banner = `山门受损 -${g0 - S.gate}`; bannerT = 70; }
      adv = { t: 0, before };
      syncUi();
    }
  } else if (adv) {
    adv.t += 1 / 16; if (adv.t >= 1) { adv = null; if (S.result !== 'play') showOver(); }
  }
  for (const f of fx) f.t += 1 / 60;
  for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t > 1.0) fx.splice(i, 1);
  if (bannerT > 0) bannerT--;
  draw();
  requestAnimationFrame(tick);
}
function showOver() {
  $('overTitle').textContent = S.result === 'win' ? '守住了' : '山门失守';
  $('overText').textContent = `${S.throws} 掷，除 ${S.kills} 妖（坠崖 ${S.falls}）`;
  $('over').classList.add('show');
}

// —— 绘制 ——
const COL: Record<string, string> = { crow: '#4a4f63', fox: '#c46a2d', bat: '#6d4f8f', golem: '#7f7766', mole: '#8a6a45', banner: '#a33a3a', boss: '#57534a' };
const BCOL: Record<ItemId, string> = { sword: '#9fb7c9', axe: '#8a5a3a', seal: '#6b5a48', cone: '#c9b25a', gourd: '#d0502e', thorn: '#4f7a3a', bell: '#b58a3a', flag: '#5a7fd6' };
const GLYPH: Record<ItemId, string> = { sword: '剑', axe: '斧', seal: '印', cone: '锥', gourd: '葫', thorn: '藤', bell: '钟', flag: '旗' };
function disc(x: number, y: number, r: number, col: string, lab?: string, alpha = 1) {
  g.globalAlpha = alpha;
  g.fillStyle = 'rgba(60,40,20,.22)'; g.beginPath(); g.ellipse(x + 2, y + r * 0.55, r * 0.95, r * 0.5, 0, 0, 7); g.fill();
  g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.35, r * 0.42, 0, 7); g.fill();
  if (lab) { g.fillStyle = '#fff8ea'; g.font = `bold ${Math.round(r * 0.9)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(lab, x, y + 1); }
  g.globalAlpha = 1;
}
function poly(pts: number[], col: string, dash: number[], wdt = 3) {
  if (pts.length < 4) return;
  g.strokeStyle = col; g.lineWidth = wdt; g.setLineDash(dash); g.beginPath(); g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.stroke(); g.setLineDash([]);
}
/** 法器按物件画：剑=细长胶囊、印=方块、钟=钟形、其余圆柱带字。 */
function drawItem(item: ItemId, x: number, y: number, ux = 0, uy = -1, spin = 0) {
  const d = ITEMS[item], col = BCOL[item];
  g.save(); g.translate(x, y);
  g.fillStyle = 'rgba(60,40,20,.22)'; g.beginPath(); g.ellipse(2, d.r * 0.6, d.r + (d.hl || 0) * 0.5, d.r * 0.45, 0, 0, 7); g.fill();
  if (d.shape === 'capsule') {
    g.rotate(Math.atan2(uy, ux));
    const hl = d.hl || 18;
    g.fillStyle = col; g.beginPath(); g.moveTo(hl + 6, 0); g.lineTo(hl - 4, -d.r); g.lineTo(-hl + 6, -d.r); g.lineTo(-hl + 6, d.r); g.lineTo(hl - 4, d.r); g.closePath(); g.fill();
    g.fillStyle = '#7a5a30'; g.fillRect(-hl - 2, -d.r - 3, 8, 2 * d.r + 6); // 剑格
  } else if (d.shape === 'box') {
    g.rotate(spin * 0.05);
    g.fillStyle = col; g.fillRect(-d.r, -d.r, 2 * d.r, 2 * d.r);
    g.strokeStyle = '#3f3226'; g.lineWidth = 2; g.strokeRect(-d.r + 3, -d.r + 3, 2 * d.r - 6, 2 * d.r - 6);
    g.fillStyle = '#fff3dc'; g.font = `bold ${Math.round(d.r)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('印', 0, 1);
  } else if (item === 'bell') {
    g.fillStyle = col; g.beginPath(); g.moveTo(-d.r * 0.55, -d.r); g.lineTo(d.r * 0.55, -d.r); g.lineTo(d.r, d.r * 0.8); g.lineTo(-d.r, d.r * 0.8); g.closePath(); g.fill();
    g.fillStyle = '#7a5a30'; g.fillRect(-d.r, d.r * 0.6, 2 * d.r, 5);
    g.fillStyle = '#fff3dc'; g.font = `bold ${Math.round(d.r * 0.8)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('钟', 0, 0);
  } else if (item === 'axe') {
    g.rotate(spin);
    g.fillStyle = '#5b3d22'; g.fillRect(-3, -d.r, 6, 2 * d.r);
    g.fillStyle = '#a7b0b8'; g.beginPath(); g.moveTo(3, -d.r); g.quadraticCurveTo(d.r + 6, 0, 3, d.r * 0.4); g.closePath(); g.fill();
  } else if (item === 'cone') {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, -d.r - 6); g.lineTo(d.r, d.r); g.lineTo(-d.r, d.r); g.closePath(); g.fill();
  } else if (item === 'flag') {
    g.fillStyle = '#5b3d22'; g.fillRect(-1.5, -d.r - 8, 3, 2 * d.r + 8);
    g.fillStyle = col; g.beginPath(); g.moveTo(1.5, -d.r - 8); g.lineTo(d.r + 8, -d.r - 2); g.lineTo(1.5, -d.r + 4); g.closePath(); g.fill();
  } else {
    disc(0, 0, d.r, col, GLYPH[item]);
  }
  g.restore();
}
function draw() {
  const B = S.bridge, G = S.grid;
  g.fillStyle = '#b9d7dc'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.5)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse((i * 97) % 393, 60 + i * 70, 46, 14, 0, 0, 7); g.fill(); }
  g.fillStyle = '#d9c7a6'; g.fillRect(B.x0, B.y0 - 40, B.x1 - B.x0, 40); g.fillRect(B.x0, B.y1, B.x1 - B.x0, 70);
  // 格子底图
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    const x = B.x0 + c * G.cw, y = B.y0 + r * G.ch, t = G.t[r * G.cols + c], ttl = G.ttl[r * G.cols + c];
    g.fillStyle = (r + c) % 2 ? '#d9c7a6' : '#d3bf9c'; g.fillRect(x, y, G.cw + 0.5, G.ch + 0.5);
    if (t === T_ICE) { g.fillStyle = 'rgba(170,225,240,.7)'; g.fillRect(x, y, G.cw, G.ch); }
    else if (t === T_HOLE) { g.fillStyle = '#2e2620'; g.fillRect(x + 2, y + 2, G.cw - 4, G.ch - 4); g.fillStyle = '#14100c'; g.fillRect(x + 5, y + 6, G.cw - 10, G.ch - 10); }
    else if (t === T_FIRE) { g.fillStyle = 'rgba(226,96,40,.75)'; g.fillRect(x + 1, y + 1, G.cw - 2, G.ch - 2); g.fillStyle = '#ffd26a'; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + 6 + k * 11, y + G.ch - 5); g.lineTo(x + 10 + k * 11, y + 7); g.lineTo(x + 14 + k * 11, y + G.ch - 5); g.fill(); } }
    else if (t === T_THORN) { g.fillStyle = 'rgba(79,122,58,.65)'; g.fillRect(x + 1, y + 1, G.cw - 2, G.ch - 2); g.strokeStyle = '#2f4a22'; g.lineWidth = 2; g.beginPath(); for (let k = 0; k < 4; k++) { g.moveTo(x + 4 + k * 9, y + G.ch - 4); g.lineTo(x + 8 + k * 9, y + 5); } g.stroke(); }
    if (t !== 0 && ttl > 0) { g.fillStyle = '#fff3dc'; g.font = '9px sans-serif'; g.textAlign = 'right'; g.textBaseline = 'top'; g.fillText(String(ttl), x + G.cw - 2, y + 1); }
  }
  g.strokeStyle = 'rgba(120,95,60,.15)'; g.lineWidth = 1;
  for (let c = 1; c < G.cols; c++) { g.beginPath(); g.moveTo(B.x0 + c * G.cw, B.y0); g.lineTo(B.x0 + c * G.cw, B.y1); g.stroke(); }
  // 分段岩壁：完好 / 开裂 / 崩塌（崖）
  for (const k of ['L', 'R'] as const) {
    const x = k === 'L' ? B.x0 - 12 : B.x1;
    for (let r = 0; r < G.rows; r++) {
      const hp = S.walls[k][r], y = B.y0 + r * G.ch;
      if (hp <= 0) { g.fillStyle = 'rgba(70,110,130,.8)'; g.font = '12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('崖', x + (k === 'L' ? -10 : 22), y + G.ch / 2); continue; }
      g.fillStyle = hp >= S.tune.wallHp ? '#8d6b45' : '#9d7b55'; g.fillRect(x, y, 12, G.ch + 0.5);
      g.fillStyle = '#f1e6d0'; g.fillRect(x + 2, y + 8, 8, 10);
      if (hp < S.tune.wallHp) { g.strokeStyle = '#2e2018'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + 2, y + 3); g.lineTo(x + 8, y + G.ch * 0.45); g.lineTo(x + 4, y + G.ch * 0.7); g.lineTo(x + 10, y + G.ch - 2); g.stroke(); }
    }
    g.fillStyle = '#8d6b45'; g.fillRect(x, B.y0 - 40, 12, 40); g.fillRect(x, B.y1, 12, 70);
  }
  g.fillStyle = '#7d5a3a'; g.fillRect(B.x0, B.y1, B.x1 - B.x0, 4); g.fillStyle = '#8c3b2c'; g.font = '12px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('山门线', B.x0 + 6, B.y1 + 14);
  // 器物：钟、石块、旗
  for (const p of S.props) {
    if (p.kind === 'rock') { g.fillStyle = '#6b5a48'; g.fillRect(p.x - p.r, p.y - p.r, 2 * p.r, 2 * p.r); g.fillStyle = '#fff3dc'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('石', p.x, p.y); }
    else drawItem(p.kind, p.x, p.y);
    if (p.ttl < 99) { g.fillStyle = '#3a2a1a'; g.font = '10px sans-serif'; g.textAlign = 'center'; g.fillText(String(p.ttl), p.x + p.r, p.y - p.r); }
  }
  // 预览
  if (aim && aim.pv && !aim.cancel) {
    const pv = aim.pv; poly(pv.ball, '#5b3d22', [7, 5]);
    const n0 = pv.ball.length; if (n0 >= 2) { g.strokeStyle = '#5b3d22'; g.lineWidth = 2; g.beginPath(); g.arc(pv.ball[n0 - 2], pv.ball[n0 - 1], 6, 0, 7); g.stroke(); }
    if (pv.hit.length >= 4) {
      poly(pv.hit, '#a13c23', [], 3);
      const n = pv.hit.length, ex = pv.hit[n - 2], ey = pv.hit[n - 1];
      if (pv.fate !== 'stay') { g.fillStyle = pv.fate === 'fall' ? '#2d5d78' : '#a13c23'; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.fillText(pv.fate === 'fall' ? '坠' : '碎', Math.max(16, Math.min(W - 16, ex)), ey - 16); }
    }
  }
  const lerp = adv ? Math.min(1, adv.t) : 1;
  for (const m of S.mons) {
    if (m.dead) continue;
    let x = m.x, y = m.y;
    if (adv) { const b = adv.before.get(m.id); if (b) { x = b.x + (m.x - b.x) * lerp; y = b.y + (m.y - b.y) * lerp; } else y = m.y - 30 * (1 - lerp); }
    const d = MON[m.kind];
    if (m.under) { g.strokeStyle = 'rgba(90,60,30,.7)'; g.setLineDash([3, 3]); g.lineWidth = 2; g.beginPath(); g.ellipse(x, y, m.r, m.r * 0.6, 0, 0, 7); g.stroke(); g.setLineDash([]); g.fillStyle = 'rgba(90,60,30,.8)'; g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('穿', x, y); continue; }
    if (d.aura) { g.strokeStyle = 'rgba(163,58,58,.35)'; g.setLineDash([4, 4]); g.lineWidth = 2; g.beginPath(); g.arc(x, y, d.aura, 0, 7); g.stroke(); g.setLineDash([]); }
    if (d.air) { g.fillStyle = 'rgba(40,30,60,.18)'; g.beginPath(); g.ellipse(x, y + m.r + 8, m.r * 0.8, 4, 0, 0, 7); g.fill(); }
    disc(x, d.air ? y - 6 : y, m.r, COL[m.kind], d.glyph);
    if (d.plate) { g.strokeStyle = '#3f3a30'; g.lineWidth = 3; g.beginPath(); g.arc(x, y, m.r - 1.5, 0, 7); g.stroke(); }
    const pips = m.kind === 'boss' ? m.armor : m.hp;
    if (pips > 1 || m.kind === 'boss') for (let i = 0; i < pips; i++) { g.fillStyle = m.kind === 'boss' ? '#d8cbb0' : '#b8402e'; g.beginPath(); g.arc(x - (pips - 1) * 3.5 + i * 7, y - m.r - 6, 2.6, 0, 7); g.fill(); }
    if (m.kind === 'boss' && m.phase > 0) { g.fillStyle = '#2d5d78'; g.font = '11px sans-serif'; g.textAlign = 'center'; g.fillText('失重', x, y + m.r + 10); }
  }
  if (aim && cfg.mode === 'B' && aim.monId != null) { const m = S.mons.find(o => o.id === aim!.monId); if (m) { g.strokeStyle = '#5b3d22'; g.lineWidth = 2; g.beginPath(); g.arc(m.x, m.y, m.r + 6, 0, 7); g.stroke(); g.fillStyle = '#5b3d22'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText(['左切', '正撞', '右切'][(aim.side ?? 0) + 1], m.x, m.y - m.r - 16); } }
  if (shot) for (const b of shot.balls as Ball[]) if (b.alive) drawItem(b.item, b.x, b.y, b.ux, b.uy, b.spin);
  for (const f of fx) {
    if (f.t < 0) continue;
    const a = Math.max(0, 1 - f.t / 1.0);
    const word = (txt: string, col: string) => { g.fillStyle = col.replace('A', String(a)); g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.fillText(txt, Math.max(34, Math.min(W - 34, f.x)), f.y - 30 * f.t); };
    if (f.k === 'boom') { g.fillStyle = `rgba(226,96,60,${a * 0.45})`; g.beginPath(); g.arc(f.x, f.y, S.tune.blastR * (0.4 + f.t), 0, 7); g.fill(); }
    else if (f.k === 'ring') { g.strokeStyle = `rgba(181,138,58,${a})`; g.lineWidth = 3; g.beginPath(); g.arc(f.x, f.y, S.tune.bellR * (0.3 + f.t), 0, 7); g.stroke(); }
    else if (f.k === 'zap') { g.strokeStyle = `rgba(255,211,74,${a})`; g.lineWidth = 3; g.beginPath(); if (f.x2 != null) { g.moveTo(f.x, f.y); g.lineTo((f.x + f.x2) / 2 + 8, (f.y + f.y2!) / 2 - 8); g.lineTo(f.x2, f.y2!); } else g.arc(f.x, f.y, 22, 0, 7); g.stroke(); }
    else if (f.k === 'fall' || f.k === 'slip') word(f.k === 'slip' ? '失足！' : '坠崖！', 'rgba(45,93,120,A)');
    else if (f.k === 'hole') word('坠洞！', 'rgba(45,45,60,A)');
    else if (f.k === 'hp') word('撞碎', 'rgba(184,64,46,A)');
    else if (f.k === 'armor') word('破甲', 'rgba(90,80,60,A)');
    else if (f.k === 'collapse') { word('崩！', 'rgba(110,70,30,A)'); g.fillStyle = `rgba(110,90,60,${a * 0.6})`; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(f.x + (k % 3 - 1) * 14, f.y + (k - 2.5) * 8 + 20 * f.t, 5, 0, 7); g.fill(); } }
    else if (f.k === 'crack') word('裂', 'rgba(110,70,30,A)');
    else if (f.k === 'burn') word('灼', 'rgba(210,90,30,A)');
    else if (f.k === 'thorn') word('刺', 'rgba(60,100,40,A)');
    else if (f.k === 'smash') word('撞碎！', 'rgba(90,80,60,A)');
    else if (f.k === 'fill') word('填', 'rgba(90,60,30,A)');
  }
  // 底栏
  g.fillStyle = '#6e4f33'; g.fillRect(0, FIELD_BOTTOM, W, H - FIELD_BOTTOM);
  const cur = currentItem(S), nx = nextItem(S);
  if (!shot && cur) drawItem(cur, LAUNCH.x, LAUNCH.y);
  g.fillStyle = '#fff3dc'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = 'bold 14px sans-serif'; g.fillText(`山门 ${Math.max(0, S.gate)}/${S.gateMax}`, 12, FIELD_BOTTOM + 18);
  const L = S.level, obj = objectiveText(S);
  g.fillText(`第 ${Math.min(S.turn + 1, L.turnLimit)}/${L.turnLimit} 回合 · ${obj}`, 12, FIELD_BOTTOM + 40);
  g.font = '12px sans-serif';
  if (cur) { let t = `这件：${ITEMS[cur].name}——${ITEMS[cur].desc}`; while (g.measureText(t).width > 290 && t.length > 4) t = t.slice(0, -2) + '…'; g.fillText(t, 12, FIELD_BOTTOM + 61); }
  g.fillText(`下件：${nx ? ITEMS[nx].name : '—'}  ·  除妖 ${S.kills}  ·  ${GONGFA[S.gongfa].name}`, 12, FIELD_BOTTOM + 79);
  g.fillStyle = 'rgba(70,45,25,.85)'; g.font = 'bold 14px sans-serif'; g.textAlign = 'center';
  const hint = cfg.mode === 'B' ? '点妖按住，横滑换左切/正撞/右切，松手掷' : '按住任意处向上拖瞄准，松手掷';
  g.fillText(`[${cfg.mode}] ${hint}`, W / 2 - 14, 22);
  if (bannerT > 0) { g.fillStyle = `rgba(70,40,20,${Math.min(1, bannerT / 20)})`; g.font = 'bold 26px sans-serif'; g.fillText(banner, W / 2, 300); }
}

declare global { interface Window { __v5: unknown } }
window.__v5 = {
  get state() { return S; }, cfg, restart, fire, busy,
  setMode(m: AimMode) { cfg.mode = m; buildPanel(); },
  aimAt(x: number, y: number) { const raw = angleTo(x, y); aim = { id: -1, x0: 0, y0: 0, hist: [], angle: null, pv: null, cancel: false }; if (cfg.mode === 'B') { const m = S.mons.reduce((b, o) => Math.hypot(o.x - x, o.y - y) < Math.hypot(b.x - x, b.y - y) ? o : b); aim.monId = m.id; aim.side = 0; updateAimB(aim); } else updateAimA(aim, raw); return aim.angle; },
  clearAim() { aim = null; },
};

buildPanel(); fit(); restart(); requestAnimationFrame(tick);
