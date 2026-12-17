// V5 灰盒试玩页：单 canvas，可切换出手模式 / 法宝 / 关卡 / 功法 / 心法。只用于人手试玩与截图，不是正式表现。
import {
  AIM_MODES, GONGFA, H, ITEMS, ITEM_IDS, LAUNCH, LEVELS, MON, W, XINFA, angleTo, assist, assistWidth, clampAngle, createGame,
  currentItem, finishThrow, nextItem, preview, startThrow, stepShot, swap, tapAngles, ultReady,
  type AimMode, type GameState, type GongfaId, type ItemId, type Preview, type Shot, type XinfaId,
} from '../core/index.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), g = cv.getContext('2d')!;
const qs = new URLSearchParams(location.search);

const cfg = {
  mode: (qs.get('mode') as AimMode) || 'A+2',
  level: qs.get('level') || 'first',
  gongfa: (qs.get('gongfa') as GongfaId) || 'stone',
  items: (qs.get('items')?.split(',') as ItemId[] | undefined) || null as ItemId[] | null,
  xinfa: (qs.get('xinfa')?.split(',').filter(Boolean) as XinfaId[] | undefined) || [] as XinfaId[],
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
  S = createGame({ level, seed: cfg.seed, items: cfg.items || level.items, gongfa: cfg.gongfa, xinfa: cfg.xinfa });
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
  const cur = cfg.items || LEVELS[cfg.level].items || ['stone'];
  $('items').innerHTML = ITEM_IDS.map(k => `<label><input type="checkbox" value="${k}" ${cur.includes(k) ? 'checked' : ''}>${ITEMS[k].name}</label>`).join('');
  $('items').querySelectorAll('input').forEach(el => el.addEventListener('change', () => {
    const sel = [...$('items').querySelectorAll('input')].filter(i => (i as HTMLInputElement).checked).map(i => (i as HTMLInputElement).value as ItemId);
    cfg.items = sel.length ? sel : ['stone']; restart();
  }));
  $('xinfa').innerHTML = (Object.keys(XINFA) as XinfaId[]).map(k => `<label title="${XINFA[k].desc}"><input type="checkbox" value="${k}" ${cfg.xinfa.includes(k) ? 'checked' : ''}>${XINFA[k].name}</label>`).join('');
  $('xinfa').querySelectorAll('input').forEach(el => el.addEventListener('change', () => {
    cfg.xinfa = [...$('xinfa').querySelectorAll('input')].filter(i => (i as HTMLInputElement).checked).map(i => (i as HTMLInputElement).value as XinfaId); restart();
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
      if (k >= 3) { banner = `一掷 ${k} 妖！`; bannerT = 70; }
      if (S.gate < g0) { banner = `山门受损 -${g0 - S.gate}`; bannerT = 70; }
      adv = { t: 0, before };
      syncUi();
    }
  } else if (adv) {
    adv.t += 1 / 16; if (adv.t >= 1) { adv = null; if (S.result !== 'play') showOver(); }
  }
  for (const f of fx) f.t += 1 / 60;
  for (let i = fx.length - 1; i >= 0; i--) if (fx[i].t > 0.8) fx.splice(i, 1);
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
const COL: Record<string, string> = { crow: '#4a4f63', fox: '#c46a2d', bat: '#6d4f8f', golem: '#7f7766', banner: '#a33a3a', boss: '#57534a' };
const BCOL: Record<ItemId, string> = { stone: '#b07a3a', sword: '#9fb7c9', gourd: '#d0502e', split: '#e0c45a', lei: '#5a7fd6', ice: '#8fd3e6', seal: '#6b5a48', rope: '#c9a46a' };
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
function draw() {
  const B = S.bridge;
  g.fillStyle = '#b9d7dc'; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.5)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse((i * 97) % 393, 60 + i * 70, 46, 14, 0, 0, 7); g.fill(); }
  g.fillStyle = S.xinfa.includes('bobing') ? '#d6e3e0' : '#d9c7a6'; g.fillRect(B.x0, B.y0 - 40, B.x1 - B.x0, B.y1 - B.y0 + 110);
  g.strokeStyle = 'rgba(120,95,60,.18)'; g.lineWidth = 1; for (let y = B.y0; y < B.y1 + 60; y += 44) { g.beginPath(); g.moveTo(B.x0, y); g.lineTo(B.x1, y); g.stroke(); }
  for (const z of S.ice) { g.fillStyle = 'rgba(170,225,240,.55)'; g.beginPath(); g.arc(z.x, z.y, z.r, 0, 7); g.fill(); }
  for (const [k, x] of [['L', B.x0], ['R', B.x1]] as const) {
    let y = B.y0 - 40; const gaps = S.rails[k].slice().sort((a, b) => a[0] - b[0]);
    for (const gp of gaps.concat([[B.y1 + 70, 0]])) {
      if (gp[0] > y) { g.fillStyle = '#8d6b45'; g.fillRect(x - (k === 'L' ? 12 : 0), y, 12, gp[0] - y); g.fillStyle = '#f1e6d0'; for (let yy = y + 6; yy < gp[0] - 8; yy += 22) g.fillRect(x - (k === 'L' ? 10 : -2), yy, 8, 10); }
      y = Math.max(y, gp[1]);
    }
    g.fillStyle = 'rgba(70,110,130,.8)'; g.font = '12px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const gp of gaps) g.fillText('崖', x + (k === 'L' ? -24 : 24), (Math.max(gp[0], B.y0) + Math.min(gp[1], B.y1)) / 2);
  }
  g.fillStyle = '#7d5a3a'; g.fillRect(B.x0, B.y1, B.x1 - B.x0, 4); g.fillStyle = '#8c3b2c'; g.font = '12px sans-serif'; g.textAlign = 'left'; g.fillText('山门线', B.x0 + 6, B.y1 + 14);
  for (const p of S.pillars) { disc(p.x, p.y, p.r, '#6b5a48', '墩'); g.fillStyle = '#fff3dc'; g.font = '10px sans-serif'; g.fillText(String(p.ttl), p.x + p.r - 4, p.y - p.r + 4); }
  // 预览
  if (aim && aim.pv && !aim.cancel) {
    const pv = aim.pv; poly(pv.ball, '#5b3d22', [7, 5]);
    if (pv.hit.length >= 4) {
      poly(pv.hit, '#a13c23', [], 3);
      const n = pv.hit.length, ex = pv.hit[n - 2], ey = pv.hit[n - 1];
      if (pv.fate !== 'stay') { g.fillStyle = pv.fate === 'fall' ? '#2d5d78' : '#a13c23'; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.fillText(pv.fate === 'fall' ? '坠' : '碎', Math.max(16, Math.min(W - 16, ex)), ey - 16); }
    }
  }
  // 缚妖索
  g.strokeStyle = '#8a6a3a'; g.lineWidth = 2;
  for (const t of S.tethers) { const a = S.mons.find(m => m.id === t.a), b = S.mons.find(m => m.id === t.b); if (a && b && !a.dead && !b.dead) { g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); } }
  const lerp = adv ? Math.min(1, adv.t) : 1;
  for (const m of S.mons) {
    if (m.dead) continue;
    let x = m.x, y = m.y;
    if (adv) { const b = adv.before.get(m.id); if (b) { x = b.x + (m.x - b.x) * lerp; y = b.y + (m.y - b.y) * lerp; } else y = m.y - 40 * (1 - lerp); }
    const d = MON[m.kind];
    if (d.aura) { g.strokeStyle = 'rgba(163,58,58,.35)'; g.setLineDash([4, 4]); g.lineWidth = 2; g.beginPath(); g.arc(x, y, d.aura, 0, 7); g.stroke(); g.setLineDash([]); }
    if (d.air) { g.fillStyle = 'rgba(40,30,60,.18)'; g.beginPath(); g.ellipse(x, y + m.r + 8, m.r * 0.8, 4, 0, 0, 7); g.fill(); }
    disc(x, d.air ? y - 6 : y, m.r, COL[m.kind], d.glyph);
    if (m.charged > 0) { g.strokeStyle = '#ffd34a'; g.lineWidth = 2; g.setLineDash([3, 3]); g.beginPath(); g.arc(x, y, m.r + 4, 0, 7); g.stroke(); g.setLineDash([]); }
    const pips = m.kind === 'boss' ? m.armor : m.hp;
    if (pips > 1 || m.kind === 'boss') for (let i = 0; i < pips; i++) { g.fillStyle = m.kind === 'boss' ? '#d8cbb0' : '#b8402e'; g.beginPath(); g.arc(x - (pips - 1) * 3.5 + i * 7, y - m.r - 6, 2.6, 0, 7); g.fill(); }
    if (m.kind === 'boss' && m.phase > 0) { g.fillStyle = '#2d5d78'; g.font = '11px sans-serif'; g.textAlign = 'center'; g.fillText('失重', x, y + m.r + 10); }
  }
  if (aim && cfg.mode === 'B' && aim.monId != null) { const m = S.mons.find(o => o.id === aim!.monId); if (m) { g.strokeStyle = '#5b3d22'; g.lineWidth = 2; g.beginPath(); g.arc(m.x, m.y, m.r + 6, 0, 7); g.stroke(); g.fillStyle = '#5b3d22'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText(['左切', '正撞', '右切'][(aim.side ?? 0) + 1], m.x, m.y - m.r - 16); } }
  if (shot) for (const b of shot.balls) if (b.alive) disc(b.x, b.y, b.r, BCOL[b.item]);
  for (const f of fx) {
    const a = Math.max(0, 1 - f.t / 0.8);
    if (f.k === 'boom') { g.fillStyle = `rgba(226,96,60,${a * 0.45})`; g.beginPath(); g.arc(f.x, f.y, S.tune.blastR * (0.4 + f.t), 0, 7); g.fill(); }
    else if (f.k === 'zap') { g.strokeStyle = `rgba(255,211,74,${a})`; g.lineWidth = 3; g.beginPath(); if (f.x2 != null) { g.moveTo(f.x, f.y); g.lineTo((f.x + f.x2) / 2 + 8, (f.y + f.y2!) / 2 - 8); g.lineTo(f.x2, f.y2!); } else g.arc(f.x, f.y, 22, 0, 7); g.stroke(); }
    else if (f.k === 'fall' || f.k === 'slip' || f.k === 'hp') { g.fillStyle = f.k === 'hp' ? `rgba(184,64,46,${a})` : `rgba(45,93,120,${a})`; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.fillText(f.k === 'hp' ? '撞碎' : f.k === 'slip' ? '失足！' : '坠崖！', Math.max(34, Math.min(W - 34, f.x)), f.y - 30 * f.t); }
    else if (f.k === 'armor') { g.fillStyle = `rgba(90,80,60,${a})`; g.font = 'bold 15px sans-serif'; g.textAlign = 'center'; g.fillText('破甲', f.x, f.y - 50 - 30 * f.t); }
  }
  // 底栏
  g.fillStyle = '#6e4f33'; g.fillRect(0, FIELD_BOTTOM, W, H - FIELD_BOTTOM);
  const cur = currentItem(S), nx = nextItem(S);
  if (!shot && cur) disc(LAUNCH.x, LAUNCH.y, ITEMS[cur].r, BCOL[cur]);
  g.fillStyle = '#fff3dc'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = 'bold 14px sans-serif'; g.fillText(`山门 ${Math.max(0, S.gate)}/${S.gateMax}`, 12, FIELD_BOTTOM + 18);
  const L = S.level, obj = L.objective.type === 'fall' ? `坠崖 ${S.falls}/${L.objective.n}` : L.objective.type === 'boss' ? '击败石傀王' : '守住山门';
  g.fillText(`第 ${Math.min(S.turn + 1, L.turnLimit)}/${L.turnLimit} 回合 · ${obj}`, 12, FIELD_BOTTOM + 40);
  g.font = '12px sans-serif';
  if (cur) { let t = `这颗：${ITEMS[cur].name}——${ITEMS[cur].desc}`; while (g.measureText(t).width > 290 && t.length > 4) t = t.slice(0, -2) + '…'; g.fillText(t, 12, FIELD_BOTTOM + 61); }
  g.fillText(`下颗：${nx ? ITEMS[nx].name : '—'}  ·  除妖 ${S.kills}  ·  ${GONGFA[S.gongfa].name}`, 12, FIELD_BOTTOM + 79);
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
