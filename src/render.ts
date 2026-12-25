// Canvas pseudo-3D rendering: ground, scenery, gates, foes, barrels, crowd, barrages, and HUD.
import { type UnitType, SOLDIER, SOLDIER_STATS, hasPerk, heroById, skillSpec, weaponAt } from './sim';
import {
  type Foe,
  type FoeArchetype,
  type Gate,
  type RewardKind,
  type RunState,
  FOE_WIDTH,
  LANES,
  chargePrize,
  effectiveGate,
  isWarded,
  levelWarlord,
  squadRange,
  foeCount,
  gateLabel,
  rewardLabel,
  runProgress,
} from './run';
import {
  FRAMES,
  barrelSprite,
  bridgeTexture,
  drawCommanderBanner,
  drawHudIcon,
  drawRewardIcon,
  drawSoldier,
  roadTexture,
  setBiome,
  treeSprite,
} from './art';
import { ENEMY, INK, PAPER_LIGHT, PLAYER, biomeFor } from './biome';

export const REWARD_COLORS: Record<RewardKind, string> = {
  recruit: '#d9a441',
  atk: '#7a5bd0',
  def: '#2d7a7a',
  cap: '#2f6a4f',
  rapid: '#c96a2b',
  shield: '#3a8aa8',
};

export interface CrowdPoint {
  x: number;
  d: number;
  t: UnitType;
  k: number;
}

export interface RenderFxView {
  foeFlash: Map<Foe, number>;
  foeRecoil: Map<Foe, number>;
  gateFlash: Map<Gate, number>;
  crowdPop: number;
  vignette: number;
  finaleBannerUntil: number;
  crowdPts: CrowdPoint[];
}

export interface Viewport {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
}

export const unit = (W: number, H: number) => Math.min(W, H);
export const soldierH = (W: number, H: number) => unit(W, H) * 0.1;
export const halfW = (W: number, H: number) => Math.min(W * 0.4, H * 0.42);
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const hash = (n: number) => {
  let h = Math.imul(n + 1, 2654435761);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

const F = 16;
export function proj(W: number, H: number, x: number, d: number) {
  const s = F / (F + Math.max(d, -F * 0.8));
  const horizon = H * 0.03;
  const base = H * 0.77;
  return { sx: W / 2 + x * halfW(W, H) * s, sy: horizon + (base - horizon) * s, s };
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const isLight = (c: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(c)) return true;
  const n = parseInt(c.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};

const fontOf = (size: number) => `800 ${size}px 'Trebuchet MS', system-ui, sans-serif`;

/** How wide `text` draws this string. */
export function textWidth(ctx: CanvasRenderingContext2D, s: string, size: number): number {
  ctx.font = fontOf(Math.max(8, size));
  return ctx.measureText(s).width;
}

/** `maxW` shrinks the text to fit that width. */
export function text(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  size: number,
  color = INK,
  align: CanvasTextAlign = 'center',
  maxW = Infinity,
) {
  const full = textWidth(ctx, s, size);
  if (full > maxW) ctx.font = fontOf((Math.max(8, size) * maxW) / full);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(2, size * 0.2);
  ctx.strokeStyle = isLight(color) ? 'rgba(42,38,34,0.9)' : 'rgba(248,241,222,0.92)';
  ctx.lineJoin = 'round';
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

export function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = 'rgba(42,38,34,0.2)';
  roundRect(ctx, x + 3, y + 3, w, h, 4);
  ctx.fill();
  roundRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = PAPER_LIGHT;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
}

export function groupLayout(f: Foe, count: number, cols: number, spacing: number, rowGap: number) {
  const pts: { x: number; d: number }[] = [];
  const rows = Math.ceil(count / cols);
  for (let i = 0; i < count; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = Math.min(cols, count - r * cols);
    const x = LANES[f.lane] + (c - (inRow - 1) / 2) * spacing + (r % 2 ? spacing * 0.25 : 0);
    pts.push({ x, d: (rows - 1 - r) * rowGap });
  }
  return pts;
}

const farFade = (d: number, near: number, far: number) => Math.max(0, Math.min(1, (far - d) / (far - near)));

export function foeTier(f: Foe) {
  return f.tier ?? 0;
}

export function drawGround(vp: Viewport, run: RunState, now: number) {
  const { ctx, W, H } = vp;
  const b = biomeFor(run.level.battle);
  setBiome(b);
  const hold = run.level.mode === 'hold';
  const horizon = H * 0.03;
  const base = H * 0.77;
  const sideBase = hold ? (b.id === 'ember' ? '#8c6a62' : '#9ab4c0') : b.wash;
  const sideDark = hold ? (b.id === 'ember' ? '#75544d' : '#83a0ae') : b.washDark;
  ctx.fillStyle = sideBase;
  ctx.fillRect(0, 0, W, H);
  const tex = hold ? bridgeTexture() : roadTexture();
  const step = 2;
  let prevBand = Number.NaN;
  const rippleShift = hold ? now * 1.2 : 0;
  const hw = halfW(W, H);
  for (let y = Math.ceil(horizon) + 2; y < H; y += step) {
    const sc = (y - horizon) / (base - horizon);
    if (sc <= 0.02) continue;
    const d = F / sc - F;
    const v = (((run.z + d) * 14) % 256 + 256) % 256;
    const w = 2 * hw * sc;
    const band = Math.floor((run.z + d + rippleShift) / (hold ? 5 : 7));
    if (band % 2 !== 0) {
      ctx.fillStyle = sideDark;
      ctx.fillRect(0, y, W / 2 - w / 2, step + 0.6);
      ctx.fillRect(W / 2 + w / 2, y, W / 2 - w / 2, step + 0.6);
    }
    if (prevBand !== band) {
      ctx.fillStyle = hold ? 'rgba(248,241,222,0.28)' : 'rgba(42,38,34,0.2)';
      ctx.fillRect(0, y, W / 2 - w / 2, 1.3);
      ctx.fillRect(W / 2 + w / 2, y, W / 2 - w / 2, 1.3);
      prevBand = band;
    }
    ctx.drawImage(tex, 0, Math.floor(v) * 2, 512, 2, W / 2 - w / 2, y, w, step + 0.6);
  }
  drawLandMarks(vp, run, now);
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  if (hold) {
    for (const side of [-1, 1]) {
      const inNear = proj(W, H, side * 1.0, -F * 0.8);
      const inFar = proj(W, H, side * 1.0, 400);
      const outNear = proj(W, H, side * 1.16, -F * 0.8);
      const outFar = proj(W, H, side * 1.16, 400);
      ctx.fillStyle = '#c9bfa8';
      ctx.beginPath();
      ctx.moveTo(inNear.sx, inNear.sy);
      ctx.lineTo(outNear.sx, outNear.sy);
      ctx.lineTo(outFar.sx, outFar.sy);
      ctx.lineTo(inFar.sx, inFar.sy);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(inNear.sx, inNear.sy);
      ctx.lineTo(inFar.sx, inFar.sy);
      ctx.moveTo(outNear.sx, outNear.sy);
      ctx.lineTo(outFar.sx, outFar.sy);
      ctx.stroke();
    }
  } else {
    for (const side of [-1, 1]) {
      for (const [off, lw] of [[1.0, 3], [1.07, 1.2]] as const) {
        const a = proj(W, H, side * off, -F * 0.8);
        const z = proj(W, H, side * off, 400);
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(z.sx, z.sy);
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 0.55;
  for (const x of [-0.33, 0.33]) {
    for (let k = 0; k < 40; k++) {
      const d0 = k * 3 - (run.z % 3);
      const a = proj(W, H, x, d0);
      const z = proj(W, H, x, d0 + 1.4);
      ctx.lineWidth = Math.max(1, 2.2 * a.s);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(z.sx, z.sy);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // How far the squad can shoot. It moves out when a new rank brings a longer reach.
  if (run.phase === 'run' && !run.finished) {
    const reach = squadRange(run.squad);
    const a = proj(W, H, -0.97, reach);
    const z = proj(W, H, 0.97, reach);
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = PLAYER;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([2, 7]);
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(z.sx, z.sy);
    ctx.stroke();
    ctx.restore();
  }

  // Telegraphed finale barrage hazard strips on the road.
  if (run.barrage && run.phase === 'finale' && !run.finished) {
    const prog = 1 - Math.max(0, run.barrage.timer / run.barrage.duration);
    const pulse = 0.22 + 0.16 * Math.sin(now * 22);
    for (const lane of run.barrage.lanes) {
      const lx = LANES[lane];
      const nL = proj(W, H, lx - 0.3, -1);
      const nR = proj(W, H, lx + 0.3, -1);
      const fL = proj(W, H, lx - 0.3, 18);
      const fR = proj(W, H, lx + 0.3, 18);
      ctx.save();
      ctx.fillStyle = `rgba(200,64,42,${pulse})`;
      ctx.beginPath();
      ctx.moveTo(nL.sx, nL.sy);
      ctx.lineTo(nR.sx, nR.sy);
      ctx.lineTo(fR.sx, fR.sy);
      ctx.lineTo(fL.sx, fL.sy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ENEMY;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      const ring = proj(W, H, lx, 0.6);
      const rx = hw * ring.s * 0.28;
      ctx.beginPath();
      ctx.ellipse(ring.sx, ring.sy, rx, rx * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(200,64,42,${0.35 + prog * 0.4})`;
      ctx.beginPath();
      ctx.ellipse(ring.sx, ring.sy, rx * prog, rx * 0.45 * prog, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/** Pen strokes beside the road: grass tufts in march, drifting wave marks under the bridge. */
function drawLandMarks(vp: Viewport, run: RunState, now: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const hold = run.level.mode === 'hold';
  const gap = hold ? 3.2 : 2.6;
  const first = hold ? 0 : Math.floor((run.z - 6) / gap);
  ctx.strokeStyle = hold ? 'rgba(248,241,222,0.75)' : biomeFor(run.level.battle).leafDark;
  ctx.lineCap = 'round';
  for (let i = first; i < first + 30; i++) {
    const d = i * gap - (hold ? 4 : run.z);
    if (d < -8) continue;
    for (const side of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        const seed = i * 23 + k * 71 + (side > 0 ? 5003 : 0);
        const drift = hold ? Math.sin(now * 0.9 + seed) * 0.05 : 0;
        const p = proj(W, H, side * (1.3 + k * 1.1 + hash(seed) * 1.1 + drift), d + hash(seed + 9) * gap);
        if (p.sx < -20 || p.sx > W + 20) continue;
        const r = u * (hold ? 0.02 : 0.011) * p.s * (0.7 + hash(seed + 5) * 0.7);
        ctx.lineWidth = Math.max(1, 2.2 * p.s);
        ctx.beginPath();
        if (hold) {
          ctx.moveTo(p.sx - r * 2, p.sy);
          ctx.quadraticCurveTo(p.sx - r, p.sy - r, p.sx, p.sy);
          ctx.quadraticCurveTo(p.sx + r, p.sy + r, p.sx + r * 2, p.sy);
        } else {
          for (const lean of [-0.8, 0, 0.8]) {
            ctx.moveTo(p.sx + lean * r * 0.5, p.sy);
            ctx.lineTo(p.sx + lean * r * 1.5, p.sy - r * (lean ? 1.3 : 1.8));
          }
        }
        ctx.stroke();
      }
    }
  }
}

type Drawable = { d: number; draw: () => void };

function drawBridgeMerlon(vp: Viewport, side: number, d: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const p = proj(W, H, side * 1.09, d);
  const pw = Math.max(4, u * 0.048 * p.s);
  const ph = Math.max(5, u * 0.056 * p.s);
  if (p.sx + pw < 0 || p.sx - pw > W) return;
  ctx.fillStyle = '#d8cfb8';
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.2, 2.2 * p.s);
  ctx.fillRect(p.sx - pw / 2, p.sy - ph, pw, ph);
  ctx.strokeRect(p.sx - pw / 2, p.sy - ph, pw, ph);
  ctx.fillStyle = '#ece5d2';
  ctx.fillRect(p.sx - pw * 0.58, p.sy - ph - ph * 0.16, pw * 1.16, ph * 0.22);
  ctx.strokeRect(p.sx - pw * 0.58, p.sy - ph - ph * 0.16, pw * 1.16, ph * 0.22);
}

function drawTree(vp: Viewport, side: number, i: number, k: number, d: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const h1 = hash(i * 7 + k * 31 + (side > 0 ? 5 : 0));
  // Each side gets its own scenery, so the road is not a mirror image.
  const h2 = hash(i * 13 + k * 17 + 3 + (side > 0 ? 4001 : 0));
  const h3 = hash(i * 19 + k * 5 + 11 + (side > 0 ? 7019 : 0));
  const p = proj(W, H, side * (1.42 + k * 0.55 + h1 * 0.35), d + (h2 - 0.5) * 3);
  const size = u * 0.21 * p.s * (0.8 + h3 * 0.5);
  if (p.sx + size / 2 < 0 || p.sx - size / 2 > W) return;
  const img = treeSprite(Math.floor(h2 * 5));
  ctx.drawImage(img, p.sx - size / 2, p.sy - size * 0.68, size, size);
}

const ARCH_TAG: Partial<Record<FoeArchetype, string>> = {
  raider: 'RAIDER',
  shield: 'SHIELD',
  skirmisher: 'SKIRMISHER',
};

function drawFoe(vp: Viewport, run: RunState, fx: RenderFxView, f: Foe, d: number, now: number) {
  const { ctx, W, H } = vp;
  const sh = soldierH(W, H);
  const hw = halfW(W, H);
  const lord = f.archetype === 'boss' ? levelWarlord(run.level) : null;
  const warded = isWarded(run, f);
  const recoil = fx.foeRecoil.get(f) ?? 0;
  const dd = d + recoil;
  const p = proj(W, H, LANES[f.lane], dd);
  const n = foeCount(f);
  const maxShown = f.big ? 28 : 12;
  const shown = Math.max(1, Math.ceil(maxShown * Math.max(0, f.hp / f.maxHp)));
  const cols = f.big ? 7 : 4;
  const spacing = f.big ? 0.092 : 0.1;
  const flashing = (fx.foeFlash.get(f) ?? 0) > now;
  const h = sh * (f.archetype === 'boss' ? 1.42 : f.big ? 1.25 : 0.95);
  const layout = groupLayout(f, shown, cols, spacing, f.big ? 0.5 : 0.55);
  const firingOnYou = f.big && run.phase === 'finale' && !run.finished && Math.abs(LANES[f.lane] - run.x) <= FOE_WIDTH;
  if (firingOnYou) {
    const lead = proj(W, H, run.x, 1.2);
    ctx.save();
    ctx.strokeStyle = `rgba(200,64,42,${0.25 + 0.15 * Math.sin(now * 9)})`;
    ctx.lineWidth = Math.max(2, 3 * p.s);
    ctx.setLineDash([8, 8]);
    ctx.lineDashOffset = -now * 36;
    ctx.beginPath();
    ctx.moveTo(p.sx, p.sy - h * p.s * 0.15);
    ctx.lineTo(lead.sx, lead.sy - sh * 0.25);
    ctx.stroke();
    ctx.restore();
  }
  ctx.strokeStyle = f.archetype === 'boss' ? '#b57b14' : ENEMY;
  ctx.lineWidth = Math.max(1.5, (firingOnYou ? 3.4 : 2.4) * p.s);
  ctx.setLineDash(firingOnYou ? [] : [7, 5]);
  ctx.beginPath();
  ctx.ellipse(p.sx, p.sy - h * p.s * 0.1, hw * p.s * (f.big ? 0.3 : 0.2), h * p.s * 0.35, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  if (f.big && run.level.finale.every((other) => other.maxHp <= f.maxHp)) {
    const poleX = p.sx;
    const poleBaseY = p.sy - h * p.s * 0.4;
    const poleH = h * p.s * 1.65;
    const wave = Math.sin(now * 6) * h * p.s * 0.1;
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, 3 * p.s);
    ctx.beginPath();
    ctx.moveTo(poleX, poleBaseY);
    ctx.lineTo(poleX, poleBaseY - poleH);
    ctx.stroke();
    ctx.fillStyle = lord?.color ?? ENEMY;
    ctx.beginPath();
    ctx.moveTo(poleX, poleBaseY - poleH + h * p.s * 0.05);
    ctx.lineTo(poleX + h * p.s * 0.85, poleBaseY - poleH + h * p.s * 0.24 + wave);
    ctx.lineTo(poleX + h * p.s * 0.65, poleBaseY - poleH + h * p.s * 0.4 + wave * 0.6);
    ctx.lineTo(poleX + h * p.s * 0.85, poleBaseY - poleH + h * p.s * 0.54 + wave);
    ctx.lineTo(poleX, poleBaseY - poleH + h * p.s * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e8b94a';
    ctx.beginPath();
    ctx.arc(poleX, poleBaseY - poleH, Math.max(2.5, 4 * p.s), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  const sorted = layout.map((q, i) => ({ ...q, i })).sort((a, b) => b.d - a.d);
  for (const q of sorted) {
    const pp = proj(W, H, q.x, dd + q.d);
    const frame = Math.floor(now * (f.big ? 4 : 9) + q.i * 1.7) % FRAMES;
    const jitter = flashing ? rand(-1, 1) * 2 : 0;
    drawSoldier(ctx, SOLDIER, true, foeTier(f), frame, pp.sx + jitter, pp.sy, h * pp.s, 1, 0, undefined, f.archetype, run.level.warlord);
  }
  if (warded) {
    // The Ironwall's shield wall: a steel dome that drops with the last flank.
    ctx.beginPath();
    ctx.ellipse(p.sx, p.sy, hw * p.s * 0.34, h * p.s * 1.25, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(150,164,182,0.24)';
    ctx.fill();
    ctx.strokeStyle = '#55606e';
    ctx.lineWidth = Math.max(2, 3.4 * p.s);
    ctx.stroke();
  }
  if (flashing) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,240,200,0.28)';
    ctx.beginPath();
    ctx.ellipse(p.sx, p.sy - h * p.s * 0.45, hw * p.s * (f.big ? 0.3 : 0.2), h * p.s * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  const labelA = f.big ? 1 : farFade(d, 100, 140);
  if (labelA <= 0) return;
  ctx.globalAlpha = labelA;
  const bw = hw * p.s * (f.big ? 0.55 : 0.34);
  const by = p.sy + h * p.s * 0.28;
  const bh = Math.max(5, h * p.s * 0.1);
  ctx.fillStyle = INK;
  ctx.fillRect(p.sx - bw / 2 - 1.5, by - 1.5, bw + 3, bh + 3);
  ctx.fillStyle = ENEMY;
  ctx.fillRect(p.sx - bw / 2, by, bw * Math.max(0, f.hp / f.maxHp), bh);
  // Far away the text stops shrinking, so place it by its own size instead of the group's.
  const countFs = Math.max(12, h * p.s * 0.3);
  const countY = by + bh + 2 + countFs * 0.55;
  text(ctx, String(n), p.sx, countY, countFs, INK);
  const tag = lord ? `${lord.short.toUpperCase()}${warded ? ' · SHIELDED' : ''}` : f.archetype ? ARCH_TAG[f.archetype] : undefined;
  if (tag && (f.big || d < 65)) {
    const tagFs = Math.max(9, h * p.s * 0.19);
    text(ctx, tag, p.sx, countY + countFs * 0.5 + tagFs * 0.6, tagFs, lord?.color ?? '#5a5346');
  }
  ctx.globalAlpha = 1;
}

function drawBarrel(vp: Viewport, run: RunState, fx: RenderFxView, f: Foe, d: number, now: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const sh = soldierH(W, H);
  const recoil = fx.foeRecoil.get(f) ?? 0;
  const p = proj(W, H, LANES[f.lane], d);
  const img = barrelSprite();
  const w = u * 0.12 * p.s;
  const h = (w * 100) / 96;
  const flashing = (fx.foeFlash.get(f) ?? 0) > now;
  const wob = recoil > 0 ? Math.sin(now * 60) * w * 0.03 * recoil * 4 : 0;
  ctx.drawImage(img, p.sx - w / 2 + wob, p.sy - h * 0.9, w, h);
  if (flashing) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35;
    ctx.drawImage(img, p.sx - w / 2 + wob, p.sy - h * 0.9, w, h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
  const labelA = farFade(d, 80, 115);
  if (labelA <= 0) return;
  ctx.globalAlpha = labelA;
  text(ctx, String(foeCount(f)), p.sx, p.sy - h * 0.34, Math.max(12, w * 0.34), '#fff7e0');
  if (f.reward) {
    const bob = Math.sin(now * 3 + f.z) * w * 0.05;
    const col = REWARD_COLORS[f.reward.kind];
    drawRewardIcon(ctx, f.reward.kind, p.sx, p.sy - h * 1.08 + bob, w * 0.55, col);
    const lab = rewardLabel(run.squad, f.reward);
    const pw = Math.max(w * 1.9, u * 0.2 * p.s);
    const ph = pw * 0.36;
    const py = p.sy - h * 1.08 - w * 0.55 - ph * 1.05 + bob;
    ctx.fillStyle = PAPER_LIGHT;
    roundRect(ctx, p.sx - pw / 2, py, pw, ph, ph * 0.12);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.5, ph * 0.06);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.fillRect(p.sx - pw / 2 + 2, py + ph * 0.86, pw - 4, ph * 0.1);
    const subSize = ph * 0.26;
    text(ctx, lab.title, p.sx, py + ph * (subSize >= 8 ? 0.38 : 0.48), Math.min(Math.max(10, ph * 0.46), pw * 0.17), INK);
    if (subSize >= 8) text(ctx, lab.sub, p.sx, py + ph * 0.69, Math.min(subSize, pw * 0.11), '#5a5346');
  }
  void sh;
  ctx.globalAlpha = 1;
}

function drawGate(vp: Viewport, run: RunState, fx: RenderFxView, g: Gate, d: number, now: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const l = proj(W, H, LANES[g.lane] - 0.3, d);
  const r = proj(W, H, LANES[g.lane] + 0.3, d);
  const w = r.sx - l.sx;
  const h = u * 0.19 * l.s;
  const bad = g.kind === 'sub';
  const flashing = (fx.gateFlash.get(g) ?? 0) > now;
  ctx.globalAlpha = g.done ? 0.35 : 1;
  const pw = Math.max(4, w * 0.07);
  for (const px of [l.sx, r.sx]) {
    ctx.fillStyle = PAPER_LIGHT;
    ctx.fillRect(px - pw / 2, l.sy - h * 1.12, pw, h * 1.12);
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.5, 2.4 * l.s);
    ctx.strokeRect(px - pw / 2, l.sy - h * 1.12, pw, h * 1.12);
  }
  const top = l.sy - h * 1.08;
  const ch = h * 0.62;
  ctx.fillStyle = flashing ? '#f1d98a' : bad ? ENEMY : biomeFor(run.level.battle).gate;
  ctx.beginPath();
  ctx.moveTo(l.sx + pw * 0.4, top);
  ctx.lineTo(r.sx - pw * 0.4, top);
  ctx.lineTo(r.sx - pw * 0.4, top + ch);
  const teeth = 5;
  for (let i = teeth; i >= 0; i--) {
    const xx = l.sx + pw * 0.4 + ((r.sx - l.sx - pw * 0.8) * i) / teeth;
    ctx.lineTo(xx, top + ch + (i % 2 ? h * 0.06 : 0));
  }
  ctx.closePath();
  ctx.save();
  ctx.globalAlpha = g.done ? 0.3 : 0.86;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(1.5, 3 * l.s);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(248,241,222,0.28)';
  ctx.lineWidth = 1.5;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.beginPath();
    ctx.moveTo(l.sx + w * f, top);
    ctx.lineTo(l.sx + w * f, top + ch);
    ctx.stroke();
  }
  if (bad) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(l.sx + pw * 0.4, top, w - pw * 0.8, ch);
    ctx.clip();
    ctx.strokeStyle = 'rgba(248,241,222,0.32)';
    ctx.lineWidth = Math.max(1, 2 * l.s);
    for (let hx = l.sx - ch; hx < r.sx; hx += Math.max(6, 11 * l.s)) {
      ctx.beginPath();
      ctx.moveTo(hx, top + ch);
      ctx.lineTo(hx + ch, top);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (g.chargeable && !g.done) {
    const cur = g.kind === 'sub' ? -g.value : g.value;
    const max = g.maxValue ?? 99;
    const start = g.startValue ?? -10;
    const maxed = cur >= max;
    if (!maxed) {
      const pFrac = Math.max(0, Math.min(1, (cur - start) / Math.max(1, max - start)));
      ctx.fillStyle = 'rgba(42,38,34,0.6)';
      ctx.fillRect(l.sx + pw * 0.6, top + ch - Math.max(3, h * 0.08), w - pw * 1.2, Math.max(3, h * 0.065));
      ctx.fillStyle = '#f1d98a';
      ctx.fillRect(l.sx + pw * 0.6, top + ch - Math.max(3, h * 0.08), (w - pw * 1.2) * pFrac, Math.max(3, h * 0.065));
    }
    // The tag hangs on its own board above the beam, clear of the number.
    if (d < 85 && w > 34) {
      const prize = `+${chargePrize(g, run.squad)}`;
      let label = maxed ? 'MAX' : `▲ SHOOT → ${prize}`;
      const bh = Math.max(13, h * 0.24);
      let size = Math.max(9, bh * 0.66);
      ctx.font = `800 ${size}px 'Trebuchet MS', system-ui, sans-serif`;
      const room = w * 1.04 - bh * 0.5;
      let tw = ctx.measureText(label).width;
      if (tw > room && !maxed) {
        // Narrow screens and far gates: the prize matters more than the word.
        label = `▲ ${prize}`;
        tw = ctx.measureText(label).width;
      }
      if (tw > room) size *= room / tw;
      const bw = Math.min(w * 1.04, Math.max(w * 0.5, tw + bh * 0.7));
      const by = top - bh - Math.max(2, h * 0.05);
      ctx.fillStyle = maxed ? '#f1d98a' : INK;
      roundRect(ctx, (l.sx + r.sx) / 2 - bw / 2, by, bw, bh, 3);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(1.5, 2 * l.s);
      ctx.stroke();
      ctx.font = `800 ${size}px 'Trebuchet MS', system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = maxed ? INK : '#f1d98a';
      ctx.fillText(label, (l.sx + r.sx) / 2, by + bh * 0.54);
    }
  }
  ctx.globalAlpha = 1;
  text(ctx, gateLabel(effectiveGate(g, run.squad)), (l.sx + r.sx) / 2, top + ch * 0.56, Math.min(h * 0.44, w * 0.36), g.done ? '#ccc' : '#fff4d6');
}

export function drawWorld(vp: Viewport, run: RunState, fx: RenderFxView, now: number) {
  const items: Drawable[] = [];
  for (const g of run.level.gates) {
    const d = g.z - run.z;
    if (d < 0.3 || d > 220) continue;
    items.push({ d, draw: () => drawGate(vp, run, fx, g, d, now) });
  }
  for (const f of [...run.level.foes, ...run.level.finale]) {
    const d = f.z - run.z;
    if (!f.alive || d < -2 || d > 220) continue;
    items.push({ d, draw: () => (f.reward ? drawBarrel(vp, run, fx, f, d, now) : drawFoe(vp, run, fx, f, d, now)) });
  }
  if (run.level.mode === 'hold') {
    const sp = 5.5;
    for (let i = 0; i < 38; i++) {
      const d = i * sp - 2;
      if (d < -6) continue;
      for (const side of [-1, 1]) items.push({ d, draw: () => drawBridgeMerlon(vp, side, d) });
    }
  } else {
    const sp = 3.4;
    const first = Math.floor((run.z - 8) / sp);
    for (let i = first; i < first + 62; i++) {
      const d = i * sp - run.z;
      if (d < -10) continue;
      for (const side of [-1, 1]) for (let k = 0; k < 2; k++) items.push({ d: d + k * 0.3, draw: () => drawTree(vp, side, i, k, d) });
    }
  }
  items.sort((a, b) => b.d - a.d);
  for (const it of items) it.draw();
}

function layoutCrowd(run: RunState): CrowdPoint[] {
  const sum = run.squad.count;
  if (sum <= 0) return [];
  const total = Math.min(150, sum);
  const cols = Math.max(2, Math.min(12, Math.round(Math.sqrt(total * 1.7))));
  const spacing = 0.1;
  const rows = Math.ceil(total / cols);
  const pts: CrowdPoint[] = [];
  for (let k = 0; k < total; k++) {
    const r = Math.floor(k / cols);
    const c = k % cols;
    const inRow = Math.min(cols, total - r * cols);
    let x = run.x + (c - (inRow - 1) / 2) * spacing + (r % 2 ? spacing * 0.3 : 0) + (hash(k) - 0.5) * 0.02;
    x = Math.max(-0.9, Math.min(0.9, x));
    pts.push({ x, d: 1.4 - r * Math.min(0.65, 3.3 / rows), t: SOLDIER, k });
  }
  return pts;
}

/** The count plate fades out while a gate's label passes behind it, so the two numbers never overlap. */
function plateAlpha({ W, H }: Viewport, run: RunState, x: number, y: number): number {
  const u = unit(W, H);
  let alpha = 1;
  for (const g of run.level.gates) {
    const d = g.z - run.z;
    if (g.done || d < 0.3 || d > 40) continue;
    const l = proj(W, H, LANES[g.lane] - 0.3, d);
    const r = proj(W, H, LANES[g.lane] + 0.3, d);
    if (r.sx < x - u * 0.06 || l.sx > x + u * 0.14) continue;
    const h = u * 0.19 * l.s;
    const top = l.sy - h * 1.4;
    const bottom = l.sy - h * 0.42;
    const gap = Math.max(top - (y + u * 0.03), y - u * 0.03 - bottom);
    alpha = Math.min(alpha, Math.max(0, Math.min(1, gap / (u * 0.03))));
  }
  return alpha;
}

/** The ellipse around the drawn legion. Near a wall the ranks bunch up, so its centre is not always the squad's x. */
export function crowdBounds({ W, H }: Viewport, run: RunState, pts: CrowdPoint[]): { x: number; y: number; rx: number; ry: number } {
  const u = unit(W, H);
  const sh = soldierH(W, H);
  const front = proj(W, H, run.x, 1.4);
  let x0 = front.sx;
  let x1 = front.sx;
  let bottom = front.sy;
  for (const q of pts) {
    const p = proj(W, H, q.x, q.d);
    x0 = Math.min(x0, p.sx);
    x1 = Math.max(x1, p.sx);
    bottom = Math.max(bottom, p.sy);
  }
  const top = front.sy - sh;
  return { x: (x0 + x1) / 2, y: (top + bottom) / 2, rx: Math.max(u * 0.12, (x1 - x0) / 2 + u * 0.06), ry: Math.max(u * 0.08, (bottom - top) / 2 + u * 0.03) };
}

export function drawCrowd(vp: Viewport, run: RunState, fx: RenderFxView, now: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const sh = soldierH(W, H);
  const hw = halfW(W, H);
  fx.crowdPts = layoutCrowd(run);
  const sum = run.squad.count;
  if (fx.crowdPts.length === 0) return;
  const sorted = [...fx.crowdPts].sort((a, b) => b.d - a.d);
  const pop = 1 + fx.crowdPop * 0.12;
  {
    let minX = run.x - 0.12;
    let maxX = run.x + 0.12;
    for (const q of fx.crowdPts) {
      minX = Math.min(minX, q.x - 0.08);
      maxX = Math.max(maxX, q.x + 0.08);
    }
    minX = Math.max(-0.96, minX);
    maxX = Math.min(0.96, maxX);
    const cx = (minX + maxX) / 2;
    const rx = (maxX - minX) / 2;
    const c = proj(W, H, cx, 0.2);
    ctx.strokeStyle = PLAYER;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.ellipse(c.sx, c.sy - sh * 0.2, rx * hw * c.s, sh * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  const plume = heroById(run.squad.heroId)?.color ?? '#d9a441';
  for (const p of sorted) {
    const pr = proj(W, H, p.x, p.d);
    const frame = (run.level.mode === 'hold' || run.phase === 'finale' ? 0 : Math.floor(now * 11 + p.k * 1.3)) % FRAMES;
    drawSoldier(ctx, p.t, false, run.squad.atkTier, frame, pr.sx, pr.sy, sh * pr.s * pop, 1, 0, plume);
  }
  // Commander's banner at the front of the formation.
  const front = proj(W, H, run.x, 1.45);
  drawCommanderBanner(ctx, front.sx, front.sy - sh * 0.15, sh * front.s * 0.9, plume, now);

  const lead = proj(W, H, run.x, 1.2);
  // Above the commander's flag, so the count never covers it.
  const top = lead.sy - sh * 1.85;
  const shieldHits = Math.ceil(run.shield / SOLDIER_STATS.hp - 1e-9);
  ctx.save();
  ctx.globalAlpha = plateAlpha(vp, run, lead.sx, top);
  panel(ctx, lead.sx - u * 0.06, top - u * 0.03, u * 0.12, u * 0.06);
  text(ctx, String(sum), lead.sx, top, u * 0.045 * (1 + fx.crowdPop * 0.25), sum >= run.squad.cap ? '#8a5a10' : INK);
  if (shieldHits > 0) {
    const sx = lead.sx + u * 0.068;
    const sw = u * 0.072;
    const shBadge = u * 0.044;
    roundRect(ctx, sx, top - shBadge / 2, sw, shBadge, 4);
    ctx.fillStyle = '#d7ecf3';
    ctx.fill();
    ctx.strokeStyle = '#2a6f8a';
    ctx.lineWidth = 2;
    ctx.stroke();
    drawHudIcon(ctx, 'shield', sx + shBadge * 0.42, top, shBadge * 0.56);
    text(ctx, String(shieldHits), sx + shBadge * 0.8 + (sw - shBadge * 0.8) * 0.45, top, u * 0.026, '#2a6f8a');
  }
  ctx.restore();
  const around = crowdBounds(vp, run, fx.crowdPts);
  if (run.skills.cry.active > 0) {
    ctx.save();
    ctx.strokeStyle = `rgba(232,160,74,${0.55 + 0.3 * Math.sin(now * 14)})`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.ellipse(around.x, around.y, around.rx, around.ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (run.skills.wall.active > 0) {
    ctx.save();
    ctx.strokeStyle = `rgba(74,120,184,${0.6 + 0.25 * Math.sin(now * 10)})`;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.ellipse(around.x, around.y, around.rx + u * 0.02, around.ry + u * 0.015, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawTargetMark(vp: Viewport, run: RunState, fx: RenderFxView, now: number) {
  const { ctx, W, H } = vp;
  if (run.finished) return;
  const hw = halfW(W, H);
  const sh = soldierH(W, H);
  if (run.targetGate && !run.targetGate.done) {
    const g = run.targetGate;
    // Frame the gate instead of circling it, so the mark never crosses the number.
    const l = proj(W, H, LANES[g.lane] - 0.33, g.z - run.z);
    const r = proj(W, H, LANES[g.lane] + 0.33, g.z - run.z);
    const gh = unit(W, H) * 0.19 * l.s * 1.16;
    ctx.save();
    ctx.strokeStyle = '#f1d98a';
    ctx.lineWidth = Math.max(2, 3 * l.s);
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -now * 24;
    ctx.beginPath();
    ctx.moveTo(l.sx, l.sy - gh);
    ctx.lineTo(l.sx, l.sy);
    ctx.lineTo(r.sx, r.sy);
    ctx.lineTo(r.sx, r.sy - gh);
    ctx.stroke();
    ctx.restore();
    return;
  }
  const t = run.target;
  if (!t) return;
  const d = t.z - run.z + (fx.foeRecoil.get(t) ?? 0);
  const p = proj(W, H, LANES[t.lane], d);
  const rx = hw * p.s * (t.big ? 0.34 : t.reward ? 0.1 : 0.24);
  const cy = p.sy - sh * p.s * (t.reward ? 0.5 : 0.55);
  ctx.save();
  ctx.strokeStyle = t.reward ? '#7a5bd0' : ENEMY;
  ctx.lineWidth = Math.max(2, 3 * p.s);
  ctx.setLineDash([9, 7]);
  ctx.lineDashOffset = -now * 24;
  ctx.beginPath();
  ctx.ellipse(p.sx, cy, rx, rx * 0.75, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

let gradeCache: HTMLCanvasElement | null = null;
let gradeKey = '';
export function drawFogAndGrade(vp: Viewport) {
  const { ctx, W, H } = vp;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = `${W}x${H}@${dpr}`;
  if (!gradeCache || gradeKey !== key) {
    const c = document.createElement('canvas');
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.scale(dpr, dpr);
    const fog = g.createLinearGradient(0, 0, 0, H * 0.3);
    fog.addColorStop(0, 'rgba(243,234,211,1)');
    fog.addColorStop(1, 'rgba(243,234,211,0)');
    g.fillStyle = fog;
    g.fillRect(0, 0, W, H * 0.3);
    const v = g.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.45, W / 2, H * 0.55, Math.max(W, H) * 0.85);
    v.addColorStop(0, 'rgba(42,38,34,0)');
    v.addColorStop(1, 'rgba(42,38,34,0.16)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    gradeCache = c;
    gradeKey = key;
  }
  ctx.drawImage(gradeCache, 0, 0, W, H);
}

export function drawVignette(vp: Viewport, vignette: number) {
  if (vignette <= 0.01) return;
  const { ctx, W, H } = vp;
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  g.addColorStop(0, 'rgba(150,20,20,0)');
  g.addColorStop(1, `rgba(150,20,20,${Math.min(0.6, vignette)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

export function drawRunHud(vp: Viewport, run: RunState, fx: RenderFxView, now: number) {
  const { ctx, W, H } = vp;
  const u = unit(W, H);
  const narrow = W < 520;
  const prog = runProgress(run);
  const bw = W * (narrow ? 0.58 : 0.5);
  const bx = W / 2 - bw / 2;
  const ry = Math.max(18, H * 0.03);
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(bx, ry);
  ctx.lineTo(bx + bw, ry);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(bx, ry);
  ctx.lineTo(bx + bw * prog, ry);
  ctx.stroke();
  ctx.fillStyle = ENEMY;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx + bw, ry + 6);
  ctx.lineTo(bx + bw, ry - 11);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(bx + bw, ry - 11);
  ctx.lineTo(bx + bw + 12, ry - 7);
  ctx.lineTo(bx + bw, ry - 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(bx + bw * prog, ry, 6, 0, Math.PI * 2);
  ctx.fillStyle = PLAYER;
  ctx.fill();
  ctx.stroke();

  const px = Math.max(10, W * 0.025);
  const py = Math.max(30, H * 0.045);
  const rowH = Math.min(u * 0.05, narrow ? 22 : 34);
  const panelW = Math.min(u * 0.36, narrow ? W * 0.44 : u * 0.36);
  const n = run.squad.count;
  const shieldHits = Math.ceil(run.shield / SOLDIER_STATS.hp - 1e-9);
  const hasShield = shieldHits > 0;
  panel(ctx, px, py, panelW, rowH * (hasShield ? 3.1 : 2.5));
  ctx.fillStyle = PLAYER;
  ctx.beginPath();
  ctx.arc(px + 14, py + rowH * 0.7, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const countFs = Math.min(u * 0.04, narrow ? 17 : 26);
  const subFs = Math.min(u * 0.026, narrow ? 12 : 17);
  text(ctx, `${n}`, px + 26, py + rowH * 0.7, countFs, INK, 'left');
  const countW = ctx.measureText(`${n}`).width;
  text(ctx, `/${run.squad.cap}`, px + 31 + countW, py + rowH * 0.7, subFs, n >= run.squad.cap ? '#8a5a10' : '#6b6458', 'left');
  const iconSz = Math.max(11, Math.min(u * 0.028, narrow ? 14 : 20));
  const rate = run.squad.fireRate ?? 1;
  const rateTxt = rate > 1.01 ? ` ×${rate.toFixed(2).replace(/\.?0+$/, '')}` : '';
  drawHudIcon(ctx, 'weapon', px + 14, py + rowH * 1.35, iconSz);
  text(ctx, `${weaponAt(run.squad.atkTier).name}${rateTxt}`, px + 26, py + rowH * 1.35, subFs, '#8a5a10', 'left', panelW - 32);
  drawHudIcon(ctx, 'armour', px + 14, py + rowH * 2.0, iconSz);
  text(ctx, `Armour ${run.squad.defTier}`, px + 26, py + rowH * 2.0, subFs, PLAYER, 'left');
  if (hasShield) {
    drawHudIcon(ctx, 'shield', px + 14, py + rowH * 2.65, iconSz);
    text(ctx, `Aegis ${shieldHits}`, px + 26, py + rowH * 2.65, subFs, '#2a6f8a', 'left');
  }

  // Active skill buff pills below the squad panel so buffs are never mysterious.
  const pillH = Math.max(18, rowH * 0.72);
  let buffY = py + rowH * (hasShield ? 3.1 : 2.5) + 8;
  for (const [id, bg, fg] of [
    ['cry', '#f7e5b7', '#8a5a10'],
    ['wall', '#d7e6f5', '#2a5a8a'],
  ] as const) {
    const active = run.skills[id].active;
    if (active > 0) {
      const sp = skillSpec(run.squad.heroId, id);
      roundRect(ctx, px, buffY, panelW, pillH, 4);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      text(ctx, `${sp.name.toUpperCase()} ${active.toFixed(1)}s`, px + panelW / 2, buffY + pillH / 2, Math.max(10, subFs * 0.85), fg, 'center', panelW - 10);
      buffY += pillH + 5;
    }
  }

  if (run.fury > 0) {
    roundRect(ctx, px, buffY, panelW, pillH, 4);
    ctx.fillStyle = '#d2e7d6';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, `DODGE BONUS ${run.fury.toFixed(1)}s`, px + panelW / 2, buffY + pillH / 2, Math.max(10, subFs * 0.85), '#255a34', 'center', panelW - 10);
  }

  const lord = levelWarlord(run.level);
  let left = 0;
  for (const f of run.level.finale) left += foeCount(f);
  const ew = Math.min(u * 0.3, narrow ? W * 0.34 : u * 0.3);
  const ex0 = W - ew - px;
  panel(ctx, ex0, py, ew, rowH * 1.9);
  text(ctx, lord ? lord.short.toUpperCase() : 'ENEMY ARMY', ex0 + ew / 2, py + rowH * 0.5, Math.min(u * 0.024, narrow ? 11 : 16), ENEMY);
  text(ctx, `${left}`, ex0 + ew / 2, py + rowH * 1.35, countFs, INK);

  if (run.phase === 'finale') {
    const threats = run.level.finale.filter((f) => f.alive && Math.abs(LANES[f.lane] - run.x) <= FOE_WIDTH).length;
    const bw2 = Math.min(W * 0.72, u * 0.7);
    // On narrow screens the banner and hint would cover the squad panel and its buffs, so they go below.
    // Room for every buff is kept free, so the text does not jump when one starts or ends.
    const buffs = hasPerk(run.squad, 'fleet_foot') ? 3 : 2;
    const clear = W / 2 - bw2 / 2 < px + panelW ? py + rowH * 3.1 + 8 + buffs * (pillH + 5) + 4 : 0;
    const bannerA = fx.finaleBannerUntil > now ? Math.min(1, (fx.finaleBannerUntil - now) * 1.4) : 0;
    if (bannerA > 0) {
      ctx.save();
      ctx.globalAlpha = bannerA;
      const bh2 = Math.min(54, u * 0.09);
      const by = Math.max(H * 0.14, clear + bh2 / 2);
      panel(ctx, W / 2 - bw2 / 2, by - bh2 / 2, bw2, bh2);
      const title = lord ? lord.name.toUpperCase() : `FINAL CLASH · BATTLE ${run.level.battle}`;
      text(ctx, title, W / 2, by, Math.min(u * 0.04, 24), ENEMY, 'center', bw2 - 20);
      ctx.restore();
    } else if (!run.finished) {
      const hint = run.barrage
        ? 'INCOMING BARRAGE — STEER CLEAR!'
        : threats > 1
          ? `${threats} flanks firing — steer to an edge`
          : lord && (!lord.ward || run.level.finale.some((f) => isWarded(run, f)))
            ? lord.hint
            : 'FINALE: clear the remaining flanks';
      const hintFs = Math.min(u * 0.032, narrow ? 14 : 21);
      text(ctx, hint, W / 2, Math.max(H * 0.21, clear + hintFs * 0.7), hintFs, run.barrage || threats > 1 ? ENEMY : '#8a5a10', 'center', W - 20);
    }
  }
}
